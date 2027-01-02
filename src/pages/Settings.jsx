// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings: WiFi status/scan/connect/forget, MQTT, Zigbee network, misc toggles,
// OTA inputs, danger-zone reset. Every action maps to a WS command.
import { useEffect, useRef, useState } from "preact/hooks";
import { call } from "../ws/client.js";
import { status, lendBrowserClock, bootstrapStatus, onLinux } from "../stores/status.js";
import { ZONE_NAMES, posixFor, zoneLabel, browserZone, pickZone } from "../tz.js";
import { ui, showToast, navigate, themeMode, setTheme } from "../stores/ui.js";
import { Card } from "../components/Card.jsx";
import { IoCard } from "./IoCard.jsx";
import { EthernetCard } from "./EthernetCard.jsx";
import { ModesCard } from "./ModesCard.jsx";
import { ZigbeeCard } from "./ZigbeeCard.jsx";
import { SoundCard } from "./SoundCard.jsx";
import { HubsCard } from "./HubsCard.jsx";
import { PanelsCard } from "./PanelsCard.jsx";
import { VpnCard } from "./VpnCard.jsx";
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
import { t, tx, msg, LANGS, language, setLanguage } from "../i18n.js";

async function chooseLanguage(id) {
    try { await setLanguage(id); } catch {
        // Nothing changed, so nothing draws the radios again: put the mark back by hand.
        const now = document.querySelector(`input[name="lang"][value="${language()}"]`);
        if (now) now.checked = true;
        showToast(t("The language file did not load. Reload the page and try again."), "err");
    }
}

// Why a hub on Linux could not join the network it was given.
function wifiError(error) {
    switch (error) {
        case "password":  return t("The hub could not join the network: the password is wrong.");
        case "not_found": return t("The hub could not join the network: it is not in reach.");
        case "failed":    return t("The hub could not join the network.");
        default:          return null;
    }
}

export function SettingsPage() {
    const d = status.value || {};
    const loaded = d.uptime != null;   // the first status has landed
    // A hub with a Wi-Fi co-processor (P4 test variant), or on Linux with
    // ZHAC_WIFI, shows the WiFi card beside Ethernet. Forgetting does not reboot.
    const hostedWifi = d.wifi_hosted === true;

    // Time ----------------------------------------------------------------
    const [ntp, setNtp] = useState("");
    useEffect(() => { if (d.ntp_server != null) setNtp((typed) => typed || d.ntp_server); }, [d.ntp_server]);
    // Timezone, on firmwares that report `timezone`: undefined until status
    // lands, null for a string set some other way (Save leaves it alone).
    const [zone, setZone] = useState(undefined);
    useEffect(() => {
        if (d.timezone != null) setZone((chosen) => chosen === undefined ? pickZone(d.timezone, browserZone()) : chosen);
    }, [d.timezone]);

    // Where the hub is, for rules at sunrise and sunset: null until status lands, undefined on a firmware without it.
    const [place, setPlace] = useState(null);
    useEffect(() => { if (d.location != null) setPlace((typed) => typed ?? d.location); }, [d.location]);
    const placeBad = !!place?.trim() && !/^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(place);

    // Which hosts rules and scripts may call: null until status lands, undefined on a firmware without it.
    const [hosts, setHosts] = useState(null);
    useEffect(() => { if (d.http_allow != null) setHosts((typed) => typed ?? d.http_allow); }, [d.http_allow]);

    async function useThisClock() {
        const ok = await lendBrowserClock();
        showToast(ok ? t("Hub clock set from this device") : t("The hub did not take the time"),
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
    useEffect(() => { if (hostedWifi) loadWifi(); }, [hostedWifi]);

    async function doScan() {
        setScanning(true);
        try {
            const res = await call("wifi.scan");
            setNets(res?.networks || []);
        } catch (e) { showToast(t("Scan failed: {error}", { error: e.message }), "err"); }
        finally { setScanning(false); }
    }
    async function doConnect(e) {
        e.preventDefault();
        try {
            await call("wifi.connect", { ssid, pass });
            showToast(t("Connecting…"), "ok");
            for (const ms of [8000, 30000]) setTimeout(loadWifi, ms);   // no reboot: show the outcome
        }
        catch (e) { showToast(t("Connect failed: {error}", { error: e.message }), "err"); }
    }
    async function doForget() {
        if (!confirm(t("Forget the WiFi network?"))) return;
        try {
            await call("wifi.disconnect");
            showToast(t("Forgotten"), "ok");
            loadWifi();
        }
        catch (e) { showToast(t("Failed: {error}", { error: e.message }), "err"); }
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
        try { await call("settings.set", patch); showToast(successMsg || t("Saved"), "ok"); }
        catch (e) { showToast(t("Failed: {error}", { error: e.message }), "err"); }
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
                <Card title={t("Not everything started")}>
                    <p>
                        {t("Part of the hub did not start: {failure}. Until it does, some rules, alarm profiles or device timers do not run. Restart the hub; if this card comes back, report it with the text above.", { failure: d.start_failure })}
                    </p>
                </Card>
            )}
            {d.save_error && (
                <Card title={t("Changes are not being saved")}>
                    <p>
                        {t("The hub cannot write its data: {error}. What you change now is gone after the next restart. Look for free space on the disk; a memory card that became read-only is worn out.", { error: d.save_error })}
                    </p>
                </Card>
            )}
            {d.storage_error && (
                <Card title={t("Storage error")}>
                    <p>
                        {t("The hub could not read all of its storage when it started, so devices, rules or names may be missing.")} <strong>{t("Nothing was erased.")}</strong>
                        {d.auth_storage_error && " " + t("Sign-in works only with the token printed on the serial console.")}
                    </p>
                    <p>
                        <strong>{t("Restart the hub first.")}</strong> {t("A read error that lasts one start often clears at the next. Erase only if this card comes back.")}
                    </p>
                    <p class="muted">
                        {t("Erasing clears the device list, rules, names, passwords and Wi-Fi settings. The Zigbee network is kept, so devices stay paired: after the restart turn on Permit join, and each device comes back the next time it sends something (press a button on battery devices). Then restore your last backup for names, rules and scripts.")}
                    </p>
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                        {d.restart && <RestartHubButton />}
                        <button class="danger small"
                                onClick={async () => {
                                    if (!confirm(t("Erase the hub's storage and restart?\n\nThe device list, rules, names, passwords and Wi-Fi settings are erased and cannot be recovered. The Zigbee network is kept: turn on Permit join after the restart and the devices come back."))) return;
                                    try { await call("system.storage_reset"); showToast(t("Erasing — the hub restarts"), "ok"); }
                                    catch (e) { showToast(t("Erase failed: {error}", { error: e.message }), "err"); }
                                }}>
                            {t("Erase storage and restart")}
                        </button>
                    </div>
                </Card>
            )}
            <div class="cards">
                <Card title={t("Appearance")}>
                    <div class="theme-radio-group" role="radiogroup" aria-label={t("Theme")}>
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
                                    {m === "system" ? t("System##theme") : m === "light" ? t("Light##theme") : t("Dark##theme")}
                                </span>
                            </label>
                        ))}
                    </div>
                    <div class="muted" style="margin-top:8px;font-size:var(--text-xs)">
                        {t("System follows your OS/browser preference. Light and Dark override it.")}
                    </div>
                    <div class="theme-radio-group" role="radiogroup" aria-label={t("Language")} style="margin-top:16px">
                        {Object.entries(LANGS).map(([id, name]) => (
                            <label key={id} class="theme-radio">
                                <input type="radio" name="lang" value={id} checked={language() === id}
                                       onChange={() => chooseLanguage(id)} />
                                <span class="theme-radio-label" lang={id} translate="no">{name}</span>
                            </label>
                        ))}
                    </div>
                    <div class="muted" style="margin-top:8px;font-size:var(--text-xs)">
                        {t("The language of this page in this browser. Device names, properties, values and the hub's own messages stay as they are.")}
                    </div>
                </Card>

                {loaded && <EthernetCard />}
                {hostedWifi && <Card title={t("WiFi")}>
                    <div style="margin-bottom:12px">
                        {wifi == null ? "…" : (
                            wifi.mode === "off"
                                ? <><Badge kind="warn">{wifi.ready === false ? t("Wi-Fi chip not answering") : t("Not connected")}</Badge>{wifi.ssid ? <>{" "}<strong>{wifi.ssid}</strong></> : null}</>
                                : <><Badge kind="ok">{t("Connected")}</Badge>{" "}<strong>{wifi.ssid}</strong>{" "}{t("— IP: {ip} — RSSI: {rssi} dBm", { ip: wifi.ip, rssi: wifi.rssi })}</>
                        )}
                    </div>
                    {wifiError(wifi?.error) && <p class="error-text" role="alert">{wifiError(wifi.error)}</p>}
                    {wifi?.ap_ssid && <p class="muted" style="margin:0 0 12px">
                        {t("You are on the hub's set-up network {name}. It closes when you press Connect: go back to your own network then and open http://{host}.local. If the hub cannot join, {name} is there again within two minutes.", { name: wifi.ap_ssid, host: d.hostname || "zhac" })}
                    </p>}
                    <button type="button" class="secondary" disabled={scanning} onClick={doScan}>
                        {scanning ? t("Scanning…") : t("Scan Networks")}
                    </button>
                    {nets.length > 0 && (
                        <div style="margin:8px 0">
                            {nets.map((n, i) => (
                                <div key={i} class="wifi-net"
                                     onClick={() => setSsid(n.ssid)}
                                     style="cursor:pointer;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-control);margin:4px 0;display:flex;justify-content:space-between">
                                    <span>{n.auth !== "open" ? "🔒 " : ""}{n.ssid}</span>
                                    <span class="muted">{t("{rssi} dBm", { rssi: n.rssi })}</span>
                                </div>
                            ))}
                        </div>
                    )}
                    <form onSubmit={doConnect}>
                        <label>{t("SSID")}<input type="text" value={ssid}
                                          onInput={(e) => setSsid(e.currentTarget.value)} /></label>
                        <label>{t("Password")}<input type="password" value={pass}
                                              onInput={(e) => setPass(e.currentTarget.value)} /></label>
                        <button type="submit" class="primary">{t("Connect")}</button>
                    </form>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <button type="button" class="danger small" onClick={doForget}>
                        {t("Forget WiFi")}
                    </button>
                </Card>}

                <Card title={t("MQTT")}>
                    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
                        <label class="toggle">
                            <input type="checkbox" aria-label={t("Enable MQTT client")} checked={!!d.mqtt_enabled}
                                   onChange={(e) => writeSettings({ mqtt_enabled: e.currentTarget.checked },
                                       e.currentTarget.checked ? t("MQTT enabled (reboot required)") : t("MQTT disabled (reboot required)"))} />
                            <span class="toggle-slider" />
                        </label>
                        <span>{t("Enable MQTT client")}</span>
                    </div>
                    <label>{t("Broker URL")}<input type="text" value={brokerUrl}
                                            onInput={(e) => setBrokerUrl(e.currentTarget.value)} /></label>
                    {d.mqtt_broker && (
                        <p class="field-hint">
                            {t("The saved address is shown without its user name and password. They are kept unless you type a new address.")}
                        </p>
                    )}
                    {cleartext && (
                        <p class="field-hint">
                            <Badge kind="warn">{t("Unencrypted")}</Badge>{" "}
                            {pinSupported
                                ? tx("This address sends the broker's user name and password in clear: anyone on your network can read them, and with them control your devices through the broker. Use {scheme} instead; a broker with its own or a self-signed certificate works with its fingerprint below.", { scheme: <code>mqtts://</code> })
                                : tx("This address sends the broker's user name and password in clear: anyone on your network can read them, and with them control your devices through the broker. Use {scheme} instead.", { scheme: <code>mqtts://</code> })}
                        </p>
                    )}
                    {pinSupported && (isTlsUrl(brokerUrl) || tlsPin) && (
                        <>
                            <label>{t("Broker certificate fingerprint (SHA-256, optional)")}
                                <input type="text" value={tlsPin} placeholder="AB:CD:EF:…" translate="no" spellcheck={false}
                                       onInput={(e) => setTlsPin(e.currentTarget.value)} />
                            </label>
                            <p class="field-hint">
                                {pinBad
                                    ? t("Not a SHA-256 fingerprint: 64 hex digits, colons allowed.")
                                    : tx("For a broker with its own or a self-signed certificate: the hub then trusts that certificate only, whoever signed it. {command} prints it. Empty: the usual certificate authorities.",
                                         { command: <code>openssl x509 -noout -fingerprint -sha256 -in broker.crt</code> })}
                            </p>
                        </>
                    )}
                    <label>{t("Root topic")}<input type="text" value={mqttRoot}
                                            onInput={(e) => setMqttRoot(e.currentTarget.value)} /></label>
                    {haSupported && (
                        <>
                            <div style="display:flex;align-items:center;gap:10px;margin:10px 0 6px">
                                <label class="toggle">
                                    <input type="checkbox" aria-label={t("Home Assistant discovery")} checked={!!d.ha_discovery}
                                           onChange={(e) => writeSettings({ ha_discovery: e.currentTarget.checked },
                                               e.currentTarget.checked ? t("Home Assistant discovery on") : t("Home Assistant discovery off"))} />
                                    <span class="toggle-slider" />
                                </label>
                                <span>{t("Home Assistant discovery")}</span>
                            </div>
                            <label>{t("Discovery prefix")}<input type="text" value={haPrefix} placeholder="homeassistant" translate="no"
                                                          onInput={(e) => setHaPrefix(e.currentTarget.value)} /></label>
                            <p class="field-hint">
                                {t("Devices appear in Home Assistant's MQTT integration on their own. Turning this off removes them again.")}
                            </p>
                        </>
                    )}
                    <button class="primary small" disabled={pinBad}
                            onClick={() => writeSettings({
                                ...brokerPatch(d, brokerUrl, mqttRoot, tlsPin),
                                ...(haSupported ? { ha_prefix: haPrefix || "homeassistant" } : {}),
                            }, t("MQTT saved"))}>
                        {t("Save")}
                    </button>
                </Card>

                {d.ntp_server !== undefined && (
                    <Card title={t("Time")}>
                        <table class="kv-table"><tbody>
                            <tr><th>{t("Clock")}</th><td>{d.clock_set === false ? t("not set yet") : t("set##clock")}</td></tr>
                        </tbody></table>
                        {d.ntp_dhcp_server && (
                            <p class="field-hint">{t("Your router offers a time server ({server}); the hub asks it first and the one below only if it does not answer. Naming a server below switches the router's offer off.", { server: d.ntp_dhcp_server })}</p>
                        )}
                        {!onLinux(d) && <label>{t("Time server")}<input type="text" value={ntp} placeholder="pool.ntp.org" translate="no"
                                                  maxLength={63}
                                                  onInput={(e) => setNtp(e.currentTarget.value)} /></label>}
                        {d.timezone !== undefined && (
                            <label>{t("Timezone")}
                                <select value={zone || ""} onChange={(e) => setZone(e.currentTarget.value)}>
                                    {zone === null && <option value="">{d.timezone}</option>}
                                    {ZONE_NAMES.map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
                                </select>
                            </label>
                        )}
                        {d.local_time && <p class="field-hint">{t("Hub time now: {time}", { time: d.local_time })}</p>}
                        {d.location !== undefined && (
                            <>
                                <label>{t("Location")}<input type="text" value={place ?? ""} placeholder="50.45, 30.52" translate="no"
                                                          maxLength={40} aria-invalid={placeBad}
                                                          onInput={(e) => setPlace(e.currentTarget.value)} /></label>
                                {placeBad && <p class="error-text">{t("Two numbers with a point and a comma between them, for example 50.45, 30.52.")}</p>}
                                <p class="field-hint">
                                    {t("Latitude and longitude, for rules at sunrise and sunset. The hub works the times out itself and keeps two decimals, about a kilometre.")}
                                    {d.sunrise && " " + t("Today: sunrise {rise}, sunset {set}.", { rise: d.sunrise, set: d.sunset })}
                                </p>
                            </>
                        )}
                        <div class="btn-strip" style="margin-top:8px">
                            <button class="primary small" disabled={placeBad}
                                    onClick={() => writeSettings({
                                        ...(onLinux(d) ? {} : { ntp_server: ntp.trim() }),
                                        ...(zone ? { timezone: posixFor(zone) } : {}),
                                        ...(d.location !== undefined ? { location: (place ?? "").trim() } : {}),
                                    }, t("Time settings saved"))}>
                                {t("Save")}
                            </button>
                            {d.clock_set === false &&
                                <button class="small" onClick={useThisClock}>{t("Use this device's time")}</button>}
                        </div>
                        <p class="field-hint">
                            {onLinux(d) ? t("The system the hub runs on keeps the clock.") : t("The boards have no battery-backed clock, and schedules wait until the time is set. On a network without internet access, name a time server on it, for example your router. Leave the field empty for the public default.")}
                        </p>
                    </Card>
                )}

                <ZigbeeCard />

                <Card title={t("Misc")}>
                    <ToggleRow label={t("Metrics")}
                               checked={!!d.metrics_enabled}
                               onChange={(v) => writeSettings({ metrics_enabled: v })} />
                    <ToggleRow label={t("Auth (bearer token)")}
                               checked={!!d.auth_enabled}
                               onChange={(v) => writeSettings({ auth_enabled: v })} />
                    <ToggleRow label={t("Stream logs to MQTT")}
                               checked={!!d.log_mqtt_enabled}
                               onChange={(v) => writeSettings({ log_mqtt_enabled: v })} />
                    {d.ota_extra_feeds !== undefined && (
                        <>
                            <ToggleRow label={t("More update sources")} style=";margin-bottom:2px"
                                       checked={!!d.ota_extra_feeds}
                                       onChange={(v) => writeSettings({ ota_extra_feeds: v })} />
                            <p class="field-hint" style="margin:0 0 8px">{t("IKEA (plain http) and LEDVANCE; off by default.")}</p>
                        </>
                    )}
                    {d.metrics_mqtt_enabled !== undefined && <MetricsMqttRows d={d} write={writeSettings} />}
                    {d.http_allow !== undefined && (
                        <div style="margin:12px 0">
                            <label>{t("Hosts that rules and scripts may call")}<input type="text" value={hosts ?? ""} maxLength={255} translate="no"
                                      placeholder="192.168.1.60, *.example.com" autocapitalize="off" spellcheck={false}
                                      onInput={(e) => setHosts(e.currentTarget.value)} /></label>
                            <p class="field-hint">
                                {tx("For {get} and {post}. Names or addresses with commas between them. With a port only that port, without one every port: {port}. {any} allows every host. Empty: no requests.",
                                    { get: <code>http.get</code>, post: <code>http.post</code>, port: <code>192.168.1.60:8080</code>, any: <code>*</code> })}
                            </p>
                            <button class="small" style="margin-top:6px" onClick={() => writeSettings({ http_allow: (hosts ?? "").trim() })}>{t("Save hosts")}</button>
                        </div>
                    )}
                    {d.auth_enabled && d.api_token && (
                        <ApiTokenRow token={d.api_token} old={d.token_old} />
                    )}
                    <ApiTokenSetupRow />
                    {d.restart && (
                        <>
                            <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                                <RestartHubButton />
                                <span class="field-hint">{t("Devices stay paired.")}</span>
                            </div>
                        </>
                    )}
                </Card>

                {d.link_thresholds && <WeakLinkCard limits={d.link_thresholds} />}

                {d.auth_enabled && <ChangePasswordCard />}

                <ModesCard />

                {loaded && !onLinux(d) && <><IoCard /><SoundCard /></>}

                <HubsCard />

                <PanelsCard />

                {d.vpn && <VpnCard signIn={!!d.auth_enabled} />}

                <BackupCard status={d} />

                {loaded && !onLinux(d) && <NetworkImportCard status={d} />}

                {!onLinux(d) && <Card title={t("OTA")}>
                    <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                        {t("Firmware updates live on the dedicated OTA page, which validates the URL, prompts before flashing, and shows progress.")}
                    </p>
                    <button class="primary small"
                            onClick={() => navigate("ota")}>{t("Open OTA page")}</button>
                </Card>}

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
            showToast(t("Backup saved: {devices} devices, {rules} rules, {scripts} scripts", { devices: b.devices.length, rules: b.rules.length, scripts: b.scripts.length }), "ok");
        } catch (e) { showToast(t("Backup failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(false); }
    }

    async function doRestore(e) {
        const file = e.currentTarget.files && e.currentTarget.files[0];
        e.currentTarget.value = "";
        if (!file) return;
        let b;
        try { b = JSON.parse(await file.text()); }
        catch (_) { showToast(t("That file is not valid JSON"), "err"); return; }
        // Preview before anything changes: what the file holds, what would
        // be skipped here, and what a backup never contains.
        let lines;
        try {
            const paired = await call("device.list").then((d) => (Array.isArray(d) ? d : (d?.devices || [])).map((x) => x.ieee)).catch(() => []);
            lines = describeBackup(b, paired);
        } catch (err) { showToast(err.message, "err"); return; }
        if (!confirm(`${t('Restore "{file}" into this hub?', { file: file.name })}\n\n${lines.join("\n\n")}`)) return;
        setBusy(true);
        try { setResult(await restoreBackup(b)); showToast(t("Restore finished"), "ok"); }
        catch (err) { showToast(t("Restore failed: {error}", { error: err.message }), "err"); }
        finally { setBusy(false); }
    }

    return (
        <Card title={t("Backup")}>
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                {t("Device names, rules, Lua scripts and collections, as one file.")} {t(NOT_IN_BACKUP)}{" "}
                {t("After moving to a new board, pair the devices again, then restore: names and automations come back.")}
            </p>
            <div class="btn-strip">
                <button class="primary small" disabled={busy} onClick={doBackup}>{t("Download backup")}</button>
                <button class="small" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>
                    {t("Restore from file…")}
                </button>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={doRestore} />
            </div>
            {result && (
                <p class="field-hint" style="margin-top:8px">
                    {t("Restored {names} names, {rules} rules, {scripts} scripts, {collections} collections.", { names: result.names, rules: result.rules, scripts: result.scripts, collections: result.collections })}
                    {result.skipped.length > 0 && <>{" "}{t("Skipped: {list}.", { list: result.skipped.join("; ") })}</>}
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
        if (pw !== pw2) { showToast(t("The passwords don't match"), "err"); return; }
        setBusy("download");
        try {
            const size = await downloadFullBackup(pw);
            showToast(t("Full backup saved ({size} KB). It holds the network keys: keep it safe", { size: Math.round(size / 1024) }), "ok");
        } catch (e) { showToast(t("Full backup failed: {error}", { error: e.message }), "err"); }
        finally { setBusy(""); }
    }

    async function restore(e) {
        const file = e.currentTarget.files && e.currentTarget.files[0];
        e.currentTarget.value = "";
        if (!file) return;
        if (!confirm(onLinux() ? t("Replace everything on this hub with \"{file}\"?\n\nThe devices, rules, scripts, settings and sign-in all come from the backup; what this hub holds now is lost.\n\nThe Zigbee network is in the Zigbee stick: plug the stick of the hub the backup came from into this one, and leave that hub switched off.\n\nThe hub restarts to finish. Sign in with the backup's password if it differs.", { file: file.name })
            : t("Replace everything on this hub with \"{file}\"?\n\nThe Zigbee network, devices, rules, scripts, settings and sign-in all come from the backup; what this hub holds now is lost.\n\nKeep the hub the backup came from switched off for good: two hubs running one network break it.\n\nThe hub restarts to finish, in about a minute. Sign in with the backup's password if it differs.", { file: file.name }))) return;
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
                {onLinux() ? tx("{title} everything this hub keeps (devices, rules, scripts, settings and sign-in) as one file, encrypted with the password below. The Zigbee network itself is in the Zigbee stick: with the same stick and this file, a new card or computer takes over and no device is paired again.", { title: <b>{t("Full backup:")}</b> })
                    : tx("{title} the whole hub (the Zigbee network with its keys, devices, rules, scripts, settings and sign-in) as one file, encrypted with the password below. Restored on this hub or a new one, the devices keep working without pairing again.", { title: <b>{t("Full backup:")}</b> })}
            </p>
            <label class="login-field"><span>{t("Backup password")}</span>
                <input type="password" value={pw} autocomplete="new-password" placeholder={t("8-63 characters")}
                       onInput={(e) => setPw(e.currentTarget.value)} /></label>
            <label class="login-field"><span>{t("Repeat password")}</span>
                <input type="password" value={pw2} autocomplete="new-password"
                       onInput={(e) => setPw2(e.currentTarget.value)} /></label>
            <div class="btn-strip">
                <button class="primary small" disabled={!!busy || !pwOk || !pw2} onClick={download}>
                    {busy === "download" ? t("Preparing…") : t("Download full backup")}
                </button>
                <button class="small" disabled={!!busy || !pwOk}
                        onClick={() => fileRef.current && fileRef.current.click()}>
                    {t("Restore full backup…")}
                </button>
                <input ref={fileRef} type="file" accept=".zhacbak" hidden onChange={restore} />
            </div>
            <p class="field-hint" style="margin-top:6px">
                {t("To restore, type the backup's password, then pick the file. A lost password cannot be recovered. The hub's page pauses for the seconds a download takes.")}
            </p>
            {/* No way out while it runs: no Close, Escape and the backdrop do nothing. */}
            <Modal open={!!run} title={t("Restoring the full backup")}
                   footer={run?.err ? <button onClick={() => setRun(null)}>{t("Close")}</button>
                         : run?.late || run?.back ? <button onClick={() => location.reload()}>{t("Reload")}</button> : false}>
                <RestoreState run={run} />
                {run?.note && !run.err && <p class="field-hint">{run.note}</p>}
            </Modal>
        </>
    );
}

function RestoreState({ run }) {
    if (!run) return null;
    if (run.err) return <p>{t("Restore failed: {error}", { error: run.err })}</p>;
    if (run.late) return <p>{t("The hub has not come back in 3 minutes. Check its power and network, then reload this page.")}</p>;
    if (run.back) return <p>{t("The hub is back with the backup in place. Reload this page, and sign in with the backup's password if it asks.")}</p>;
    if (run.restarting) return (
        <>
            <p>{run.note
                ? t("The backup is on the hub. It is restarting to put it in place, usually within a minute; this window says when it is back.")
                : t("The backup is on the hub. It is restarting to put it in place, usually within a minute; this page reloads by itself when the hub is back.")}</p>
            <Spinner label={t("Waiting for the hub…")} />
        </>
    );
    return (
        <>
            <p>{t("Sending the backup: the hub checks and writes it as it arrives. Keep this page open.")}</p>
            <div class="ota-progress" role="progressbar" aria-label={t("Restore progress")}
                 aria-valuemin="0" aria-valuemax="100" aria-valuenow={run.pct}>
                <div class="ota-progress-bar" style={{ width: run.pct + "%" }} />
                <div class="ota-progress-label">{run.pct < 100 ? run.pct + " %" : t("Checking the file…")}</div>
            </div>
        </>
    );
}

// ---------------------------------------------------------------------------
// Remote card — §5.6
// ---------------------------------------------------------------------------

const STATE_BADGE = {
    DISABLED:        { kind: null,   label: msg("Disabled") },
    IDLE_NO_WIFI:    { kind: "warn", label: msg("No WiFi") },
    CONNECTING:      { kind: "warn", label: msg("Connecting") },
    AUTHENTICATING:  { kind: "warn", label: msg("Authenticating") },
    READY:           { kind: "ok",   label: msg("Connected") },
    BACKOFF:         { kind: "warn", label: msg("Reconnecting") },
};

function RemoteStateBadge({ state }) {
    const entry = STATE_BADGE[state] || { kind: null };
    const label = entry.label ? t(entry.label) : state || "—";
    if (!entry.kind) return <span class="muted">{label}</span>;
    return <Badge kind={entry.kind}>{label}</Badge>;
}

function RemoteCard({ d, write }) {
    const [url,      setUrl]      = useState("");
    const [token,    setToken]    = useState("");
    const [deviceId, setDeviceId] = useState("");
    const [st,       setSt]       = useState(null);   // remote.status response

    useEffect(() => {
        let alive = true;
        let timer;

        async function tick() {
            try {
                const res = await call("remote.status");
                if (alive) setSt(res);
            } catch (_) {}
            if (alive) timer = setTimeout(tick, 5000);
        }

        tick();
        return () => { alive = false; clearTimeout(timer); };
    }, []);

    async function doConnect() {
        try {
            await call("remote.connect", { url, token, device_id: deviceId });
            showToast(t("Remote connect requested"), "ok");
        } catch (e) { showToast(t("Connect failed: {error}", { error: e.message }), "err"); }
    }

    async function doDisconnect() {
        try {
            await call("remote.disconnect", { forget: false });
            showToast(t("Disconnected"), "ok");
        } catch (e) { showToast(t("Disconnect failed: {error}", { error: e.message }), "err"); }
    }

    async function doForget() {
        if (!confirm(t("Forget remote credentials and disconnect?"))) return;
        try {
            await call("remote.disconnect", { forget: true });
            showToast(t("Credentials forgotten"), "ok");
        } catch (e) { showToast(t("Failed: {error}", { error: e.message }), "err"); }
    }

    return (
        <Card title={t("Remote")}>
            <label>{t("URL")}
                <input type="text" value={url} placeholder="wss://example.com/zhac" translate="no"
                       autocomplete="off"
                       onInput={(e) => setUrl(e.currentTarget.value)} />
            </label>
            <label>{t("Token")}
                <input type="password" value={token} placeholder={t("(paste token)")}
                       autocomplete="off"
                       onInput={(e) => setToken(e.currentTarget.value)} />
            </label>
            <label>{t("Device ID")}{" "}<span class="muted" style="font-weight:normal;font-size:var(--text-xs)">{t("(optional — defaults to base MAC)")}</span>
                <input type="text" value={deviceId} placeholder={t("leave blank to use base MAC")}
                       autocomplete="off"
                       onInput={(e) => setDeviceId(e.currentTarget.value)} />
            </label>
            <div class="btn-strip" style="margin-top:8px">
                <button class="primary small" onClick={doConnect}>{t("Connect")}</button>
                <button class="secondary small" onClick={doDisconnect}>{t("Disconnect")}</button>
                <button class="danger small" onClick={doForget}>{t("Forget credentials")}</button>
            </div>
            {d.remote_level !== undefined && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <label>{t("Cloud control")}
                        <select value={d.remote_level}
                                onChange={(e) => write(levelPatch(e.currentTarget.value), cloudLevelToast(e.currentTarget.value))}>
                            {CLOUD_LEVELS.map((l) => <option key={l.id} value={l.id}>{t(l.label)}</option>)}
                        </select>
                    </label>
                </>
            )}
            {d.remote_alarm !== undefined && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <ToggleRow label={t("Allow the cloud to disarm the alarm")}
                               checked={!!d.remote_alarm}
                               style=";min-height:44px;margin-bottom:0"
                               onChange={(v) => write(alarmPatch(v),
                                   v ? t("The cloud may disarm the alarm") : t("The cloud may not disarm the alarm"))} />
                    <p class="field-hint" style="margin:0 0 4px;line-height:1.45">{t(ALARM_HINT)}</p>
                </>
            )}
            {d.remote_scripts !== undefined && (
                <>
                    <hr style="margin:14px 0;border:none;border-top:1px solid var(--border)" />
                    <ToggleRow label={t("Allow script changes from the cloud")}
                               checked={!!d.remote_scripts}
                               style=";min-height:44px;margin-bottom:0"
                               onChange={(v) => write({ remote_scripts: v },
                                   v ? t("Script changes from the cloud are allowed") : t("Script changes from the cloud are off"))} />
                    <p class="field-hint" style="margin:0 0 4px;line-height:1.45">
                        {t("When on, people with Owner or Admin access to this hub in ZHAC Cloud can save, run and restart Lua scripts, and restart the hub. Only this page can turn it on.")}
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
                        <dt>{t("State")}</dt>
                        <dd><RemoteStateBadge state={st.state} /></dd>
                        <dt>{t("Connected since")}</dt>
                        <dd>{st.connected_since ? fmtSince(st.connected_since) : "—"}</dd>
                        <dt>{t("Last event")}</dt>
                        <dd>{st.last_event_at ? fmtSince(st.last_event_at) : "—"}</dd>
                        <dt>{t("RTT")}</dt>
                        <dd>{st.rtt_ms != null ? t("{ms} ms", { ms: st.rtt_ms }) : "—"}</dd>
                        <dt>{t("TX drops")}</dt>
                        <dd>{st.tx_drops ?? "—"}</dd>
                        <dt>{t("Auth fails")}</dt>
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
            <ToggleRow label={t("Log to cloud")}
                       checked={on}
                       style=";min-height:44px;margin-bottom:0"
                       onChange={(v) => write({ log_to_cloud: v ? "warnings" : "off" }, levelToast(v ? "warnings" : "off", true))} />
            <p class="field-hint" style="margin:0 0 4px;line-height:1.45">
                {t("Sends this hub's log lines to ZHAC Cloud, where the owner and admins can read them. Only this page can turn it on.")}
            </p>
            {on && (
                <div class="log-levels" role="radiogroup" aria-label={t("Log to cloud level")}>
                    {LOG_LEVELS.map((l) => (
                        <label key={l.id} class={"log-level" + (level === l.id ? " checked" : "")}>
                            <input type="radio" name="log-level" value={l.id} checked={level === l.id}
                                   onChange={() => write({ log_to_cloud: l.id }, levelToast(l.id, false))} />
                            <span><b>{t(l.name)}</b> <span class="muted">{t(l.meaning)}</span></span>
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
            <ToggleRow label={t("Stream metrics to MQTT")}
                       checked={!!d.metrics_mqtt_enabled}
                       disabled={missing.length > 0 && !d.metrics_mqtt_enabled}
                       onChange={(v) => write({ metrics_mqtt_enabled: v })} />
            <p class="field-hint" style="margin:-4px 0 8px">
                {missing.length === 2 ? t("Needs Metrics and MQTT turned on.")
                    : missing.length ? (d.metrics_enabled ? t("Needs MQTT turned on.") : t("Needs Metrics turned on."))
                    : d.ha_discovery ? t("To {root}/bridge/metrics, with Home Assistant sensors on the hub.", { root: d.mqtt_root_topic || "zhac" })
                    : t("To {root}/bridge/metrics.", { root: d.mqtt_root_topic || "zhac" })}
            </p>
            <label>{t("Metrics interval, seconds (1–60)")}
                <input type="number" min="1" max="60" step="1" value={secs}
                       onInput={(e) => setSecs(e.currentTarget.value)} />
            </label>
            <button class="small" style="margin-bottom:8px" disabled={!secs}
                    onClick={() => {
                        const s = Math.min(60, Math.max(1, Math.round(Number(secs))));
                        setSecs(String(s));
                        write({ metrics_mqtt_interval_s: s }, t("Metrics every {s} s", { s }));
                    }}>
                {t("Save interval")}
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
        if (!patch) { showToast(t("Nothing changed"), "ok"); return; }
        setBusy(true);
        try {
            await call("settings.set", patch);
            showToast(t("Saved"), "ok");
            await bootstrapStatus().catch(() => {});
            setEdits({});
        } catch (e) { setErr(e.message); }   // the hub's own words; what was typed stays, to be corrected
        finally { setBusy(false); }
    }
    return (
        <Card title={t("Weak-link flags")}>
            <p class="field-hint" style="margin:0 0 8px">
                {t("A device gets a \"weak link\" badge when it passes one of these limits. 0 turns a flag off. The two signal limits apply to devices the hub hears directly: a device behind a relay is judged by its relay's own flag.")}
            </p>
            {THRESHOLD_FIELDS.map((f) => (
                <label key={f.key}>{t(f.label)}
                    <input type="number" step="1" value={shown(f.key)}
                           onInput={(e) => setEdits((v) => ({ ...v, [f.key]: e.currentTarget.value }))} />
                    <span class="field-hint" style="display:block">{t("Allowed: {range}", { range: t(f.range) })}</span>
                </label>
            ))}
            {err && <p class="error-text" role="alert">{err}</p>}
            <button class="primary small" disabled={busy} onClick={save}>{busy ? t("Saving…") : t("Save")}</button>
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
        const timer = setTimeout(() => setState("idle"), 4000);
        return () => clearTimeout(timer);
    }, [state]);

    async function doRestart() {
        if (!confirm(t("Restart the hub now? Devices stay paired; it's back in about 10 seconds."))) return;
        try { await call("system.restart"); }
        catch (e) { showToast(t("Restart failed: {error}", { error: e.message }), "err"); return; }
        sawDown.current = false;
        setState("restarting");
    }

    return (
        <button type="button" class="secondary small" disabled={state !== "idle"} onClick={doRestart}>
            {state === "restarting" ? t("Restarting…") : state === "back" ? t("Hub is back") : t("Restart hub")}
        </button>
    );
}

// Bearer token is rendered masked by default so a passing glance / a
// DevTools screenshot doesn't leak it. Reveal is opt-in and per-mount —
// no signal/store state, so navigating away re-masks. Copy goes through
// utils/clipboard.js, which falls back off the Clipboard API on the
// hub's plain-HTTP origin instead of just failing.
function ApiTokenRow({ token, old }) {
    const [shown, setShown] = useState(false);
    async function copy() {
        const ok = await copyText(token);
        showToast(ok ? t("Token copied") : t("Clipboard unavailable — reveal + copy manually"), ok ? "ok" : "err");
    }
    return (<>
        <div class="field-hint" style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span>{t("API token:")}</span>
            <code class="mono">{shown ? token : "•".repeat(12)}</code>
            <button type="button" class="small"
                    onClick={() => setShown(v => !v)}>
                {shown ? t("Hide") : t("Show")}
            </button>
            <button type="button" class="small" onClick={copy}>{t("Copy")}</button>
            <button type="button" class="small" onClick={() => {
                try { localStorage.setItem("zhac_token", token); } catch (_) {}
                showToast(t("Token saved to this browser — reconnecting"), "ok");
                setTimeout(() => location.reload(), 400);
            }}>{t("Use here")}</button>
        </div>
        {old && (
            <p class="error-text">
                {t("This token can be guessed: an older version made it, or it was made with an ADC pin in use on an ESP32-P4 chip before v3. Change the admin password: that makes a new one. Programs that use the token, such as Home Assistant, then need the new one.")}
            </p>
        )}
    </>);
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
            showToast(t("New password must be 8-63 characters"), "err"); return;
        }
        if (next !== confirm) {
            showToast(t("Passwords don't match"), "err"); return;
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
            setBusy(false); showToast(t("Device unreachable"), "err"); return;
        }
        setBusy(false);
        if (r.status === 401) { showToast(t("Current password is wrong"), "err"); return; }
        if (r.status === 429) { showToast(t("Too many wrong passwords — wait a minute, then try again"), "err"); return; }
        if (!r.ok)            { showToast(t("Change failed ({status})", { status: r.status }), "err"); return; }
        const data = await r.json().catch(() => null);
        if (data && data.token) {
            try { localStorage.setItem("zhac_token", data.token); } catch (_) {}
        }
        showToast(t("Password changed — reconnecting"), "ok");
        setTimeout(() => location.reload(), 400);
    }

    return (
        <Card title={t("Admin password")}>
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                {t("Used to sign in to this WebUI. Changing it signs out every other browser and rotates the API token.")}
            </p>
            <label class="login-field"><span>{t("Current password")}</span>
                <input type="password" value={cur} autocomplete="current-password"
                       onInput={(e) => setCur(e.currentTarget.value)} /></label>
            <label class="login-field"><span>{t("New password")}</span>
                <input type="password" value={next} autocomplete="new-password"
                       placeholder={t("8-63 characters")}
                       onInput={(e) => setNext(e.currentTarget.value)} /></label>
            <label class="login-field"><span>{t("Confirm new password")}</span>
                <input type="password" value={confirm} autocomplete="new-password"
                       onInput={(e) => setConfirm(e.currentTarget.value)} /></label>
            <button class="primary small" disabled={busy || !next || !confirm}
                    onClick={change}>{busy ? t("Saving…") : t("Change password")}</button>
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
        const token = val.trim();
        if (!token) { showToast(t("Paste a token first"), "err"); return; }
        try { localStorage.setItem("zhac_token", token); } catch (_) {}
        showToast(t("Token saved — reconnecting"), "ok");
        setTimeout(() => location.reload(), 400);
    }
    function clearTok() {
        try { localStorage.removeItem("zhac_token"); } catch (_) {}
        showToast(t("Token cleared — reconnecting"), "ok");
        setTimeout(() => location.reload(), 400);
    }
    return (
        <div class="field-hint" style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span>{t("This browser's token:")}</span>
            <code class="mono">{saved ? t("saved ✓") : t("not set")}</code>
            <input type="password" value={val} placeholder={t("paste API token")}
                   onInput={(e) => setVal(e.currentTarget.value)}
                   style="flex:1;min-width:160px" />
            <button type="button" class="small" onClick={save}>{t("Save")}</button>
            <button type="button" class="small" onClick={clearTok}>{t("Clear")}</button>
        </div>
    );
}
