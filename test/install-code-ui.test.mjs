// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Devices › Install code in a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev server,
// the hub from tools/demo-server.mjs): what the panel keeps after an add. Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

before(() => startHarness({ hook: "" }));
after(stopHarness);

const Q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const type = (sel, value) => ev(`(() => { const e = ${Q(sel)}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const press = (label) => ev(`[...document.querySelectorAll(".btn-strip button, .toolbar button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`);
const fields = () => ev(`({ code: ${Q("#ic-code")}.value, ieee: ${Q("#ic-ieee")}.value, fix: ${Q('.add-device input[type="checkbox"]')}.checked })`);

// The page's script now and then fails to load from the Vite dev server and the document stays empty: load it again, up to three times.
async function openPanel() {
    for (let tries = 1; ; tries++) {
        await navigate("/devices");
        try { await until(Q(".toolbar"), "the Devices page", 5000); break; } catch (err) { if (tries >= 3) throw err; }
    }
    await press("Install code");
    await until(Q("#ic-code"), "the install code panel");
}

test("after an add the code, the IEEE and fix_crc are cleared, so the next key cannot go to the last device", { skip, timeout: 40000 }, async () => {
    await openPanel();
    await type("#ic-code", "83FED3407A939723A5C639B26916D505C3B5");
    await type("#ic-ieee", "0x00124B0001020304");
    await ev(`${Q('.add-device input[type="checkbox"]')}.click()`);
    assert.deepEqual(await fields(), { code: "83FED3407A939723A5C639B26916D505C3B5", ieee: "0x00124B0001020304", fix: true });
    await press("Add code");
    await until(Q(".toast-ok"), "the success toast");
    assert.deepEqual(await fields(), { code: "", ieee: "", fix: false });
});

test("a refused add keeps what was typed", { skip, timeout: 40000 }, async () => {
    await openPanel();
    await type("#ic-ieee", "0x00124B0001020304");
    await ev(`${Q('.add-device input[type="checkbox"]')}.click()`);
    await press("Add code");   // no code: the page refuses before sending
    await until(Q(".error-text"), "the error");
    assert.deepEqual(await fields(), { code: "", ieee: "0x00124B0001020304", fix: true });
});
