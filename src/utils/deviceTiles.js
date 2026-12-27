// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// What a device tile on the Devices page shows: up to four rows picked from the device's exposes, and the
// Table | Tiles preference. Presentation only -- the hub says what a device has and what it reported, this
// picks and names. No DOM, no store; pages/Devices.jsx reads the rows' values from the device's attrs.
//
// Row order: writable on/off states, lights (state + brightness as one), read-only numbers with a unit,
// read-only binaries, the last button action. A read-only row waits for the device's first report (the
// States tab does the same: reported attrs, plus writable ones that have not reported yet).
import { lightChannels } from "../light.js";
import { gangLabel } from "../timer.js";
import { fmtSince } from "../utils.js";
import { t } from "../i18n.js";

const ACCESS_STATE = 0x01, ACCESS_SET = 0x02;
const STATUS_LINE = new Set(["battery", "linkquality"]);   // the tile's status line shows these
const VIEW_KEY = "zhac.devices.view";

// "water_leak" -> "Water leak". The device page lists raw keys, so there is no helper to share.
const humanise = (k) => { const s = k.replace(/_/g, " "); return s[0].toUpperCase() + s.slice(1); };
const writable = (e) => (e.access & ACCESS_SET) !== 0;

// -> {rows: [{kind: "toggle"|"light"|"value"|"binary"|"action", key, label, unit?, min?, max?, writable}], more}
// A light row also has `levelKey` (its brightness key); `key` is its state key. `more` = rows cut by `max`.
export function tileRows(exposes, attrs, max = 4) {
    // The hub lists exposes flat ({name, type, access, ...}); a z2m composite (light, switch: `features`, with an
    // endpoint-suffixed `property` such as state_l1) is flattened to the same.
    const list = (Array.isArray(exposes) ? exposes : []).flatMap((e) => (Array.isArray(e?.features) ? e.features : [e]))
        .filter((e) => e && typeof (e.property || e.name) === "string")
        .map((e) => ({ ...e, name: e.property || e.name }))
        .filter((e) => (e.access & ACCESS_STATE) && !STATUS_LINE.has(e.name) && e.category !== "config" && e.category !== "diagnostic");
    const lights = lightChannels(list).filter((c) => c.keys.state && c.keys.brightness);
    const owned = new Set(lights.flatMap((c) => [c.keys.state, c.keys.brightness]));
    const rest = list.filter((e) => !owned.has(e.name));
    const row = (kind, e, extra) => ({ kind, key: e.name, label: (typeof e.label === "string" && e.label) || humanise(e.name), writable: false, ...extra });
    const seen = rest.filter((e) => !writable(e) && attrs?.[e.name] != null);
    const rows = [
        ...rest.filter((e) => e.type === "binary" && writable(e) && /^state(_|$)/.test(e.name))
            .map((e) => row("toggle", e, { writable: true, ...(e.name === "state" ? {} : { label: gangLabel(e.name) }) })),
        ...lights.map((c) => ({ kind: "light", key: c.keys.state, levelKey: c.keys.brightness, label: c.title, min: c.bri.min, max: c.bri.max, writable: true })),
        ...seen.filter((e) => e.type === "numeric" && e.unit).map((e) => row("value", e, { unit: e.unit })),
        ...seen.filter((e) => e.type === "binary").map((e) => row("binary", e)),
        ...seen.filter((e) => e.name === "action").map((e) => row("action", e)),
    ];
    return { rows: rows.slice(0, max), more: Math.max(0, rows.length - max) };
}

// ZCL Basic's PowerSource, as the hub sends it (a number; bit 7 says a backup battery is fitted): 3 = battery, 1 and 2 = mains.
// The words an older hub sent are understood too.
function powerOf(ps) {
    const n = typeof ps === "number" ? ps & 0x7f : NaN;
    if (n === 3 || /batter/i.test(ps)) return "battery";
    if (n === 1 || n === 2 || /mains/i.test(ps)) return "mains";
    return null;
}

// The tile's status line, as words: battery % (or just "battery"), LQI, "seen <ago>", "mains". `attrs` = what the device reported
// (they beat the list row), `detail` = device.get's answer (the list row has no power source on some firmware).
// A list row's battery of 0 means "not known"; a reported 0 is a flat battery.
export function tileStatus(d, attrs, detail) {
    const power = powerOf(detail?.power_source ?? d?.power_source);
    const reported = attrs?.battery != null ? Number(attrs.battery) : null;
    const pct = Number.isFinite(reported) ? reported : d?.battery > 0 ? d.battery : null;
    const onBattery = pct != null || power === "battery";
    const seen = fmtSince(d?.last_seen);
    return [
        pct != null ? t("Battery {n} %", { n: Math.round(pct) }) : null,
        d?.lqi != null && !d.local ? `LQI ${d.lqi}` : null,
        seen !== "\u2014" ? t("seen {ago}", { ago: seen }) : null,
        !onBattery && power === "mains" ? t("mains") : onBattery && pct == null ? t("battery") : null,
    ].filter(Boolean);
}

// Storage may be null (no window) or throw (private mode, disabled storage): the answer is then the default.
export function viewPref(storage) {
    try { return storage?.getItem(VIEW_KEY) === "tiles" ? "tiles" : "table"; } catch { return "table"; }
}

export function setViewPref(storage, v) {
    try { storage?.setItem(VIEW_KEY, v === "tiles" ? "tiles" : "table"); } catch { /* the choice lasts until reload */ }
}
