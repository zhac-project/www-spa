// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Weekly thermostat schedule as the firmware reports it: one string per day,
// `schedule_<day>` = "HH:MM/T.t" periods separated by single spaces (from that
// time on, hold that temperature). Saswell valves take up to four; Zigbee2MQTT-
// style thermostats take exactly n = 4, 6 or 8, padded repeats included, and may
// run in Fahrenheit. The firmware owns the wire format and checks every write;
// this module only turns the string into editable rows and back, and (for
// Saswell) flags what the thermostat would refuse before a sleepy radiator
// valve is woken for nothing.

import { msg, t, tn } from "./i18n.js";

export const SCHEDULE_DAYS = [
    { key: "schedule_monday",    label: msg("Mon") },
    { key: "schedule_tuesday",   label: msg("Tue") },
    { key: "schedule_wednesday", label: msg("Wed") },
    { key: "schedule_thursday",  label: msg("Thu") },
    { key: "schedule_friday",    label: msg("Fri") },
    { key: "schedule_saturday",  label: msg("Sat") },
    { key: "schedule_sunday",    label: msg("Sun") },
];
export const WEEKDAYS = SCHEDULE_DAYS.slice(0, 5).map(d => d.key);
export const PERIODS = 4;
export const TEMP_MIN = 5, TEMP_MAX = 30, TEMP_STEP = 0.5;

export function isScheduleKey(k) {
    return SCHEDULE_DAYS.some(d => d.key === k);
}

const blank = () => ({ time: "", temp: "" });

// "06:00/20.0 08:00/15.0" → one row per period as reported; null when any part
// is not "HH:MM/T".
function toRows(s) {
    const rows = [];
    for (const part of String(s ?? "").trim().split(/\s+/).filter(Boolean)) {
        const m = /^(\d{1,2}):(\d{2})\/(\d+(?:\.\d+)?)$/.exec(part);
        if (!m) return null;
        rows.push({ time: `${m[1].padStart(2, "0")}:${m[2]}`, temp: Number(m[3]) });
    }
    return rows;
}

// Saswell: four rows, blanks after the last period.
// null when the text is not a schedule the editor can show.
export function parseDay(s) {
    const rows = toRows(s);
    if (!rows || rows.length > PERIODS) return null;
    // A thermostat stores a short day padded with repeats of its last period
    // (and hubs before v2026092209 reported them as such): show them as the
    // empty rows they stand for, so the day saves as it was entered.
    const same = (a, b) => a.time === b.time && a.temp === b.temp;
    while (rows.length > 1 && same(rows[rows.length - 1], rows[rows.length - 2])) rows.pop();
    while (rows.length < PERIODS) rows.push(blank());
    return rows;
}

const filled = r => r.time !== "" || (r.temp !== "" && r.temp != null);

// Rows → the string the firmware takes; blank rows are left out.
export function formatDay(rows) {
    return rows.filter(filled)
               .map(r => `${r.time}/${Number(r.temp).toFixed(1)}`)
               .join(" ");
}

// The first thing the thermostat would refuse, in words; null when fine.
// strict = the Saswell rules (rising times, 5-30 °C). A Zigbee2MQTT-style day
// (strict false) only has to be complete: the hub knows that model's range,
// unit and order, and refuses a bad write with its own words.
export function validateDay(rows, strict = true) {
    const used = rows.filter(filled);
    if (!used.length) return t("add at least one period");
    if (!strict && used.length < rows.length) return tn(rows.length, "fill in all {n} period", "fill in all {n} periods");
    let prev = -1;
    for (const r of used) {
        if (!r.time) return t("each period needs a start time");
        if (r.temp === "" || r.temp == null || Number.isNaN(Number(r.temp))) {
            return t("each period needs a temperature");
        }
        if (!strict) continue;
        const [h, m] = r.time.split(":").map(Number);
        const mins = h * 60 + m;
        if (mins <= prev) return t("start times must go up through the day");
        prev = mins;
        const temp = Number(r.temp);
        if (temp < TEMP_MIN || temp > TEMP_MAX) return t("temperature must be {min}–{max} °C", { min: TEMP_MIN, max: TEMP_MAX });
        if (Math.round(temp / TEMP_STEP) * TEMP_STEP !== temp) return t("temperature steps are {step} °C", { step: TEMP_STEP });
    }
    return null;
}

// --- Zigbee2MQTT-style days (every model but Saswell) ---

export const isSaswell = model => /^SEA80[12]\b/.test(model ?? "");

// Periods per day: the longest day any key reported, else the example in the
// expose description (z2m's `example: "06:00/20.0 ..."`), never under four.
// A text that does not parse adds no rows.
export function dayLength(texts, description) {
    const example = (String(description ?? "").match(/\d{1,2}:\d{2}\/\d/g) ?? []).length;
    return Math.max(PERIODS, example, ...texts.map(text => toRows(text)?.length ?? 0));
}

// What one day shows: n rows exactly as reported (padded repeats kept, blank
// rows only for a day never reported), or the text itself when it does not
// parse, for a plain text field.
export function reportedDay(text, n) {
    const rows = toRows(text);
    if (!rows) return String(text);
    while (rows.length < n) rows.push(blank());
    return rows;
}

export const unitOf = attrs => (attrs?.temperature_scale === "fahrenheit" ? "°F" : "°C");

// --- Moes BHT-002: the whole week is one object, `program` (Zigbee2MQTT's composite) ---
// Three day groups with four periods each, a value per part: weekdays_p1_hour, weekdays_p1_minute,
// weekdays_p1_temperature … sunday_p4_temperature. A write always carries all 36: the hub shows what was written
// until the thermostat reports again, so a part of a program would read back as the whole of it.

export const PROGRAM_GROUPS = [
    { key: "weekdays", label: msg("Mon–Fri") },
    { key: "saturday", label: msg("Sat") },
    { key: "sunday",   label: msg("Sun") },
];
export const PROGRAM_MIN = 5, PROGRAM_MAX = 35;

export const isProgram = (expose, model) =>
    expose?.name === "program" && (expose.access & 0x02) !== 0 && /^BHT-002\b/.test(model ?? "");

// The reported object (or its JSON text, as a write reads until the next report) → { group: four rows }.
// A period with a part missing is blank, so a program never reported shows an empty week.
export function programRows(value) {
    let o = value;
    if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
    const two = n => String(n).padStart(2, "0");
    return Object.fromEntries(PROGRAM_GROUPS.map(({ key }) => [key, Array.from({ length: PERIODS }, (_, i) => {
        const [h, m, temp] = ["hour", "minute", "temperature"].map(part => o?.[`${key}_p${i + 1}_${part}`]);
        return [h, m, temp].every(Number.isFinite) ? { time: `${two(h)}:${two(m)}`, temp } : blank();
    })]));
}

// Rows → the object the hub takes. Only for rows validateProgram() passes.
export function programValue(rows) {
    const out = {};
    for (const { key } of PROGRAM_GROUPS) rows[key].forEach((r, i) => {
        const [h, m] = r.time.split(":").map(Number);
        out[`${key}_p${i + 1}_hour`] = h;
        out[`${key}_p${i + 1}_minute`] = m;
        out[`${key}_p${i + 1}_temperature`] = r.temp;
    });
    return out;
}

// The first thing to fix before a program can be sent, in words; null when fine.
export function validateProgram(rows) {
    for (const { key, label } of PROGRAM_GROUPS) for (const r of rows[key]) {
        if (!r.time || !Number.isFinite(r.temp)) return tn(PERIODS, "{label}: fill in all {n} period", "{label}: fill in all {n} periods", { label: t(label) });
        if (r.temp < PROGRAM_MIN || r.temp > PROGRAM_MAX) return t("{label}: temperature must be {min}–{max} °C", { label: t(label), min: PROGRAM_MIN, max: PROGRAM_MAX });
        if (!Number.isInteger(r.temp / TEMP_STEP)) return t("{label}: temperature steps are {step} °C", { label: t(label), step: TEMP_STEP });
    }
    return null;
}
