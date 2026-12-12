// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCHEDULE_DAYS, PERIODS, isScheduleKey, parseDay, formatDay, validateDay,
         isSaswell, dayLength, reportedDay, unitOf } from "../src/schedule.js";

const DAY = "06:00/20.0 08:00/15.0 17:00/21.0 22:00/15.0";

test("seven days, Monday first, each a firmware key", () => {
    assert.equal(SCHEDULE_DAYS.length, 7);
    assert.equal(SCHEDULE_DAYS[0].key, "schedule_monday");
    assert.equal(SCHEDULE_DAYS[6].key, "schedule_sunday");
    assert.ok(isScheduleKey("schedule_wednesday"));
    assert.ok(!isScheduleKey("schedule_mode"));
    assert.ok(!isScheduleKey("program"));
});

test("a reported day becomes four editable rows and back", () => {
    const rows = parseDay(DAY);
    assert.equal(rows.length, PERIODS);
    assert.deepEqual(rows[0], { time: "06:00", temp: 20 });
    assert.deepEqual(rows[3], { time: "22:00", temp: 15 });
    assert.equal(formatDay(rows), DAY);
});

test("short or empty days pad with blank rows; blanks are left out on save", () => {
    const rows = parseDay("06:00/21 22:00/17");
    assert.equal(rows.length, PERIODS);
    assert.deepEqual(rows[2], { time: "", temp: "" });
    assert.equal(formatDay(rows), "06:00/21.0 22:00/17.0");
    assert.deepEqual(parseDay(undefined), parseDay(""));
    assert.equal(parseDay("").filter(r => r.time).length, 0);
});

test("text that is not a schedule is not parsed", () => {
    assert.equal(parseDay("garbage"), null);
    assert.equal(parseDay("06:00/20 08:00/15 11:00/15 17:00/21 22:00/15"), null);
});

test("half degrees keep their decimal", () => {
    assert.equal(formatDay([{ time: "07:30", temp: 20.5 }]), "07:30/20.5");
});

test("validation catches what the thermostat would refuse", () => {
    const ok = parseDay(DAY);
    assert.equal(validateDay(ok), null);
    assert.match(validateDay(parseDay("")), /at least one/);
    assert.match(validateDay([{ time: "08:00", temp: 20 }, { time: "06:00", temp: 18 }]), /go up/);
    assert.match(validateDay([{ time: "06:00", temp: 4.5 }]), /5.30/);
    assert.match(validateDay([{ time: "06:00", temp: 31 }]), /5.30/);
    assert.match(validateDay([{ time: "06:00", temp: 20.3 }]), /0\.5/);
    assert.match(validateDay([{ time: "", temp: 20 }]), /start time/);
    assert.match(validateDay([{ time: "06:00", temp: "" }]), /temperature/);
});

test("a day the thermostat stored padded shows its real periods and saves", () => {
    // The valve fills a short day with repeats of its last period.
    const two = parseDay("11:00/22.0 19:00/16.0 19:00/16.0 19:00/16.0");
    assert.deepEqual(two.slice(0, 2), [{ time: "11:00", temp: 22 }, { time: "19:00", temp: 16 }]);
    assert.deepEqual(two[2], { time: "", temp: "" });
    assert.equal(validateDay(two), null);
    assert.equal(formatDay(two), "11:00/22.0 19:00/16.0");

    const one = parseDay("11:00/22.0 11:00/22.0 11:00/22.0 11:00/22.0");
    assert.equal(one.filter(r => r.time).length, 1);
    assert.equal(validateDay(one), null);
    assert.equal(formatDay(one), "11:00/22.0");
});

// --- z2m day text: `HH:MM/TT.T` x n, n = 4, 6 or 8 (the editor shows what the device reported) ---

const D6 = "06:00/21.0 08:00/16.0 12:00/21.0 14:00/16.0 18:00/21.0 22:00/16.0";
const D8 = "05:00/18.0 06:00/21.0 08:00/16.0 12:00/21.0 14:00/16.0 18:00/21.0 22:00/16.0 23:30/15.0";
const filledRows = rows => rows.filter(r => r.time !== "");

test("z2m n=4: a day padded with repeats keeps all four transitions and saves as reported", () => {
    const padded = "06:00/20.0 12:00/20.0 12:00/20.0 12:00/20.0";
    const rows = reportedDay(padded, dayLength([padded]));
    assert.equal(rows.length, 4);
    assert.equal(filledRows(rows).length, 4);
    assert.equal(formatDay(rows), padded);
    assert.equal(validateDay(rows, false), null);
});

test("z2m n=6: six rows, not a blank week; an edit still sends six", () => {
    assert.equal(dayLength([D6, undefined, ""]), 6);
    const rows = reportedDay(D6, 6);
    assert.equal(rows.length, 6);
    assert.equal(filledRows(rows).length, 6);
    assert.equal(formatDay(rows), D6);
    rows[2] = { ...rows[2], temp: 22 };
    assert.equal(validateDay(rows, false), null);
    assert.equal(formatDay(rows).split(" ").length, 6);
    assert.equal(formatDay(rows).split(" ")[2], "12:00/22.0");
});

test("z2m n=8: eight rows; temperatures above 30 are the hub's to judge", () => {
    assert.equal(dayLength([D8]), 8);
    const rows = reportedDay(D8, 8);
    assert.equal(filledRows(rows).length, 8);
    assert.equal(formatDay(rows), D8);
    rows[0] = { ...rows[0], temp: 34.5 };
    assert.equal(validateDay(rows, false), null);
    assert.match(validateDay(rows), /5.30/);   // the Saswell rules, unchanged by default
});

test("z2m Fahrenheit: whole degrees pass without the Celsius range; the unit follows temperature_scale", () => {
    const f = "06:00/68.0 12:00/72.0 18:00/75.0 22:00/65.0";
    const rows = reportedDay(f, 4);
    assert.equal(formatDay(rows), f);
    assert.equal(validateDay(rows, false), null);
    assert.match(validateDay(rows), /5.30/);
    assert.equal(unitOf({ temperature_scale: "fahrenheit" }), "°F");
    assert.equal(unitOf({ temperature_scale: "celsius" }), "°C");
    assert.equal(unitOf({}), "°C");
});

test("z2m: a value that does not parse is returned as text for a plain field", () => {
    const trv602z = "06:00/21.5/3 08:30/16.0/2 12:00/21.5/3 14:00/16.0/2 18:00/21.5/3 22:30/16.0/2";
    assert.equal(reportedDay(trv602z, 6), trv602z);
    const boco = "comfort / 06:00 / eco / 12:00 / off";
    assert.equal(reportedDay(boco, 4), boco);
    assert.equal(reportedDay("06:00/20.0 garbage", 4), "06:00/20.0 garbage");
    assert.equal(dayLength([trv602z, boco]), 4);   // a text that does not parse adds no rows
});

test("z2m: a day never reported shows n blank rows, n from the expose description when no day has reported", () => {
    const desc = `Schedule for monday, example: "${D6}"`;
    assert.equal(dayLength([undefined, ""], desc), 6);
    assert.equal(dayLength([D8], desc), 8);
    assert.equal(dayLength([undefined], "free text, no example"), 4);
    assert.equal(dayLength([undefined]), 4);
    const rows = reportedDay(undefined, 6);
    assert.equal(rows.length, 6);
    assert.equal(filledRows(rows).length, 0);
    assert.match(validateDay(rows, false), /at least one/);
});

test("z2m: every one of the n periods is needed; times may repeat and need not rise", () => {
    const rows = reportedDay(D6, 6);
    rows[5] = { time: "", temp: "" };
    assert.match(validateDay(rows, false), /all 6 periods/);
    assert.equal(validateDay(reportedDay("08:00/20.0 06:00/18.0", 2), false), null);
});

test("Saswell keeps its own editor: the model picks it, parseDay and the checks are as before", () => {
    assert.ok(isSaswell("SEA801-Zigbee/SEA802-Zigbee"));
    assert.ok(!isSaswell("TS0601_thermostat_3"));
    assert.ok(!isSaswell(undefined));
    const padded = "11:00/22.0 19:00/16.0 19:00/16.0 19:00/16.0";
    assert.equal(formatDay(parseDay(padded)), "11:00/22.0 19:00/16.0");
    assert.equal(parseDay(D6), null);
    assert.equal(validateDay(parseDay(padded)), null);
});
