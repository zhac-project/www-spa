// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Words for the hub's weak-link flags, the rows of the device page's Link card and the Settings payload for the flag limits.
// The hub decides what is weak (`weak` on a list row, `link.weak` on device.get): this only names and lays out what it sent.
import { hex16 } from "./utils.js";

const FLAG_TEXT = {
    lqi: "Weak signal",
    rssi: "Low signal strength",
    routes: "Route keeps changing",
    failures: "Commands often fail",
    rejoins: "Rejoins often",
};

// A flag name the page does not know (a newer hub) is shown as it came.
export const flagText = (name) => FLAG_TEXT[name] || String(name);
export const flagsText = (names) => (names || []).map(flagText).join(", ");

// "14 s ago", "3 min ago", "2 h ago"
export function ageText(sec) {
    const s = Math.max(0, Math.floor(Number(sec)));
    if (s < 60) return `${s} s ago`;
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    return `${Math.floor(s / 3600)} h ago`;
}

// device.get `link` as label/value rows, only for what the hub sent: a device it has not heard since it started has no
// signal, and one no table names has no last relay. The signal is the hub's reception of the device's last frame; when the
// device is not `direct` (a neighbour of the hub) that frame came from its relay, so the row says it is the relay's link.
// `last_hop` is the short address of the last relay the hub's route record names next to the device, 0 = none, straight to
// the hub. `nameOfNwk(short)` may give the relay's name (or null).
export function linkRows(link, nameOfNwk) {
    if (!link) return [];
    const rows = [];
    const has = (k) => link[k] != null;
    const signal = [has("rssi") && `${link.rssi} dBm`, has("lqi") && `LQI ${link.lqi}`,
                    has("rssi") && has("rssi_avg") && `average ${link.rssi_avg} dBm`].filter(Boolean);
    if (signal.length) {
        rows.push({ key: "signal", label: link.direct === false ? "Signal at the hub (the relay's link)" : "Signal at the hub",
                    value: signal.join(" · ") });
    }
    if (has("heard_s")) rows.push({ key: "heard", label: "Last heard", value: ageText(link.heard_s) });
    if (has("last_hop")) {
        const name = link.last_hop === 0 ? null : nameOfNwk?.(link.last_hop);
        rows.push({ key: "hop", label: "Last relay",
                    value: link.last_hop === 0 ? "none, direct to the hub" : name ? `${name} (${hex16(link.last_hop)})` : hex16(link.last_hop) });
    }
    if (has("deliveries")) {
        rows.push({ key: "deliveries", label: "Sends, 24 h",
                    value: link.deliveries === 0 ? "none yet" : `${link.failed ?? 0} of ${link.deliveries} sends failed` });
    }
    if (has("route_changes")) rows.push({ key: "routes", label: "Route changes, 24 h", value: String(link.route_changes) });
    if (has("rejoins")) rows.push({ key: "rejoins", label: "Rejoins, 24 h", value: String(link.rejoins) });
    return rows;
}

// The Settings card: one number for each limit status.link_thresholds reports (0 = that flag is off), with the range the hub
// accepts (zb_link_stats.h set_field; the hub still checks, and its refusal is shown as it is).
export const THRESHOLD_FIELDS = [
    { key: "lqi",           label: "Weak signal: LQI below",                range: "0 to 255" },
    { key: "rssi",          label: "Low signal strength: below, dBm",       range: "0 (off), or -110 to -30" },
    { key: "route_changes", label: "Route keeps changing: changes in 24 h", range: "0 to 99" },
    { key: "fail_pct",      label: "Commands often fail: failed sends, %",  range: "0 to 100" },
    { key: "rejoins",       label: "Rejoins often: rejoins in 24 h",        range: "0 to 99" },
];

// `current` = status.link_thresholds (numbers), `edited` = the inputs' text. Only changed numbers go to the hub;
// null when nothing changed. A blank or non-numeric field throws (Number("") would be a quiet 0 = flag off). A number
// out of the hub's range is sent as typed: the hub refuses it and its error is shown as it is.
export function thresholdPatch(current, edited) {
    const out = {};
    for (const { key } of THRESHOLD_FIELDS) {
        const text = String(edited[key] ?? "").trim();
        const n = text === "" ? NaN : Number(text);
        if (!Number.isFinite(n)) throw new Error("Enter a number");
        if (n !== current[key]) out[key] = n;
    }
    return Object.keys(out).length ? { link_thresholds: out } : null;
}
