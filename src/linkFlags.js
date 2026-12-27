// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Words for the hub's weak-link flags, the rows of the device page's Link card and the Settings payload for the flag limits.
// The hub decides what is weak (`weak` on a list row, `link.weak` on device.get): this only names and lays out what it sent.
import { hex16 } from "./utils.js";
import { t, msg } from "./i18n.js";

const FLAG_TEXT = {
    lqi: msg("Weak signal"),
    rssi: msg("Low signal strength"),
    routes: msg("Route keeps changing"),
    failures: msg("Commands often fail"),
    rejoins: msg("Rejoins often"),
};

// A flag name the page does not know (a newer hub) is shown as it came.
export const flagText = (name) => (FLAG_TEXT[name] ? t(FLAG_TEXT[name]) : String(name));
export const flagsText = (names) => (names || []).map(flagText).join(", ");

// "14 s ago", "3 min ago", "2 h ago"
export function ageText(sec) {
    const s = Math.max(0, Math.floor(Number(sec)));
    if (s < 60) return t("{s} s ago", { s });
    if (s < 3600) return t("{m} min ago", { m: Math.floor(s / 60) });
    return t("{h} h ago", { h: Math.floor(s / 3600) });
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
                    has("rssi") && has("rssi_avg") && t("average {rssi} dBm", { rssi: link.rssi_avg })].filter(Boolean);
    if (signal.length) {
        rows.push({ key: "signal", label: link.direct === false ? t("Signal at the hub (the relay's link)") : t("Signal at the hub"),
                    value: signal.join(" · ") });
    }
    if (has("heard_s")) rows.push({ key: "heard", label: t("Last heard"), value: ageText(link.heard_s) });
    if (has("last_hop")) {
        const name = link.last_hop === 0 ? null : nameOfNwk?.(link.last_hop);
        rows.push({ key: "hop", label: t("Last relay"),
                    value: link.last_hop === 0 ? t("none, direct to the hub") : name ? `${name} (${hex16(link.last_hop)})` : hex16(link.last_hop) });
    }
    if (has("deliveries")) {
        rows.push({ key: "deliveries", label: t("Sends, 24 h"),
                    value: link.deliveries === 0 ? t("none yet") : t("{failed} of {sends} sends failed", { failed: link.failed ?? 0, sends: link.deliveries }) });
    }
    if (has("route_changes")) rows.push({ key: "routes", label: t("Route changes, 24 h"), value: String(link.route_changes) });
    if (has("rejoins")) rows.push({ key: "rejoins", label: t("Rejoins, 24 h"), value: String(link.rejoins) });
    return rows;
}

// The Settings card: one number for each limit status.link_thresholds reports (0 = that flag is off), with the range the hub
// accepts (zb_link_stats.h set_field; the hub still checks, and its refusal is shown as it is).
export const THRESHOLD_FIELDS = [
    { key: "lqi",           label: msg("Weak signal: LQI below"),                range: msg("0 to 255") },
    { key: "rssi",          label: msg("Low signal strength: below, dBm"),       range: msg("0 (off), or -110 to -30") },
    { key: "route_changes", label: msg("Route keeps changing: changes in 24 h"), range: msg("0 to 99") },
    { key: "fail_pct",      label: msg("Commands often fail: failed sends, %"),  range: msg("0 to 100") },
    { key: "rejoins",       label: msg("Rejoins often: rejoins in 24 h"),        range: msg("0 to 99") },
];

// `current` = status.link_thresholds (numbers), `edited` = the inputs' text. Only changed numbers go to the hub;
// null when nothing changed. A blank or non-numeric field throws (Number("") would be a quiet 0 = flag off). A number
// out of the hub's range is sent as typed: the hub refuses it and its error is shown as it is.
export function thresholdPatch(current, edited) {
    const out = {};
    for (const { key } of THRESHOLD_FIELDS) {
        const text = String(edited[key] ?? "").trim();
        const n = text === "" ? NaN : Number(text);
        if (!Number.isFinite(n)) throw new Error(t("Enter a number"));
        if (n !== current[key]) out[key] = n;
    }
    return Object.keys(out).length ? { link_thresholds: out } : null;
}
