// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Per-device page: Info, States, Timers, Commands, Bind, Groups and Options tabs.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { ui, navigate, showToast, withToast, SUCCESS } from "../stores/ui.js";
import { getDevice, renameDevice, reinterviewDevice, configureDevice,
         deleteDevice, setDeviceAttr, bindDevice,
         deviceGroupsList, deviceGroupsAdd, deviceGroupsRemove, deviceGroupsRefresh } from "../stores/devices.js";
import { devices as devicesStore, sameIeee, reconnects } from "../stores/devices.js";
import { fmtSince, hex16, attrSetQueued, attrSetToast, attrText } from "../utils.js";
import { Spinner } from "../components/Spinner.jsx";
import { Badge } from "../components/Badge.jsx";
import { copyText } from "../utils/clipboard.js";
import { supportBadge, gapLine, deviceReport } from "../device_support.js";
import { LightCard } from "../components/LightCard.jsx";
import { TimerCard } from "../components/TimerCard.jsx";
import { ValueLines } from "../components/ValueLines.jsx";
import { HistoryChart } from "../components/HistoryChart.jsx";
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
import { msg, t, tn, tx } from "../i18n.js";

import { isLocal, reportsKey } from "../utils.js";

const TABS = [
    { id: "info",     label: msg("Info")     },
    { id: "states",   label: msg("States")   },
    { id: "timers",   label: msg("Timers")   },
    { id: "commands", label: msg("Commands") },
    { id: "bind",     label: msg("Bind")     },
    { id: "groups",   label: msg("Groups")   },
    { id: "options",  label: msg("Options")  },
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
                else if (!e.offline) showToast(t("Could not refresh this device: {error}", { error: e.message }), "err");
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

    if (!ieee) return <p class="page">{t("No device selected.")}</p>;

    async function doRename(override) {
        const name = ((override != null ? override : renameVal) || "").trim();
        if (!name) return;
        setBusy(true);
        try {
            await renameDevice(ieee, name);
            showToast(t("Renamed"), "ok");
            setDetail({ ...detail, name });
            setRenameVal(name);
        }
        catch (e) {
            showToast(t("Rename failed: {error}", { error: e.message }), "err");
            throw e;
        }
        finally { setBusy(false); }
    }
    async function doReinterview() {
        setBusy(true);
        await withToast(() => reinterviewDevice(ieee), t("Re-interview started"), t("Re-interview failed"));
        setBusy(false);
    }
    // "Configure" re-runs only the bindings + reports + config_steps
    // pipeline; skips the full ZNP interview. Use after a firmware
    // update that added new wiring to an existing paired device's def
    // (e.g. ZG-204Z gained read-on-join for sensitivity / keep_time —
    // those values populate after one click, no re-pair needed).
    async function doConfigure() {
        setBusy(true);
        await withToast(() => configureDevice(ieee), t("Configure re-fired"), t("Configure failed"));
        setBusy(false);
    }
    const [hardRemove, setHardRemove] = useState(false);
    async function doRemove() {
        const question = hardRemove
            ? t("HARD-remove {ieee}?\n\nAlso wipes the device's NVS entry, shadow attrs, and adapter cache — on rejoin the coordinator runs a fresh interview against the current definition library.", { ieee })
            : t("Remove {ieee} from the network?\n\n(Soft — NVS + shadow kept so a rejoin fast-paths back with the last-known state.)", { ieee });
        if (!confirm(question)) return;
        setBusy(true);
        const ok = await withToast(
            () => deleteDevice(ieee, hardRemove),
            hardRemove ? t("Device hard-removed") : t("Device removed"),
            t("Remove failed"),
        );
        setBusy(false);
        if (ok === SUCCESS) navigate("devices");
    }

    // The hub keeps what it keeps (a fade time to a tenth): after an option is saved, ask again and show that.
    async function reread() {
        const fresh = await getDevice(ieee);
        if (shownFor.current === ieee) setDetail(fresh);
    }

    if (error) return (
        <div class="page">
            <button onClick={() => navigate("devices")}>{t("← Back")}</button>
            <p class="error-text">{t("Failed to load: {error}", { error })}</p>
        </div>
    );
    if (!d) return <div class="page"><Spinner /></div>;

    const local = isLocal(d);
    // The Timers tab shows only when the hub lists timer gangs for this device.
    const hasTimers = timerGangs(d).length > 0;
    const tabs = TABS.filter(x => !(local && (x.id === "bind" || x.id === "groups")) && !(x.id === "timers" && !hasTimers));
    // A tab this device does not have (e.g. after switching devices) falls back to Info.
    const cur = tabs.some(x => x.id === tab) ? tab : "info";

    return (
        <div class="page">
            <div class="dev-wrapper">
                <div class="dev-tabs" role="tablist" ref={tabsRef}>
                    {tabs.map(x => (
                        <a key={x.id}
                           href="javascript:void(0)"
                           role="tab"
                           aria-selected={cur === x.id}
                           class={"tab " + (cur === x.id ? "active" : "")}
                           onClick={(e) => { e.preventDefault(); setTab(x.id); }}>
                            {t(x.label)}
                        </a>
                    ))}
                </div>
                <div class="dev-card">
                    {cur === "info"     && <InfoTab     d={d} snapshot={detail} renameVal={renameVal} setRenameVal={setRenameVal} doRename={doRename} />}
                    {cur === "states"   && <StatesTab   d={d} ieee={ieee} />}
                    {cur === "timers"   && <TimersTab   d={d} ieee={ieee} />}
                    {cur === "commands" && <CommandsTab d={d} ieee={ieee} />}
                    {cur === "bind"     && <BindTab     ieee={ieee} />}
                    {cur === "groups"   && <GroupsTab   d={d} ieee={ieee} />}
                    {cur === "options"  && <OptionsTab  d={d} ieee={ieee} onSaved={reread} />}

                    <div class="dev-bottom-bar">
                        <div class="btn-strip">
                            <button onClick={() => navigate("devices")}>{t("← Back")}</button>
                            {!local && <button onClick={doReinterview} disabled={busy}>{t("Re-interview")}</button>}
                            {!local && <button onClick={doConfigure}
                                    disabled={busy}
                                    title={t("Re-run only bindings + reports + config_steps (skip interview). Use after a firmware update adds new wiring to a paired device.")}>
                                {t("Configure")}
                            </button>}
                            {!local && <label class="hard-toggle"
                                   title={t("Hard remove — also wipe NVS, shadow, and adapter caches so rejoin runs a full interview")}>
                                <input type="checkbox"
                                       checked={hardRemove}
                                       onChange={(e) => setHardRemove(e.currentTarget.checked)} />
                                <span>{t("hard")}</span>
                            </label>}
                            {!local && <button class="danger small" onClick={doRemove} disabled={busy}>{t("Remove")}</button>}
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
        showToast(ok ? t("Copied") : t("Copy failed"), ok ? "ok" : "err");
    }
    return (
        <div class="tab-panel">
            <table class="kv-table">
                <tbody>
                    <tr><th>{t("Friendly Name")}</th><td>
                        <EditableLabel value={d.name || ""} onSave={(v) => {
                            setRenameVal(v);
                            return doRename(v);
                        }} placeholder="—" />
                    </td></tr>
                    <tr><th translate="no">IEEE</th><td><code class="mono">{d.ieee}</code></td></tr>
                    <tr><th translate="no">NWK</th><td>{hex16(d.nwk)}</td></tr>
                    <tr><th>{t("Manufacturer")}</th><td>{d.manufacturer || "—"}</td></tr>
                    <tr><th>{t("Model")}</th><td>{d.model || "—"}</td></tr>
                    <tr><th>{t("Power Source")}</th><td>{d.power_source || "—"}</td></tr>
                    <tr><th translate="no">LQI</th><td>{d.lqi != null ? d.lqi : "—"}</td></tr>
                    <tr><th>{t("Last seen")}</th><td>{fmtSince(d.last_seen)}{d.offline && <> <span class="badge badge-err" title={t("Not heard from for too long: an hour for a mains device, 48 hours for a battery one")}>{t("Offline")}</span></>}</td></tr>
                    <tr><th>{t("Converter")}</th><td>
                        {d.vendor && d.model ? `${d.vendor}/${d.model}` : t("none")}
                        {badge && <> <Badge kind={badge.kind}>{badge.text}</Badge></>}
                        {badge && gaps.length > 0 && <ul class="muted">{gaps.map((g, i) => <li key={i}>{gapLine(g)}</li>)}</ul>}
                        {badge && <div><button type="button" class="small" onClick={copyReport}>{t("Copy device report")}</button></div>}
                    </td></tr>
                    {eps.map((epId, i) => (
                        <tr key={epId}>
                            <th>{t("Endpoint #{n}", { n: epId })}</th>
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
            <h4 style="margin:0 0 4px">{t("Link")}</h4>
            <table class="kv-table">
                <tbody>
                    {linkRows(link, nameOfNwk).map((r) => <tr key={r.key}><th>{r.label}</th><td>{r.value}</td></tr>)}
                </tbody>
            </table>
            {link.weak?.length > 0 && <p class="link-flags"><span class="muted">{t("Flagged for: ")}</span>{link.weak.map((w) => <Badge key={w} kind="warn">{flagText(w)}</Badge>)}</p>}
        </div>
    );
}

// An IEEE address with or without "0x", in any case, padded to 16 digits: two spellings of one device compare equal.
const normIeee = (s) => String(s || "").trim().replace(/^0x/i, "").toUpperCase().padStart(16, "0");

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
        const timer = setInterval(() => { if (running || checking || Date.now() - t0 < QUEUED_POLL_MAX_MS) refresh(); }, POLL_MS);
        return () => clearInterval(timer);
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
    const check = () => act(() => otaCheck(ieee), t("Check failed"));
    const update = () => {
        if (!confirm(t("Update this device to {version}?\n\nThe hub downloads the file from {source}, then sends it. It takes 10 to 60 minutes. Keep the device powered and near the hub until it ends. A device that sleeps starts when it next wakes.",
                       { version: otaHex(o.available.file_version), source: o.available.source }))) return;
        act(() => otaStart(ieee), t("Update failed"));
    };
    const savePolicy = async () => {
        if (await act(() => otaPolicySet(ieee, form.policy, form.start, form.end), t("Policy not saved"), t("Saved"))) setDraft(null);
    };
    async function pick(e) {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file || !confirm(t("Update this device with {file}?\n\nIt takes 10 to 60 minutes. Keep the device powered and near the hub until it ends. A device that sleeps starts when it next wakes.",
                                { file: file.name }))) return;
        setBusy(true);
        try { await otaUpload(ieee, file); }
        catch (err) { showToast(t("Firmware update: {error}", { error: err.message }), "err"); }
        finally { setBusy(false); refresh(); }
    }
    async function cancel() {
        if (!confirm(t("Stop the update? The device keeps its firmware."))) return;
        setBusy(true);
        try { await otaCancel(); }
        catch (err) { showToast(t("Cancel failed: {error}", { error: err.message }), "err"); }
        finally { setBusy(false); refresh(); }
    }

    if (!o) {
        return (
            <div style="margin-top:18px">
                <h4 style="margin:0 0 4px">{t("Firmware update")}</h4>
                {err ? <p class="error-text">{t("Could not read the firmware status: {error}", { error: err })}</p> : <Spinner />}
            </div>
        );
    }
    const form = draft || otaForm(o);
    const minutes = running && s.elapsed_s >= 60 ? t(" ({n} min)", { n: Math.floor(s.elapsed_s / 60) }) : "";
    const checkText = otaCheckText(o.check);
    // Why the last "Update to" did not begin, unless the session shown says it already.
    const startText = otaStartText(o.update_start);
    const startShown = startText && !(mine && s.reason && s.reason === o.update_start.reason);
    return (
        <div style="margin-top:18px">
            <h4 style="margin:0 0 4px">{t("Firmware update")}</h4>
            {err && <p class="error-text">{t("Could not refresh the firmware status: {error}", { error: err })}</p>}
            {mine && <p class="tab-hint">{otaStateText(s)}{minutes}</p>}
            {startShown && !(mine && running) && <p class="tab-hint">{startText}</p>}
            {mine && s.state === "sending" && (
                <div class="ota-progress" role="progressbar" aria-label={t("Firmware update progress")}
                     aria-valuemin="0" aria-valuemax="100" aria-valuenow={otaPct(s)}>
                    <div class="ota-progress-bar" style={{ width: otaPct(s) + "%" }} />
                    <div class="ota-progress-label">{otaPct(s)} %</div>
                </div>
            )}
            {other && (
                <p class="tab-hint">
                    {tx("Another device is updating ({link}). The hub runs one update at a time.", {
                        link: <a href="#" onClick={(e) => { e.preventDefault(); navigate("device", { ieee: s.ieee }); }}>{s.ieee}</a>,
                    })}
                </p>
            )}
            <table class="kv-table">
                <tbody>
                    <tr><th>{t("Running")}</th><td>
                        {o.current
                            ? <><code class="mono">{otaHex(o.current.file_version)}</code> <span class="muted">{t("(asked {ago})", { ago: otaAgo(o.current.seen_s) })}</span></>
                            : <span class="muted">{t("Not known yet")}</span>}
                    </td></tr>
                    <tr><th>{t("Available")}</th><td>
                        {o.available
                            ? <><code class="mono">{otaHex(o.available.file_version)}</code> <span class="muted">{o.available.size
                                ? t("from {source}, {size} KB", { source: o.available.source, size: Math.round(o.available.size / 1024) })
                                : t("from {source}", { source: o.available.source })}</span></>
                            : <span class="muted">{o.check.state === "ok" ? t("No newer version found") : "—"}</span>}
                    </td></tr>
                    {checkText && <tr><th>{t("Last check")}</th><td>{checkText}</td></tr>}
                </tbody>
            </table>
            <div class="btn-strip" style="margin-top:8px">
                <button class="small" disabled={busy || checking} onClick={check}>{t("Check for updates")}</button>
                {o.available && !running && <button class="small primary" disabled={busy} onClick={update}>{t("Update to {version}", { version: otaHex(o.available.file_version) })}</button>}
                {mine && running
                    ? <button class="small" disabled={busy} onClick={cancel}>{t("Cancel update")}</button>
                    : <button class="small" disabled={busy || other} onClick={() => fileRef.current && fileRef.current.click()}>{t("Update from a file…")}</button>}
                <input ref={fileRef} type="file" hidden onChange={pick} />
            </div>
            <div style="margin-top:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <label>{t("Policy")}{" "}<select value={form.policy} onChange={(e) => setDraft({ ...form, policy: e.currentTarget.value })}>
                    <option value="manual">{t("Manual")}</option>
                    <option value="auto">{t("Automatic")}</option>
                </select></label>
                {form.policy === "auto" && (
                    <>
                        <label>{t("from##time")}{" "}<input type="time" style={TIME_INPUT} value={otaInputTime(form.start)} onInput={(e) => setDraft({ ...form, start: e.currentTarget.value })} /></label>
                        <label>{t("to##time")}{" "}<input type="time" style={TIME_INPUT} value={otaInputTime(form.end)} onInput={(e) => setDraft({ ...form, end: e.currentTarget.value })} /></label>
                    </>
                )}
                <button class="small" disabled={busy} onClick={savePolicy}>{t("Save")}</button>
            </div>
            {form.policy === "auto" && (
                <p class="field-hint">
                    {t("Starts only inside this window, when the device is online and no other update runs. The window uses the hub's time zone.")}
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
                <button class="icon-btn" title={t("Edit")} aria-label={t("Edit")}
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
            <button class="icon-btn ok" title={t("Save")} disabled={busy} onClick={commit}>✓</button>
            <button class="icon-btn" title={t("Cancel")} disabled={busy} onClick={cancel}>✗</button>
        </span>
    );
}

// One Timer card per gang the hub lists in `device.get` `timers`.
function TimersTab({ d, ieee }) {
    const attrs = d.attrs || {};
    return (
        <div class="tab-panel">
            <p class="muted">{t("Turn the device on or off after a delay, in minutes. Timers keep running when this page is closed.")}</p>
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
    // What the device has not reported yet still gets a row: a setting so it
    // can be set (a Tuya MCU often sends them only at power-up), a reading so
    // it is seen to exist (a smoke sensor reports smoke when it changes).
    // Write-only ones live on the Commands tab.
    const unreported = Object.values(exposeMap)
        .filter(e => (e.access & ACCESS_STATE) && !(e.name in attrs))
        .map(e => e.name)
        .filter(k => !lightKeys.has(k));
    const keys = [...Object.keys(attrs), ...unreported].filter(k => !scheduleDays.includes(k) && !(program && k === "program") && !lightKeys.has(k) && !timerRead(k)).sort();
    if (!keys.length && !scheduleDays.length && !program && !channels.length) {
        return <div class="tab-panel"><p class="empty-text">{t("No attributes reported yet.")}</p></div>;
    }
    return (
        <div class="tab-panel">
            {channels.map(c => <LightCard key={c.suffix || "base"} ieee={ieee} channel={c} attrs={attrs} />)}
            {scheduleDays.length > 0 && <ScheduleCard ieee={ieee} attrs={attrs} days={scheduleDays} exposeMap={exposeMap} saswell={isSaswell(d.model)} />}
            {program && <ProgramCard ieee={ieee} attrs={attrs} />}
            {keys.length > 0 && (
                <table class="data-table dev-states">
                    <thead><tr><th>{t("Attribute")}</th><th>{t("Value")}</th><th></th></tr></thead>
                    <tbody>
                        {keys.map(k => (
                            <AttrRow key={k} ieee={ieee} k={k} v={attrs[k]}
                                     expose={exposeMap[k]} />
                        ))}
                    </tbody>
                </table>
            )}
            {status.value?.device_history && <HistoryChart key={ieee} d={d} ieee={ieee} />}
            <ValueLines d={d} />
        </div>
    );
}

const dayLabel = k => { const day = SCHEDULE_DAYS.find(s => s.key === k); return day ? t(day.label) : k; };
const SCHED_INPUT = "padding:3px 6px;border:1px solid var(--border);border-radius:var(--radius-control);";

const editRow = (draft, k, i, field, v) => ({ ...draft, [k]: draft[k].map((r, j) => (j === i ? { ...r, [field]: v } : r)) });

// One period of a schedule: its start time and temperature. onEdit(field, value): "" or a number for `temp`.
function PeriodCell({ row, label, unit, min, max, step, disabled, onEdit }) {
    return (
        <td style="white-space:nowrap">
            <input type="time" value={row.time} disabled={disabled} aria-label={t("{label} start", { label })}
                   onInput={e => onEdit("time", e.currentTarget.value)} style={SCHED_INPUT} />
            {" "}
            <input type="number" value={row.temp} disabled={disabled} min={min} max={max} step={step}
                   aria-label={t("{label} temperature", { label })}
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

    // A fresh report from the thermostat replaces the days nobody is editing. Before the paint: a later one could drop
    // what is typed right after it.
    const reportKey = days.map(k => attrs[k] ?? "").join("|");
    useLayoutEffect(() => {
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
            showToast(t("Sent {days}. The thermostat applies it when it next wakes.", { days: todo.map(dayLabel).join(", ") }), "ok");
        } catch (e) {
            showToast(t("{day} not sent: {error}", { day: dayLabel(todo[done.length]), error: e.message }), "err");
        } finally {
            setDirty(prev => { const s = new Set(prev); for (const k of done) s.delete(k); return s; });
            setBusy(false);
        }
    }
    // Per-day state: edited here, or sent and not yet reported back.
    function status(k) {
        if (dirty.has(k)) return <span class="ro-tag">{t("changed")}</span>;
        if (asText(draft[k]) !== asText(reported(k))) return <span class="ro-tag">{t("waiting for device")}</span>;
        return null;
    }

    return (
        <div style="margin-bottom:18px">
            <h4 style="margin:0 0 4px">{t("Weekly schedule")}</h4>
            <p class="tab-hint">
                {t("From each start time the thermostat holds that temperature until the next one. It runs this program while the schedule is on (system mode auto), on the hub's clock — set the hub's timezone in Settings.")}
            </p>
            <div style="overflow-x:auto">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>{t("Day")}</th>
                            {grid ? Array.from({ length: n }, (_, i) => <th key={i}>{t("Period {n}", { n: i + 1 })}</th>) : <th colSpan={n}>{t("Schedule")}</th>}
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
                                               aria-label={t("{day} schedule", { day: dayLabel(k) })}
                                               onInput={e => editText(k, e.currentTarget.value)}
                                               style={SCHED_INPUT + "width:100%;min-width:260px"} />
                                        {exposeMap[k]?.description &&
                                            <div class="tab-hint" style="white-space:pre-wrap;margin:2px 0 0">{exposeMap[k].description}</div>}
                                    </td>
                                ) : draft[k].map((r, i) => (
                                    <PeriodCell key={i} row={r} label={t("{day} period {n}", { day: dayLabel(k), n: i + 1 })} unit={unit} disabled={busy}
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
                <button class="small" onClick={copyMondayToWeekdays} disabled={busy}>{t("Copy Monday to Tue–Fri")}</button>
                <button class="small" onClick={undo} disabled={busy || !dirty.size}>{t("Undo changes")}</button>
                <button class="primary small" onClick={save} disabled={busy || !dirty.size}>
                    {busy ? t("Saving…") : dirty.size ? tn(dirty.size, "Save {n} day", "Save {n} days") : t("Save")}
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
    useLayoutEffect(() => { if (!dirty) setDraft(programRows(reported)); }, [reported]);   // a report never replaces an edit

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
            showToast(t("Schedule not sent: {error}", { error: e.message }), "err");
        } finally { setBusy(false); }
    }
    return (
        <div style="margin-bottom:18px">
            <h4 style="margin:0 0 4px">{t("Weekly schedule")}</h4>
            <p class="tab-hint">
                {tx("From each start time the thermostat holds that temperature until the next one. It follows the schedule while {mode} is heat and {preset} is program{now}.", {
                    mode: <code>system_mode</code>,
                    preset: <code>preset</code>,
                    now: attrs.preset !== "program" && <b>{attrs.preset ? t(" (now it is {preset})", { preset: attrs.preset }) : t(" (not reported yet)")}</b>,
                })}
                {!reported && t(" The thermostat has not reported its schedule yet: fill in all the periods to set one.")}
            </p>
            <div style="overflow-x:auto">
                <table class="data-table">
                    <thead>
                        <tr><th>{t("Day")}</th>{Array.from({ length: PERIODS }, (_, i) => <th key={i}>{t("Period {n}", { n: i + 1 })}</th>)}</tr>
                    </thead>
                    <tbody>
                        {PROGRAM_GROUPS.map(({ key, label }) => (
                            <tr key={key}>
                                <td style="white-space:nowrap">{t(label)}</td>
                                {draft[key].map((r, i) => (
                                    <PeriodCell key={i} row={r} label={t("{day} period {n}", { day: t(label), n: i + 1 })} unit="°C" disabled={busy}
                                                min={PROGRAM_MIN} max={PROGRAM_MAX} step={TEMP_STEP}
                                                onEdit={(field, v) => edit(key, i, field, v)} />
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div class="btn-strip" style="margin-top:8px">
                <button class="small" onClick={copyWeekdays} disabled={busy}>{t("Copy Mon–Fri to Sat and Sun")}</button>
                <button class="small" onClick={undo} disabled={busy || !dirty}>{t("Undo changes")}</button>
                <button class="primary small" onClick={save} disabled={busy || !dirty}>{busy ? t("Saving…") : t("Save")}</button>
            </div>
        </div>
    );
}

// Number("") is 0, so an empty box must never reach a device as a number. A number input also reads "" for text it cannot read.
const typedNumber = v => (String(v).trim() === "" ? NaN : Number(v));
const endpoint = v => { const n = typedNumber(v); return Number.isInteger(n) && n >= 1 && n <= 240 ? n : null; };
const BAD_ENDPOINT = msg("Enter an endpoint 1–240");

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
                    {v === undefined ? <span class="muted">{t("not reported yet")}</span> : <>
                        <span class="ro-val">{formatReadonly(v)}</span>
                        {expose?.unit && <span class="ro-unit"> {expose.unit}</span>}
                    </>}
                </td>
                <td><span class="ro-tag">{t("read-only")}</span></td>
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
            showToast(t("Set failed: {error}", { error: err.message }), "err");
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
            <td><span class="ro-tag" translate="no">{shown ? "on" : "off"}</span></td>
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
        if (isNumeric && !Number.isFinite(parsed)) { showToast(t("Enter a number for {name}", { name: k }), "err"); return; }
        setBusy(true);
        try {
            const r = await setDeviceAttr(ieee, k, parsed);
            if (attrSetQueued(r)) setVal(shown);   // queued: the confirmed value until the device confirms
            showToast(...attrSetToast(k, undefined, r));
        }
        catch (e) { showToast(t("Set failed: {error}", { error: e.message }), "err"); }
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
            <td><button class="small" onClick={save} disabled={busy}>{t("Set")}</button></td>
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
            showToast(t("Set failed: {error}", { error: err.message }), "err");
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
            <td><span class="ro-tag">{t("enum")}</span></td>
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
                <p class="tab-hint">{tx("Write-only commands the device accepts. Sent via {command}.", { command: <code>device.attr.set</code> })}</p>
                <p class="empty-text">{t("This device exposes no write-only commands.")}</p>
            </div>
        );
    }
    return (
        <div class="tab-panel">
            <p class="tab-hint">{tx("Write-only commands the device accepts. Sent via {command}.", { command: <code>device.attr.set</code> })}</p>
            <table class="data-table dev-states">
                <thead><tr><th>{t("Command")}</th><th>{t("Value")}</th><th></th></tr></thead>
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
        if (type === "numeric" && !Number.isFinite(parsed)) { showToast(t("Enter a number for {name}", { name }), "err"); return; }
        setBusy(true);
        try { await setDeviceAttr(ieee, name, parsed); showToast(t("Sent {name}", { name }), "ok"); }
        catch (e) { showToast(t("Send failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(false); }
    }
    if (type === "binary") {
        return (
            <tr>
                <td><code class="mono">{name}</code></td>
                <td><span class="ro-tag">{t("trigger")}</span></td>
                <td>
                    <button class="small" disabled={busy}
                            onClick={() => send(true)}>{t("Trigger")}</button>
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
                <td><button class="small" onClick={() => send()} disabled={busy}>{t("Send")}</button></td>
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
            <td><button class="small" onClick={() => send()} disabled={busy}>{t("Send")}</button></td>
        </tr>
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
        catch (e) { setGroups([]); showToast(t("Load groups failed: {error}", { error: e.message }), "err"); }
    }
    useEffect(() => { setGroups(null); load(); }, [ieee]);

    async function add() {
        const g = typedNumber(gid), e1 = endpoint(ep);
        if (!Number.isInteger(g) || g < 1 || g > 65535) { showToast(t("Enter a group id 1–65535"), "err"); return; }
        if (e1 === null) { showToast(t(BAD_ENDPOINT), "err"); return; }
        setBusy(true);
        try { const r = await deviceGroupsAdd(ieee, e1, g); setGroups(r?.groups || []); setGid(""); showToast(t("Added to group {group}", { group: g }), "ok"); }
        catch (e) { showToast(t("Add failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(false); }
    }
    async function remove(g) {
        const e1 = endpoint(ep);
        if (e1 === null) { showToast(t(BAD_ENDPOINT), "err"); return; }
        setBusy(true);
        try { const r = await deviceGroupsRemove(ieee, e1, g); setGroups(r?.groups || []); showToast(t("Removed from group {group}", { group: g }), "ok"); }
        catch (e) { showToast(t("Remove failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(false); }
    }
    async function refreshFromDevice() {
        const e1 = endpoint(ep);
        if (e1 === null) { showToast(t(BAD_ENDPOINT), "err"); return; }
        setBusy(true);
        try { const r = await deviceGroupsRefresh(ieee, e1); setGroups(r?.groups || []); showToast(t("Refreshed from device"), "ok"); }
        catch (e) { showToast(t("Refresh failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(false); }
    }
    return (
        <div class="tab-panel">
            <h4 style="margin-bottom:8px;font-size:var(--text-sm)">{t("ZCL group membership")}</h4>
            <p class="field-hint" style="margin-bottom:12px">
                {tx("Join this device to a Zigbee group so a hardware zone-remote drives it directly (e.g. MiBoxer FUT089Z zones = groups 101–108). This is native ZCL membership on the device — separate from the {collections} page in the sidebar, which is gateway fan-out (one command re-sent to each member).",
                    { collections: <strong>{t("Collections")}</strong> })}
            </p>
            <div class="group-chips" style="margin-bottom:12px">
                {groups === null ? <span class="muted">{t("Loading…")}</span>
                 : groups.length === 0 ? <span class="muted">{t("Not in any group (tracked).")}</span>
                 : groups.map(g => (
                     <span key={g} class="chip">{g}
                         <button title={t("Remove")} disabled={busy} onClick={() => remove(g)}>×</button>
                     </span>))}
            </div>
            <label style="margin-right:10px">{t("EP")}{" "}<input type="number" value={ep} min="1" max="240"
                   style="width:60px" onInput={(e) => setEp(e.currentTarget.value)} /></label>
            <label style="margin-right:10px">{t("Group ID")}{" "}<input type="number" value={gid} min="1" max="65535"
                   placeholder="101" style="width:90px"
                   onInput={(e) => setGid(e.currentTarget.value)} /></label>
            <button class="primary small" disabled={busy} onClick={add}>{t("Add")}</button>
            <button class="small" style="margin-left:6px" disabled={busy}
                    onClick={refreshFromDevice} title={t("Query the device's real ZCL group table")}>{t("Refresh from device")}</button>
            <span class="field-hint" style="margin-left:10px">{t("Tracked list; “Refresh” reads the device's real table.")}</span>
        </div>
    );
}

// The hub binds a device's cluster to itself only (device.bind takes no target).
function BindTab({ ieee }) {
    const [ep, setEp] = useState(1);
    const [cluster, setCluster] = useState("0x0006");
    async function submit(unbind) {
        const src = endpoint(ep);
        if (src === null) { showToast(t(BAD_ENDPOINT), "err"); return; }
        if (!/^\s*(0x)?[0-9a-f]{1,4}\s*$/i.test(cluster)) { showToast(t("Enter a cluster id in hex, such as 0x0006"), "err"); return; }
        await withToast(() => bindDevice({ ieee, unbind, src_ep: src, cluster: parseInt(cluster, 16) }),
                        unbind ? t("Unbind requested") : t("Bind requested"), unbind ? t("Unbind failed") : t("Bind failed"));
    }
    return (
        <div class="tab-panel">
            <p class="field-hint" style="margin-bottom:12px">
                {t("Binding tells the device to send this cluster's reports and commands to the hub.")}
            </p>
            <label style="margin-right:10px">{t("EP")}{" "}<input type="number" value={ep} min="1" max="240"
                   style="width:60px" onInput={(e) => setEp(e.currentTarget.value)} /></label>
            <label style="margin-right:10px">{t("Cluster")}{" "}<input value={cluster}
                   style="width:80px" onInput={(e) => setCluster(e.currentTarget.value)} /></label>
            <button class="primary small" onClick={() => submit(false)}>{t("Bind##button")}</button>
            <button class="small" style="margin-left:6px" onClick={() => submit(true)}>{t("Unbind from the hub")}</button>
        </div>
    );
}

// Per-device report rate-limit. PRESENTATION ONLY — collects a number and
// POSTs `device.options.set`; all throttle logic lives in firmware
// (device_shadow). 0 = disabled. Useful for chatty Tuya-DP sensors
// (air-quality monitors) that report every few seconds with no device-side
// reporting-interval control.
function ThrottleControl({ d, ieee, onSaved }) {
    const cur = (d.throttle_ms != null) ? d.throttle_ms
              : (d.options && d.options.throttle_ms != null) ? d.options.throttle_ms
              : "";
    const [val, setVal] = useState(cur);
    const [busy, setBusy] = useState(false);
    const save = async () => {
        const n = parseInt(val, 10);
        if (Number.isNaN(n) || n < 0) { showToast(t("Enter milliseconds ≥ 0"), "err"); return; }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, throttle_ms: n });
            onSaved().catch(() => {});   // a dropped socket: the reconnect asks anyway
            showToast(n === 0 ? t("Report throttle disabled")
                              : t("Report throttle set to {n} ms", { n }), "ok");
        } catch (_) {
            showToast(t("Failed to set throttle"), "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>{t("Report throttle (ms)")}</span>
                <input type="number" min="0" step="1000" value={val}
                       placeholder={t("0 = off")} disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? t("Saving…") : t("Save")}
            </button>
            <p class="tab-hint">
                {t("Caps state updates to one per N\u00a0ms (firmware-side). Use for chatty sensors that report every few seconds. 0 disables.")}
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
function NoMotionControl({ d, ieee, onSaved }) {
    const dflt = d.occupancy_timeout_default;
    const [val, setVal] = useState(d.occupancy_timeout ?? dflt ?? "");
    const [busy, setBusy] = useState(false);
    if (!(dflt > 0)) return null;
    const save = async () => {
        const n = Number(val);
        if (val === "" || !Number.isInteger(n) || n < 0 || n > 65535) {
            showToast(t("Enter whole seconds, 0 to 65535"), "err");
            return;
        }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, occupancy_timeout: n });
            onSaved().catch(() => {});   // a dropped socket: the reconnect asks anyway
            showToast(n === 0 ? t("The hub will not clear motion") : t("No motion {n} s after the last motion", { n }), "ok");
        } catch (_) {
            showToast(t("Failed to set the no motion interval"), "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>{t("No motion interval (s)")}</span>
                <input type="number" min="0" max="65535" step="1" value={val}
                       placeholder={String(dflt)} disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? t("Saving…") : t("Save")}
            </button>
            <p class="tab-hint">
                {t("This sensor reports motion but never \"no motion\", so the hub reports no motion this many seconds after the last motion. Default {value} (like zigbee2mqtt); 0 = never.", { value: dflt })}
            </p>
        </div>
    );
}

// "No motion since" (z2m option no_occupancy_since) for any motion sensor.
// PRESENTATION ONLY: the hub publishes no_occupancy_since = N once the sensor
// has said "no motion" and N seconds pass without motion, and 0 on the next
// motion. Shown when the device reports occupancy and the firmware carries
// no_occupancy_since in device.get.
function NoMotionSinceControl({ d, ieee, onSaved }) {
    const [val, setVal] = useState(d.no_occupancy_since || "");
    const box = useRef(null);
    const [busy, setBusy] = useState(false);
    const hasOccupancy = reportsKey(d.exposes, "occupancy");   // or a channel's: occupancy_left (the hub counts any)
    if (d.no_occupancy_since == null || !hasOccupancy) return null;
    const save = async () => {
        const n = box.current.validity.badInput ? NaN : val === "" ? 0 : Number(val);
        if (!Number.isInteger(n) || n < 0 || n > 65535) {
            showToast(t("Enter whole seconds, 0 to 65535"), "err");
            return;
        }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, no_occupancy_since: n });
            onSaved().catch(() => {});   // a dropped socket: the reconnect asks anyway
            showToast(n === 0 ? t("No motion since: off") : t("no_occupancy_since = {n} after {n} s without motion", { n }), "ok");
        } catch (_) {
            showToast(t("Failed to set no motion since"), "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>{t("No motion since (s)")}</span>
                <input ref={box} type="number" min="0" max="65535" step="1" value={val}
                       placeholder={t("off##setting")} disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? t("Saving…") : t("Save")}
            </button>
            <p class="tab-hint">
                {tx("After the sensor reports no motion, the hub sets {property} to this many seconds once that long passes without motion, and back to 0 on the next motion (like zigbee2mqtt). For a rule such as {rule}. Empty or 0 = off.", {
                    property: <code>no_occupancy_since</code>,
                    rule: <code>ON hall#no_occupancy_since=300 DO light#state=0</code>,
                })}
            </p>
        </div>
    );
}

// "Transition" (option `transition`): the default fade of a light, in seconds, for
// commands that name none. PRESENTATION ONLY: the hub checks the number (0 to 6553.4,
// rounded to a tenth) and refuses the rest; empty sends null = none. Shown for a light
// with brightness once device.get carries `transition` (seconds, or null when unset).
function TransitionControl({ d, ieee, onSaved }) {
    const [val, setVal] = useState(d.transition ?? "");
    const box = useRef(null);
    const [busy, setBusy] = useState(false);
    const hasBrightness = lightChannels(d.exposes).some(c => c.keys.brightness);
    if (d.transition === undefined || !hasBrightness) return null;
    const save = async () => {
        if (box.current.validity.badInput) { showToast(t("Enter seconds, or leave the box empty"), "err"); return; }
        setBusy(true);
        try {
            await call("device.options.set", { ieee, transition: val === "" ? null : Number(val) });
            onSaved().catch(() => {});   // a dropped socket: the reconnect asks anyway
            showToast(val === "" ? t("Transition: none") : t("Transition: {n} s", { n: val }), "ok");
        } catch (e) {
            showToast(t("Transition: {error}", { error: e.message }), "err");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="opt-throttle">
            <label class="form-row">
                <span>{t("Transition (s)")}</span>
                <input ref={box} type="number" min="0" max="6553.4" step="0.1" value={val}
                       placeholder={t("none")} disabled={busy}
                       onInput={e => setVal(e.currentTarget.value)} />
            </label>
            <button class="btn" disabled={busy} onClick={save}>
                {busy ? t("Saving…") : t("Save")}
            </button>
            <p class="tab-hint">
                {t("How long this light takes to fade to a new brightness or colour, and on / off, when the command names no transition of its own. 0 to 6553.4 s, one decimal. Empty = none: the light changes at once.")}
            </p>
        </div>
    );
}

function OptionsTab({ d, ieee, onSaved }) {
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
            <NoMotionControl d={d} ieee={ieee} onSaved={onSaved} />
            <NoMotionSinceControl d={d} ieee={ieee} onSaved={onSaved} />
            <TransitionControl d={d} ieee={ieee} onSaved={onSaved} />
            <ThrottleControl d={d} ieee={ieee} onSaved={onSaved} />
            <p class="tab-hint">
                {tx("Reference view of this device's configuration exposes (read-only). To change a value, use the matching row on the {states} tab — writable config attributes are exposed there alongside live state.",
                    { states: <strong>{t("States")}</strong> })}
            </p>
            {exposes.length === 0 ? (
                <p class="empty-text">{t("No configurable options for this device.")}</p>
            ) : (
                <table class="data-table">
                    <thead><tr><th>{t("Property")}</th><th>{t("Type")}</th><th>{t("Access")}</th><th>{t("Values")}</th></tr></thead>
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
