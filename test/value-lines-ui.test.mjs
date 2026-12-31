// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the ready lines on the device page in a real browser (test/browser-harness.mjs). Skipped without a Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, setViewport, ev, until, REACH, reachReport } from "./browser-harness.mjs";

const HOOK = `Object.defineProperty(navigator, "clipboard", { value: { writeText: async (s) => { window.__copied = s; } } });
Object.defineProperty(window, "isSecureContext", { value: true });`;
before(() => startHarness({ hook: HOOK }));
after(stopHarness);

// the demo's door sensor
test("choose a value, copy its rule", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 740);
    await navigate("/device/0xA4C1386F0D3E2A19");
    await until(`[...document.querySelectorAll("[role=tab]")].length`, "the tabs");
    await ev(`[...document.querySelectorAll("[role=tab]")].find((x) => x.textContent.trim() === "States").click()`);
    await until(`document.querySelector(".value-lines summary")`, "the block");
    await ev(`document.querySelector(".value-lines summary").click()`);
    await ev(`(() => { const s = document.querySelector(".value-lines select"); s.value = "contact"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(`/#contact=[01] DO log contact ENDON/.test(document.querySelector(".value-lines").textContent)`, "the rule of the chosen value");
    await ev(`document.querySelector(".value-lines button").click()`);
    await until(`/#contact=[01] DO log contact ENDON$/.test(window.__copied || "")`, "the copy");
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
});
