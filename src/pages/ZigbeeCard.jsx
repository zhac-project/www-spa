// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Zigbee network: another channel or a new key for the running network (its devices stay), how loud each
// channel is, and the reset that forms a new one. A hub that does not report `zigbee_channel` has the reset only.
import { useEffect, useState } from "preact/hooks";
import { call } from "../ws/client.js";
import { status, bootstrapStatus, onLinux } from "../stores/status.js";
import { showToast } from "../stores/ui.js";
import { Card } from "../components/Card.jsx";
import { t } from "../i18n.js";

const CHANNELS = Array.from({ length: 16 }, (_, i) => 11 + i);

function changeText({ what, state, error }) {
    if (state === "running") {
        return what === "key" ? t("The devices are getting the new key. Keep the hub on: about 40 seconds.")
                              : t("The network is moving to the new channel. Keep the hub on: about 10 seconds.");
    }
    if (state === "done") return t("Done. Make a new full backup: an older one holds the old network.");
    switch (error) {
        case "not_saved":        return t("The hub could not save the change. The network is as it was.");
        case "not_sent":         return t("The radio did not take the request. The network is as it was.");
        case "devices_not_told": return t("The hub is on the new channel, but the devices were not told. Choose the old channel again.");
        case "restart_needed":   return t("The devices use the new key, the hub does not yet. Restart the hub.");
        case "hub_did_not_move": return t("The hub is still on the old channel, the devices may have moved. Choose the new channel again.");
        default:                 return error;
    }
}

// Judges nothing: `best` is the hub's word. A bar runs from -100 dBm (nothing there) to -30 (a transmitter next to the hub).
function Noise({ noise, best, own }) {
    return (
        <>
            {best > 0 && (
                <p role="status">{best === own ? t("Channel {own} can stay: no other one is clearly quieter.", { own })
                                               : t("Channel {best} is clearly quieter than {own}.", { best, own })}</p>
            )}
            <table class="noise-table">
                <thead><tr><th>{t("Channel")}</th><th colspan="2">{t("Noise, dBm")}</th><th></th></tr></thead>
                <tbody>
                    {noise.map((v, i) => (
                        <tr key={i} class={11 + i === own ? "own" : ""}>
                            <td>{11 + i}</td>
                            <td>{v ?? "–"}</td>
                            <td class="noise-bar" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, ((v ?? -100) + 100) / 0.7))}%` }} /></td>
                            <td>{11 + i === own ? t("in use") : 11 + i === best ? t("quieter") : ""}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p class="field-hint">{t("A longer bar is more noise: Wi-Fi and other networks. The network's own devices are in the value of its channel. A move is worth it when devices drop out or answer late.")}</p>
        </>
    );
}

export function ZigbeeCard() {
    const d = status.value || {};
    const change = d.zigbee_change, noise = d.zigbee_noise;
    const running = change?.state === "running" || noise?.state === "running";
    const [channel, setChannel] = useState(null);

    useEffect(() => {
        if (!running) return;
        const timer = setInterval(() => bootstrapStatus().catch(() => {}), 3000);
        return () => clearInterval(timer);
    }, [running]);

    async function start(args, question) {
        if (question && !confirm(question)) return;
        try { await call(args ? "zigbee.settings.set" : "zigbee.channel_scan", args); }
        catch (e) { showToast(t("Failed: {error}", { error: e.message }), "err"); }
        setChannel(null);
        bootstrapStatus().catch(() => {});
    }
    const stay = t("Devices on mains power must be on now. Battery devices follow when they wake up; one that does not has to be paired again and keeps its name and rules.");

    async function reset() {
        // The hub keeps settings, rules and scripts: only the network and its devices go (PB-06).
        // On Linux the network is on a stick, and that one may belong to another system.
        if (["stick_foreign_network", "stick_firmware"].includes(d.radio_error) &&
            !confirm(t("WARNING: the Zigbee stick holds a network this hub did not make. If another system in your home runs on it, all its devices stop working. Erase it?"))) return;
        if (!confirm(t("WARNING: form a new Zigbee network? Every paired device is forgotten and must be paired again; settings, rules, scripts and sign-in stay."))) return;
        try { await call("zigbee.reset"); showToast(t("Reset — rebooting"), "ok"); }
        catch (e) { showToast(t("Failed: {error}", { error: e.message }), "err"); }
    }

    return (
        <Card title={t("Zigbee network")}>
            {onLinux(d) && d.zigbee_channel !== undefined && <p>{t("Channel")}: {d.zigbee_channel}</p>}
            {!onLinux(d) && d.zigbee_channel !== undefined && (
                <>
                    <label>{t("Channel")}
                        <select value={channel ?? d.zigbee_channel} disabled={running}
                                onChange={(e) => setChannel(Number(e.currentTarget.value))}>
                            {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </label>
                    <p class="field-hint">{t("11, 15, 20 and 25 lie between the usual Wi-Fi channels. Some devices do not work on 26.")}</p>
                    {d.zigbee_key_old && !running && (
                        <p class="error-text">{t("This network's key can be guessed if this hub made it with an older version, or with an ADC pin in use on an ESP32-P4 chip before v3. Give the network a new one. A key that came with an import from another hub is fine.")}</p>
                    )}
                    <div class="btn-strip" style="margin-bottom:8px">
                        <button class="primary small" disabled={running || channel === null || channel === d.zigbee_channel}
                                onClick={() => start({ channel }, `${t("Move the Zigbee network to channel {channel}?", { channel })} ${stay}`)}>
                            {t("Change channel")}
                        </button>
                        <button class="small" disabled={running}
                                onClick={() => start({ new_key: true }, `${t("Give the Zigbee network a new key?")} ${stay}`)}>
                            {t("New network key")}
                        </button>
                        <button class="small" disabled={running} onClick={() => start()}>{t("Measure noise")}</button>
                    </div>
                    {change && <p class={change.state === "failed" ? "error-text" : "field-hint"} role="status">{changeText(change)}</p>}
                    {noise?.state === "running" && (
                        <p class="field-hint" role="status">{t("The hub listens to one channel after the other: about 25 seconds. Meanwhile messages from devices may come late or be lost.")}</p>
                    )}
                    {noise?.state === "failed" && (
                        <p class="error-text" role="status">{t("The radio gave no values. Try again; if that does not help, restart the hub.")}</p>
                    )}
                    {noise?.values && <Noise noise={noise.values} best={noise.best} own={d.zigbee_channel} />}
                </>
            )}
            <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                {t("A new Zigbee network with new keys: every paired device is forgotten and must be paired again. Settings, rules, scripts and sign-in stay. The hub restarts.")}
            </p>
            <button class="danger small" onClick={reset}>{t("Factory reset Zigbee")}</button>
        </Card>
    );
}
