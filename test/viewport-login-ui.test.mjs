// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the viewport guard for the sign-in card (see viewport-ui.test.mjs for the pages behind it): a fresh hub, DEMO_AUTH=setup,
// shows the set-up card on every route. Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport } from "./browser-harness.mjs";

// The sign-in card fails today when its key is here: "Login @ <w>×<h>" (U+00D7, never the letter x) → "S2 <item>: <what fails>".
const KNOWN_RED = new Map([
]);

const VIEWPORTS = [[360, 800], [390, 844], [820, 1180], [844, 390]];

// In the page: how far the document scrolls sideways, and which controls the user cannot reach (copied from viewport-ui.test.mjs).
const REACH = `(() => {
    const de = document.documentElement;
    const overflow = de.scrollWidth - de.clientWidth;
    const unreachable = [];
    for (const el of document.querySelectorAll("button, input, select, textarea, [role=tab]")) {
        if (el.getClientRects().length === 0) continue;
        const r = el.getBoundingClientRect();
        let reachable = r.left >= -1 && r.right <= innerWidth + 1;
        for (let a = el.parentElement; a; a = a.parentElement) {
            const ox = getComputedStyle(a).overflowX;
            if (ox === "auto" || ox === "scroll") { reachable = true; break; }
            if (ox === "hidden" || ox === "clip") {
                const ar = a.getBoundingClientRect();
                if (r.left < ar.left - 1 || r.right > ar.right + 1) { reachable = false; break; }
            }
        }
        if (!reachable) {
            const text = el.getAttribute("aria-label") || el.textContent.trim() || el.value || el.placeholder || el.name || "";
            unreachable.push(el.tagName.toLowerCase() + " " + JSON.stringify(text.replace(/\\s+/g, " ").slice(0, 30)));
        }
    }
    return { overflow, unreachable };
})()`;

// The set-up card at a route, once it shows. Page.navigate returns at the commit, so `ev` can still reach the last document until the origin
// changes. Now and then Chrome aborts the Vite dev server's module requests and the app never starts (an empty #app): reload, up to 3 tries.
async function open(route) {
    for (let attempt = 1; ; attempt++) {
        const origin = await ev(`performance.timeOrigin`);
        await navigate(route);
        try { return await until(`performance.timeOrigin !== ${origin} && document.querySelector(".login-card")`, "the set-up card", 4000); }
        catch (e) { if (attempt === 3) throw e; }
    }
}

const keys = VIEWPORTS.map(([w, h]) => `Login @ ${w}×${h}`);
for (const key of KNOWN_RED.keys()) assert.ok(keys.includes(key), `KNOWN_RED names no test: ${key} (the sign is × U+00D7, not the letter x)`);

before(() => startHarness({ hook: "", env: { DEMO_AUTH: "setup" } }));
after(stopHarness);

for (const [w, h] of VIEWPORTS) {
    const key = `Login @ ${w}×${h}`;
    test(key, { skip, timeout: 40000 }, async () => {
        await setViewport(w, h);
        await open("/info");
        await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);   // layout settled
        const { overflow, unreachable } = await ev(REACH);
        const red = overflow > 0 || unreachable.length > 0;
        if (KNOWN_RED.has(key)) assert.ok(red, `stale allowlist entry: ${key}, remove it`);
        else assert.ok(!red, `${key}: scrolls sideways by ${overflow} px` + (unreachable.length ?
            `; ${unreachable.length} control(s) out of reach: ${unreachable.slice(0, 5).join(", ")}` + (unreachable.length > 5 ? `, +${unreachable.length - 5} more` : "") : ""));
    });
}
