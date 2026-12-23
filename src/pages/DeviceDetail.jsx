// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Per-device page, four tabs mirroring the legacy UI: Info · States · Bind · Options.
// TODO: Bind tab currently lists bindings from d.bindings and wires to
// `device.bind` + `device.bind (unbind:true)`. Options tab is a
// placeholder for device-specific UI driven by `exposes`.
import { useEffect, useRef, useState } from "preact/hooks";
import { ui, navigate, showToast, withToast, SUCCESS } from "../stores/ui.js";
import { getDevice, renameDevice, reinterviewDevice, configureDevice,
         deleteDevice, setDeviceAttr, bindDevice,
         deviceGroupsList, deviceGroupsAdd, deviceGroupsRemove, deviceGroupsRefresh } from "../stores/devices.js";
import { devices as devicesStore, sameIeee, reconnects } from "../stores/devices.js";
import { uplinkGet, deviceRainmakerList, deviceRainmakerAdd, deviceRainmakerRemove } from "../stores/rainmaker.js";
import { fmtSince, hex16, attrSetQueued, attrSetToast, attrText } from "../utils.js";
import { Spinner } from "../components/Spinner.jsx";
import { Badge } from "../components/Badge.jsx";
import { copyText } from "../utils/clipboard.js";
import { supportBadge, gapLine, deviceReport } from "../device_support.js";
import { LightCard } from "../components/LightCard.jsx";
import { TimerCard } from "../components/TimerCard.jsx";
import { call, on } from "../ws/client.js";
import { withoutAttr } from "../utils/deviceMerge.js";
import { SCHEDULE_DAYS, WEEKDAYS, PERIODS, TEMP_MIN, TEMP_MAX, TEMP_STEP,
         parseDay, formatDay, validateDay, isSaswell, dayLength, reportedDay, unitOf,
         PROGRAM_GROUPS, PROGRAM_MIN, PROGRAM_MAX, isProgram, programRows, programValue, validateProgram } from "../schedule.js";
import { lightChannels, cardKeys } from "../light.js";
import { timerGangs, isTimerReadKey } from "../timer.js";
import { status } from "../stores/status.js";
import { otaGet, otaCheck, otaStart, otaPolicySet, otaUpload, otaCancel } from "../stores/deviceOta.js";
import { otaStateText, otaPct, otaCheckText, otaAgo, otaHex, otaStartText, otaForm, otaInputTime } from "../device_ota.js";
import { linkRows, flagText } from "../linkFlags.js";

import { isLocal, reportsKey } from "../utils.js";

const TABS = [
    { id: "info",     label: "Info"     },
    { id: "states",   label: "States"   },
    { id: "timers",   label: "Timers"   },
    { id: "commands", label: "Commands" },
    { id: "bind",     label: "Bind"     },
    { id: "groups",   label: "Groups"   },
    { id: "options",  label: "Options"  },
];

// Overlay `live` (from the devices-store row for this IEEE) onto the
// detail snapshot: spread its attrs in, prefer its fresher last_seen/lqi/offline.
// Returns `detail` unchanged when no live row exists.
function mergeLiveAttrs(detail, live) {
    if (!live) return detail;
    return {
        ...detail,
        attrs:     { ...(detail.attrs || {}), ...(live.attrs || {}) },
        last_seen: live.last_seen ?? detail.last_seen,
        lqi:       live.lqi       ?? detail.lqi,
        name:      live.name      ?? detail.name,
        offline:   live.offline   ?? detail.offline,
    };
}

export function DeviceDetailPage() {
    const ieee = ui.value.currentDeviceIeee;
    const [tab, setTab] = useState("info");
    const [detail, setDetail] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy]   = useState(false);
    const [renameVal, setRenameVal] = useState("");

    // Initial + when store updates (attr.changed etc.) refresh in place.
    // We read from devicesStore as a fast-path fallback while the detail
    // request resolves.
    //
    // `cancelled` flag pattern: when the user clicks fast between devices
    // (ieee1 → ieee2) an inflight getDevice(ieee1) can resolve AFTER
    // ieee2's response and stomp the newer data. The cleanup sets
    // cancelled=true so the stale .then never calls setDetail. Also
    // clears `detail` synchronously on change so the old IEEE's UI
    // doesn't flash during the new request. A reconnect asks again for the
    // same device and keeps the page as it is until the answer comes.
    const again = reconnects.value;
    const shownFor = useRef(null);
    useEffect(() => {
        if (!ieee) return;
        let cancelled = false;
        const other = shownFor.current !== ieee;
        shownFor.current = ieee;
        if (other) {
            setDetail(null);
            setError(null);
            setRenameVal("");
        }
        getDevice(ieee)
            .then(d => {
                if (cancelled) return;
                setError(null);
                setDetail(d);
                if (other) setRenameVal(d?.name || "");
            })
            .catch(e => {
                if (cancelled) return;
                // A failed refresh keeps the page and what is being typed on it, unless the hub no longer knows the device.
                if (other || e.message === "device not found") setError(e.message);
                // A second drop is no answer: the next reconnect asks again.
                else if (e.message !== "websocket closed" && e.message !== "not connected") showToast("Could not refresh this device: " + e.message, "err");
            });
        return () => { cancelled = true; };
    }, [ieee, again]);

    // `detail` is this page's own copy: a value the hub drops leaves it too.
    const held = useRef({ attrs: {} });   // the live values seen over this snapshot, see below
    useEffect(() => on("attr.removed", (a) => {
        if (!sameIeee(a?.ieee, ieee)) return;
        delete held.current.attrs?.[a.key];
        setDetail(x => withoutAttr(x, a.key));
    }), [ieee]);

    // Merge live attr updates from the store into the detail view so
    // State tab repaints when attr.changed events arrive.
    const live = devicesStore.value.find(x =>
        x.ieee && ieee && String(x.ieee).toLowerCase() === String(ieee).toLowerCase());
    // A reconnect empties the row's values before the fresh answer is here, and a push meanwhile brings only a few back:
    // keep every value seen over this snapshot until a new one replaces it.
    const snap = detail?.attrs;
    if (held.current.snap !== snap) held.current = { snap, attrs: {} };
    Object.assign(held.current.attrs, live?.attrs);
    const d = detail ? mergeLiveAttrs(detail, live && { ...live, attrs: held.current.attrs }) : null;

    // On a phone the tab strip scrolls: the tab that was opened (or the page's first, once the device has loaded) is brought into view.
    // Keyed on `tab` and `d`, not on `cur`, because the early returns below come first and a hook must not follow them.
    const tabsRef = useRef(null);
    useEffect(() => {
        tabsRef.current?.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [tab, d != null]);

    if (!ieee) return <p class="page">No device selected.</p>;

    async function doRename(override) {
        const name = ((override != null ? override : renameVal) || "").trim();
        if (!name) return;
        setBusy(true);
        try {
            await renameDevice(ieee, name);
            showToast("Renamed", "ok");
            setDetail({ ...detail, name });
            setRenameVal(name);
        }
        catch (e) {
            showToast("Rename failed: " + e.message, "err");
            throw e;
        }
        finally { setBusy(false); }
    }
    async function doReinterview() {
        setBusy(true);
        await withToast(() => reinterviewDevice(ieee), "Re-interview started", "Re-interview failed");
        setBusy(false);
    }
    // "Configure" re-runs only the bindings + reports + config_steps
    // pipeline; skips the full ZNP interview. Use after a firmware
    // update that added new wiring to an existing paired device's def
    // (e.g. ZG-204Z gained read-on-join for sensitivity / keep_time —
    // those values populate after one click, no re-pair needed).
    async function doConfigure() {
        setBusy(true);
        await withToast(() => configureDevice(ieee), "Configure re-fired", "Configure failed");
        setBusy(false);
    }
    const [hardRemove, setHardRemove] = useState(false);
    async function doRemove() {
        const msg = hardRemove
            ? `HARD-remove ${ieee}?\n\nAlso wipes the device's NVS entry, shadow attrs, and adapter cache — on rejoin the coordinator runs a fresh interview against the current definition library.`
            : `Remove ${ieee} from the network?\n\n(Soft — NVS + shadow kept so a rejoin fast-paths back with the last-known state.)`;
        if (!confirm(msg)) return;
        setBusy(true);
        const ok = await withToast(
            () => deleteDevice(ieee, hardRemove),
            hardRemove ? "Device hard-removed" : "Device removed",
            "Remove failed",
        );
        setBusy(false);
        if (ok === SUCCESS) navigate("devices");
    }

    if (error) return (
        <div class="page">
            <button onClick={() => navigate("devices")}>← Back</button>
            <p class="error-text">Failed to load: {error}</p>
        </div>
    );
    if (!d) return <div class="page"><Spinner /></div>;

    const local = isLocal(d);
    // The Timers tab shows only when the hub lists timer gangs for this device.
    const hasTimers = timerGangs(d).length > 0;
    const tabs = TABS.filter(t => !(local && (t.id === "bind" || t.id === "groups")) && !(t.id === "timers" && !hasTimers));
    // A tab this device does not have (e.g. after switching devices) falls back to Info.
    const cur = tabs.some(t => t.id === tab) ? tab : "info";

    return (
        <div class="page">
            <div class="dev-wrapper">
                <div class="dev-tabs" role="tablist" ref={tabsRef}>
                    {tabs.map(t => (
                        <a key={t.id}
                           href="javascript:void(0)"
                           role="tab"
                           aria-selected={cur === t.id}
                           class={"tab " + (cur === t.id ? "active" : "")}
                           onClick={(e) => { e.preventDefault(); setTab(t.id); }}>
                            {t.label}
                        </a>
                    ))}
                </div>
                <div class="dev-card">
                    {cur === "info"     && <InfoTab     d={d} snapshot={detail} renameVal={renameVal} setRenameVal={setRenameVal} doRename={doRename} />}
                    {cur === "states"   && <StatesTab   d={d} ieee={ieee} />}
                    {cur === "timers"   && <TimersTab   d={d} ieee={ieee} />}
                    {cur === "commands" && <CommandsTab d={d} ieee={ieee} />}
                    {cur === "bind"     && <BindTab     d={d} ieee={ieee} />}
                    {cur === "groups"   && <GroupsTab   d={d} ieee={ieee} />}
                    {cur === "options"  && <OptionsTab  d={d} ieee={ieee} />}

                    <div class="dev-bottom-bar">
                        <div class="btn-strip">
                            <button onClick={() => navigate("devices")}>← Back</button>
                            {!local && <button onClick={doReinterview} disabled={busy}>Re-interview</button>}
                            {!local && <button onClick={doConfigure}
                                    disabled={busy}
                                    title="Re-run only bindings + reports + config_steps (skip interview). Use after a firmware update adds new wiring to a paired device.">
                                Configure
                            </button>}
                            {!local && <label class="hard-toggle"
                                   title="Hard remove — also wipe NVS, shadow, and adapter caches so rejoin runs a full interview">
                                <input type="checkbox"
                                       checked={hardRemove}
                                       onChange={(e) => setHardRemove(e.currentTarget.checked)} />
                                <span>hard</span>
                            </label>}
                            {!local && <button class="danger small" onClick={doRemove} disabled={busy}>Remove</button>}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

// `snapshot` is the device.get reply as it came, `d` that with live attributes merged in: the report is built from the
// snapshot, so an attribute that arrives later (a keypad PIN) never reaches it.
function InfoTab({ d, snapshot, renameVal, setRenameVal, doRename }) {
    const eps = d.eps || [];
    const epClusters = d.clusters || [];
    const badge = supportBadge(d.support);
    const gaps = d.support_gaps || [];
    async function copyReport() {
        const ok = await copyText(deviceReport(snapshot, status.value.fw_version || status.value.fw));
        showToast(ok ? "Copied" : "Copy failed", ok ? "ok" : "err");
    }
    return (
        <div class="tab-panel">
            <table class="kv-table">
                <tbody>
                    <tr><th>Friendly Name</th><td>
                        <EditableLabel value={d.name || ""} onSave={(v) => {
                            setRenameVal(v);
                            return doRename(v);
                        }} placeholder="—" />
                    </td></tr>
                    <tr><th>IEEE</th><td><code class="mono">{d.ieee}</code></td></tr>
                    <tr><th>NWK</th><td>{hex16(d.nwk)}</td></tr>
                    <tr><th>Manufacturer</th><td>{d.manufacturer || "—"}</td></tr>
                    <tr><th>Model</th><td>{d.model || "—"}</td></tr>
                    <tr><th>Power Source</th><td>{d.power_source || "—"}</td></tr>
                    <tr><th>LQI</th><td>{d.lqi != null ? d.lqi : "—"}</td></tr>
                    <tr><th>Last seen</th><td>{fmtSince(d.last_seen)}{d.offline && <> <span class="badge badge-err" title="Not heard from for too long: an hour for a mains device, 48 hours for a battery one">Offline</span></>}</td></tr>
                    <tr><th>Converter</th><td>
                        {d.vendor && d.model ? `${d.vendor}/${d.model}` : "none"}
                        {badge && <> <Badge kind={badge.kind}>{badge.text}</Badge></>}
                        {badge && gaps.length > 0 && <ul class="muted">{gaps.map((g, i) => <li key={i}>{gapLine(g)}</li>)}</ul>}
                        {badge && <div><button type="button" class="small" onClick={copyReport}>Copy device report</button></div>}
                    </td></tr>
                    {eps.map((epId, i) => (
                        <tr key={epId}>
                            <th>Endpoint #{epId}</th>
                            <td><code class="mono">{(epClusters[i] || []).map(hex16).join(" ")}</code></td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {d.link && <LinkCard link={d.link} />}
            {status.value.device_ota && !isLocal(d) && <FirmwareCard key={d.ieee} ieee={d.ieee} />}   {/* the hub refuses a device of its own */}
        </div>
    );
}

// How the hub hears this device (device.get `link`, R8): the signal at the hub (a routed device's is its relay's link), the
// last relay (the hub's route record's relay next to the device, when it holds a record), 24 h counters and one badge for
// each weak-link flag the hub raised. The hub decides what is weak; a relay is named from the device list.
function LinkCard({ link }) {
    const nameOfNwk = (nwk) => devicesStore.value.find((x) => x.nwk === nwk)?.name || null;
    return (
        <div class="link-card" style="margin-top:18px">
            <h4 style="margin:0 0 4px">Link</h4>
            <table class="kv-table">
                <tbody>
                    {linkRows(link, nameOfNwk).map((r) => <tr key={r.key}><th>{r.label}</th><td>{r.value}</td></tr>)}
                </tbody>
            </table>
            {link.weak?.length > 0 && <p class="link-flags"><span class="muted">Flagged for: </span>{link.weak.map((w) => <Badge key={w} kind="warn">{flagText(w)}</Badge>)}</p>}
        </div>
    );
}

// Zigbee device firmware update, on hubs that report device_ota (research 2026-11-18 C2, R10). The hub runs one update at a
// time and decides everything: what the device runs and what its maker's list offers (device.ota.get), "Check for updates",
// "Update to", the update policy, and the file upload. Words for its codes and states: device_ota.js.
const TIME_INPUT = "padding:3px 6px;border:1px solid var(--border);border-radius:var(--radius-control);";
const POLL_MS = 2000;
const QUEUED_POLL_MAX_MS = 3 * 60 * 1000;   // a start the hub still holds is looked at this long, no longer

function FirmwareCard({ ieee }) {
    const [o, setO] = useState(null);   // device.ota.get
    const [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState(null);   // the policy form once edited and not yet saved; null: as the hub holds it
    const fileRef = useRef(null);
    const [err, setErr] = useState("");   // why the hub's answer could not be read; the last good answer stays shown
    const refresh = () => otaGet(ieee).then((j) => { setErr(""); setO(j); }, (e) => setErr(e.message));
    const s = o && o.session;
    const running = !!s && (s.state === "fetching" || s.state === "waiting" || s.state === "sending");
    const mine = !!s && normIeee(s.ieee) === normIeee(ieee);
    const other = running && !mine;
    const checking = !!o && o.check.state === "checking";
    // "Update to" is answered ok once the hub has queued it; the update worker may still refuse it (update_start.reason), so
    // the card looks until the hub no longer holds it, for at most QUEUED_POLL_MAX_MS.
    const queued = !!o && !!o.update_start && o.update_start.queued;
    useEffect(() => { refresh(); }, [ieee]);
    useEffect(() => {
        if (!running && !checking && !queued) return undefined;
        const t0 = Date.now();
        const t = setInterval(() => { if (running || checking || Date.now() - t0 < QUEUED_POLL_MAX_MS) refresh(); }, POLL_MS);
        return () => clearInterval(t);
    }, [running, checking, queued, ieee]);

    // Runs one call; its refusal is shown in words, and the card is read again either way. True when the hub took it.
    async function act(fn, failed, ok) {
        setBusy(true);
        let done = false;
        try { await fn(); done = true; if (ok) showToast(ok, "ok"); }
        catch (err) { showToast(`${failed}: ${err.message}`, "err"); }
        finally { setBusy(false); await refresh(); }
        return done;
    }
    const check = () => act(() => otaCheck(ieee), "Check failed");
    const update = () => {
        if (!confirm(`Update this device to ${otaHex(o.available.file_version)}?\n\nThe hub downloads the file from ${o.available.source}, ` +
                     "then sends it. It takes 10 to 60 minutes. Keep the device powered and near the hub until it ends. " +
                     "A device that sleeps starts when it next wakes.")) return;
        act(() => otaStart(ieee), "Update failed");
    };
    const savePolicy = async () => {
        if (await act(() => otaPolicySet(ieee, form.policy, form.start, form.end), "Policy not saved", "Saved")) setDraft(null);
    };
    async function pick(e) {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file || !confirm(`Update this device with ${file.name}?\n\nIt takes 10 to 60 minutes. Keep the device ` +
                              "powered and near the hub until it ends. A device that sleeps starts when it next wakes.")) return;
        setBusy(true);
        try { await otaUpload(ieee, file); }
        catch (err) { showToast("Firmware update: " + err.message, "err"); }
        finally { setBusy(false); refresh(); }
    }
    async function cancel() {
        if (!confirm("Stop the update? The device keeps its firmware.")) return;
        setBusy(true);
        try { await otaCancel(); }
        catch (err) { showToast("Cancel failed: " + err.message, "err"); }
        finally { setBusy(false); refresh(); }
    }

    if (!o) {
        return (
            <div style="margin-top:18px">
                <h4 style="margin:0 0 4px">Firmware update</h4>
                {err ? <p class="error-text">Could not read the firmware status: {err}</p> : <Spinner />}
            </div>
        );
    }
    const form = draft || otaForm(o);
    const minutes = running && s.elapsed_s >= 60 ? ` (${Math.floor(s.elapsed_s / 60)} min)` : "";
    const checkText = otaCheckText(o.check);
    // Why the last "Update to" did not begin, unless the session shown says it already.
    const startText = otaStartText(o.update_start);
    const startShown = startText && !(mine && s.reason && s.reason === o.update_start.reason);
    return (
        <div style="margin-top:18px">
            <h4 style="margin:0 0 4px">Firmware update</h4>
            {err && <p class="error-text">Could not refresh the firmware status: {err}</p>}
            {mine && <p class="tab-hint">{otaStateText(s)}{minutes}</p>}
            {startShown && !(mine && running) && <p class="tab-hint">{startText}</p>}
            {mine && s.state === "sending" && (
                <div class="ota-progress" role="progressbar" aria-label="Firmware update progress"
                     aria-valuemin="0" aria-valuemax="100" aria-valuenow={otaPct(s)}>
                    <div class="ota-progress-bar" style={{ width: otaPct(s) + "%" }} />
                    <div class="ota-progress-label">{otaPct(s)} %</div>
                </div>
            )}
            {other && (
                <p class="tab-hint">
                    Another device is updating (<a href="#" onClick={(e) => { e.preventDefault(); navigate("device", { ieee: s.ieee }); }}>
                    {s.ieee}</a>). The hub runs one update at a time.
                </p>
            )}
            <table class="kv-table">
                <tbody>
                    <tr><th>Running</th><td>
                        {o.current
                            ? <><code class="mono">{otaHex(o.current.file_version)}</code> <span class="muted">(asked {otaAgo(o.current.seen_s)})</span></>
                            : <span class="muted">Not known yet</span>}
                    </td></tr>
                    <tr><th>Available</th><td>
                        {o.available
                            ? <><code class="mono">{otaHex(o.available.file_version)}</code> <span class="muted">from {o.available.source}{o.available.size ? `, ${Math.round(o.available.size / 1024)} KB` : ""}</span></>
                            : <span class="muted">{o.check.state === "ok" ? "No newer version found" : "—"}</span>}
                    </td></tr>
                    {checkText && <tr><th>Last check</th><td>{checkText}</td></tr>}
                </tbody>
            </table>
            <div class="btn-strip" style="margin-top:8px">
                <button class="small" disabled={busy || checking} onClick={check}>Check for updates</button>
                {o.available && !running && <button class="small primary" disabled={busy} onClick={update}>Update to {otaHex(o.available.file_version)}</button>}
                {mine && running
                    ? <button class="small" disabled={busy} onClick={cancel}>Cancel update</button>
                    : <button class="small" disabled={busy || other} onClick={() => fileRef.current && fileRef.current.click()}>Update from a file…</button>}
                <input ref={fileRef} type="file" hidden onChange={pick} />
            </div>
            <div style="margin-top:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <label>Policy <select value={form.policy} onChange={(e) => setDraft({ ...form, policy: e.currentTarget.value })}>
                    <option value="manual">Manual</option>
                    <option value="auto">Automatic</option>
                </select></label>
                {form.policy === "auto" && (
                    <>
                        <label>from <input type="time" style={TIME_INPUT} value={otaInputTime(form.start)} onInput={(e) => setDraft({ ...form, start: e.currentTarget.value })} /></label>
                        <label>to <input type="time" style={TIME_INPUT} value={otaInputTime(form.end)} onInput={(e) => setDraft({ ...form, end: e.currentTarget.value })} /></label>
                    </>
                )}
                <button class="small" disabled={busy} onClick={savePolicy}>Save</button>
            </div>
            {form.policy === "auto" && (
                <p class="field-hint">
                    Starts only inside this window, when the device is online and no other update runs. The window uses the hub's time zone.
                </p>
            )}
        </div>
    );
}

// Label-by-default, click the ✏ to switch to an input with ✓ / ✗.
// Escape cancels, Enter commits. `onSave` returns a Promise — UI
// stays in edit mode until it resolves so the user sees failures
// from the server before the label locks back.
function EditableLabel({ value, onSave, placeholder = "—" }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft]     = useState(value || "");
    const [busy, setBusy]       = useState(false);
    useEffect(() => { if (!editing) setDraft(value || ""); }, [value]);
    const opened = useRef("");   // the name the field was opened with: unchanged means nothing to save

    async function commit() {
        const v = (draft || "").trim();
        if (!v || v === opened.current || v === value) { setDraft(value || ""); setEditing(false); return; }
        setBusy(true);
        try { await onSave(v); setEditing(false); }
        catch (_) { /* toast shown by caller — stay in edit mode */ }
        finally { setBusy(false); }
    }
    function cancel() { setDraft(value || ""); setEditing(false); }

    if (!editing) {
        return (
            <span class="editable-label">
                <span class="editable-label-text">{value || placeholder}</span>
                <button class="icon-btn" title="Edit" aria-label="Edit"
                        onClick={() => { opened.current = value || ""; setDraft(value || ""); setEditing(true); }}>✏</button>
            </span>
        );
    }
    return (
        <span class="editable-label">
            <input autoFocus value={draft}
                   onInput={(e) => setDraft(e.currentTarget.value)}
                   onKeyDown={(e) => {
                       if (e.key === "Enter")  commit();
                       if (e.key === "Escape") cancel();
                   }}
                   style="padding:4px 8px;border:1px solid var(--border);border-radius:var(--radius-control)" />
            <button class="icon-btn ok" title="Save" disabled={busy} onClick={commit}>✓</button>
            <button class="icon-btn" title="Cancel" disabled={busy} onClick={cancel}>✗</button>
        </span>
    );
}

// One Timer card per gang the hub lists in `device.get` `timers`.
function TimersTab({ d, ieee }) {
    const attrs = d.attrs || {};
    return (
        <div class="tab-panel">
            <p class="muted">Turn the device on or off after a delay, in minutes. Timers keep running when this page is closed.</p>
            {timerGangs(d).map(g => <TimerCard key={g} ieee={ieee} gang={g} attrs={attrs} />)}
        </div>
    );
}

function StatesTab({ d, ieee }) {
    const attrs = d.attrs || {};
    // Index exposes by attribute name so each row can look up its
    // type / access bits / enum values. Server-provided, canonical.
    const exposeMap = {};
    for (const e of (d.exposes || [])) {
        if (e && e.name) exposeMap[e.name] = e;
    }
    // Writable per-day schedule strings get the schedule editor instead of
    // seven raw text rows -- shown even before the thermostat has reported
    // them, so a schedule can be set on a valve that has not been queried yet.
    const scheduleDays = SCHEDULE_DAYS.map(s => s.key).filter(k => isWritable(exposeMap[k]));
    const program = isProgram(exposeMap.program, d.model);
    // Lights get the light card; its keys (and the raw colour channels) leave the table.
    const channels = lightChannels(d.exposes);
    const lightKeys = cardKeys(channels);
    // Timers live on their own tab; their on_at / off_at keys leave this table.
    const timerRead = k => timerGangs(d).length > 0 && isTimerReadKey(k);
    // Settings the device has not reported yet (a Tuya MCU often sends them
    // only at power-up) still get a row, so they can be set: writable
    // state+set exposes. Write-only ones live on the Commands tab.
    const unreported = Object.values(exposeMap)
        .filter(e => (e.access & ACCESS_SET) && (e.access & ACCESS_STATE) && !(e.name in attrs))
        .map(e => e.name)
        .filter(k => !lightKeys.has(k));
    const keys = [...Object.keys(attrs), ...unreported].filter(k => !scheduleDays.includes(k) && !(program && k === "program") && !lightKeys.has(k) && !timerRead(k)).sort();
    if (!keys.length && !scheduleDays.length && !program && !channels.length) {
        return <div class="tab-panel"><p class="empty-text">No attributes reported yet.</p></div>;
    }
    return (
        <div class="tab-panel">
            {channels.map(c => <LightCard key={c.suffix || "base"} ieee={ieee} channel={c} attrs={attrs} />)}
            {scheduleDays.length > 0 && <ScheduleCard ieee={ieee} attrs={attrs} days={scheduleDays} exposeMap={exposeMap} saswell={isSaswell(d.model)} />}
            {program && <ProgramCard ieee={ieee} attrs={attrs} />}
            {keys.length > 0 && (
                <table class="data-table dev-states">
                    <thead><tr><th>Attribute</th><th>Value</th><th></th></tr></thead>
                    <tbody>
                        {keys.map(k => (
                            <AttrRow key={k} ieee={ieee} k={k} v={attrs[k]}
                                     expose={exposeMap[k]} />
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}

const dayLabel = k => SCHEDULE_DAYS.find(s => s.key === k)?.label ?? k;
const SCHED_INPUT = "padding:3px 6px;border:1px solid var(--border);border-radius:var(--radius-control);";

const editRow = (draft, k, i, field, v) => ({ ...draft, [k]: draft[k].map((r, j) => (j === i ? { ...r, [field]: v } : r)) });

// One period of a schedule: its start time and temperature. onEdit(field, value): "" or a number for `temp`.
function PeriodCell({ row, label, unit, min, max, step, disabled, onEdit }) {
    return (
        <td style="white-space:nowrap">
            <input type="time" value={row.time} disabled={disabled} aria-label={`${label} start`}
                   onInput={e => onEdit("time", e.currentTarget.value)} style={SCHED_INPUT} />
            {" "}
            <input type="number" value={row.temp} disabled={disabled} min={min} max={max} step={step}
                   aria-label={`${label} temperature`}
                   onInput={e => onEdit("temp", e.currentTarget.value === "" ? "" : Number(e.currentTarget.value))}
                   style={SCHED_INPUT + "width:62px"} />
            <span class="ro-unit"> {unit}</span>
        </td>
    );
}

// Weekly program editor for thermostats that expose writable `schedule_<day>`
// strings. Saswell SEA801/SEA802: up to four periods, blanks left out. Every
// other model (Zigbee2MQTT-style): exactly as many periods as the device
// reported (4, 6 or 8, padded repeats kept, °C or °F), and a day that does not
// parse becomes a plain text field with the expose description as help.
// Edits stay local until Save, and only the changed days are sent, one
// device.attr.set each: a battery valve takes each write on its next wake-up,
// so fewer writes land sooner. The firmware checks every write again;
// validateDay() only spares a pointless round trip.
function ScheduleCard({ ieee, attrs, days, exposeMap, saswell }) {
    const n = saswell ? PERIODS : dayLength(days.map(k => attrs[k]), days.map(k => exposeMap[k]?.description).find(Boolean));
    const unit = saswell ? "°C" : unitOf(attrs);
    const reported = k => saswell ? (parseDay(attrs[k]) ?? parseDay("")) : reportedDay(attrs[k], n);
    const asText = v => (typeof v === "string" ? v : formatDay(v));
    const copyOf = v => (typeof v === "string" ? v : v.map(r => ({ ...r })));
    const grid = days.some(k => typeof reported(k) !== "string");
    const [draft, setDraft] = useState(() => Object.fromEntries(days.map(k => [k, reported(k)])));
    const [dirty, setDirty] = useState(() => new Set());
    const [busy, setBusy] = useState(false);

    // A fresh report from the thermostat replaces the days nobody is editing.
    const reportKey = days.map(k => attrs[k] ?? "").join("|");
    useEffect(() => {
        setDraft(prev => {
            const next = { ...prev };
            for (const k of days) if (!dirty.has(k)) next[k] = reported(k);
            return next;
        });
    }, [reportKey]);

    function markDirty(ks) {
        setDirty(prev => { const s = new Set(prev); for (const k of ks) s.add(k); return s; });
    }
    function edit(k, i, field, v) {
        setDraft(prev => editRow(prev, k, i, field, v));
        markDirty([k]);
    }
    function editText(k, value) {
        setDraft(prev => ({ ...prev, [k]: value }));
        markDirty([k]);
    }
    function copyMondayToWeekdays() {
        const targets = WEEKDAYS.slice(1).filter(k => days.includes(k));
        const src = draft[WEEKDAYS[0]] || reported(WEEKDAYS[0]);
        setDraft(prev => {
            const next = { ...prev };
            for (const k of targets) next[k] = copyOf(src);
            return next;
        });
        markDirty(targets);
    }
    function undo() {
        setDraft(Object.fromEntries(days.map(k => [k, reported(k)])));
        setDirty(new Set());
    }
    async function save() {
        const todo = days.filter(k => dirty.has(k));
        for (const k of todo) {
            const err = typeof draft[k] === "string" ? null : validateDay(draft[k], saswell);
            if (err) { showToast(`${dayLabel(k)}: ${err}`, "err"); return; }
        }
        setBusy(true);
        const done = [];
        try {
            for (const k of todo) {
                await setDeviceAttr(ieee, k, asText(draft[k]));
                done.push(k);
            }
            showToast(`Sent ${todo.map(dayLabel).join(", ")}. The thermostat applies it when it next wakes.`, "ok");
        } catch (e) {
            showToast(`${dayLabel(todo[done.length])} not sent: ${e.message}`, "err");
        } finally {
            setDirty(prev => { const s = new Set(prev); for (const k of done) s.delete(k); return s; });
            setBusy(false);
        }
    }
    // Per-day state: edited here, or sent and not yet reported back.
    function status(k) {
        if (dirty.has(k)) return <span class="ro-tag">changed</span>;
        if (asText(draft[k]) !== asText(reported(k))) return <span class="ro-tag">waiting for device</span>;
        return null;
    }

    return (
        <div style="margin-bottom:18px">
            <h4 style="margin:0 0 4px">Weekly schedule</h4>
            <p class="tab-hint">
                From each start time the thermostat holds that temperature until the next one.
                It runs this program while the schedule is on (system mode auto), on the hub's
                clock &mdash; set the hub's timezone in Settings.
            </p>
            <div style="overflow-x:auto">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Day</th>
                            {grid ? Array.from({ length: n }, (_, i) => <th key={i}>Period {i + 1}</th>) : <th colSpan={n}>Schedule</th>}
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>
                        {days.map(k => (
                            <tr key={k}>
                                <td>{dayLabel(k)}</td>
                                {typeof draft[k] === "string" ? (
                                    <td colSpan={n}>
                                        <input type="text" value={draft[k]} disabled={busy}
                                               aria-label={`${dayLabel(k)} schedule`}
                                               onInput={e => editText(k, e.currentTarget.value)}
                                               style={SCHED_INPUT + "width:100%;min-width:260px"} />
                                        {exposeMap[k]?.description &&
                                            <div class="tab-hint" style="white-space:pre-wrap;margin:2px 0 0">{exposeMap[k].description}</div>}
                                    </td>
                                ) : draft[k].map((r, i) => (
                                    <PeriodCell key={i} row={r} label={`${dayLabel(k)} period ${i + 1}`} unit={unit} disabled={busy}
                                                min={saswell ? TEMP_MIN : undefined} max={saswell ? TEMP_MAX : undefined}
                                                step={saswell ? TEMP_STEP : "any"} onEdit={(field, v) => edit(k, i, field, v)} />
                                ))}
                                <td>{status(k)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div class="btn-strip" style="margin-top:8px">
                <button class="small" onClick={copyMondayToWeekdays} disabled={busy}>Copy Monday to Tue–Fri</button>
                <button class="small" onClick={undo} disabled={busy || !dirty.size}>Undo changes</button>
                <button class="primary small" onClick={save} disabled={busy || !dirty.size}>
                    {busy ? "Saving…" : dirty.size ? `Save ${dirty.size} day${dirty.size === 1 ? "" : "s"}` : "Save"}
                </button>
            </div>
        </div>
    );
}

// The week of a Moes BHT-002, whose schedule is one object (`program`) for Mon–Fri, Saturday and Sunday. Edits stay
// local until Save, which sends the whole week in one write; a thermostat that has not reported its program since the
// hub started shows blanks, and all of them have to be filled in.
function ProgramCard({ ieee, attrs }) {
    const reported = attrText(attrs.program);
    const [draft, setDraft] = useState(() => programRows(reported));
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => { if (!dirty) setDraft(programRows(reported)); }, [reported]);   // a report never replaces an edit

    function edit(k, i, field, v) {
        setDraft(prev => editRow(prev, k, i, field, v));
        setDirty(true);
    }
    function copyWeekdays() {
        setDraft(prev => Object.fromEntries(PROGRAM_GROUPS.map(g => [g.key, prev.weekdays.map(r => ({ ...r }))])));
        setDirty(true);
    }
    function undo() {
        setDraft(programRows(reported));
        setDirty(false);
    }
    async function save() {
        const err = validateProgram(draft);
        if (err) { showToast(err, "err"); return; }
        setBusy(true);
        try {
            showToast(...attrSetToast("program", undefined, await setDeviceAttr(ieee, "program", programValue(draft))));
            setDirty(false);
        } catch (e) {
            showToast("Schedule not sent: " + e.message, "err");
        } finally { setBusy(false); }
    }
    return (
        <div style="margin-bottom:18px">
            <h4 style="margin:0 0 4px">Weekly schedule</h4>
            <p class="tab-hint">
                From each start time the thermostat holds that temperature until the next one. It follows the schedule
                while <code>system_mode</code> is heat and <code>preset</code> is program
                {attrs.preset !== "program" && <b>{attrs.preset ? ` (now it is ${attrs.preset})` : " (not reported yet)"}</b>}.
                {!reported && " The thermostat has not reported its schedule yet: fill in all the periods to set one."}
            </p>
            <div style="overflow-x:auto">
                <table class="data-table">
                    <thead>
                        <tr><th>Day</th>{Array.from({ length: PERIODS }, (_, i) => <th key={i}>Period {i + 1}</th>)}</tr>
                    </thead>
                    <tbody>
                        {PROGRAM_GROUPS.map(({ key, label }) => (
                            <tr key={key}>
                                <td style="white-space:nowrap">{label}</td>
                                {draft[key].map((r, i) => (
                                    <PeriodCell key={i} row={r} label={`${label} period ${i + 1}`} unit="°C" disabled={busy}
                                                min={PROGRAM_MIN} max={PROGRAM_MAX} step={TEMP_STEP}
                                                onEdit={(field, v) => edit(key, i, field, v)} />
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div class="btn-strip" style="margin-top:8px">
                <button class="small" onClick={copyWeekdays} disabled={busy}>Copy Mon–Fri to Sat and Sun</button>
                <button class="small" onClick={undo} disabled={busy || !dirty}>Undo changes</button>
                <button class="primary small" onClick={save} disabled={busy || !dirty}>{busy ? "Saving…" : "Save"}</button>
            </div>
        </div>
    );
}

// Number("") is 0, so an empty box must never reach a device as a number. A number input also reads "" for text it cannot read.
const typedNumber = v => (String(v).trim() === "" ? NaN : Number(v));
const endpoint = v => { const n = typedNumber(v); return Number.isInteger(n) && n >= 1 && n <= 240 ? n : null; };
const BAD_ENDPOINT = "Enter an endpoint 1–240";

// Access bitmask from `exposes[n].access` — z2m convention.
// Server emits these in `hap_json_encode_device_info` via
// `zhac_adapter_build_exposes_json` (see components/zhc_adapter).
const ACCESS_STATE = 0x01;   // publishes / is observable
const ACCESS_SET   = 0x02;   // writable
// ACCESS_GET = 0x04 — not consumed in the UI right now.

function isWritable(expose) {
    // Unknown expose → read-only. Many attrs are published-only by the
    // converter (e.g. Xiaomi cube's angle / action_angle) and aren't in
    // the device's exposes list at all; defaulting to editable shows a
    // meaningless "Set" button that would no-op. Only attrs the server
    // explicitly marks with the SET bit should show the write control.
    if (!expose) return false;
    return (expose.access & ACCESS_SET) !== 0;
}

function AttrRow({ ieee, k, v, expose }) {
    const writable = isWritable(expose);
    const type     = expose?.type || inferType(v);
    if (!writable) {
        return (
            <tr>
                <td><code class="mono">{k}</code></td>
                <td>
                    <span class="ro-val">{formatReadonly(v)}</span>
                    {expose?.unit && <span class="ro-unit"> {expose.unit}</span>}
                </td>
                <td><span class="ro-tag">read-only</span></td>
            </tr>
        );
    }
    // Writable: dispatch by type.
    if (type === "binary") {
        return <AttrBoolRow ieee={ieee} k={k} v={!!v} />;
    }
    if (type === "enum" && expose?.values?.length) {
        return <AttrEnumRow ieee={ieee} k={k} v={v} values={expose.values} />;
    }
    return <AttrTextRow ieee={ieee} k={k} v={v}
                         isNumeric={type === "numeric"} unit={expose?.unit} help={expose?.description} />;
}

function inferType(v) {
    if (typeof v === "boolean") return "binary";
    if (typeof v === "number")  return "numeric";
    return "text";
}

const formatReadonly = v => (v == null ? "—" : attrText(v));

function AttrBoolRow({ ieee, k, v }) {
    const [busy, setBusy] = useState(false);
    // Optimistic local override. null = follow parent (shadow) value;
    // non-null = we just toggled and are waiting for the server's
    // attr.bulk broadcast to confirm. When parent v actually changes
    // we clear the override so reality wins.
    const [localV, setLocalV] = useState(null);
    useEffect(() => { setLocalV(null); }, [v]);
    const shown = localV !== null ? localV : !!v;
    async function toggle(e) {
        const next = e.currentTarget.checked;
        setLocalV(next);            // flip UI immediately
        setBusy(true);
        try {
            const r = await setDeviceAttr(ieee, k, next);
            if (attrSetQueued(r)) setLocalV(null);   // queued: the confirmed value until the device confirms
            showToast(...attrSetToast(k, next, r));
        }
        catch (err) {
            setLocalV(null);         // revert on failure
            showToast("Set failed: " + err.message, "err");
        }
        finally { setBusy(false); }
    }
    return (
        <tr>
            <td><code class="mono">{k}</code></td>
            <td>
                <label class="toggle">
                    <input type="checkbox" aria-label={k} checked={shown} onChange={toggle} disabled={busy} />
                    <span class="toggle-slider"></span>
                </label>
            </td>
            <td><span class="ro-tag">{shown ? "on" : "off"}</span></td>
        </tr>
    );
}

function AttrTextRow({ ieee, k, v, isNumeric, unit, help }) {
    const shown = attrText(v);
    const [val, setVal] = useState(shown);
    const [busy, setBusy] = useState(false);
    useEffect(() => setVal(shown), [shown]);
    async function save() {
        const parsed = isNumeric ? typedNumber(val) : val;
        if (isNumeric && !Number.isFinite(parsed)) { showToast(`Enter a number for ${k}`, "err"); return; }
        setBusy(true);
        try {
            const r = await setDeviceAttr(ieee, k, parsed);
            if (attrSetQueued(r)) setVal(shown);   // queued: the confirmed value until the device confirms
            showToast(...attrSetToast(k, undefined, r));
        }
        catch (e) { showToast("Set failed: " + e.message, "err"); }
        finally { setBusy(false); }
    }
    return (
        <tr>
            <td><code class="mono">{k}</code></td>
            <td>
                <input type={isNumeric ? "number" : "text"}
                       value={val}
                       onInput={(e) => setVal(e.currentTarget.value)}
                       onKeyDown={(e) => { if (e.key === "Enter") save(); }}
                       class="attr-input" />
                {unit && <span class="ro-unit"> {unit}</span>}
                {help && <div class="tab-hint" style="white-space:pre-wrap;margin:2px 0 0">{help}</div>}
            </td>
            <td><button class="small" onClick={save} disabled={busy}>Set</button></td>
        </tr>
    );
}

function AttrEnumRow({ ieee, k, v, values }) {
    const [busy, setBusy] = useState(false);
    const [localV, setLocalV] = useState(null);
    useEffect(() => { setLocalV(null); }, [v]);
    const shown = localV !== null ? localV : (v == null ? "" : String(v));
    async function pick(e) {
        const next = e.currentTarget.value;
        if (next === shown) return;
        setLocalV(next);
        setBusy(true);
        try {
            const r = await setDeviceAttr(ieee, k, next);
            if (attrSetQueued(r)) setLocalV(null);   // queued: the confirmed value until the device confirms
            showToast(...attrSetToast(k, next, r));
        }
        catch (err) {
            setLocalV(null);
            showToast("Set failed: " + err.message, "err");
        }
        finally { setBusy(false); }
    }
    return (
        <tr>
            <td><code class="mono">{k}</code></td>
            <td>
                <select value={shown} onChange={pick} disabled={busy}
                        style="padding:4px 8px;border:1px solid var(--border);border-radius:var(--radius-control)">
                    {(shown !== "" && !values.includes(shown)) && (
                        <option value={shown}>{String(shown)}</option>
                    )}
                    {values.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
            </td>
            <td><span class="ro-tag">enum</span></td>
        </tr>
    );
}

// Commands tab — write-only ("fire-and-forget") exposes that the
// device accepts as Set but never publishes back as State. Typical
// examples: Tuya IR remotes' `learn_ir_code` / `ir_code_to_send`,
// scene-controller "press button N" triggers, identify cluster
// effects. State-bearing writables (state, brightness, …) live on
// the States tab.
function CommandsTab({ d, ieee }) {
    const cmds = (d.exposes || []).filter(e =>
        e && (e.access & ACCESS_SET) && !(e.access & ACCESS_STATE));
    if (!cmds.length) {
        return (
            <div class="tab-panel">
                <p class="tab-hint">Write-only commands the device accepts. Sent via <code>device.attr.set</code>.</p>
                <p class="empty-text">This device exposes no write-only commands.</p>
            </div>
        );
    }
    return (
        <div class="tab-panel">
            <p class="tab-hint">Write-only commands the device accepts. Sent via <code>device.attr.set</code>.</p>
            <table class="data-table dev-states">
                <thead><tr><th>Command</th><th>Value</th><th></th></tr></thead>
                <tbody>
                    {cmds.map(e => (
                        <CommandRow key={e.name} ieee={ieee} expose={e} />
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function CommandRow({ ieee, expose }) {
    const { name, type, unit, values } = expose;
    const [busy, setBusy] = useState(false);
    const [val, setVal]   = useState(
        type === "binary" ? true :
        type === "enum" && values?.length ? values[0] :
        type === "numeric" ? 0 : "");
    async function send(override) {
        const raw = override !== undefined ? override : val;
        const parsed = type === "numeric" ? typedNumber(raw)
                     : type === "binary"  ? !!raw
                     : raw;
        if (type === "numeric" && !Number.isFinite(parsed)) { showToast(`Enter a number for ${name}`, "err"); return; }
        setBusy(true);
        try { await setDeviceAttr(ieee, name, parsed); showToast("Sent " + name, "ok"); }
        catch (e) { showToast("Send failed: " + e.message, "err"); }
        finally { setBusy(false); }
    }
    if (type === "binary") {
        return (
            <tr>
                <td><code class="mono">{name}</code></td>
                <td><span class="ro-tag">trigger</span></td>
                <td>
                    <button class="small" disabled={busy}
                            onClick={() => send(true)}>Trigger</button>
                </td>
            </tr>
        );
    }
    if (type === "enum" && values?.length) {
        return (
            <tr>
                <td><code class="mono">{name}</code></td>
                <td>
                    <select value={val} aria-label={name} onChange={(e) => setVal(e.currentTarget.value)} disabled={busy}
                            style="padding:4px 8px;border:1px solid var(--border);border-radius:var(--radius-control)">
                        {values.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                </td>
                <td><button class="small" onClick={() => send()} disabled={busy}>Send</button></td>
            </tr>
        );
    }
    const isNumeric = type === "numeric";
    return (
        <tr>
            <td><code class="mono">{name}</code></td>
            <td>
                {isNumeric ? (
                    <input type="number" value={val} step="any" aria-label={name}
                           onInput={(e) => setVal(e.currentTarget.value)}
                           onKeyDown={(e) => { if (e.key === "Enter") send(); }}
                           style="padding:4px 8px;border:1px solid var(--border);border-radius:var(--radius-control);width:160px" />
                ) : (
                    <textarea value={val}
                              rows={2}
                              onInput={(e) => setVal(e.currentTarget.value)}
                              style="padding:4px 8px;border:1px solid var(--border);border-radius:var(--radius-control);width:320px;font-family:inherit;font-size:var(--text-xs)" />
                )}
                {unit && <span class="ro-unit"> {unit}</span>}
            </td>
            <td><button class="small" onClick={() => send()} disabled={busy}>Send</button></td>
        </tr>
    );
}

function BindTab({ d, ieee }) {
    const bindings = d.bindings || [];
    async function unbind(b) {
        try { await bindDevice({ ieee, unbind: true, src_ep: b.ep, cluster: b.cluster }); showToast("Unbind requested", "ok"); }
        catch (e) { showToast("Unbind failed: " + e.message, "err"); }
    }
    return (
        <div class="tab-panel">
            {bindings.length === 0 ? (
                <p class="empty-text">No bindings installed.</p>
            ) : (
                <table class="data-table">
                    <thead><tr><th>Cluster</th><th>EP</th><th>Dst</th><th></th></tr></thead>
                    <tbody>
                        {bindings.map((b, i) => (
                            <tr key={i}>
                                <td>{hex16(b.cluster)}</td>
                                <td>{b.ep}</td>
                                <td><code class="mono">{b.dst || "—"}</code></td>
                                <td><button class="danger small" onClick={() => unbind(b)}>Unbind</button></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <BindForm ieee={ieee} />
        </div>
    );
}

// Device Groups tab — native ZCL Groups membership. Add/remove this device to a
// Zigbee group id so it obeys commands sent to that group, including a hardware
// zone-remote's groupcasts (MiBoxer FUT089Z: zones 1-8 = groups 101-108). This
// is device-side ZCL membership, DISTINCT from the synthetic Groups page (which
// is gateway fan-out). Fire-and-forget with ACK; the tracked membership list +
// "refresh from device" is a later increment.
function GroupsTab({ ieee }) {
    const [ep, setEp] = useState(1);
    const [gid, setGid] = useState("");
    const [groups, setGroups] = useState(null);   // null = loading, [] = none
    const [busy, setBusy] = useState(false);

    async function load() {
        try { const r = await deviceGroupsList(ieee); setGroups(r?.groups || []); }
        catch (e) { setGroups([]); showToast("Load groups failed: " + e.message, "err"); }
    }
    useEffect(() => { setGroups(null); load(); }, [ieee]);

    async function add() {
        const g = typedNumber(gid), e1 = endpoint(ep);
        if (!Number.isInteger(g) || g < 1 || g > 65535) { showToast("Enter a group id 1–65535", "err"); return; }
        if (e1 === null) { showToast(BAD_ENDPOINT, "err"); return; }
        setBusy(true);
        try { const r = await deviceGroupsAdd(ieee, e1, g); setGroups(r?.groups || []); setGid(""); showToast(`Added to group ${g}`, "ok"); }
        catch (e) { showToast("Add failed: " + e.message, "err"); }
        finally { setBusy(false); }
    }
    async function remove(g) {
        const e1 = endpoint(ep);
        if (e1 === null) { showToast(BAD_ENDPOINT, "err"); return; }
        setBusy(true);
        try { const r = await deviceGroupsRemove(ieee, e1, g); setGroups(r?.groups || []); showToast(`Removed from group ${g}`, "ok"); }
        catch (e) { showToast("Remove failed: " + e.message, "err"); }
        finally { setBusy(false); }
    }
    async function refreshFromDevice() {
        const e1 = endpoint(ep);
        if (e1 === null) { showToast(BAD_ENDPOINT, "err"); return; }
        setBusy(true);
        try { const r = await deviceGroupsRefresh(ieee, e1); setGroups(r?.groups || []); showToast("Refreshed from device", "ok"); }
        catch (e) { showToast("Refresh failed: " + e.message, "err"); }
        finally { setBusy(false); }
    }
    return (
        <div class="tab-panel">
            <h4 style="margin-bottom:8px;font-size:var(--text-sm)">ZCL group membership</h4>
            <p class="field-hint" style="margin-bottom:12px">
                Join this device to a Zigbee group so a hardware zone-remote drives it
                directly (e.g. MiBoxer FUT089Z zones = groups 101–108). This is native ZCL
                membership on the device — separate from the <strong>Collections</strong> page
                in the sidebar, which is gateway fan-out (one command re-sent to each member).
            </p>
            <div class="group-chips" style="margin-bottom:12px">
                {groups === null ? <span class="muted">Loading…</span>
                 : groups.length === 0 ? <span class="muted">Not in any group (tracked).</span>
                 : groups.map(g => (
                     <span key={g} class="chip">{g}
                         <button title="Remove" disabled={busy} onClick={() => remove(g)}>×</button>
                     </span>))}
            </div>
            <label style="margin-right:10px">EP <input type="number" value={ep} min="1" max="240"
                   style="width:60px" onInput={(e) => setEp(e.currentTarget.value)} /></label>
            <label style="margin-right:10px">Group ID <input type="number" value={gid} min="1" max="65535"
                   placeholder="101" style="width:90px"
                   onInput={(e) => setGid(e.currentTarget.value)} /></label>
            <button class="primary small" disabled={busy} onClick={add}>Add</button>
            <button class="small" style="margin-left:6px" disabled={busy}
                    onClick={refreshFromDevice} title="Query the device's real ZCL group table">Refresh from device</button>
            <span class="field-hint" style="margin-left:10px">Tracked list; “Refresh” reads the device's real table.</span>
        </div>
    );
}

function BindForm({ ieee }) {
    const [ep, setEp] = useState(1);
    const [cluster, setCluster] = useState("0x0006");
    // Target: "" = coordinator (reporting default — firmware substitutes its
    // own IEEE + ep 1); anything else = direct device→device binding (e.g. a
    // remote driving a bulb without a rule), sent as dst_ieee + dst_ep.
    const [target, setTarget] = useState("");
    const [dstEp, setDstEp] = useState(1);
    const others = (devicesStore.value || []).filter(dv => dv.ieee !== ieee);
    async function submit() {
        const src = endpoint(ep), dst = endpoint(dstEp);
        if (src === null || (target && dst === null)) { showToast(BAD_ENDPOINT, "err"); return; }
        if (!/^\s*(0x)?[0-9a-f]{1,4}\s*$/i.test(cluster)) { showToast("Enter a cluster id in hex, such as 0x0006", "err"); return; }
        try {
            const args = { ieee, unbind: false, src_ep: src, cluster: parseInt(cluster, 16) };
            if (target) { args.dst_ieee = target; args.dst_ep = dst; }
            await bindDevice(args);
            showToast("Bind requested", "ok");
        } catch (e) { showToast("Bind failed: " + e.message, "err"); }
    }
    return (
        <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">
            <h4 style="margin-bottom:8px;font-size:var(--text-sm)">Add binding</h4>
            <label style="margin-right:10px">EP <input type="number" value={ep} min="1" max="240"
                   style="width:60px" onInput={(e) => setEp(e.currentTarget.value)} /></label>
            <label style="margin-right:10px">Cluster <input value={cluster}
                   style="width:80px" onInput={(e) => setCluster(e.currentTarget.value)} /></label>
            <label style="margin-right:10px">Target{" "}
                <select value={target} onChange={(e) => setTarget(e.currentTarget.value)}>
                    <option value="">Coordinator (reporting)</option>
                    {others.map(dv => (
                        <option key={dv.ieee} value={dv.ieee}>{dv.name || dv.ieee}</option>
                    ))}
                </select></label>
            {target && (
                <label style="margin-right:10px">Target EP <input type="number" value={dstEp}
                       min="1" max="240" style="width:60px"
                       onInput={(e) => setDstEp(e.currentTarget.value)} /></label>
            )}
            <button class="primary small" onClick={submit}>Bind</button>
        </div>
    );
}

// Per-device report rate-limit. PRESENTATION ONLY — collects a number and
// POSTs `device.options.set`; all throttle logic lives in firmware
// (device_shadow). 0 = disabled. Useful for chatty Tuya-DP sensors
// (air-quality monitors) that report every few seconds with no device-side
// reporting-interval control.
function ThrottleControl({ d, ieee }) {
    const cur = (d.throttle_ms != null) ? d.throttle_ms
              : (d.options && d.options.throttle_ms != null) ? d.options.throttle_ms
              : "";
    const [val, setVal] = useState(cur);
    const [busy, setBusy] = useState(false);
    const save = async () => {
        const n = parseInt(val, 10);
        if (Number.isNaN(n) || n < 0) { showToast("Enter milliseconds ≥ 0", "err"); return; }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, throttle_ms: n });
            showToast(n === 0 ? "Report throttle disabled"
                              : `Report throttle set to ${n} ms`, "ok");
        } catch (_) {
            showToast("Failed to set throttle", "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>Report throttle (ms)</span>
                <input type="number" min="0" step="1000" value={val}
                       placeholder="0 = off" disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? "Saving…" : "Save"}
            </button>
            <p class="tab-hint">
                Caps state updates to one per N&nbsp;ms (firmware-side). Use for
                chatty sensors that report every few seconds. 0 disables.
            </p>
        </div>
    );
}

// "No motion interval" of a sensor that reports motion but never "no motion"
// (z2m option occupancy_timeout). PRESENTATION ONLY: the hub clears
// occupancy that many seconds after the last motion, using the device
// definition's default until a value is saved here. Shown only when
// device.get carries occupancy_timeout_default (a firmware and a device that
// have one).
function NoMotionControl({ d, ieee }) {
    const dflt = d.occupancy_timeout_default;
    const [val, setVal] = useState(d.occupancy_timeout ?? dflt ?? "");
    const [busy, setBusy] = useState(false);
    if (!(dflt > 0)) return null;
    const save = async () => {
        const n = Number(val);
        if (val === "" || !Number.isInteger(n) || n < 0 || n > 65535) {
            showToast("Enter whole seconds, 0 to 65535", "err");
            return;
        }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, occupancy_timeout: n });
            showToast(n === 0 ? "The hub will not clear motion" : `No motion ${n} s after the last motion`, "ok");
        } catch (_) {
            showToast("Failed to set the no motion interval", "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>No motion interval (s)</span>
                <input type="number" min="0" max="65535" step="1" value={val}
                       placeholder={String(dflt)} disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? "Saving…" : "Save"}
            </button>
            <p class="tab-hint">
                This sensor reports motion but never "no motion", so the hub reports
                no motion this many seconds after the last motion. Default {dflt} (like
                zigbee2mqtt); 0 = never.
            </p>
        </div>
    );
}

// "No motion since" (z2m option no_occupancy_since) for any motion sensor.
// PRESENTATION ONLY: the hub publishes no_occupancy_since = N once the sensor
// has said "no motion" and N seconds pass without motion, and 0 on the next
// motion. Shown when the device reports occupancy and the firmware carries
// no_occupancy_since in device.get.
function NoMotionSinceControl({ d, ieee }) {
    const [val, setVal] = useState(d.no_occupancy_since || "");
    const box = useRef(null);
    const [busy, setBusy] = useState(false);
    const hasOccupancy = reportsKey(d.exposes, "occupancy");   // or a channel's: occupancy_left (the hub counts any)
    if (d.no_occupancy_since == null || !hasOccupancy) return null;
    const save = async () => {
        const n = box.current.validity.badInput ? NaN : val === "" ? 0 : Number(val);
        if (!Number.isInteger(n) || n < 0 || n > 65535) {
            showToast("Enter whole seconds, 0 to 65535", "err");
            return;
        }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, no_occupancy_since: n });
            showToast(n === 0 ? "No motion since: off" : `no_occupancy_since = ${n} after ${n} s without motion`, "ok");
        } catch (_) {
            showToast("Failed to set no motion since", "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>No motion since (s)</span>
                <input ref={box} type="number" min="0" max="65535" step="1" value={val}
                       placeholder="off" disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? "Saving…" : "Save"}
            </button>
            <p class="tab-hint">
                After the sensor reports no motion, the hub sets
                <code> no_occupancy_since</code> to this many seconds once that long
                passes without motion, and back to 0 on the next motion (like
                zigbee2mqtt). For a rule such as
                <code> ON hall#no_occupancy_since=300 DO light#state=0</code>.
                Empty or 0 = off.
            </p>
        </div>
    );
}

// "Transition" (option `transition`): the default fade of a light, in seconds, for
// commands that name none. PRESENTATION ONLY: the hub checks the number (0 to 6553.4,
// rounded to a tenth) and refuses the rest; empty sends null = none. Shown for a light
// with brightness once device.get carries `transition` (seconds, or null when unset).
function TransitionControl({ d, ieee }) {
    const [val, setVal] = useState(d.transition ?? "");
    const box = useRef(null);
    const [busy, setBusy] = useState(false);
    const hasBrightness = lightChannels(d.exposes).some(c => c.keys.brightness);
    if (d.transition === undefined || !hasBrightness) return null;
    const save = async () => {
        if (box.current.validity.badInput) { showToast("Enter seconds, or leave the box empty", "err"); return; }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, transition: val === "" ? null : Number(val) });
            showToast(val === "" ? "Transition: none" : `Transition: ${val} s`, "ok");
        } catch (e) {
            showToast("Transition: " + e.message, "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>Transition (s)</span>
                <input ref={box} type="number" min="0" max="6553.4" step="0.1" value={val}
                       placeholder="none" disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? "Saving…" : "Save"}
            </button>
            <p class="tab-hint">
                How long this light takes to fade to a new brightness or colour, and
                on / off, when the command names no transition of its own. 0 to
                6553.4 s, one decimal. Empty = none: the light changes at once.
            </p>
        </div>
    );
}

// Normalise an IEEE-64 address string for case/format-insensitive
// comparison. Firmware formats device.rainmaker.list entries as
// `0x%016llX` (upper-case hex, zero-padded to 16 digits); the ieee this
// page carries (from device.get / the devices store) isn't guaranteed to
// match that exactly. Strip an optional "0x" prefix, upper-case, and
// zero-pad both sides before comparing — skip this and every device
// silently reads as "off".
function normIeee(s) {
    if (!s) return "";
    let h = String(s).trim();
    if (h.toLowerCase().startsWith("0x")) h = h.slice(2);
    return h.toUpperCase().padStart(16, "0");
}

// Per-device "Expose to RainMaker" toggle (Task 20). Only meaningful
// when the cloud uplink is set to RainMaker (Settings → Uplink); the
// bridge doesn't run otherwise, so the control renders a hint pointing
// there instead of a dead toggle. Membership is queried fresh each time
// the Options tab is opened for this device — there are no push events
// for this feature (see stores/rainmaker.js), so like Settings'
// UplinkCard this fetches on mount with an `alive` guard and a visible
// Retry on failure, but WITHOUT UplinkCard's 5s poll loop: this control
// only exists while the user is looking at exactly this tab for exactly
// this device, so there's nothing external worth polling for — closing
// and reopening the tab already re-fetches.
function RainMakerExposeControl({ ieee }) {
    const [uplink, setUplink]   = useState(null);   // null = loading; else "none"|"custom_mqtt"|"rainmaker"
    const [devices, setDevices] = useState(null);   // null = not loaded; else device.rainmaker.list().devices
    const [loadErr, setLoadErr] = useState(false);
    const [busy, setBusy]       = useState(false);
    // Optimistic local override, same idiom as AttrBoolRow above: null =
    // follow `devices`, non-null = we just clicked and are waiting on the
    // add/remove round-trip. Without this the controlled checkbox snaps
    // back to its old value the instant `busy` triggers a re-render (the
    // click already flipped the native control), then jumps again once
    // the response lands.
    const [localExposed, setLocalExposed] = useState(null);

    useEffect(() => {
        let alive = true;
        setUplink(null);
        setDevices(null);
        setLoadErr(false);
        (async () => {
            try {
                const up = await uplinkGet();
                if (!alive) return;
                const mode = up?.uplink ?? "none";
                setUplink(mode);
                if (mode !== "rainmaker") return;
                const res = await deviceRainmakerList();
                if (!alive) return;
                setDevices(res?.devices || []);
            } catch (_) {
                if (alive) setLoadErr(true);
            }
        })();
        return () => { alive = false; };
    }, [ieee]);

    // Manual retry — mirrors UplinkCard's retryLoad(): no `alive` guard
    // (same trade-off UplinkCard accepts; this is a user-initiated
    // one-shot, not the mount effect).
    function retryLoad() {
        setLoadErr(false);
        uplinkGet().then(async (up) => {
            const mode = up?.uplink ?? "none";
            setUplink(mode);
            if (mode !== "rainmaker") { setDevices(null); return; }
            try {
                const res = await deviceRainmakerList();
                setDevices(res?.devices || []);
            } catch (_) { setLoadErr(true); }
        }, () => setLoadErr(true));
    }

    if (uplink === null) {
        return loadErr ? (
            <div class="tab-hint" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--danger)">
                <span>Couldn't load RainMaker status.</span>
                <button type="button" class="small" onClick={retryLoad}>Retry</button>
            </div>
        ) : <p class="tab-hint">Loading RainMaker status…</p>;
    }

    // Uplink isn't RainMaker — nothing to toggle. A one-line hint (rather
    // than rendering nothing) so a user who doesn't know this feature
    // exists has somewhere to go; it costs one muted line on a tab that
    // already shows similar hints for its other read-only sections.
    if (uplink !== "rainmaker") {
        return (
            <p class="tab-hint">
                RainMaker bridging is off. Enable it under{" "}
                <a href="javascript:void(0)"
                   onClick={(e) => { e.preventDefault(); navigate("settings"); }}>
                    Settings → Uplink
                </a>{" "}to expose this device.
            </p>
        );
    }

    if (devices === null) {
        return loadErr ? (
            <div class="tab-hint" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--danger)">
                <span>Couldn't load RainMaker device list.</span>
                <button type="button" class="small" onClick={retryLoad}>Retry</button>
            </div>
        ) : <p class="tab-hint">Loading RainMaker device list…</p>;
    }

    const entry = devices.find(x => normIeee(x.ieee) === normIeee(ieee));
    const exposed = localExposed !== null ? localExposed : !!entry;

    async function onToggle(e) {
        const next = e.currentTarget.checked;
        setLocalExposed(next);      // flip UI immediately
        setBusy(true);
        let res;
        const ok = await withToast(
            async () => { res = next ? await deviceRainmakerAdd(ieee) : await deviceRainmakerRemove(ieee); },
            next ? "Exposed to RainMaker" : "Removed from RainMaker",
            next ? "Expose to RainMaker failed" : "Remove from RainMaker failed");
        // Use the add/remove response's own list rather than re-fetching —
        // fewer round-trips and no race with a stale re-fetch.
        if (ok === SUCCESS) setDevices(res?.devices || []);
        setLocalExposed(null);      // hand back to derived state either way
                                     // (success: reflects the fresh list;
                                     // failure: reverts to the pre-click value)
        setBusy(false);
    }

    return (
        <div class="opt-rainmaker" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border)">
            <h4 style="margin-bottom:8px;font-size:var(--text-sm)">RainMaker</h4>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;flex-wrap:wrap">
                <label class="toggle">
                    <input type="checkbox" aria-labelledby="rainmaker-exposed" checked={exposed} disabled={busy} onChange={onToggle} />
                    <span class="toggle-slider"></span>
                </label>
                <span id="rainmaker-exposed">{exposed ? "Exposed to RainMaker" : "Not exposed to RainMaker"}</span>
                {exposed && entry?.type && <span class="ro-tag">{entry.type}</span>}
            </div>
            <p class="tab-hint">
                Bridges this device into your RainMaker account as a virtual node
                (up to 10 devices per hub). Sent via{" "}
                <code class="mono">device.rainmaker.add</code> /{" "}
                <code class="mono">device.rainmaker.remove</code>.
            </p>
        </div>
    );
}

function OptionsTab({ d, ieee }) {
    // Reference table of exposes explicitly marked `category: "config"` by
    // the device definition (z2m convention). State-level attributes
    // (state, brightness, color_*, battery, …) belong on the States tab;
    // config-level attributes are device-specific settings like
    // power_on_behavior, motion_debounce, no_motion_timeout, etc.
    //
    // This view is intentionally read-only: writable config attrs are
    // ACCESS_SET-flagged and show up on the States tab with the proper
    // AttrRow / AttrTextRow controls. Keeping a single write path stops
    // two tabs from disagreeing about pending writes.
    const exposes = (d.exposes || []).filter(e => e && e.category === "config");
    return (
        <div class="tab-panel">
            <NoMotionControl d={d} ieee={ieee} />
            <NoMotionSinceControl d={d} ieee={ieee} />
            <TransitionControl d={d} ieee={ieee} />
            <ThrottleControl d={d} ieee={ieee} />
            <RainMakerExposeControl ieee={ieee} />
            <p class="tab-hint">
                Reference view of this device's configuration exposes
                (read-only). To change a value, use the matching row on the
                <strong> States </strong>tab — writable config attributes
                are exposed there alongside live state.
            </p>
            {exposes.length === 0 ? (
                <p class="empty-text">No configurable options for this device.</p>
            ) : (
                <table class="data-table">
                    <thead><tr><th>Property</th><th>Type</th><th>Access</th><th>Values</th></tr></thead>
                    <tbody>
                        {exposes.map((e, i) => (
                            <tr key={i}>
                                <td><code class="mono">{e.property || e.name}</code></td>
                                <td>{e.type || "—"}</td>
                                <td>{e.access != null ? String(e.access) : "—"}</td>
                                <td>{e.values ? e.values.join(", ") : (e.value_min != null ? `${e.value_min}…${e.value_max ?? "?"}` : "—")}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}
