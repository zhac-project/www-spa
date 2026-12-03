// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { timerGangs, timerKeys, gangLabel, isTimerReadKey, fmtAt } from "../src/timer.js";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const ahead = (secs) => new Date(NOW + secs * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");

test("timerGangs reads the hub's list and tolerates its absence", () => {
    assert.equal(timerGangs({}).length, 0);
    assert.equal(timerGangs(null).length, 0);
    assert.deepEqual(timerGangs({ timers: ["state_l1", "state_l2"] }), ["state_l1", "state_l2"]);
});

test("timerKeys carries the gang suffix on all five keys", () => {
    assert.deepEqual(timerKeys("state"),
        { onFor: "on_for", onIn: "on_in", offIn: "off_in", onAt: "on_at", offAt: "off_at" });
    const k = timerKeys("state_l1");
    assert.equal(k.offAt, "off_at_l1");
    assert.equal(k.onFor, "on_for_l1");
    assert.equal(k.onIn, "on_in_l1");
    assert.equal(k.offIn, "off_in_l1");
    assert.equal(k.onAt, "on_at_l1");
});

test("gangLabel names the gang, empty for a single endpoint", () => {
    assert.equal(gangLabel("state"), "");
    assert.equal(gangLabel("state_l1"), "L1");
    assert.equal(gangLabel("state_left"), "LEFT");
});

test("isTimerReadKey matches only the read keys, with or without a gang suffix", () => {
    assert.equal(isTimerReadKey("on_at"), true);
    assert.equal(isTimerReadKey("off_at"), true);
    assert.equal(isTimerReadKey("off_at_l2"), true);
    assert.equal(isTimerReadKey("state"), false);
    assert.equal(isTimerReadKey("on_for"), false);
    assert.equal(isTimerReadKey("off_in_l1"), false);
});

test("fmtAt: idle values give null, unknown a flag", () => {
    assert.equal(fmtAt("", NOW), null);
    assert.equal(fmtAt(null, NOW), null);
    assert.equal(fmtAt(undefined, NOW), null);
    assert.equal(fmtAt("not a time", NOW), null);
    assert.deepEqual(fmtAt("unknown", NOW), { unknown: true });
});

test("fmtAt: local 24 h clock and a relative label", () => {
    const iso = ahead(24 * 60);
    const f = fmtAt(iso, NOW);
    const d = new Date(iso);
    assert.equal(f.clock, `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
    assert.match(f.clock, /^\d\d:\d\d$/);
    assert.equal(f.rel, "in 24 min");
    assert.equal(fmtAt(ahead(125 * 60), NOW).rel, "in 2 h 5 min");
    assert.equal(fmtAt(ahead(120 * 60), NOW).rel, "in 2 h");
    assert.equal(fmtAt(ahead(59 * 60), NOW).rel, "in 59 min");
    assert.equal(fmtAt(ahead(60 * 60), NOW).rel, "in 1 h");
});

test("fmtAt: past or within 30 s is now", () => {
    assert.equal(fmtAt(ahead(-600), NOW).rel, "now");
    assert.equal(fmtAt(ahead(0), NOW).rel, "now");
    assert.equal(fmtAt(ahead(30), NOW).rel, "now");
    assert.equal(fmtAt(ahead(31), NOW).rel, "in 1 min");
});
