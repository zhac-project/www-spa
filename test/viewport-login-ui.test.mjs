// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the viewport guard for the sign-in card (see viewport-ui.test.mjs for the pages behind it): a fresh hub, DEMO_AUTH=setup,
// shows the set-up card on every route. Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

// The sign-in card fails today when its key is here: "Login @ <w>×<h>" (U+00D7, never the letter x) → "S2 <item>: <what fails>".
const KNOWN_RED = new Map([
]);

const VIEWPORTS = [[360, 800], [390, 844], [820, 1180], [844, 390]];

const keys = VIEWPORTS.map(([w, h]) => `Login @ ${w}×${h}`);
for (const key of KNOWN_RED.keys()) assert.ok(keys.includes(key), `KNOWN_RED names no test: ${key} (the sign is × U+00D7, not the letter x)`);

before(() => startHarness({ hook: "", env: { DEMO_AUTH: "setup" } }));
after(stopHarness);

for (const [w, h] of VIEWPORTS) {
    const key = `Login @ ${w}×${h}`;
    test(key, { skip, timeout: 40000 }, async () => {
        await setViewport(w, h);
        await navigate("/info");
        await until(`document.querySelector(".login-card")`, "the set-up card");
        await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);   // layout settled
        const { overflow, unreachable } = await ev(REACH);
        const red = overflow > 0 || unreachable.length > 0;
        if (KNOWN_RED.has(key)) assert.ok(red, `stale allowlist entry: ${key}, remove it`);
        else assert.ok(!red, `${key}: ${reachReport({ overflow, unreachable })}`);
    });
}
