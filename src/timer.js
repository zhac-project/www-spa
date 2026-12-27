// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The Timer card's words and keys. The hub owns the timers (device.get `timers`, the
// on_for / on_in / off_in writes, the on_at / off_at readouts); this module only names keys
// and formats what the hub reports. It never computes a deadline.

import { t } from "./i18n.js";

// Gang state keys of the device's timers: ["state"], ["state_l1", "state_l2"], or none.
export const timerGangs = (d) => (Array.isArray(d?.timers) ? d.timers : []);

// "state" -> "" (single endpoint), "state_l1" -> "_l1": the suffix every timer key carries.
export function timerKeys(gangKey) {
    const s = gangKey.slice("state".length);
    return { onFor: `on_for${s}`, onIn: `on_in${s}`, offIn: `off_in${s}`, onAt: `on_at${s}`, offAt: `off_at${s}` };
}

export const gangLabel = (gangKey) => gangKey.slice("state_".length).toUpperCase();

// The read keys leave the States table: the card shows them.
export const isTimerReadKey = (k) => /^(on|off)_at(_.+)?$/.test(k);

const two = (n) => String(n).padStart(2, "0");

// The hub's on_at / off_at: "" or missing = idle (null), "unknown" = running with no clock to
// date it, else a UTC ISO string -> local 24 h clock plus a label relative to nowMs.
export function fmtAt(v, nowMs) {
    if (v === "" || v == null) return null;
    if (v === "unknown") return { unknown: true };
    const ms = Date.parse(v);
    if (Number.isNaN(ms)) return null;
    const d = new Date(ms);
    const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
    const left = ms - nowMs;
    if (left <= 30000) return { clock, rel: t("now") };
    const m = Math.round(left / 60000);
    const h = Math.floor(m / 60), r = m % 60;
    if (!h) return { clock, rel: t("in {m} min", { m }) };
    return { clock, rel: r ? t("in {h} h {m} min", { h, m: r }) : t("in {h} h", { h }) };
}
