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
// signal and no last hop. `last_hop` is the short address of the last relay, 0 = the hub itself. `nameOfNwk(short)`
// may give the relay's name (or null).
export function linkRows(link, nameOfNwk) {
    if (!link) return [];
    const rows = [];
    const has = (k) => link[k] != null;
    const signal = [has("rssi") && `${link.rssi} dBm`, has("lqi") && `LQI ${link.lqi}`,
                    has("rssi") && has("rssi_avg") && `average ${link.rssi_avg} dBm`].filter(Boolean);
    if (signal.length) rows.push({ key: "signal", label: "Signal", value: signal.join(" · ") });
    if (has("heard_s")) rows.push({ key: "heard", label: "Last heard", value: ageText(link.heard_s) });
    if (has("last_hop")) {
        const name = link.last_hop === 0 ? null : nameOfNwk?.(link.last_hop);
        rows.push({ key: "hop", label: "Last hop",
                    value: link.last_hop === 0 ? "the hub" : name ? `${name} (${hex16(link.last_hop)})` : hex16(link.last_hop) });
    }
    if (has("deliveries")) {
        rows.push({ key: "deliveries", label: "Deliveries, 24 h",
                    value: link.deliveries === 0 ? "none yet" : `${link.failed ?? 0} failed of ${link.deliveries} deliveries` });
    }
    if (has("route_changes")) rows.push({ key: "routes", label: "Route changes, 24 h", value: String(link.route_changes) });
    if (has("rejoins")) rows.push({ key: "rejoins", label: "Rejoins, 24 h", value: String(link.rejoins) });
    return rows;
}

// The Settings card: one number for each limit status.link_thresholds reports (0 = that flag is off). Ranges are the hub's.
export const THRESHOLD_FIELDS = [
    { key: "lqi",           label: "Weak signal: LQI below" },
    { key: "rssi",          label: "Low signal strength: below, dBm" },
    { key: "route_changes", label: "Route keeps changing: changes in 24 h" },
    { key: "fail_pct",      label: "Commands often fail: failed sends, %" },
    { key: "rejoins",       label: "Rejoins often: rejoins in 24 h" },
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
