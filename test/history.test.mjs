// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the 24 hour chart's geometry (src/history.js) from the hub's device.history answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chart, axis, hourMarks, DAY_S } from "../src/history.js";

const H = (points, extra = {}) => ({ step: 600, phase: 300, points, ...extra });

test("the axis: round steps around the values, never flat", () => {
    assert.deepEqual(axis(19.2, 23.1), { lo: 18, hi: 24, ticks: [18, 20, 22, 24] });
    assert.deepEqual(axis(0, 2134), { lo: 0, hi: 3000, ticks: [0, 1000, 2000, 3000] });
    assert.deepEqual(axis(21, 21), { lo: 20, hi: 22, ticks: [20, 21, 22] });
    const small = axis(0.01, 0.04);
    assert.deepEqual(small.ticks, [0.01, 0.02, 0.03, 0.04], "no 0.30000000000000004");
    assert.ok(axis(-5.5, -1.2).lo <= -5.5 && axis(-5.5, -1.2).hi >= -1.2);
});

test("a value holds until the next report: steps, not slopes", () => {
    const c = chart(H([[3, 1, 1, 1], [0, 5, 9, 5]]));
    // bucket 3 began 300 + 3*600 s ago, bucket 0 began 300 s ago
    assert.deepEqual(c.steps, [[-2100, 1], [-300, 1], [-300, 5], [0, 5]]);
    assert.deepEqual(c.spread, [{ from: -300, to: 0, lo: 5, hi: 9 }], "only where it moved within ten minutes");
    assert.deepEqual([c.lo, c.hi, c.last], [1, 9, 5]);
});

test("the value from before the day starts the line at its left edge", () => {
    const c = chart(H([[2, 7, 7, 7]], { before: 4 }));
    assert.deepEqual(c.steps[0], [-DAY_S, 4]);
    assert.deepEqual(c.steps.at(-1), [0, 7]);
    assert.equal(c.lo, 4);
    const quiet = chart(H([], { before: 4 }));
    assert.deepEqual(quiet.steps, [[-DAY_S, 4], [0, 4]], "no report in a day: the value it has had all along");
    assert.equal(chart(H([])), null, "nothing at all");
    assert.equal(chart({ step: 600, phase: 0, keys: [] }), null, "an answer without points");
});

test("the oldest ten minutes do not start left of the day", () => {
    const c = chart(H([[143, 1, 1, 1]], { phase: 599 }));
    assert.equal(c.steps[0][0], -86399);
    assert.equal(chart(H([[143, 1, 3, 1]], { phase: 599 })).spread[0].from, -86399);
});

test("what the cross shows: the ten minutes under it, or the value that still held", () => {
    const c = chart(H([[5, 1, 3, 2], [1, 8, 8, 8]], { before: 0 }));
    assert.deepEqual(c.near(-800), { at: -900, last: 8, lo: 8, hi: 8 });
    assert.deepEqual(c.near(-3200), { at: -3300, last: 2, lo: 1, hi: 3 });
    assert.deepEqual(c.near(-2000), { at: -2000, last: 2 });
    assert.deepEqual(c.near(-80000), { at: -80000, last: 0 });
    assert.equal(chart(H([[1, 8, 8, 8]])).near(-80000), null, "before the first report: nothing");
});

test("marks on the full six hours of the clock", () => {
    const now = new Date(2026, 11, 31, 14, 20, 0).getTime();
    assert.deepEqual(hourMarks(now).map((m) => [m.at, new Date(m.ms).getHours()]),
        [[-(2 * 3600 + 1200 + 18 * 3600), 18], [-(2 * 3600 + 1200 + 12 * 3600), 0], [-(2 * 3600 + 1200 + 6 * 3600), 6], [-(2 * 3600 + 1200), 12]]);
});
