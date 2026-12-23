// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Info page — the chip, Resources, Last crash (while a core dump is stored) and Help cards. Repaints on status.tick push
// events from `stores/status.js`. One mount-time refresh seeds the view
// after a fresh navigation; we used to also poll every 5 s as a
// "safety net" but that doubled the load on httpd and made the Info-page
// 11/12 flip race observable. Trust the push stream — `wireBootstrap`
// already re-fetches `status` on every WS reconnect.
import { useEffect, useState } from "preact/hooks";
import { status, bootstrapStatus, chipName } from "../stores/status.js";
import { call, onOpen } from "../ws/client.js";
import { withToast, SUCCESS } from "../stores/ui.js";
import { Card } from "../components/Card.jsx";
import { Badge } from "../components/Badge.jsx";
import { fmtUptime, fmtBytes } from "../utils.js";
import { crashRows } from "../crash.js";
import { downloadCoredump } from "../stores/backup.js";
import { LINKS } from "../links.js";

// Same state names the WS `remote.status` command reports (see
// remote_state_name / RemoteState in zhac-wired-core's api_remote.cpp) --
// presentation only, no decisions beyond mapping a name to a badge.
const CLOUD_BADGE = {
    READY:          { kind: "ok",   label: "Connected" },
    CONNECTING:     { kind: "warn", label: "Connecting" },
    AUTHENTICATING: { kind: "warn", label: "Authenticating" },
    BACKOFF:        { kind: "warn", label: "Reconnecting" },
    IDLE_NO_WIFI:   { kind: "warn", label: "Disconnected" },
    DISABLED:       { kind: null,   label: "Off" },
};

function cloudRow(d) {
    if (d.remote_state == null) return null;
    const entry = CLOUD_BADGE[d.remote_state] || { kind: "err", label: d.remote_state };
    return ["Cloud", entry.kind ? <Badge kind={entry.kind}>{entry.label}</Badge> : entry.label];
}

// reset_reason names from the hub (logcloud::reset_name in zhac-wired-core) -- labels only.
const RESET_LABEL = {
    power_on: "Power on",
    sw:       "Restart",
    panic:    "Crash",
    int_wdt:  "Crash (interrupt watchdog)",
    task_wdt: "Crash (task watchdog)",
    wdt:      "Watchdog reset",
    brownout: "Power dip (brownout)",
    ext:      "Reset button",
    other:    "Other",
};

// Why the hub last started and, right after a crash, where it crashed (/api/status reset_reason, last_crash).
function startRows(d) {
    if (!d.reset_reason) return [];
    const label = RESET_LABEL[d.reset_reason] || d.reset_reason;
    const c = d.last_crash;
    return [
        ["Started after", c ? <Badge kind="err">{label}</Badge> : label],
        ...(c ? [["Crash", `${c.task || "?"}: ${c.cause || "?"} (pc ${c.pc || "?"})`]] : []),
    ];
}

function KV({ rows }) {
    return (
        <table class="kv-table">
            <tbody>
                {rows.map(([k, v], i) => <tr key={i}><th>{k}</th><td>{v}</td></tr>)}
            </tbody>
        </table>
    );
}

// "Find my hub": the hub beeps and blinks its LED for a few seconds (WS `hub.identify`, offered by status.identify).
// The hub's own error text ("muted", "no speaker or status LED on this board") shows in the toast.
const identify = () => withToast(() => call("hub.identify"), "Identify sent", "Identify failed");

// The core dump the hub keeps after a crash (WS `system.crash.get` / `.clear`, REST download): shown while one is stored.
// The hub cannot decode a RISC-V dump itself, and releases publish no .elf: the card asks for the dump in a bug report
// (the Firmware row above says which build) and shows the decode command for someone who has the .elf of that build.
function CrashCard() {
    const [crash, setCrash] = useState(null);
    const load = () => call("system.crash.get").then((r) => setCrash(r && r.present ? r : null), () => {});   // an older hub has no such command
    useEffect(() => onOpen(load), []);   // and again after each reconnect
    if (!crash) return null;
    const clear = async () => {
        if (!confirm("Clear the crash dump from the hub?\n\nThis cannot be undone. Download it first if you want to decode it.")) return;
        if (await withToast(() => call("system.crash.clear"), "Crash dump cleared", "Clear failed") === SUCCESS) { load(); bootstrapStatus().catch(() => {}); }   // and the chip card's Crash row (status.last_crash) goes
    };
    return (
        <Card title="Last crash">
            <KV rows={crashRows(crash).map(([k, v]) => [k, k === "When" && crash.fresh ? <Badge kind="err">{v}</Badge> : v])} />
            <p class="field-hint">Attach this file to a bug report, with the firmware version shown on this page. If you have the
                .elf of the same build:{" "}
                <code class="mono">esp-coredump info_corefile -t raw -c &lt;file&gt; zhac-wired-core.elf</code></p>
            <div class="btn-strip">
                <button type="button" class="secondary small"
                        onClick={() => withToast(() => downloadCoredump(crash.id), null, "Download failed")}>Download core dump</button>
                <button type="button" class="danger small" onClick={clear}>Clear</button>
            </div>
        </Card>
    );
}

export function InfoPage() {
    useEffect(() => { bootstrapStatus().catch(() => {}); }, []);

    const d = status.value || {};
    const fmtPair = (a, b) => a != null ? fmtBytes(a) + " / " + fmtBytes(b || 0) : "—";

    const loaded = d.uptime != null;   // the first status has landed
    const memRows = (x) => [
        ["CPU Core 0",     x.cpu_c0 != null ? x.cpu_c0 + "%" : "—"],
        ["CPU Core 1",     x.cpu_c1 != null ? x.cpu_c1 + "%" : "—"],
        ["Heap Free",      fmtBytes(x.heap)],
        ["Heap Min Free",  fmtBytes(x.heap_min)],
        ["Internal Free",  fmtBytes(x.int_free)],
        ["Internal Min",   fmtBytes(x.int_min)],
        ["Internal Block", fmtBytes(x.int_blk)],
        ["PSRAM",          fmtPair(x.psram_free, x.psram_total)],
        ["PSRAM Min Free", fmtBytes(x.psram_min)],
        ["PSRAM Block",    fmtBytes(x.psram_blk)],
        ["Stack HWM",      fmtBytes(x.stack_hwm) + (x.stack_hwm_task ? ` (${x.stack_hwm_task})` : "")],
    ];
    const mqttRow = ["MQTT", d.mqtt_connected ? <Badge kind="ok">Connected</Badge> : <Badge kind="warn">Disconnected</Badge>];
    const netRow = ["Ethernet", d.link_up
        ? <Badge kind="ok">{d.link_speed ? `${d.link_speed} Mbit/s ${d.link_duplex || ""}` : "Link up"}</Badge>
        : <Badge kind="err">No link</Badge>];
    const radioRow = ["Zigbee radio",
        d.zigbee_present === false ? <Badge kind="err">Not present</Badge>
        : d.zigbee_ok === true     ? <Badge kind="ok">Running</Badge>
        : d.zigbee_ok === false    ? <Badge kind="err">{d.radio_error === "radio_crashed" ? "Crashed at start" : "Not running"}</Badge>
        : "—"];

    const cRow = cloudRow(d);
    const oneRows = [
        ["Firmware",       d.fw_version || d.fw || "—"],
        ["Web UI",         __UI_VERSION__],
        ["Uptime",         d.uptime != null ? fmtUptime(d.uptime) : "—"],
        ...startRows(d),
        netRow,
        ["IP Address",     d.ip  || "—"],
        ...(d.ip6 ? [["IPv6", d.ip6]] : []),
        ...(d.hostname ? [["Hostname", d.hostname + ".local"]] : []),
        ["MAC",            d.mac || "—"],
        mqttRow,
        ...(cRow ? [cRow] : []),
        radioRow,
        ["Devices",        d.device_count != null ? d.device_count : "—"],
        ["WS Clients",     d.ws_clients != null ? d.ws_clients : "—"],
    ];

    return (
        <div class="page">
            <div class="cards">
                {loaded ? (
                    <>
                        <Card title={chipName(d)}>
                            <KV rows={oneRows} />
                            {d.identify && (
                                <div class="btn-strip">
                                    <button type="button" class="secondary small" onClick={identify}
                                            title="The hub beeps and blinks its LED, so you can find it">Identify</button>
                                </div>
                            )}
                        </Card>
                        <Card title="Resources"><KV rows={memRows(d)} /></Card>
                    </>
                ) : null}
                <CrashCard />
                <Card title="Help">
                    <ul class="help-links">
                        <li><a href={LINKS.firstSteps} target="_blank" rel="noopener">First 20 minutes</a> — pair a device, write a rule</li>
                        <li><a href={LINKS.troubleshooting} target="_blank" rel="noopener">Troubleshooting</a> — cannot find the hub, pairing, clock, lost password, updates</li>
                        <li><a href={LINKS.docs} target="_blank" rel="noopener">Documentation</a> — rules, Lua, REST and MQTT APIs</li>
                        <li><a href={LINKS.devices} target="_blank" rel="noopener">Supported devices</a></li>
                        <li><a href={LINKS.deviceRequest} target="_blank" rel="noopener">Ask for a device</a> ·{" "}
                            <a href={LINKS.bug} target="_blank" rel="noopener">Report a bug</a> ·{" "}
                            <a href={LINKS.discussions} target="_blank" rel="noopener">Discussions</a></li>
                        <li><a href={LINKS.releases} target="_blank" rel="noopener">Latest release</a></li>
                    </ul>
                </Card>
            </div>
        </div>
    );
}
