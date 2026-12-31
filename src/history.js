// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The device page's 24 hour chart: what to draw for the hub's device.history answer. Pure (test/history.test.mjs).
// Times are seconds before now, so negative; the hub counts from its own uptime and the page puts its clock beside them.

export const DAY_S = 86400;

// Round marks around lo..hi, 3 or 4 of them.
export function axis(lo, hi) {
    if (lo === hi) { const pad = Math.abs(lo) >= 1 || lo === 0 ? 1 : Math.abs(lo); lo -= pad; hi += pad; }
    const raw = (hi - lo) / 3, pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw * 0.999);
    const from = Math.floor(lo / step + 1e-6), to = Math.ceil(hi / step - 1e-6);
    const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const ticks = Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toFixed(digits)));
    return { lo: ticks[0], hi: ticks.at(-1), ticks };
}

// {lo, hi, last, steps: [[at, value]…] (the line), spread: [{from, to, lo, hi}…] (what it moved between within ten minutes),
// rows, near(at)} or null when nothing is known.
export function chart({ step, phase, points = [], before }) {
    const start = (ago) => Math.max(-DAY_S, -phase - ago * step);
    const rows = points.map(([ago, lo, hi, last]) => ({ from: start(ago), to: ago ? -phase - (ago - 1) * step : 0, lo, hi, last }));
    const held = before ?? null;
    if (!rows.length && held === null) return null;
    const steps = held === null ? [] : [[-DAY_S, held]];
    for (const r of rows) {   // a device reports when a value changes: until then the last one holds
        if (steps.length) steps.push([r.from, steps.at(-1)[1]]);
        steps.push([r.from, r.last]);
    }
    steps.push([0, steps.at(-1)[1]]);
    const all = [...rows.flatMap((r) => [r.lo, r.hi]), ...(held === null ? [] : [held])];
    return {
        lo: Math.min(...all), hi: Math.max(...all), last: steps.at(-1)[1], steps, rows,
        spread: rows.filter((r) => r.hi > r.lo).map(({ from, to, lo, hi }) => ({ from, to, lo, hi })),
        near(at) {
            const r = rows.filter((x) => x.from <= at).at(-1);
            if (!r) return held === null ? null : { at, last: held };
            return at <= r.to ? { at: r.from, last: r.last, lo: r.lo, hi: r.hi } : { at, last: r.last };
        },
    };
}

// 00:00, 06:00, 12:00 and 18:00 of the clock within the day before `now` (ms).
export function hourMarks(now) {
    const d = new Date(now);
    d.setHours(Math.floor(d.getHours() / 6) * 6, 0, 0, 0);
    const marks = [];
    for (; now - d.getTime() < DAY_S * 1000; d.setHours(d.getHours() - 6)) marks.unshift({ at: (d.getTime() - now) / 1000, ms: d.getTime() });
    return marks;
}
