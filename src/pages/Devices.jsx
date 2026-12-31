// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Device list with permit-join control + rename / re-interview / delete.
// Permit-join is fire-and-forget here; the detail page handles per-device ops.
import { useState, useEffect } from "preact/hooks";
import { signal } from "@preact/signals";
import { devices, deviceDetails, bootstrapDevices, deleteDevice, loadDetails } from "../stores/devices.js";
import { call } from "../ws/client.js";
import { ui, navigate, showToast, hrefFor } from "../stores/ui.js";
import { fmtSince, hex16, isLocal } from "../utils.js";
import { deviceMatchesFilter } from "../utils/deviceFilter.js";
import { sortDevices, nextSort, parseSort } from "../utils/deviceSort.js";
import { viewPref, setViewPref } from "../utils/deviceTiles.js";
import { DeviceTile } from "../components/DeviceTile.jsx";
import { InstallCodePanel } from "./InstallCode.jsx";
import { LINKS } from "../links.js";
import { Badge } from "../components/Badge.jsx";
import { flagsText } from "../linkFlags.js";
import { status, onLinux } from "../stores/status.js";
import { t, tn, tx } from "../i18n.js";

async function confirmRemove(ieee) {
    if (!confirm(t("Remove {ieee} from the network? (Soft — NVS + shadow kept. For a full wipe use \"hard\" on the device detail page.)", { ieee }))) return;
    try {
        await deleteDevice(ieee, false);
        showToast(t("Device removed"), "ok");
    } catch (e) {
        showToast(t("Remove failed: {error}", { error: e.message }), "err");
    }
}

// Module-level signal so `permitJoin` (called from button handlers) and
// `PermitJoinStatus` (the visual countdown) share state without prop drilling.
// Each Devices page mount re-uses the same signal — survives nav-away/return.
const pjState = signal({ open: false, remaining_sec: 0 });

async function permitJoin(duration) {
    try {
        await call("zigbee.permit_join", { duration });
        // Optimistic local state — the request returns when the SRSP lands on
        // P4, so by the time we get here the window IS open / closed. Skip the
        // server round-trip and drive the countdown locally.
        pjState.value = { open: duration > 0, remaining_sec: duration };
        showToast(duration > 0 ? t("Join open for {duration}s", { duration }) : t("Join closed"), "ok");
    } catch (e) {
        showToast(t("Permit-join failed: {error}", { error: e.message }), "err");
    }
}

// Permit-join status display. Two timers:
//   1. While OPEN: local 1 s countdown decrementing pjState.remaining_sec.
//      No server polls — the SPA initiated the open + knows the duration,
//      so it counts down by itself. When it hits 0 → switch to closed.
//   2. While CLOSED: 10 s server poll on `zigbee.permit_join.status` to
//      detect external opens (e.g. someone using a separate tool / API
//      key to open the window). Only runs while this component is mounted,
//      i.e. only while the Devices page is in view.
//
// On mount: one-shot status fetch so a fresh page visit mid-window sees
// the current remaining time (in case the optimistic local state from a
// prior mount was lost).
//
// On tab visibility change (focus return): re-fetch status. Local
// countdown drifts if the tab was backgrounded (browsers throttle
// setTimeout when hidden); re-sync to truth.
function PermitJoinStatus() {
    const [, force] = useState(0);  // re-render on signal change
    useEffect(() => {
        let alive = true;
        let pollT = null;
        let tickT = null;
        const rerender = () => alive && force((n) => n + 1);
        const unsubscribe = pjState.subscribe(rerender);

        async function syncFromServer() {
            try {
                const d = await call("zigbee.permit_join.status");
                if (alive && d) pjState.value = {
                    open: !!d.open,
                    remaining_sec: d.remaining_sec | 0,
                };
            } catch { /* transient — keep current state */ }
        }

        function schedulePoll() {
            if (pollT) clearTimeout(pollT);
            pollT = setTimeout(async () => {
                if (!alive) return;
                if (!pjState.value.open) await syncFromServer();
                if (alive) schedulePoll();
            }, 10_000);
        }

        function tickCountdown() {
            if (tickT) clearTimeout(tickT);
            tickT = setTimeout(() => {
                if (!alive) return;
                const cur = pjState.value;
                if (cur.open) {
                    const next = Math.max(0, cur.remaining_sec - 1);
                    pjState.value = next > 0
                        ? { open: true, remaining_sec: next }
                        : { open: false, remaining_sec: 0 };
                }
                if (alive) tickCountdown();
            }, 1000);
        }

        function onVisibility() {
            if (document.visibilityState === "visible") syncFromServer();
        }
        document.addEventListener("visibilitychange", onVisibility);

        // Initial sync + start timers.
        syncFromServer();
        schedulePoll();
        tickCountdown();

        return () => {
            alive = false;
            if (pollT) clearTimeout(pollT);
            if (tickT) clearTimeout(tickT);
            document.removeEventListener("visibilitychange", onVisibility);
            unsubscribe();
        };
    }, []);

    const s = pjState.value;
    if (s.open) {
        return <span class="pj-status pj-open">{t("Open · {sec}s", { sec: s.remaining_sec })}</span>;
    }
    return <span class="pj-status pj-closed">{t("Closed##join")}</span>;
}


// How long "Add a device" keeps pairing open, and when a device that showed
// up but never finished its interview gets a nudge.
const ADD_WINDOW_S = 120;
const INTERVIEW_SLOW_S = 60;

// What the list knows about a device that has just joined. The hub fills a
// row in stages: first the address, then (after the interview) the model it
// reports, then the definition it matched. Read those stages, nothing more:
// the hub reports, the page only words it.
function joinStage(d) {
    if (d.known === true) return "ready";                      // definition matched
    if (d.known === false) return (d.model_id || d.manufacturer) ? "unsupported" : "interviewing";
    // Older firmware without `known`: `model` falls back to the raw id, so
    // only its presence can be read.
    if (d.model) return "ready";
    if (d.model_id || d.manufacturer) return "unsupported";
    return "interviewing";
}

// The "Add a device" panel: opens pairing, explains what to do, and shows
// every device that appears while it is open with one next action per state.
function AddDevicePanel({ onClose }) {
    const [before] = useState(() => new Set(devices.value.map(d => d.ieee)));
    const [openedAt, setOpenedAt] = useState(() => Date.now());
    const [, tick] = useState(0);
    const s = status.value || {};
    const pj = pjState.value;

    useEffect(() => {
        permitJoin(ADD_WINDOW_S);
        // Not every firmware pushes device.added, and the interview fills the
        // row in stages: poll the list while the panel is open.
        const timer = setInterval(() => {
            bootstrapDevices().catch(() => {});
            tick(n => n + 1);
        }, 4000);
        return () => clearInterval(timer);
    }, []);

    function retry() { setOpenedAt(Date.now()); permitJoin(ADD_WINDOW_S); }
    function done() { if (pj.open) permitJoin(0); onClose(); }

    const fresh = devices.value.filter(d => !before.has(d.ieee));
    const waitedS = Math.floor((Date.now() - openedAt) / 1000);
    const timedOut = !pj.open && fresh.length === 0 && waitedS >= ADD_WINDOW_S - 1;

    if (s.zigbee_ok === false) {
        return (
            <div class="card onboarding add-device" role="region" aria-label={t("Add a device")}>
                <h3>{t("Add a device")}</h3>
                <p>{tx("{radio}, so nothing can pair right now.", { radio: <strong>{t("The Zigbee radio is not running")}</strong> })}
                    {s.radio_error ? <> {tx("The hub reports: {error}.", { error: <code>{s.radio_error}</code> })}</> : null}{" "}
                    {s.target === "esp32p4"
                        ? tx("Next step: restart the hub; if this comes back, the radio has no firmware yet — {flash}.",
                             { flash: <a href={LINKS.radio} target="_blank" rel="noopener">{t("flash the ESP32-C6 once")}</a> })
                        : t("Next step: restart the hub; if this comes back, the radio has no firmware yet.")}</p>
                <div class="btn-strip"><button onClick={onClose}>{t("Close")}</button></div>
            </div>
        );
    }

    return (
        <div class="card onboarding add-device" role="region" aria-label={t("Add a device")}>
            <h3>{t("Add a device")}{" "}{pj.open ? <span class="pj-status pj-open">{t("listening · {sec}s", { sec: pj.remaining_sec })}</span>
                                     : <span class="pj-status pj-closed">{t("not listening")}</span>}</h3>
            <ol>
                <li>{t("Bring the device near the hub and put it into pairing mode. Usually: hold its button for about five seconds until its light blinks. Bulbs: switch them off and on five or six times. Plugs: hold the button until the LED flashes.")}</li>
                <li>{t("Wait here. A new device appears below within a minute, then the hub reads what it is, which takes another few seconds.")}</li>
                <li>{tx("When it says {ready}, open it to name it and try it.", { ready: <strong>{t("ready##device")}</strong> })}</li>
            </ol>
            {fresh.length > 0 && (
                <ul class="add-device-list">
                    {fresh.map(d => {
                        const stage = joinStage(d);
                        const slow = stage === "interviewing" && waitedS >= INTERVIEW_SLOW_S;
                        return (
                            <li key={d.ieee}>
                                <code class="mono">{d.ieee}</code>{" "}
                                {stage === "ready" && (
                                    <>{tx("— {ready}: {model}.", { ready: <strong>{t("ready##device")}</strong>, model: <>{d.vendor ? `${d.vendor} ` : ""}{d.model}</> })}{" "}
                                        {tx("{open} to name it and test it.", { open:
                                            <a href={hrefFor("device", { ieee: d.ieee })}
                                               onClick={(e) => { e.preventDefault(); navigate("device", { ieee: d.ieee }); }}>
                                                {t("Open it")}</a> })}</>
                                )}
                                {stage === "unsupported" && (
                                    <>{tx("— joined, but the hub has {nodef} for what it reports ({model} by {maker}). It stays paired; nothing will show for it yet.", {
                                            nodef: <strong>{t("no definition")}</strong>, model: <code>{d.model_id || "?"}</code>, maker: <code>{d.manufacturer || "?"}</code> })}{" "}
                                        {tx("{ask} with those two values.", { ask:
                                            <a href={LINKS.deviceRequest} target="_blank" rel="noopener">{t("Ask for it")}</a> })}</>
                                )}
                                {stage === "interviewing" && !slow && <>{tx("— joined, {reading}", { reading: <em>{t("reading what it is…")}</em> })}</>}
                                {stage === "interviewing" && slow && (
                                    <>{tx("— joined, but it has not answered the hub's questions for a minute. Next step: press its button once (battery devices sleep), or move it closer and press {retry}.",
                                          { retry: <strong>{t("Retry")}</strong> })}</>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {timedOut && (
                <p class="error-text">
                    {tx("Nothing joined in two minutes. Next step: hold the device's reset button until its light blinks fast (that clears its old network), then press {retry}.",
                        { retry: <strong>{t("Retry")}</strong> })}{" "}
                    {tx("Still nothing? Check the {log}.", { log: <a href="#/log">{t("Log")}</a> })}
                </p>
            )}
            <div class="btn-strip">
                <button class="primary" onClick={retry} disabled={pj.open}>{t("Retry")}</button>
                <button onClick={done}>{t("Done")}</button>
            </div>
            <details>
                <summary class="muted">{t("Advanced: permit join for a chosen time")}</summary>
                <PermitJoinAdvanced />
            </details>
        </div>
    );
}

function PermitJoinAdvanced() {
    const [joinSecs, setJoinSecs] = useState(60);
    return (
        <span class="permit-join-wrap">
            <label id="permit-join-label">{t("Permit join:")}</label>
            <input type="number" min="0" max="254" value={joinSecs} aria-labelledby="permit-join-label"
                   style="width:72px" onInput={(e) => setJoinSecs(Number(e.currentTarget.value) || 0)} />
            <button class="primary small" onClick={() => permitJoin(joinSecs)}>{t("Open##join")}</button>
            <button class="small" onClick={() => permitJoin(0)}>{t("Close")}</button>
            <PermitJoinStatus />
        </span>
    );
}

// The chosen sort column + direction is remembered per browser; storage may
// be blocked, then the page just starts unsorted every time.
const SORT_KEY = "zhac_devices_sort";
function loadSort() {
    try { return parseSort(localStorage.getItem(SORT_KEY)); } catch { return null; }
}
function saveSort(s) {
    try { localStorage.setItem(SORT_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

// Table | Tiles, remembered per browser (utils/deviceTiles.js); blocked storage = the table every time.
const viewStorage = () => { try { return localStorage; } catch { return null; } };

// A column header that sorts the table: a button styled as the header text.
function SortTh({ col, sort, onSort, class: cls, translate, children }) {
    const active = sort && sort.col === col;
    return (
        <th class={cls} translate={translate} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
            <button type="button" class="th-sort" onClick={() => onSort(col)}>
                {children}{active && <span class="th-sort-dir" aria-hidden="true">{sort.dir === "asc" ? " ▲" : " ▼"}</span>}
            </button>
        </th>
    );
}

export function DevicesPage() {
    const [adding, setAdding] = useState(false);
    const [codePanel, setCodePanel] = useState(false);
    const [filterText, setFilterText] = useState("");
    const [sort, setSort] = useState(loadSort);   // null = the hub's own order
    const [view, setView] = useState(() => viewPref(viewStorage()));
    const list = devices.value;
    const filterActive = filterText.trim().length > 0;
    const filtered = filterActive ? list.filter((d) => deviceMatchesFilter(d, filterText)) : list;
    const rows = sort ? sortDevices(filtered, sort.col, sort.dir) : filtered;
    function onSort(col) {
        const next = nextSort(sort, col);
        setSort(next);
        saveSort(next);
    }

    function chooseView(v) {
        setView(v);
        setViewPref(viewStorage(), v);
    }
    // The tiles show each device's exposes, which only device.get brings: asked for once the Tiles are first shown (and again
    // when the list grows), never on the table. loadDetails fetches each device once and keeps it.
    // Asked again when the list grows, when a device gets its model (the end of its interview: until then the hub has no exposes to
    // give), and when the socket comes back (every value may have changed meanwhile). A tile still without details once the run for
    // the current state has ended did not get an answer: it stops saying "loading…".
    const identified = list.reduce((n, d) => n + (d.model_id ? 1 : 0), 0);
    const state = `${view}/${list.length}/${identified}/${ui.value.connected}`;
    const [ran, setRan] = useState(null);   // the state a run last ended for
    useEffect(() => {
        if (view !== "tiles" || list.length === 0) return undefined;
        if (!ui.value.connected) {
            setRan(null);   // the state string is the same after the reconnect: without this the stale tiles would not say "loading…"
            return undefined;
        }
        let live = true;
        loadDetails({ values: true }).then(() => { if (live) setRan(state); });
        return () => { live = false; };
    }, [state]);

    // Inlined table so the '#' column can reflect the current order index.
    return (
        <div class="page">
            <div class="toolbar">
                <button onClick={() => bootstrapDevices().catch(e => showToast(e.message, "err"))}>
                    {t("Refresh")}
                </button>
                <button class="primary" onClick={() => setAdding(true)} disabled={adding}>{t("+ Add a device")}</button>
                {!onLinux() && <button onClick={() => setCodePanel(true)} disabled={codePanel}>{t("Install code")}</button>}
                {!adding && <PermitJoinStatus />}
                <input class="field-input" type="text" style="max-width:240px"
                       placeholder={t("Filter by name, IEEE, model, vendor")}
                       aria-label={t("Filter devices")}
                       value={filterText}
                       onInput={(e) => setFilterText(e.currentTarget.value)} />
                <span class="toolbar-spacer" />
                <div class="view-switch" role="radiogroup" aria-label={t("Devices view")}>
                    {["table", "tiles"].map((v) => (
                        <label key={v}>
                            <input type="radio" name="devices-view" value={v} checked={view === v} onChange={() => chooseView(v)} />
                            <span>{v === "table" ? t("Table") : t("Tiles")}</span>
                        </label>
                    ))}
                </div>
                <span class="muted">
                    {filterActive ? t("{shown} of {total} devices", { shown: filtered.length, total: list.length }) : tn(list.length, "{n} device", "{n} devices")}
                </span>
            </div>

            {codePanel && <InstallCodePanel onClose={() => setCodePanel(false)} onOpenJoin={() => setAdding(true)} />}
            {adding && <AddDevicePanel onClose={() => setAdding(false)} />}
            {!adding && <RadioDownBanner />}

            {list.length === 0 ? (
                <div class="card onboarding">
                    <h3>{t("Pair your first device")}</h3>
                    <ol>
                        <li>{tx("Press {add} above. The hub then listens for new devices for two minutes and walks you through it.",
                                { add: <strong>{t("+ Add a device")}</strong> })}</li>
                        <li>{t("Put the device into pairing mode. Usually: hold its button for about five seconds until the light blinks. Bulbs: switch them off and on five or six times.")}</li>
                        <li>{t("Wait on this page. The device shows up within a minute; its values appear on its page once it reports.")}</li>
                    </ol>
                    <p class="muted">
                        {tx("Nothing after two minutes? Check the {log}, then {ask} — include the manufacturer and model it reports.", {
                            log: <a href="#/log">{t("Log")}</a>,
                            ask: <a href={LINKS.deviceRequest} target="_blank" rel="noopener">{t("ask for your device")}</a> })}
                    </p>
                </div>
            ) : filtered.length === 0 ? (
                <p class="empty-text">{t("No devices match \"{filter}\".", { filter: filterText.trim() })}</p>
            ) : view === "tiles" ? (
                <div class="dev-tiles">
                    {rows.map((d) => {
                        const det = deviceDetails.value[d.ieee];   // a stale one (from before a reconnect) waits for this run
                        return <DeviceTile key={d.ieee} device={d} detail={det && !det.stale ? det : ran === state ? det || {} : undefined} />;
                    })}
                </div>
            ) : (
                <table class="data-table devlist">
                    <thead>
                        <tr>
                            <th class="col-n">#</th>
                            <SortTh col="name" sort={sort} onSort={onSort}>{t("Name")}</SortTh>
                            <th translate="no">IEEE</th>
                            <th translate="no">NWK</th>
                            <SortTh col="vendor" sort={sort} onSort={onSort} class="col-manuf">{t("Manufacturer")}</SortTh>
                            <SortTh col="model" sort={sort} onSort={onSort} class="col-model">{t("Model")}</SortTh>
                            <SortTh col="lqi" sort={sort} onSort={onSort} class="col-lqi" translate="no">LQI</SortTh>
                            <SortTh col="last_seen" sort={sort} onSort={onSort} class="col-seen">{t("Last seen")}</SortTh>
                            <th class="col-act"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((d, i) => (
                            <tr key={d.ieee}>
                                <td class="col-n">{i + 1}</td>
                                <td>
                                    <a href={hrefFor("device", { ieee: d.ieee })}
                                       onClick={(e) => {
                                           if (e.defaultPrevented || e.button !== 0 ||
                                               e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                                           e.preventDefault();
                                           navigate("device", { ieee: d.ieee });
                                       }}>
                                        {d.name || d.ieee}
                                    </a>
                                </td>
                                <td><code class="mono">{d.ieee}</code></td>
                                <td>{hex16(d.nwk)}</td>
                                <td class="col-manuf">{d.vendor || "—"}</td>
                                <td class="col-model">{d.model || "—"}</td>
                                <td class="col-lqi">{d.lqi != null ? d.lqi : "—"}{d.weak?.length > 0 && <> <Badge kind="warn" title={flagsText(d.weak)}>{t("weak link")}</Badge></>}</td>
                                <td class="col-seen">{fmtSince(d.last_seen)}{d.offline && <> <span class="badge badge-err" title={t("Not heard from for too long: an hour for a mains device, 48 hours for a battery one")}>{t("Offline")}</span></>}</td>
                                <td class="col-act">
                                    <div class="act-group">
                                        <button class="act-btn edit" title={t("Details")} aria-label={t("Details of {name}", { name: d.name || d.ieee })}
                                                onClick={() => navigate("device", { ieee: d.ieee })}>✎</button>
                                        {!isLocal(d) && <button class="act-btn del" title={t("Remove")} aria-label={t("Remove {name}", { name: d.name || d.ieee })}
                                                onClick={() => confirmRemove(d.ieee)}>🗑</button>}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}

// Shown when the hub says its Zigbee radio is not running — nothing can pair
// until it is, so say so before anyone presses "Permit join" and waits.
function RadioDownBanner() {
    const s = status.value || {};
    if (s.zigbee_ok !== false) return null;
    const crashed = s.radio_error === "radio_crashed", why = stickText(s.radio_error);
    return (
        <div class="card radio-down" role="alert">
            {tx("{radio}, so no device can pair or report.", { radio: <strong>{t("The Zigbee radio is not running")}</strong> })}{" "}
            {crashed ? (
                <>{t("It crashed while starting, so this boot runs without it; reset the hub to try again.")}{" "}
                    {s.target === "esp32p4" && tx("On the ESP32-P4 board this almost always means the ESP32-C6 has no radio firmware yet — {flash}.",
                        { flash: <a href={LINKS.radio} target="_blank" rel="noopener">{t("flash it once")}</a> })}</>
            ) : why ?? (
                <>{tx("Check the {log} for the reason.", { log: <a href="#/log">{t("Log")}</a> })}</>
            )}
        </div>
    );
}

// A hub on Linux: what is wrong with its Zigbee stick, and what to do about it.
function stickText(error) {
    switch (error) {
        case "no_radio":        return t("No Zigbee stick is set: start the hub with ZHAC_RADIO=/dev/serial/by-id/…");
        case "stick_not_found": return t("The Zigbee stick is not plugged in. The hub takes it up as soon as it is.");
        case "stick_no_access": return t("The hub is not allowed to open the Zigbee stick: its user must be in the group of the port, usually dialout.");
        case "stick_busy":      return t("Another program uses the Zigbee stick.");
        case "stick_silent":    return t("The Zigbee stick does not answer. Plug it out and in again. It needs the Z-Stack 3.x.0 coordinator firmware.");
        case "stick_empty":     return t("The hub's network is gone from the Zigbee stick, for example after new firmware. Form a new one in Settings › Zigbee network and pair every device again.");
        case "stick_firmware":  return t("The hub does not know the firmware of the Zigbee stick. It needs the Z-Stack 3.x.0 coordinator firmware.");
        case "stick_other":     return t("This is not the Zigbee stick the hub's network is on. Plug the old one in, or form a new network in Settings › Zigbee network.");
        case "stick_foreign_network": return t("The Zigbee stick holds a network this hub did not make, so the hub left it alone. Plug in an empty stick, or erase that network in Settings › Zigbee network.");
        default:                return null;
    }
}
