// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Move a network to this hub (R2): a Zigbee2MQTT or ZHA install's files -> the hub's import JSON
// (src/network_import.js), checked by the hub (preview), then applied: the hub restarts onto that network and the
// devices stay paired. Also the other way: this hub's network as an open coordinator backup. The files hold the
// network key: it is read, sent and forgotten, never logged or shown.
import { useRef, useState } from "preact/hooks";
import { Card } from "../components/Card.jsx";
import { Modal } from "../components/Modal.jsx";
import { Spinner } from "../components/Spinner.jsx";
import { showToast } from "../stores/ui.js";
import { previewNetworkImport, applyNetworkImport, downloadNetworkBackup, hubUptime } from "../stores/backup.js";
import { waitForRestart } from "../full_backup.js";
import { parseOpenBackup, parseZ2mDatabase, parseZ2mNames, buildImport, leftOutHints, warningText } from "../network_import.js";
import { t, tx } from "../i18n.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function NetworkImportCard({ status }) {
    const [source, setSource] = useState("zigbee2mqtt");
    const [files, setFiles]   = useState({});       // backup, db, names: the picked File objects
    const [busy, setBusy]     = useState("");       // "check" | "download"
    const [preview, setPreview] = useState(null);   // the hub's preview of what is picked
    const [hints, setHints]   = useState([]);       // what the picked files did not hold
    const [error, setError]   = useState("");
    const [typed, setTyped]   = useState("");
    const [run, setRun]       = useState(null);     // the import under way: {sending} | {restarting} | {late} | {err}
    const imp = useRef(null);                       // the import JSON behind `preview`; it holds the network key

    function reset() { imp.current = null; setPreview(null); setHints([]); setError(""); setTyped(""); }
    const pick = (which) => (e) => { setFiles({ ...files, [which]: e.currentTarget.files?.[0] }); reset(); };

    async function check() {
        setBusy("check");
        reset();
        try {
            const backup = parseOpenBackup(await files.backup.text());
            const z2m = source === "zigbee2mqtt";
            const db = z2m && files.db ? parseZ2mDatabase(await files.db.text()) : undefined;
            const names = z2m && files.names ? parseZ2mNames(await files.names.text()) : undefined;
            const built = buildImport({ source, backup, db, names });
            const p = await previewNetworkImport(built.imp);
            const h = leftOutHints(built.noNwk, built.nwkTaken);
            if (db && !db.devices.size) h.push(t("database.db holds no routers or end devices."));
            if (z2m && !db && !backup.devices.length)
                h.push(t("The backup lists no devices (a deCONZ adapter's never does): pick database.db from the same data folder too, or every device must be paired again."));
            if (names && !names.size) h.push(t("No device names found in that file. If configuration.yaml says `devices: devices.yaml`, pick devices.yaml."));
            imp.current = built.imp;
            setHints(h);
            setPreview(p);
        } catch (e) { setError(e.message); }
        finally { setBusy(""); }
    }

    async function apply() {
        setRun({ sending: true });
        try { await applyNetworkImport(imp.current); }
        catch (e) { setRun({ err: e.message }); return; }
        imp.current = null;
        setRun({ restarting: true });
        if (await waitForRestart(hubUptime, { sleep, now: Date.now })) location.reload();
        else setRun({ late: true });
    }

    async function download() {
        setBusy("download");
        try { await downloadNetworkBackup(status.hostname); showToast(t("Network backup saved. It holds the network key: keep it safe"), "ok"); }
        catch (e) { showToast(t("Network backup failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(""); }
    }

    const toFull = (e) => { e.preventDefault(); document.getElementById("full-backup")?.scrollIntoView({ behavior: "smooth" }); };
    const z2m = source === "zigbee2mqtt";
    return (
        <Card title={t("Move a network to this hub")}>
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                {t("Take over the Zigbee network of a Zigbee2MQTT or ZHA install: the hub forms that network, so the devices stay paired and need no reset. Pick the files, check them, then import.")}
            </p>
            <label class="login-field"><span>{t("Move it from")}</span>
                <select value={source} onChange={(e) => { setSource(e.currentTarget.value); setFiles({}); reset(); }}>
                    <option value="zigbee2mqtt" translate="no">Zigbee2MQTT</option>
                    <option value="zha">{t("ZHA (Home Assistant) or zigpy")}</option>
                </select>
            </label>
            <div key={source} style="display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin-top:10px">
                <label class="login-field">
                    <span>{z2m ? t("Network backup: coordinator_backup.json") : t("Network backup: the JSON file ZHA's Download backup saves")}</span>
                    <input type="file" accept=".json,application/json" onChange={pick("backup")} />
                </label>
                {z2m && (
                    <>
                        <label class="login-field"><span>{t("Devices: database.db (needed for an ember, ezsp or deCONZ adapter)")}</span>
                            <input type="file" onChange={pick("db")} /></label>
                        <label class="login-field"><span>{t("Names: configuration.yaml or devices.yaml (optional)")}</span>
                            <input type="file" accept=".yaml,.yml,text/yaml" onChange={pick("names")} /></label>
                        <p class="field-hint">
                            {t("Both are in Zigbee2MQTT's data folder. With database.db the hub learns each device's model and endpoints at once; without it the hub identifies each device when it next sends something. If one stays unidentified, wake it and press Re-interview on its page.")}
                        </p>
                    </>
                )}
            </div>
            <div class="btn-strip" style="margin-top:10px">
                <button class="primary small" disabled={!files.backup || !!busy} onClick={check}>
                    {busy === "check" ? t("Checking…") : t("Check")}
                </button>
            </div>
            {error && <p class="field-hint" style="margin-top:8px;color:var(--danger)">{error}</p>}
            {preview && <PreviewView p={preview} hints={hints} />}
            {preview && (
                <>
                    <p class="muted" style="margin:10px 0 8px;font-size:var(--text-sm)">
                        {tx("Take a {backup} first: the import replaces this hub's network and its devices, and the hub asks for a recent backup. Switch the old coordinator off for good: two coordinators on one network break it.",
                            { backup: status.full_backup ? <a href="#" onClick={toFull}>{t("full backup##take")}</a> : t("full backup##take") })}
                    </p>
                    <label class="login-field"><span>{t("Type IMPORT to replace this hub's network")}</span>
                        <input value={typed} autocomplete="off" onInput={(e) => setTyped(e.currentTarget.value)} /></label>
                    <div class="btn-strip" style="margin-top:8px">
                        <button class="danger small" disabled={typed !== "IMPORT" || !!run} onClick={apply}>{t("Import and restart")}</button>
                    </div>
                </>
            )}
            <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                {t("The other way round: this hub's network in the open coordinator backup format (as Zigbee2MQTT and zigpy write it).")}
            </p>
            <div class="btn-strip">
                <button class="small" disabled={!!busy} onClick={download}>
                    {busy === "download" ? t("Preparing…") : t("Download network backup (open format)")}
                </button>
            </div>
            <p class="field-hint" style="margin-top:6px;color:var(--warn)">{t("This file contains your network key. Keep it private.")}</p>
            {/* No way out while it runs: no Close, Escape and the backdrop do nothing. */}
            <Modal open={!!run} title={t("Importing the network")}
                   footer={run?.err ? <button onClick={() => setRun(null)}>{t("Close")}</button>
                         : run?.late ? <button onClick={() => location.reload()}>{t("Reload")}</button> : false}>
                <ImportState run={run} />
            </Modal>
        </Card>
    );
}

function PreviewView({ p, hints }) {
    const n = p.network || {};
    const r = p.replaces || {};
    return (
        <ul style="margin:10px 0 0;padding-left:18px;font-size:var(--text-sm)">
            <li>{t("Network: channel {channel}, PAN {pan}, extended PAN {extended}, coordinator {coordinator}.", { channel: n.channel, pan: n.pan_id, extended: n.extended_pan_id, coordinator: n.coordinator_ieee })}</li>
            <li>{t("{devices} devices: {routers} routers and {ends} end devices. {known} of them come with their endpoints; the hub identifies the others when they next send something.",
                { devices: p.devices, routers: p.routers, ends: p.end_devices, known: p.with_endpoints })}</li>
            <li>{r.devices
                ? t("This replaces the hub's current network (PAN {pan}) and its {devices} devices.", { pan: r.pan_id, devices: r.devices })
                : t("This replaces the hub's current network (PAN {pan}) and its device list (empty).", { pan: r.pan_id })}</li>
            {[...(p.warnings || []).map(warningText), ...hints].map((w, i) => <li key={i} style="color:var(--warn)">{w}</li>)}
        </ul>
    );
}

function ImportState({ run }) {
    if (!run) return null;
    if (run.err) return <p>{t("The import failed: {error}", { error: run.err })}</p>;
    if (run.late) return <p>{t("The hub has not come back in 3 minutes. Check its power and network, then reload this page.")}</p>;
    if (run.restarting) return (
        <>
            <p>{t("The hub took the network and is restarting onto it, usually within a minute; this page reloads by itself when it is back. The devices rejoin over the next minutes.")}</p>
            <Spinner label={t("Waiting for the hub…")} />
        </>
    );
    return <Spinner label={t("Sending the network to the hub…")} />;
}
