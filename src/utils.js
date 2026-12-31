// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Small formatter helpers. Kept free of Preact-isms so they're reusable
// in stores / pages / event handlers.
import { t } from "./i18n.js";

export function fmtUptime(secs) {
    if (secs == null) return "—";
    secs = Number(secs);
    if (!Number.isFinite(secs)) return "—";
    if (secs < 60)   return t("{s}s", { s: secs });
    if (secs < 3600) return t("{m}m {s}s", { m: Math.floor(secs / 60), s: secs % 60 });
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return t("{h}h {m}m", { h, m });
}

export function fmtBytes(b) {
    if (b == null) return "—";
    b = Number(b);
    if (!Number.isFinite(b)) return "—";
    if (b < 1024)     return t("{n} B", { n: b });
    if (b < 1048576)  return t("{n} KB", { n: (b / 1024).toFixed(1) });
    return t("{n} MB", { n: (b / 1048576).toFixed(1) });
}

// Turn a Unix epoch (seconds) into "N ago" / "just now" / "—".
//
// Sanity-bound the input: anything before 2020-01-01 (1577836800) is
// treated as missing. Pre-SNTP firmware paths used to write
// seconds-since-boot here (uptime), which rendered as ~55 years ago
// ("494079h ago"). The firmware now gates writes on SNTP being
// synced; this guard catches any straggler that slips through.
export function fmtSince(ts) {
    if (ts == null || ts === 0) return "—";
    const n = Number(ts);
    if (!Number.isFinite(n) || n < 1577836800) return "—";
    const delta = Math.max(0, Math.floor(Date.now() / 1000) - n);
    if (delta < 5) return t("just now");
    return t("{time} ago", { time: fmtUptime(delta) });
}

// Turn a direct "seconds ago" count into the same display as fmtSince.
// Use this when the backend hands us a relative age (e.g. Diag's
// unhandled-frame ring — P4 only tracks uptime-seconds, not epoch).
export function fmtAgo(sec) {
    if (sec == null) return "—";
    const delta = Math.max(0, Math.floor(Number(sec)));
    if (delta < 5) return t("just now");
    return t("{time} ago", { time: fmtUptime(delta) });
}

// A rule's last_skip code (rules.status) as a short phrase.
export function fmtSkip(code) {
    if (!code) return "";
    if (code === "unchanged") return t("last report: no change");
    if (code === "condition_false") return t("last report: condition not met");
    if (code === "waiting") return t("counting the time after FOR");
    if (code === "if_false") return t("last time: the IF part did not hold");
    if (code.startsWith("action_error:")) return t("last run: {action} failed", { action: code.slice(13) });
    return code;
}

export function hex16(n) {
    if (n == null) return "—";
    return "0x" + Number(n).toString(16).toUpperCase().padStart(4, "0");
}

// script.reload's answer as the Scripts page's Apply toast (spec 2026-10-05 §3.10, §5.4): {loaded, total}, or
// {queued: true} when the hub was still restarting scripts after 5 s. The hub logs why a script failed.
export function reloadText(r) {
    if (!r || r.queued) return t("The hub is still restarting scripts");
    const v = { loaded: r.loaded, total: r.total, failed: r.total - r.loaded };
    return v.failed > 0 ? t("Scripts restarted: {loaded} of {total} started. {failed} failed: see Log.", v)
        : t("Scripts restarted: {loaded} of {total} started", v);
}

// The toast's kind for the same answer: an error when a script did not start (as ZHAC Cloud shows it),
// neutral while the hub is still at it, green when every script started.
export function reloadKind(r) {
    if (!r || r.queued) return "info";
    return r.loaded < r.total ? "err" : "ok";
}

// A device value as text: an object or list (a Zigbee2MQTT composite: a schedule, a zone list) as its JSON, "" for none.
export function attrText(v) {
    if (v == null) return "";
    return typeof v === "object" ? JSON.stringify(v) : String(v);
}

// device.attr.set's answer: {status: "queued"} for a setting the hub sends in the background (a Shelly RPC
// setting; the device's row shows it once the device confirms), else done.
export function attrSetQueued(r) {
    return r?.status === "queued";
}
// The toast for that answer: neutral "Sent — shown once the device confirms" when queued, green "Set k = v" when done.
export function attrSetToast(k, v, r) {
    if (attrSetQueued(r)) return [t("Sent — shown once the device confirms"), "info"];
    return [v === undefined ? t("Set {k}", { k }) : t("Set {k} = {v}", { k, v }), "ok"];
}

// status.tick into the last status: a field the tick leaves out keeps its value, except scripts_held. The firmware
// puts that in every tick while the hub holds its scripts, so a tick without it means the hold ended (a cloud
// Apply ends it without telling the page anything else).
export function mergeTick(prev, tick) {
    const next = { ...prev, ...tick };
    if (!("scripts_held" in tick)) delete next.scripts_held;
    return next;
}

// status.scripts_held (the boot-loop guard): the script loading at the last crash, "" when unknown.
export function heldText(name) {
    return name ? t("Scripts are not running: the hub restarted twice in a row while they were starting, the last time while loading \"{name}\". Fix or delete that script, then press Apply.", { name })
        : t("Scripts are not running: the hub restarted twice in a row while they were starting. Fix or delete the script that crashed it, then press Apply.");
}

// The Hub I/O device (and any future firmware-local one) is not a Zigbee node:
// the device row / device.get carries `local: true` and Zigbee-only controls are hidden.
export const isLocal = (dev) => !!(dev && dev.local);

// Is `key` the property `base` or one of its channels, as z2m names them: the IAS zone's `<base>_alarm_<n>` (LPC-V1's
// water_leak_alarm_1) and an endpoint label's `<base>_<n>` / `_l<n>` / `_left` / `_right` (occupancy_2, contact_l1)?
// A different property that starts with `base` (water_leak_alarm_delay, occupancy_timeout) is not. The hub matches keys
// by the same rule (zhac-components zap_common/zcl_attribute.h, zcl_attr_key_channel); this only picks what a page offers.
const CHANNEL = /^(alarm_\d{1,3}|\d{1,3}|l\d{1,3}|left|right)$/;
export const isChannelOf = (key, base) =>
    typeof key === "string" && (key === base || (key.startsWith(base + "_") && CHANNEL.test(key.slice(base.length + 1))));
// Does a device's exposes list hold `base` or one of its channels (occupancy, occupancy_left)?
export const reportsKey = (exposes, base) => (exposes || []).some((e) => e && isChannelOf(e.name, base));
