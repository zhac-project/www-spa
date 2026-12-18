// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings: WiFi status/scan/connect/forget, MQTT, Zigbee network, misc toggles,
// OTA inputs, danger-zone reset. Every action maps to a WS command.
import { useEffect, useRef, useState } from "preact/hooks";
import { call } from "../ws/client.js";
import { status, hubKind, lendBrowserClock, bootstrapStatus } from "../stores/status.js";
import { ZONE_NAMES, posixFor, zoneLabel, browserZone, pickZone } from "../tz.js";
import { ui, showToast, withToast, SUCCESS, navigate, themeMode, setTheme } from "../stores/ui.js";
import { uplinkGet, uplinkSet, rainmakerStatus, rainmakerAssoc } from "../stores/rainmaker.js";
import { rmCloudLogin, rmCloudUser, rmCloudMap, rmCloudUnmap } from "../stores/rainmaker-cloud.js";
import { Card } from "../components/Card.jsx";
import { IoCard } from "./IoCard.jsx";
import { SoundCard } from "./SoundCard.jsx";
import { ToggleRow } from "../components/ToggleRow.jsx";
import { Badge } from "../components/Badge.jsx";
import { fmtSince } from "../utils.js";
import { copyText } from "../utils/clipboard.js";
import { LOG_LEVELS, levelToast, countersText } from "../logCloud.js";
import { CLOUD_LEVELS, ALARM_HINT, levelPatch, alarmPatch, levelToast as cloudLevelToast } from "../cloudControl.js";
import { cleartextCredentials, isTlsUrl, normalizePin, brokerPatch } from "../mqtt_url.js";
import { createBackup, restoreBackup, describeBackup, downloadJson, NOT_IN_BACKUP,
         downloadFullBackup, restoreFullBackup, hubUptime } from "../stores/backup.js";
import { passwordBytes, waitForRestart, restoreNote } from "../full_backup.js";
import { NetworkImportCard } from "./NetworkImportCard.jsx";
import { THRESHOLD_FIELDS, thresholdPatch } from "../linkFlags.js";
import { Modal } from "../components/Modal.jsx";
import { Spinner } from "../components/Spinner.jsx";

export function SettingsPage() {
    const d = status.value || {};
    const kind = hubKind(d);
    const chipWord = kind === "dual" ? "P4" : "hub";
    // A wired hub with a Wi-Fi co-processor (P4 test variant) shows the WiFi
    // card beside Ethernet. It has no AP mode and forgetting does not reboot.
    const hostedWifi = kind === "wired" && d.wifi_hosted === true;
    const showWifi = kind !== "wired" || hostedWifi;

    // Time ----------------------------------------------------------------
    const [ntp, setNtp] = useState("");
    useEffect(() => { if (d.ntp_server != null && !ntp) setNtp(d.ntp_server); }, [d.ntp_server]);
    // Timezone, on firmwares that report `timezone`: undefined until status
    // lands, null for a string set some other way (Save leaves it alone).
    const [zone, setZone] = useState(undefined);
    useEffect(() => {
        if (d.timezone != null && zone === undefined) setZone(pickZone(d.timezone, browserZone()));
    }, [d.timezone]);

    async function useThisClock() {
        const ok = await lendBrowserClock();
        showToast(ok ? "Hub clock set from this device" : "The hub did not take the time",
                  ok ? "ok" : "err");
    }

    // WiFi ----------------------------------------------------------------
    const [wifi, setWifi] = useState(null);
    const [nets, setNets] = useState([]);
    const [scanning, setScanning] = useState(false);
    const [ssid, setSsid] = useState("");
    const [pass, setPass] = useState("");

    async function loadWifi() {
        try { setWifi(await call("wifi.status")); } catch (_) {}
    }
    useEffect(() => { if (kind && showWifi) loadWifi(); }, [kind, showWifi]);

    async function doScan() {
        setScanning(true);
        try {
            const res = await call("wifi.scan");
            setNets(res?.networks || []);
        } catch (e) { showToast("Scan failed: " + e.message, "err"); }
        finally { setScanning(false); }
    }
    async function doConnect(e) {
        e.preventDefault();
        try {
            await call("wifi.connect", { ssid, pass });
            showToast("Connecting…", "ok");
            if (hostedWifi) setTimeout(loadWifi, 8000);   // no reboot here: show the outcome
        }
        catch (e) { showToast("Connect failed: " + e.message, "err"); }
    }
    async function doForget() {
        if (!confirm(hostedWifi ? "Forget the WiFi network?" : "Forget WiFi credentials and reboot into AP mode?")) return;
        try {
            await call("wifi.disconnect");
            showToast(hostedWifi ? "Forgotten" : "Forgotten — rebooting", "ok");
            if (hostedWifi) loadWifi();
        }
        catch (e) { showToast("Failed: " + e.message, "err"); }
    }

    // Zigbee network ------------------------------------------------------
    const [ch, setCh] = useState(15);
    const [key, setKey] = useState("");
    async function saveZigbee(regenerate = false) {
        try {
            const args = { channel: Number(ch) };
            if (regenerate) args.regenerate = true;
            else if (key) args.net_key_hex = key;
            await call("zigbee.settings.set", args);
            showToast("Saved (applies after factory reset)", "ok");
        } catch (e) { showToast("Failed: " + e.message, "err"); }
    }
    async function doZigbeeReset() {
        // A wired hub keeps settings, rules and scripts: only the network and its devices go (PB-06).
        const what = kind === "wired"
            ? "form a new Zigbee network? Every paired device is forgotten and must be paired again; settings, rules, scripts and sign-in stay."
            : `erase ALL paired devices, rules, and scripts from the ${chipWord}?`;
        if (!confirm(`WARNING: ${what}`)) return;
        try { await call("zigbee.reset"); showToast("Reset — rebooting", "ok"); }
        catch (e) { showToast("Failed: " + e.message, "err"); }
    }

    // Settings toggles / MQTT fields --------------------------------------
    const [brokerUrl, setBrokerUrl] = useState(d.mqtt_broker || "");
    const [mqttRoot,  setMqttRoot]  = useState(d.mqtt_root_topic || "");
    const [haPrefix,  setHaPrefix]  = useState(d.ha_prefix || "");
    const [tlsPin,    setTlsPin]    = useState(d.mqtt_tls_pin || "");
    useEffect(() => {
        if (d.mqtt_broker != null && !brokerUrl)  setBrokerUrl(d.mqtt_broker);
        if (d.mqtt_root_topic != null && !mqttRoot) setMqttRoot(d.mqtt_root_topic);
        if (d.ha_prefix != null && !haPrefix) setHaPrefix(d.ha_prefix);
        if (d.mqtt_tls_pin != null && !tlsPin) setTlsPin(d.mqtt_tls_pin);
    }, [d.mqtt_broker, d.mqtt_root_topic, d.ha_prefix, d.mqtt_tls_pin]);
    // Review HS-13: a pin for a broker with its own or a self-signed certificate (hubs that report one),
    // and a warning when the address sends the user name and password in clear.
    const pinSupported = d.mqtt_tls_pin !== undefined;
    const pinBad = pinSupported && normalizePin(tlsPin) === null;
    const cleartext = cleartextCredentials(brokerUrl) ||
        (brokerUrl === (d.mqtt_broker || "") && d.mqtt_cleartext_credentials === true);
    // Firmwares without the Home Assistant bridge do not report the field.
    const haSupported = d.ha_discovery !== undefined;

    // Re-reads status afterwards: the toggles show what the hub now reports
    // (status.tick carries no settings), and the hub clock shows the new zone.
    async function writeSettings(patch, successMsg) {
        // The re-read also follows a refusal: a select or switch the hub kept must go back to what it holds,
        // above all the cloud level and the alarm switch (HL-02, HL-03), which the hub only raises once saved.
        try { await call("settings.set", patch); showToast(successMsg || "Saved", "ok"); }
        catch (e) { showToast("Failed: " + e.message, "err"); }
        bootstrapStatus().catch(() => {});
    }

    // OTA -----------------------------------------------------------------
    // Inline OTA inputs were removed: they bypassed the URL validation
    // and confirm() dialog that OtaPage runs, and didn't surface progress
    // either. Single canonical trigger flow lives in pages/Ota.jsx; this
    // card just links there.

    return (
        <div class="page">
            {d.start_failure && (
                <Card title="Not everything started">
                    <p>
                        Part of the hub did not start: {d.start_failure}. Until it does, some rules, alarm
                        profiles or device timers do not run. Restart the hub; if this card comes back, report it
                        with the text above.
                    </p>
                </Card>
            )}
            {d.storage_error && (
                <Card title="Storage error">
                    <p>
                        The hub could not read all of its storage when it started, so devices,
                        rules or names may be missing. <strong>Nothing was erased.</strong>
                        {d.auth_storage_error && " Sign-in works only with the token printed on the serial console."}
                    </p>
                    <p>
                        <strong>Restart the hub first.</strong> A read error that lasts one start
                        often clears at the next. Erase only if this card comes back.
                    </p>
                    <p class="muted">
                        Erasing clears the device list, rules, names, passwords and Wi-Fi settings.
                        The Zigbee network is kept, so devices stay paired: after the restart turn on
                        Permit join, and each device comes back the next time it sends something
                        (press a button on battery devices). Then restore your last backup for
                        names, rules and scripts.
                    </p>
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                        {d.restart && <RestartHubButton />}
                        <button class="danger small"
                                onClick={async () => {
                                    if (!confirm("Erase the hub's storage and restart?\n\nThe device list, rules, names, passwords and Wi-Fi settings are erased and cannot be recovered. The Zigbee network is kept: turn on Permit join after the restart and the devices come back.")) return;
                                    try { await call("system.storage_reset"); showToast("Erasing — the hub restarts", "ok"); }
                                    catch (e) { showToast("Erase failed: " + e.message, "err"); }
                                }}>
                            Erase storage and restart
                        </button>
                    </div>
                </Card>
            )}
            <div class="cards">
                <Card title="Appearance">
                    <div class="theme-radio-group" role="radiogroup" aria-label="Theme">
                        {["system", "light", "dark"].map((m) => (
                            <label key={m} class="theme-radio">
                                <input
                                    type="radio"
                                    name="theme"
                                    value={m}
                                    checked={themeMode.value === m}
                                    onChange={() => setTheme(m)}
                                />
                                <span class="theme-radio-label">
                                    {m === "system" ? "System" : m === "light" ? "Light" : "Dark"}
                                </span>
                            </label>
                        ))}
                    </div>
                    <div class="muted" style="margin-top:8px;font-size:var(--text-xs)">
                        System follows your OS/browser preference. Light and Dark override it.
                    </div>
                </Card>

                {kind === "wired" && <EthernetCard />}
                {showWifi && <Card title="WiFi">
                    <div style="margin-bottom:12px">
                        {wifi == null ? "…" : (
                            wifi.mode === "ap"
                                ? <><Badge kind="warn">AP Mode</Badge> SSID: <strong>{wifi.ssid}</strong> — IP: {wifi.ip}</>
                                : wifi.mode === "off"
                                ? <><Badge kind="warn">{wifi.ready === false ? "Co-processor not answering" : "Not connected"}</Badge>{wifi.ssid ? <>{" "}<strong>{wifi.ssid}</strong></> : null}</>
                                : <><Badge kind="ok">Connected</Badge>{" "}<strong>{wifi.ssid}</strong> — IP: {wifi.ip} — RSSI: {wifi.rssi} dBm</>
                        )}
                    </div>
                    <button type="button" class="secondary" disabled={scanning} onClick={doScan}>
                        {scanning ? "Scanning…" : "Scan Networks"}
                    </button>
                    {nets.length > 0 && (
                        <div style="margin:8px 0">
                            {nets.map((n, i) => (
                                <div key={i} class="wifi-net"
                                     onClick={() => setSsid(n.ssid)}
                                     style="cursor:pointer;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-control);margin:4px 0;display:flex;justify-content:space-between">
                                    <span>{n.auth !== "open" ? "🔒 " : ""}{n.ssid}</span>
                                    <span class="muted">{n.rssi} dBm</span>
                                </div>
                            ))}
                        </div>
                    )}
                    <form onSubmit={doConnect}>
                        <label>SSID<input type="text" value={ssid}
                                          onInput={(e) => setSsid(e.currentTarget.value)} /></label>
                        <label>Password<input type="password" value={pass}
                                              onInput={(e) => setPass(e.currentTarget.value)} /></label>
                        <button type="submit" class="primary">Connect</button>
                    </form>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <button type="button" class="danger small" onClick={doForget}>
                        {hostedWifi ? "Forget WiFi" : <>Forget WiFi &amp; Switch to AP Mode</>}
                    </button>
                </Card>}

                <Card title="MQTT">
                    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
                        <label class="toggle">
                            <input type="checkbox" aria-label="Enable MQTT client" checked={!!d.mqtt_enabled}
                                   onChange={(e) => writeSettings({ mqtt_enabled: e.currentTarget.checked },
                                       e.currentTarget.checked ? "MQTT enabled (reboot required)" : "MQTT disabled (reboot required)")} />
                            <span class="toggle-slider" />
                        </label>
                        <span>Enable MQTT client</span>
                    </div>
                    <label>Broker URL<input type="text" value={brokerUrl}
                                            onInput={(e) => setBrokerUrl(e.currentTarget.value)} /></label>
                    {d.mqtt_broker && (
                        <p class="field-hint">
                            The saved address is shown without its user name and password. They are kept unless
                            you type a new address.
                        </p>
                    )}
                    {cleartext && (
                        <p class="field-hint">
                            <Badge kind="warn">Unencrypted</Badge> This address sends the broker's user name and
                            password in clear: anyone on your network can read them, and with them control your
                            devices through the broker. Use <code>mqtts://</code> instead
                            {pinSupported ? "; a broker with its own or a self-signed certificate works with its fingerprint below." : "."}
                        </p>
                    )}
                    {pinSupported && (isTlsUrl(brokerUrl) || tlsPin) && (
                        <>
                            <label>Broker certificate fingerprint (SHA-256, optional)
                                <input type="text" value={tlsPin} placeholder="AB:CD:EF:…" spellcheck={false}
                                       onInput={(e) => setTlsPin(e.currentTarget.value)} />
                            </label>
                            <p class="field-hint">
                                {pinBad
                                    ? "Not a SHA-256 fingerprint: 64 hex digits, colons allowed."
                                    : <>For a broker with its own or a self-signed certificate: the hub then trusts that
                                      certificate only, whoever signed it. <code>openssl x509 -noout -fingerprint -sha256 -in
                                      broker.crt</code> prints it. Empty: the usual certificate authorities.</>}
                            </p>
                        </>
                    )}
                    <label>Root topic<input type="text" value={mqttRoot}
                                            onInput={(e) => setMqttRoot(e.currentTarget.value)} /></label>
                    {haSupported && (
                        <>
                            <div style="display:flex;align-items:center;gap:10px;margin:10px 0 6px">
                                <label class="toggle">
                                    <input type="checkbox" aria-label="Home Assistant discovery" checked={!!d.ha_discovery}
                                           onChange={(e) => writeSettings({ ha_discovery: e.currentTarget.checked },
                                               e.currentTarget.checked ? "Home Assistant discovery on" : "Home Assistant discovery off")} />
                                    <span class="toggle-slider" />
                                </label>
                                <span>Home Assistant discovery</span>
                            </div>
                            <label>Discovery prefix<input type="text" value={haPrefix} placeholder="homeassistant"
                                                          onInput={(e) => setHaPrefix(e.currentTarget.value)} /></label>
                            <p class="field-hint">
                                Devices appear in Home Assistant's MQTT integration on their own. Turning this
                                off removes them again.
                            </p>
                        </>
                    )}
                    <button class="primary small" disabled={pinBad}
                            onClick={() => writeSettings({
                                ...brokerPatch(d, brokerUrl, mqttRoot, tlsPin),
                                ...(haSupported ? { ha_prefix: haPrefix || "homeassistant" } : {}),
                            }, "MQTT saved")}>
                        Save
                    </button>
                </Card>

                {d.ntp_server !== undefined && (
                    <Card title="Time">
                        <table class="kv-table"><tbody>
                            <tr><th>Clock</th><td>{d.clock_set === false ? "not set yet" : "set"}</td></tr>
                        </tbody></table>
                        {d.ntp_dhcp_server && (
                            <p class="field-hint">Your router offers a time server ({d.ntp_dhcp_server}); the hub
                                asks it first and the one below only if it does not answer. Naming a
                                server below switches the router's offer off.</p>
                        )}
                        <label>Time server<input type="text" value={ntp} placeholder="pool.ntp.org"
                                                  maxLength={63}
                                                  onInput={(e) => setNtp(e.currentTarget.value)} /></label>
                        {d.timezone !== undefined && (
                            <label>Timezone
                                <select value={zone || ""} onChange={(e) => setZone(e.currentTarget.value)}>
                                    {zone === null && <option value="">{d.timezone}</option>}
                                    {ZONE_NAMES.map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
                                </select>
                            </label>
                        )}
                        {d.local_time && <p class="field-hint">Hub time now: {d.local_time}</p>}
                        <div class="btn-strip" style="margin-top:8px">
                            <button class="primary small"
                                    onClick={() => writeSettings(zone
                                        ? { ntp_server: ntp.trim(), timezone: posixFor(zone) }
                                        : { ntp_server: ntp.trim() }, "Time settings saved")}>
                                Save
                            </button>
                            {d.clock_set === false &&
                                <button class="small" onClick={useThisClock}>Use this device's time</button>}
                        </div>
                        <p class="field-hint">
                            The boards have no battery-backed clock, and schedules wait until the time is
                            set. On a network without internet access, name a time server on it, for
                            example your router. Leave the field empty for the public default.
                        </p>
                    </Card>
                )}

                {kind === "dual" && <UplinkCard />}

                <Card title="Zigbee network">
                    <label>Channel
                        <select value={ch} onChange={(e) => setCh(Number(e.currentTarget.value))}>
                            {Array.from({ length: 26 - 11 + 1 }, (_, i) => 11 + i).map(n =>
                                <option key={n} value={n}>{n}</option>)}
                        </select>
                    </label>
                    <label>Network key (32 hex chars)
                        <input type="text" value={key} maxLength={32}
                               onInput={(e) => setKey(e.currentTarget.value)} />
                    </label>
                    <div class="btn-strip" style="margin-top:8px">
                        <button class="primary small" onClick={() => saveZigbee(false)}>Save</button>
                        <button class="small" onClick={() => saveZigbee(true)}>Regenerate random key</button>
                    </div>
                    <p class="field-hint">Channel + key changes apply after factory reset.</p>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                        {kind === "wired"
                            ? "A new Zigbee network with new keys: every paired device is forgotten and must be paired again. Settings, rules, scripts and sign-in stay. The hub restarts."
                            : `Erase all paired devices, rules, and scripts from the ${chipWord}. The coordinator will reboot.`}
                    </p>
                    <button class="danger small" onClick={doZigbeeReset}>Factory reset {chipWord === "P4" ? "P4" : "Zigbee"}</button>
                </Card>

                <Card title="Misc">
                    <ToggleRow label="Metrics"
                               checked={!!d.metrics_enabled}
                               onChange={(v) => writeSettings({ metrics_enabled: v })} />
                    <ToggleRow label="Auth (bearer token)"
                               checked={!!d.auth_enabled}
                               onChange={(v) => writeSettings({ auth_enabled: v })} />
                    {kind !== "wired" && (
                        <ToggleRow label="Disable AP when STA connected"
                                   checked={!!d.ap_disabled}
                                   onChange={(v) => writeSettings({ ap_disabled: v })} />
                    )}
                    <ToggleRow label="Stream logs to MQTT"
                               checked={!!d.log_mqtt_enabled}
                               onChange={(v) => writeSettings({ log_mqtt_enabled: v })} />
                    {d.ota_extra_feeds !== undefined && (
                        <>
                            <ToggleRow label="More update sources" style=";margin-bottom:2px"
                                       checked={!!d.ota_extra_feeds}
                                       onChange={(v) => writeSettings({ ota_extra_feeds: v })} />
                            <p class="field-hint" style="margin:0 0 8px">IKEA (plain http) and LEDVANCE; off by default.</p>
                        </>
                    )}
                    {d.metrics_mqtt_enabled !== undefined && <MetricsMqttRows d={d} write={writeSettings} />}
                    {d.auth_enabled && d.api_token && (
                        <ApiTokenRow token={d.api_token} />
                    )}
                    <ApiTokenSetupRow />
                    {d.restart && (
                        <>
                            <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                                <RestartHubButton />
                                <span class="field-hint">Devices stay paired.</span>
                            </div>
                        </>
                    )}
                </Card>

                {d.link_thresholds && <WeakLinkCard limits={d.link_thresholds} />}

                {d.auth_enabled && <ChangePasswordCard />}

                <IoCard />

                <SoundCard />

                <BackupCard status={d} />

                {kind === "wired" && <NetworkImportCard status={d} />}

                <Card title="OTA">
                    <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                        Firmware updates live on the dedicated OTA page, which
                        validates the URL, prompts before flashing, and shows
                        progress.
                    </p>
                    <button class="primary small"
                            onClick={() => navigate("ota")}>Open OTA page</button>
                </Card>

                {d.remote_available && <RemoteCard d={d} write={writeSettings} />}
            </div>
        </div>
    );
}

// ---------------------------------------------------------------------------
// Backup card — device names, rules, Lua scripts and collections to one JSON
// file, and back; on hubs that report full_backup, also the whole hub as one
// encrypted file. Logic in stores/backup.js and full_backup.js.
// ---------------------------------------------------------------------------
function BackupCard({ status }) {
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const fileRef = useRef(null);

    async function doBackup() {
        setBusy(true);
        try {
            const b = await createBackup(status);
            const day = b.created.slice(0, 10);
            downloadJson(b, `zhac-backup-${status.hostname || "hub"}-${day}.json`);
            showToast(`Backup saved: ${b.devices.length} devices, ${b.rules.length} rules, ${b.scripts.length} scripts`, "ok");
        } catch (e) { showToast("Backup failed: " + e.message, "err"); }
        finally { setBusy(false); }
    }

    async function doRestore(e) {
        const file = e.currentTarget.files && e.currentTarget.files[0];
        e.currentTarget.value = "";
        if (!file) return;
        let b;
        try { b = JSON.parse(await file.text()); }
        catch (_) { showToast("That file is not valid JSON", "err"); return; }
        // Preview before anything changes: what the file holds, what would
        // be skipped here, and what a backup never contains.
        let lines;
        try {
            const paired = await call("device.list").then((d) => (Array.isArray(d) ? d : (d?.devices || [])).map((x) => x.ieee)).catch(() => []);
            lines = describeBackup(b, paired);
        } catch (err) { showToast(err.message, "err"); return; }
        if (!confirm(`Restore "${file.name}" into this hub?\n\n${lines.join("\n\n")}`)) return;
        setBusy(true);
        try { setResult(await restoreBackup(b)); showToast("Restore finished", "ok"); }
        catch (err) { showToast("Restore failed: " + err.message, "err"); }
        finally { setBusy(false); }
    }

    return (
        <Card title="Backup">
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                Device names, rules, Lua scripts and collections, as one file. {NOT_IN_BACKUP}{" "}
                After moving to a new board, pair the devices again, then restore: names and
                automations come back.
            </p>
            <div class="btn-strip">
                <button class="primary small" disabled={busy} onClick={doBackup}>Download backup</button>
                <button class="small" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>
                    Restore from file…
                </button>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={doRestore} />
            </div>
            {result && (
                <p class="field-hint" style="margin-top:8px">
                    Restored {result.names} names, {result.rules} rules, {result.scripts} scripts,{" "}
                    {result.collections} collections.
                    {result.skipped.length > 0 && <> Skipped: {result.skipped.join("; ")}.</>}
                </p>
            )}
            {status.full_backup && <FullBackup />}
        </Card>
    );
}

// The whole hub in one file the hub encrypts with this password: the Zigbee
// network with its keys, devices, rules, scripts, settings and sign-in.
function FullBackup() {
    const [pw, setPw]     = useState("");
    const [pw2, setPw2]   = useState("");
    const [busy, setBusy] = useState("");   // "download"
    const [run, setRun]   = useState(null); // the restore under way: {pct} | {restarting} | {late} | {err}
    const fileRef = useRef(null);
    const n = passwordBytes(pw);
    const pwOk = n >= 8 && n <= 63;

    async function download() {
        if (pw !== pw2) { showToast("The passwords don't match", "err"); return; }
        setBusy("download");
        try {
            const size = await downloadFullBackup(pw);
            showToast(`Full backup saved (${Math.round(size / 1024)} KB). It holds the network keys: keep it safe`, "ok");
        } catch (e) { showToast("Full backup failed: " + e.message, "err"); }
        finally { setBusy(""); }
    }

    async function restore(e) {
        const file = e.currentTarget.files && e.currentTarget.files[0];
        e.currentTarget.value = "";
        if (!file) return;
        if (!confirm(`Replace everything on this hub with "${file.name}"?\n\n` +
                     "The Zigbee network, devices, rules, scripts, settings and sign-in all come from the " +
                     "backup; what this hub holds now is lost.\n\n" +
                     "Keep the hub the backup came from switched off for good: two hubs running one network " +
                     "break it.\n\n" +
                     "The hub restarts to finish, in about a minute. Sign in with the backup's password if it " +
                     "differs.")) return;
        setRun({ pct: 0 });
        const stay = (ev) => { ev.preventDefault(); ev.returnValue = ""; };   // leaving now cancels the restore
        addEventListener("beforeunload", stay);
        let note;
        try {
            note = restoreNote(await restoreFullBackup(file, pw, (f) => setRun({ pct: Math.round(f * 100) })));
        } catch (err) {
            setRun({ err: err.message });
            return;
        } finally { removeEventListener("beforeunload", stay); }
        setRun({ restarting: true, note });
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        // With a note the page waits for the owner instead of reloading it away.
        if (await waitForRestart(hubUptime, { sleep, now: Date.now })) note ? setRun({ back: true, note }) : location.reload();
        else setRun({ late: true, note });
    }

    return (
        <>
            <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
            <p id="full-backup" class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                <b>Full backup:</b> the whole hub (the Zigbee network with its keys, devices, rules, scripts,
                settings and sign-in) as one file, encrypted with the password below. Restored on this hub or a
                new one, the devices keep working without pairing again.
            </p>
            <label class="login-field"><span>Backup password</span>
                <input type="password" value={pw} autocomplete="new-password" placeholder="8-63 characters"
                       onInput={(e) => setPw(e.currentTarget.value)} /></label>
            <label class="login-field"><span>Repeat password</span>
                <input type="password" value={pw2} autocomplete="new-password"
                       onInput={(e) => setPw2(e.currentTarget.value)} /></label>
            <div class="btn-strip">
                <button class="primary small" disabled={!!busy || !pwOk || !pw2} onClick={download}>
                    {busy === "download" ? "Preparing…" : "Download full backup"}
                </button>
                <button class="small" disabled={!!busy || !pwOk}
                        onClick={() => fileRef.current && fileRef.current.click()}>
                    Restore full backup…
                </button>
                <input ref={fileRef} type="file" accept=".zhacbak" hidden onChange={restore} />
            </div>
            <p class="field-hint" style="margin-top:6px">
                To restore, type the backup's password, then pick the file. A lost password cannot be recovered.
                The hub's page pauses for the seconds a download takes.
            </p>
            {/* No way out while it runs: no Close, Escape and the backdrop do nothing. */}
            <Modal open={!!run} title="Restoring the full backup"
                   footer={run?.err ? <button onClick={() => setRun(null)}>Close</button>
                         : run?.late || run?.back ? <button onClick={() => location.reload()}>Reload</button> : false}>
                <RestoreState run={run} />
                {run?.note && !run.err && <p class="field-hint">{run.note}</p>}
            </Modal>
        </>
    );
}

function RestoreState({ run }) {
    if (!run) return null;
    if (run.err) return <p>Restore failed: {run.err}</p>;
    if (run.late) return <p>The hub has not come back in 3 minutes. Check its power and network, then reload this page.</p>;
    if (run.back) return <p>The hub is back with the backup in place. Reload this page, and sign in with the backup's password if it asks.</p>;
    if (run.restarting) return (
        <>
            <p>The backup is on the hub. It is restarting to put it in place, usually within a minute;
               {run.note ? " this window says when it is back." : " this page reloads by itself when the hub is back."}</p>
            <Spinner label="Waiting for the hub…" />
        </>
    );
    return (
        <>
            <p>Sending the backup: the hub checks and writes it as it arrives. Keep this page open.</p>
            <div class="ota-progress" role="progressbar" aria-label="Restore progress"
                 aria-valuemin="0" aria-valuemax="100" aria-valuenow={run.pct}>
                <div class="ota-progress-bar" style={{ width: run.pct + "%" }} />
                <div class="ota-progress-label">{run.pct < 100 ? run.pct + " %" : "Checking the file…"}</div>
            </div>
        </>
    );
}

// ---------------------------------------------------------------------------
// Ethernet card — the wired build's replacement for the WiFi card. Read-only:
// the link comes up by itself (DHCP), so there is nothing to configure.
// ---------------------------------------------------------------------------
function EthernetCard() {
    const [net, setNet] = useState(null);
    useEffect(() => {
        call("net.status").then(setNet).catch(() => setNet({}));
    }, []);
    const n = net || {};
    const rows = [
        ["Link",     n.link_up ? `${n.speed_mbps || "?"} Mbit/s, ${n.duplex || "?"} duplex` : "down"],
        ["Address",  n.ip || "—"],
        ["Gateway",  n.gateway || "—"],
        ["Hostname", n.hostname ? n.hostname + ".local" : "—"],
        ["MAC",      n.mac || "—"],
    ];
    return (
        <Card title="Ethernet">
            {net == null ? "…" : (
                <table class="kv-table"><tbody>
                    {rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
                </tbody></table>
            )}
            <p class="field-hint">The address comes from your router (DHCP).</p>
        </Card>
    );
}

// ---------------------------------------------------------------------------
// Uplink selector + RainMaker card — chooses which cloud agent runs: none,
// the existing custom-MQTT gateway (MQTT card above), or the RainMaker
// bridge (Tasks 9-18, firmware side). RainMakerCard mirrors RemoteCard's
// poll-on-mount pattern below (setTimeout tick loop + `alive` flag) rather
// than a new mechanism — this project has flagged stacked-interval bugs
// before.
// ---------------------------------------------------------------------------

const UPLINK_OPTIONS = [
    { value: "none",        label: "None" },
    { value: "custom_mqtt", label: "Custom MQTT" },
    { value: "rainmaker",   label: "RainMaker" },
];

function uplinkLabel(v) {
    return UPLINK_OPTIONS.find(o => o.value === v)?.label || v;
}

function UplinkCard() {
    const [mode, setMode] = useState(null);      // null while loading
    const [loadErr, setLoadErr] = useState(false);
    const [rebootNotice, setRebootNotice] = useState(false);
    const [busy, setBusy] = useState(false);

    // uplinkGet() can race the WS handshake (client.js authenticates on
    // 'open' before any command is safe to send) and reject with "not
    // connected" — a fire-once fetch would then leave `mode` null forever
    // with the radios stuck disabled and no feedback. Retry on the same
    // recursive-setTimeout cadence RainMakerCard/RemoteCard use below so
    // this card self-heals the same way they do.
    useEffect(() => {
        let alive = true;
        let t;

        async function tick() {
            try {
                const res = await uplinkGet();
                if (alive) { setMode(res?.uplink ?? "none"); setLoadErr(false); }
            } catch (_) {
                if (alive) setLoadErr(true);
            }
            if (alive) t = setTimeout(tick, 5000);
        }

        tick();
        return () => { alive = false; clearTimeout(t); };
    }, []);

    function retryLoad() {
        uplinkGet().then(
            (res) => { setMode(res?.uplink ?? "none"); setLoadErr(false); },
            () => setLoadErr(true),
        );
    }

    async function change(next) {
        if (next === mode || busy) return;
        if (!confirm(`Switch cloud uplink to "${uplinkLabel(next)}"? The other connection stops.`)) return;
        setBusy(true);
        try {
            const res = await uplinkSet(next);
            setMode(res?.uplink ?? next);
            setRebootNotice(!!res?.reboot_required);
            showToast("Uplink set to " + uplinkLabel(res?.uplink ?? next), "ok");
        } catch (e) {
            showToast("Failed: " + e.message, "err");
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Card title="Uplink">
                <div class="theme-radio-group" role="radiogroup" aria-label="Cloud uplink">
                    {UPLINK_OPTIONS.map((o) => (
                        <label key={o.value} class="theme-radio">
                            <input
                                type="radio"
                                name="uplink"
                                value={o.value}
                                checked={mode === o.value}
                                disabled={busy || mode === null}
                                onChange={() => change(o.value)}
                            />
                            <span class="theme-radio-label">{o.label}</span>
                        </label>
                    ))}
                </div>
                {mode === null && (
                    loadErr ? (
                        <div class="field-hint" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--danger)">
                            <span>Couldn't read uplink setting.</span>
                            <button type="button" class="small" onClick={retryLoad}>Retry</button>
                        </div>
                    ) : (
                        <p class="muted" style="font-size:var(--text-xs)">Loading current setting…</p>
                    )
                )}
                <p class="field-hint">
                    Only one cloud uplink runs at a time. Switching stops the other connection.
                </p>
                {rebootNotice && (
                    <div class="field-hint" style="margin-top:8px;color:var(--warn)">
                        Reboot required to fully stop the RainMaker agent — the SDK can't be
                        de-initialised at runtime, so it keeps running in the background until
                        the device reboots.
                    </div>
                )}
            </Card>
            {mode === "rainmaker" && <RainMakerCard />}
        </>
    );
}

const RAINMAKER_STATE_BADGE = {
    disabled:     { kind: null,   label: "Disabled" },
    init_claim:   { kind: "warn", label: "Claiming node…" },
    connecting:   { kind: "warn", label: "Connecting" },
    unassociated: { kind: "warn", label: "Unassociated" },
    ready:        { kind: "ok",   label: "Ready" },
    backoff:      { kind: "warn", label: "Retrying…" },
    claim_failed: { kind: "err",  label: "Claim failed" },
};

function RainMakerStateBadge({ state }) {
    const entry = RAINMAKER_STATE_BADGE[state] || { kind: null, label: state || "—" };
    if (!entry.kind) return <span class="muted">{entry.label}</span>;
    return <Badge kind={entry.kind}>{entry.label}</Badge>;
}

// 32 hex chars (128 bits) of node-mapping secret for the one-click flow
// below. crypto.getRandomValues, never Math.random — this value round-trips
// through both the node (rainmaker.assoc.set, WS) and Espressif's cloud
// (nodes/mapping PUT) as the shared secret proving the mapping request is
// legitimate.
function randomHex32() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function RainMakerCard() {
    const [st, setSt] = useState(null);           // rainmaker.status response
    const [userId, setUserId] = useState("");
    const [secret, setSecret] = useState("");
    const [assocBusy, setAssocBusy] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);

    // One-click cloud connect/disconnect — design doc §10 "Onboarding v2 /
    // Flow A" (connect) and its "Disconnect (unlink account)" counterpart.
    // Connect and Disconnect share this email/password/token handling
    // because both need a fresh sign-in (the token is never kept around) —
    // only one of the two forms below is ever visible at a time, so sharing
    // is safe. The password only ever lives in this component's state, only
    // for as long as it takes to sign in to Espressif; the RainMaker token
    // lives only in a local variable inside doCloudConnect/doCloudDisconnect
    // below (never React state, so it never even reaches a re-render or
    // devtools inspector), discarded the moment the mapping/unmapping call
    // finishes. Neither is ever written to localStorage, sent to the node,
    // or logged.
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [connecting, setConnecting] = useState(false);
    const [step, setStep] = useState("");
    const [connectError, setConnectError] = useState(null);
    const [connectedEmail, setConnectedEmail] = useState(null);
    const unmountedRef = useRef(false);

    useEffect(() => {
        let alive = true;
        let t;

        async function tick() {
            try {
                const res = await rainmakerStatus();
                if (alive) setSt(res);
            } catch (_) {}
            if (alive) t = setTimeout(tick, 5000);
        }

        tick();
        return () => { alive = false; clearTimeout(t); };
    }, []);

    // Belt-and-braces: drop the password on unmount too (navigating away
    // mid-flow), on top of the clears already in doCloudConnect below.
    useEffect(() => {
        unmountedRef.current = false;
        return () => { unmountedRef.current = true; setPassword(""); };
    }, []);

    async function copyNodeId() {
        const ok = await copyText(st?.node_id || "");
        showToast(ok ? "Node ID copied" : "Clipboard unavailable — select and copy manually", ok ? "ok" : "err");
    }

    async function doAssoc(e) {
        e.preventDefault();
        if (!userId.trim() || !secret.trim() || assocBusy) return;
        setAssocBusy(true);
        const ok = await withToast(
            () => rainmakerAssoc(userId.trim(), secret.trim()),
            "Association saved — claiming node…", "Association failed");
        setAssocBusy(false);
        if (ok === SUCCESS) setSecret("");
    }

    // Bounded recursive-setTimeout wait for rainmaker.status to report
    // "ready" after the cloud mapping call — the same idiom as the poll
    // above (and RemoteCard's), just wrapped as a promise so
    // doCloudConnect() can await it inline. Deliberately NOT a second
    // ongoing setInterval: it self-terminates on success, on timeout, or if
    // the card unmounts, and it feeds the same `st` state the badge/dl
    // above already render from.
    function waitForReady(maxAttempts = 24) { // 24 * 5s ≈ 2 min
        return new Promise((resolve, reject) => {
            let attempts = 0;
            function tick() {
                if (unmountedRef.current) { reject(new Error("cancelled")); return; }
                rainmakerStatus().then((res) => {
                    if (unmountedRef.current) { reject(new Error("cancelled")); return; }
                    setSt(res);
                    if (res?.state === "ready") { resolve(res); return; }
                    attempts += 1;
                    if (attempts >= maxAttempts) {
                        reject(new Error("Timed out waiting for the node to confirm — check its status below"));
                        return;
                    }
                    setTimeout(tick, 5000);
                }).catch(() => {
                    attempts += 1;
                    if (unmountedRef.current || attempts >= maxAttempts) {
                        reject(new Error("Timed out waiting for the node to confirm — check its status below"));
                        return;
                    }
                    setTimeout(tick, 5000);
                });
            }
            tick();
        });
    }

    // Disconnect's counterpart to waitForReady, inverted: after the unmap
    // call succeeds, the cloud pushes MAPPING_RESET to the node
    // asynchronously, so the flip away from "ready" can lag a few seconds.
    // Unlike waitForReady this never rejects — the unmap call already
    // succeeded by the time this runs, so a slow status flip is "still
    // working," not a failure. Resolves true if the flip was observed
    // before the bound, false on timeout (or if polling itself keeps
    // erroring), so the caller can report success either way and just vary
    // the message.
    function waitForUnassociated(maxAttempts = 24) { // 24 * 5s ≈ 2 min
        return new Promise((resolve) => {
            let attempts = 0;
            function tick() {
                if (unmountedRef.current) { resolve(false); return; }
                rainmakerStatus().then((res) => {
                    if (unmountedRef.current) { resolve(false); return; }
                    setSt(res);
                    if (res?.state !== "ready") { resolve(true); return; }
                    attempts += 1;
                    if (attempts >= maxAttempts) { resolve(false); return; }
                    setTimeout(tick, 5000);
                }).catch(() => {
                    attempts += 1;
                    if (unmountedRef.current || attempts >= maxAttempts) { resolve(false); return; }
                    setTimeout(tick, 5000);
                });
            }
            tick();
        });
    }

    async function doCloudConnect(e) {
        e.preventDefault();
        if (connecting || !email.trim() || !password) return;
        if (!st?.node_id) { showToast("Node ID not loaded yet — wait a moment and retry", "err"); return; }

        setConnecting(true);
        setConnectError(null);
        const signInEmail = email.trim();
        let token = null;
        try {
            setStep("Signing in…");
            const login = await rmCloudLogin(signInEmail, password);
            token = login.token;
            setPassword("");                          // no longer needed past this point

            const { userId: cloudUserId } = await rmCloudUser(token);

            setStep("Linking hub…");
            const nodeSecret = randomHex32();
            await rainmakerAssoc(cloudUserId, nodeSecret);
            await rmCloudMap(st.node_id, nodeSecret, token);

            setStep("Waiting for confirmation…");
            await waitForReady();

            if (unmountedRef.current) return;
            setConnectedEmail(signInEmail);
            setEmail("");
            showToast("RainMaker account connected", "ok");
        } catch (err) {
            if (!unmountedRef.current) {
                const msg = err?.message || String(err);
                setConnectError(msg);
                showToast("Connect failed: " + msg, "err");
            }
        } finally {
            token = null;
            if (!unmountedRef.current) { setConnecting(false); setStep(""); }
            setPassword("");
        }
    }

    // Reverse of doCloudConnect — design doc §10 "Disconnect (unlink
    // account)". Unlinking removes the user-node mapping only: the node
    // stays self-claimed and connected to RainMaker's cloud (same state as
    // a freshly-claimed node), and the exposed-device set in NVS is left
    // alone, so reconnecting later restores the same device selections. We
    // don't keep the RainMaker token, so unlinking re-authenticates with
    // the password exactly like connecting did — same fields, same
    // never-store handling, same clear-on-finally.
    async function doCloudDisconnect(e) {
        e.preventDefault();
        if (connecting || !email.trim() || !password) return;
        if (!st?.node_id) { showToast("Node ID not loaded yet — wait a moment and retry", "err"); return; }
        if (!confirm("Unlink this hub from your RainMaker account? It will disappear from the RainMaker app. Your device selections and the RainMaker uplink are kept — reconnect anytime.")) return;

        setConnecting(true);
        setConnectError(null);
        const signInEmail = email.trim();
        let token = null;
        try {
            setStep("Signing in…");
            const login = await rmCloudLogin(signInEmail, password);
            token = login.token;
            setPassword("");                          // no longer needed past this point

            setStep("Unlinking…");
            await rmCloudUnmap(st.node_id, token);

            setStep("Finishing…");
            const confirmed = await waitForUnassociated();

            if (unmountedRef.current) return;
            setConnectedEmail(null);
            setEmail("");
            showToast(confirmed
                ? "Disconnected from RainMaker account."
                : "Unlinked — the hub may take a moment to update.", "ok");
        } catch (err) {
            if (!unmountedRef.current) {
                const msg = err?.message || String(err);
                setConnectError(msg);
                showToast("Disconnect failed: " + msg, "err");
            }
        } finally {
            token = null;
            if (!unmountedRef.current) { setConnecting(false); setStep(""); }
            setPassword("");
        }
    }

    const state = st?.state;
    // Task 21 fix: claim_failed used to fall into needsAssoc too, showing
    // the association form with its submit button relabeled "Retry" — but
    // rainmaker_gw_assoc_start() (firmware) unconditionally rejects with
    // ESP_ERR_INVALID_STATE while claim_failed (no live agent to hand a
    // mapping request to; see rainmaker_gw.h's own doc comment), so that
    // button could never succeed. Association only makes sense once a
    // claim has actually gone through, i.e. unassociated.
    const needsAssoc = state === "unassociated";
    const claimFailed = state === "claim_failed";
    // Disconnect's counterpart to needsAssoc. "ready" from the node poll is
    // the authoritative signal; connectedEmail (set right when a Connect
    // finishes) covers the brief window before the next poll tick lands,
    // but never wins over an authoritative "unassociated" status (e.g. the
    // node was unmapped from the app itself) — needsAssoc and isConnected
    // must never both be true.
    const isConnected = state === "ready" || (!!connectedEmail && !needsAssoc);

    return (
        <Card title="RainMaker">
            <div style="margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <RainMakerStateBadge state={state} />
            </div>
            {connectedEmail && (
                <p class="field-hint" style="color:var(--success);margin-bottom:10px">
                    Connected as {connectedEmail}
                </p>
            )}
            <dl class="info-dl">
                <dt>Node ID</dt>
                <dd style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <code class="mono">{st?.node_id || "—"}</code>
                    {st?.node_id && (
                        <button type="button" class="small" onClick={copyNodeId}>Copy</button>
                    )}
                </dd>
                <dt>Devices bridged</dt>
                <dd>{st?.devices ?? "—"}</dd>
            </dl>

            {needsAssoc && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <p class="field-hint">
                        Sign in with your RainMaker account to link this hub — no CLI needed.
                        Sign-in goes straight to Espressif over HTTPS; ZHAC never sees or stores
                        your password.
                    </p>
                    <form onSubmit={doCloudConnect}>
                        <label>Email / username
                            <input type="email" value={email} autocomplete="username"
                                   disabled={connecting}
                                   onInput={(e) => setEmail(e.currentTarget.value)} />
                        </label>
                        <label>Password
                            <input type="password" value={password} autocomplete="current-password"
                                   disabled={connecting}
                                   onInput={(e) => setPassword(e.currentTarget.value)} />
                        </label>
                        <button type="submit" class="primary small" disabled={connecting}>
                            {connecting ? (step || "Connecting…") : "Connect RainMaker account"}
                        </button>
                    </form>
                    {connectError && !connecting && (
                        <p class="field-hint" style="color:var(--danger)">{connectError}</p>
                    )}

                    <div style="margin-top:14px">
                        <button type="button" class="small" onClick={() => setAdvancedOpen(v => !v)}>
                            {advancedOpen ? "Hide advanced" : "Advanced — enter credentials manually (CLI)"}
                        </button>
                    </div>
                    {advancedOpen && (
                        <>
                            <p class="field-hint" style="margin-top:10px">
                                Run <code class="mono">test --addnode &lt;node_id&gt;</code> from the
                                RainMaker CLI using the Node ID above, then paste the resulting user ID
                                and secret here. Use this if your account has MFA enabled or the
                                one-click sign-in above doesn't work.
                            </p>
                            <form onSubmit={doAssoc}>
                                <label>User ID
                                    <input type="text" value={userId} autocomplete="off"
                                           onInput={(e) => setUserId(e.currentTarget.value)} />
                                </label>
                                <label>Secret
                                    <input type="password" value={secret} autocomplete="off"
                                           onInput={(e) => setSecret(e.currentTarget.value)} />
                                </label>
                                <button type="submit" class="primary small" disabled={assocBusy}>
                                    {assocBusy ? "Associating…" : "Associate"}
                                </button>
                            </form>
                        </>
                    )}
                </>
            )}
            {isConnected && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <p class="field-hint">
                        Sign in again to unlink this hub from your RainMaker account — we don't
                        keep your password or the RainMaker token, so unlinking needs a fresh
                        sign-in, same as connecting did.
                    </p>
                    <form onSubmit={doCloudDisconnect}>
                        <label>Email / username
                            <input type="email" value={email} autocomplete="username"
                                   disabled={connecting}
                                   onInput={(e) => setEmail(e.currentTarget.value)} />
                        </label>
                        <label>Password
                            <input type="password" value={password} autocomplete="current-password"
                                   disabled={connecting}
                                   onInput={(e) => setPassword(e.currentTarget.value)} />
                        </label>
                        <button type="submit" class="secondary small" disabled={connecting}>
                            {connecting ? (step || "Disconnecting…") : "Disconnect"}
                        </button>
                    </form>
                    {connectError && !connecting && (
                        <p class="field-hint" style="color:var(--danger)">{connectError}</p>
                    )}
                </>
            )}
            {claimFailed && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <div class="field-hint" style="color:var(--danger)">
                        Node claim failed — the device could not register with the RainMaker
                        cloud. Check the device log for the specific reason. Claiming only runs
                        once at startup, so reboot the device to retry; association becomes
                        available again only after a successful claim.
                    </div>
                </>
            )}
        </Card>
    );
}

// ---------------------------------------------------------------------------
// Remote card — §5.6
// ---------------------------------------------------------------------------

const STATE_BADGE = {
    DISABLED:        { kind: null,   label: "Disabled" },
    IDLE_NO_WIFI:    { kind: "warn", label: "No WiFi" },
    CONNECTING:      { kind: "warn", label: "Connecting" },
    AUTHENTICATING:  { kind: "warn", label: "Authenticating" },
    READY:           { kind: "ok",   label: "Connected" },
    BACKOFF:         { kind: "warn", label: "Reconnecting" },
};

function RemoteStateBadge({ state }) {
    const entry = STATE_BADGE[state] || { kind: null, label: state || "—" };
    if (!entry.kind) return <span class="muted">{entry.label}</span>;
    return <Badge kind={entry.kind}>{entry.label}</Badge>;
}

function RemoteCard({ d, write }) {
    const [url,      setUrl]      = useState("");
    const [token,    setToken]    = useState("");
    const [deviceId, setDeviceId] = useState("");
    const [st,       setSt]       = useState(null);   // remote.status response

    useEffect(() => {
        let alive = true;
        let t;

        async function tick() {
            try {
                const res = await call("remote.status");
                if (alive) setSt(res);
            } catch (_) {}
            if (alive) t = setTimeout(tick, 5000);
        }

        tick();
        return () => { alive = false; clearTimeout(t); };
    }, []);

    async function doConnect() {
        try {
            await call("remote.connect", { url, token, device_id: deviceId });
            showToast("Remote connect requested", "ok");
        } catch (e) { showToast("Connect failed: " + e.message, "err"); }
    }

    async function doDisconnect() {
        try {
            await call("remote.disconnect", { forget: false });
            showToast("Disconnected", "ok");
        } catch (e) { showToast("Disconnect failed: " + e.message, "err"); }
    }

    async function doForget() {
        if (!confirm("Forget remote credentials and disconnect?")) return;
        try {
            await call("remote.disconnect", { forget: true });
            showToast("Credentials forgotten", "ok");
        } catch (e) { showToast("Failed: " + e.message, "err"); }
    }

    return (
        <Card title="Remote">
            <label>URL
                <input type="text" value={url} placeholder="wss://example.com/zhac"
                       autocomplete="off"
                       onInput={(e) => setUrl(e.currentTarget.value)} />
            </label>
            <label>Token
                <input type="password" value={token} placeholder="(paste token)"
                       autocomplete="off"
                       onInput={(e) => setToken(e.currentTarget.value)} />
            </label>
            <label>Device ID <span class="muted" style="font-weight:normal;font-size:var(--text-xs)">(optional — defaults to base MAC)</span>
                <input type="text" value={deviceId} placeholder="leave blank to use base MAC"
                       autocomplete="off"
                       onInput={(e) => setDeviceId(e.currentTarget.value)} />
            </label>
            <div class="btn-strip" style="margin-top:8px">
                <button class="primary small" onClick={doConnect}>Connect</button>
                <button class="secondary small" onClick={doDisconnect}>Disconnect</button>
                <button class="danger small" onClick={doForget}>Forget credentials</button>
            </div>
            {d.remote_level !== undefined && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <label>Cloud control
                        <select value={d.remote_level}
                                onChange={(e) => write(levelPatch(e.currentTarget.value), cloudLevelToast(e.currentTarget.value))}>
                            {CLOUD_LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                        </select>
                    </label>
                </>
            )}
            {d.remote_alarm !== undefined && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <ToggleRow label="Allow the cloud to disarm the alarm"
                               checked={!!d.remote_alarm}
                               style=";min-height:44px;margin-bottom:0"
                               onChange={(v) => write(alarmPatch(v),
                                   v ? "The cloud may disarm the alarm" : "The cloud may not disarm the alarm")} />
                    <p class="field-hint" style="margin:0 0 4px;line-height:1.45">{ALARM_HINT}</p>
                </>
            )}
            {d.remote_scripts !== undefined && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <ToggleRow label="Allow script changes from the cloud"
                               checked={!!d.remote_scripts}
                               style=";min-height:44px;margin-bottom:0"
                               onChange={(v) => write({ remote_scripts: v },
                                   v ? "Script changes from the cloud are allowed" : "Script changes from the cloud are off")} />
                    <p class="field-hint" style="margin:0 0 4px;line-height:1.45">
                        When on, people with Owner or Admin access to this hub in ZHAC Cloud can save, run and restart
                        Lua scripts, and restart the hub. Only this page can turn it on.
                    </p>
                </>
            )}
            {d.log_to_cloud !== undefined && (
                <LogToCloud level={d.log_to_cloud} st={st} write={write} />
            )}
            {st && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <dl class="info-dl">
                        <dt>State</dt>
                        <dd><RemoteStateBadge state={st.state} /></dd>
                        <dt>Connected since</dt>
                        <dd>{st.connected_since ? fmtSince(st.connected_since) : "—"}</dd>
                        <dt>Last event</dt>
                        <dd>{st.last_event_at ? fmtSince(st.last_event_at) : "—"}</dd>
                        <dt>RTT</dt>
                        <dd>{st.rtt_ms != null ? st.rtt_ms + " ms" : "—"}</dd>
                        <dt>TX drops</dt>
                        <dd>{st.tx_drops ?? "—"}</dd>
                        <dt>Auth fails</dt>
                        <dd>{st.auth_fails ?? "—"}</dd>
                    </dl>
                </>
            )}
        </Card>
    );
}

// Settings → Remote → "Log to cloud" (spec 2026-10-06 cloud logs §3.1). Off by default; switching on picks
// Warnings. Only this page can change it: the cloud relay refuses the key (local_only). The counters come from
// the card's own 5 s remote.status poll; status itself is only re-read after a write.
function LogToCloud({ level, st, write }) {
    const on = !!level && level !== "off";
    return (
        <>
            <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
            <ToggleRow label="Log to cloud"
                       checked={on}
                       style=";min-height:44px;margin-bottom:0"
                       onChange={(v) => write({ log_to_cloud: v ? "warnings" : "off" }, levelToast(v ? "warnings" : "off", true))} />
            <p class="field-hint" style="margin:0 0 4px;line-height:1.45">
                Sends this hub's log lines to ZHAC Cloud, where the owner and admins can read them. Only this page can
                turn it on.
            </p>
            {on && (
                <div class="log-levels" role="radiogroup" aria-label="Log to cloud level">
                    {LOG_LEVELS.map((l) => (
                        <label key={l.id} class={"log-level" + (level === l.id ? " checked" : "")}>
                            <input type="radio" name="log-level" value={l.id} checked={level === l.id}
                                   onChange={() => write({ log_to_cloud: l.id }, levelToast(l.id, false))} />
                            <span><b>{l.name}</b> <span class="muted">{l.meaning}</span></span>
                        </label>
                    ))}
                </div>
            )}
            {on && st && st.log_sent !== undefined && (
                <p class="field-hint" style="margin:10px 0 0">{countersText(st.log_sent, st.log_dropped)}</p>
            )}
        </>
    );
}

// ---------------------------------------------------------------------------

// "Stream metrics to MQTT": the Info page's Resources figures on
// <root>/bridge/metrics, plus Home Assistant sensors on the hub while discovery
// is on. Needs Metrics and the MQTT client, which the firmware checks again;
// the interval is 1-60 s here and clamped there too.
function MetricsMqttRows({ d, write }) {
    const [secs, setSecs] = useState("");
    useEffect(() => {
        if (d.metrics_mqtt_interval_s != null) setSecs(String(d.metrics_mqtt_interval_s));
    }, [d.metrics_mqtt_interval_s]);
    const missing = [!d.metrics_enabled && "Metrics", !d.mqtt_enabled && "MQTT"].filter(Boolean);
    return (
        <>
            <ToggleRow label="Stream metrics to MQTT"
                       checked={!!d.metrics_mqtt_enabled}
                       disabled={missing.length > 0 && !d.metrics_mqtt_enabled}
                       onChange={(v) => write({ metrics_mqtt_enabled: v })} />
            <p class="field-hint" style="margin:-4px 0 8px">
                {missing.length
                    ? `Needs ${missing.join(" and ")} turned on.`
                    : `To ${d.mqtt_root_topic || "zhac"}/bridge/metrics${d.ha_discovery ? ", with Home Assistant sensors on the hub" : ""}.`}
            </p>
            <label>Metrics interval, seconds (1–60)
                <input type="number" min="1" max="60" step="1" value={secs}
                       onInput={(e) => setSecs(e.currentTarget.value)} />
            </label>
            <button class="small" style="margin-bottom:8px" disabled={!secs}
                    onClick={() => {
                        const s = Math.min(60, Math.max(1, Math.round(Number(secs))));
                        setSecs(String(s));
                        write({ metrics_mqtt_interval_s: s }, `Metrics every ${s} s`);
                    }}>
                Save interval
            </button>
        </>
    );
}

// Weak-link flags (R8): the limits behind the "weak link" badge. The hub holds and checks them (status.link_thresholds,
// settings.set link_thresholds): this sends the numbers that changed and shows the hub's refusal as it is.
function WeakLinkCard({ limits }) {
    const [edits, setEdits] = useState({});   // only what was typed: the rest shows what the hub holds
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const shown = (key) => edits[key] ?? String(limits[key]);
    async function save() {
        setErr("");
        let patch;
        try { patch = thresholdPatch(limits, Object.fromEntries(THRESHOLD_FIELDS.map((f) => [f.key, shown(f.key)]))); }
        catch (e) { setErr(e.message); return; }
        if (!patch) { showToast("Nothing changed", "ok"); return; }
        setBusy(true);
        try {
            await call("settings.set", patch);
            showToast("Saved", "ok");
            await bootstrapStatus().catch(() => {});
            setEdits({});
        } catch (e) { setErr(e.message); }   // the hub's own words; what was typed stays, to be corrected
        finally { setBusy(false); }
    }
    return (
        <Card title="Weak-link flags">
            <p class="field-hint" style="margin:0 0 8px">
                A device gets a "weak link" badge when it passes one of these limits. 0 turns a flag off. The two signal limits
                apply to devices the hub hears directly: a device behind a relay is judged by its relay's own flag.
            </p>
            {THRESHOLD_FIELDS.map((f) => (
                <label key={f.key}>{f.label}
                    <input type="number" step="1" value={shown(f.key)}
                           onInput={(e) => setEdits((v) => ({ ...v, [f.key]: e.currentTarget.value }))} />
                    <span class="field-hint" style="display:block">Allowed: {f.range}</span>
                </label>
            ))}
            {err && <p class="error-text" role="alert">{err}</p>}
            <button class="primary small" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        </Card>
    );
}

// Restart hub — WS `system.restart` (firmware advertises it via
// status.restart; older firmware without the command just doesn't get this
// button, see the `d.restart` guard above). Nothing is erased. "restarting"
// -> "back" is driven by the header's own connected flag (ui.value.connected,
// same one app.jsx's WS dot reads): the socket drops when the hub actually
// restarts and ws/client.js auto-reconnects, so seeing it come back up after
// having gone down is proof the reboot happened, not just that the call
// returned.
function RestartHubButton() {
    const [state, setState] = useState("idle");   // idle | restarting | back
    const sawDown = useRef(false);
    const connected = ui.value.connected;

    useEffect(() => {
        if (state !== "restarting") return;
        if (!connected) { sawDown.current = true; return; }
        if (sawDown.current) { sawDown.current = false; setState("back"); }
    }, [connected, state]);

    useEffect(() => {
        if (state !== "back") return;
        const t = setTimeout(() => setState("idle"), 4000);
        return () => clearTimeout(t);
    }, [state]);

    async function doRestart() {
        if (!confirm("Restart the hub now? Devices stay paired; it's back in about 10 seconds.")) return;
        try { await call("system.restart"); }
        catch (e) { showToast("Restart failed: " + e.message, "err"); return; }
        sawDown.current = false;
        setState("restarting");
    }

    return (
        <button type="button" class="secondary small" disabled={state !== "idle"} onClick={doRestart}>
            {state === "restarting" ? "Restarting…" : state === "back" ? "Hub is back" : "Restart hub"}
        </button>
    );
}

// Bearer token is rendered masked by default so a passing glance / a
// DevTools screenshot doesn't leak it. Reveal is opt-in and per-mount —
// no signal/store state, so navigating away re-masks. Copy goes through
// utils/clipboard.js, which falls back off the Clipboard API on the
// hub's plain-HTTP origin instead of just failing.
function ApiTokenRow({ token }) {
    const [shown, setShown] = useState(false);
    async function copy() {
        const ok = await copyText(token);
        showToast(ok ? "Token copied" : "Clipboard unavailable — reveal + copy manually", ok ? "ok" : "err");
    }
    return (
        <div class="field-hint" style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span>API token:</span>
            <code class="mono">{shown ? token : "•".repeat(12)}</code>
            <button type="button" class="small"
                    onClick={() => setShown(v => !v)}>
                {shown ? "Hide" : "Show"}
            </button>
            <button type="button" class="small" onClick={copy}>Copy</button>
            <button type="button" class="small" onClick={() => {
                try { localStorage.setItem("zhac_token", token); } catch (_) {}
                showToast("Token saved to this browser — reconnecting", "ok");
                setTimeout(() => location.reload(), 400);
            }}>Use here</button>
        </div>
    );
}

// Change the admin password (POST /api/auth/password). Requires the current
// password (token possession alone must not be enough to change it) and
// rotates the API token on success, signing every OTHER browser out; this
// browser re-saves the fresh token from the response and reloads.
function ChangePasswordCard() {
    const [cur, setCur]         = useState("");
    const [next, setNext]       = useState("");
    const [confirm, setConfirm] = useState("");
    const [busy, setBusy]       = useState(false);

    async function change() {
        if (busy) return;
        if (next.length < 8 || next.length > 63) {
            showToast("New password must be 8-63 characters", "err"); return;
        }
        if (next !== confirm) {
            showToast("Passwords don't match", "err"); return;
        }
        setBusy(true);
        let tok = "";
        try { tok = localStorage.getItem("zhac_token") || ""; } catch (_) {}
        let r;
        try {
            r = await fetch("/api/auth/password", {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Api-Key": tok },
                body: JSON.stringify({ current: cur, new: next }),
            });
        } catch (_) {
            setBusy(false); showToast("Device unreachable", "err"); return;
        }
        setBusy(false);
        if (r.status === 401) { showToast("Current password is wrong", "err"); return; }
        if (r.status === 429) { showToast("Too many wrong passwords — wait a minute, then try again", "err"); return; }
        if (!r.ok)            { showToast("Change failed (" + r.status + ")", "err"); return; }
        const data = await r.json().catch(() => null);
        if (data && data.token) {
            try { localStorage.setItem("zhac_token", data.token); } catch (_) {}
        }
        showToast("Password changed — reconnecting", "ok");
        setTimeout(() => location.reload(), 400);
    }

    return (
        <Card title="Admin password">
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                Used to sign in to this WebUI. Changing it signs out every
                other browser and rotates the API token.
            </p>
            <label class="login-field"><span>Current password</span>
                <input type="password" value={cur} autocomplete="current-password"
                       onInput={(e) => setCur(e.currentTarget.value)} /></label>
            <label class="login-field"><span>New password</span>
                <input type="password" value={next} autocomplete="new-password"
                       placeholder="8-63 characters"
                       onInput={(e) => setNext(e.currentTarget.value)} /></label>
            <label class="login-field"><span>Confirm new password</span>
                <input type="password" value={confirm} autocomplete="new-password"
                       onInput={(e) => setConfirm(e.currentTarget.value)} /></label>
            <button class="primary small" disabled={busy || !next || !confirm}
                    onClick={change}>{busy ? "Saving…" : "Change password"}</button>
        </Card>
    );
}

// F19 (FINDINGS.md): the browser keeps the bearer token in
// localStorage.zhac_token; ws/client.js reads it on every (re)connect and
// the REST helper sends it as the X-Api-Key header. This row is the only
// place that SETS it, and it stays reachable while unauthenticated so the
// first-boot bootstrap works: the operator reads the token from the serial
// console (printed once at first boot), pastes it here, hits Save. Saving
// reloads the page so the WebSocket re-handshakes with the new token.
function ApiTokenSetupRow() {
    const [val, setVal] = useState("");
    let saved = "";
    try { saved = localStorage.getItem("zhac_token") || ""; } catch (_) {}
    function save() {
        const t = val.trim();
        if (!t) { showToast("Paste a token first", "err"); return; }
        try { localStorage.setItem("zhac_token", t); } catch (_) {}
        showToast("Token saved — reconnecting", "ok");
        setTimeout(() => location.reload(), 400);
    }
    function clearTok() {
        try { localStorage.removeItem("zhac_token"); } catch (_) {}
        showToast("Token cleared — reconnecting", "ok");
        setTimeout(() => location.reload(), 400);
    }
    return (
        <div class="field-hint" style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span>This browser's token:</span>
            <code class="mono">{saved ? "saved ✓" : "not set"}</code>
            <input type="password" value={val} placeholder="paste API token"
                   onInput={(e) => setVal(e.currentTarget.value)}
                   style="flex:1;min-width:160px" />
            <button type="button" class="small" onClick={save}>Save</button>
            <button type="button" class="small" onClick={clearTok}>Clear</button>
        </div>
    );
}
