// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Device › Options › Transition in a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev
// server, the hub from tools/demo-server.mjs). Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

// The demo hub's devices (tools/demo-server.mjs): a lamp with brightness and no transition set, a colour strip with 2 s, a plug without brightness.
const LAMP = "0x000B57FFFE8C4D21", STRIP = "0xa4c13853daa18635", PLUG = "0xA4C138F3E2D10B77";

// Runs in the page before its own scripts: keeps every device.options.set the page sends, as the hub gets it.
const HOOK = `(() => {
    const sent = window.__sent = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if (m.cmd === "device.options.set") sent.push(m.args); } catch (_) {}
        return send.call(this, data);
    };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

// ── what a test does in the page ───────────────────────────────────────────
// The Transition row of the Options tab: its input and its Save button, or null when the tab has none.
const ROW = `[...document.querySelectorAll(".opt-throttle")].find((r) => r.querySelector("label span")?.textContent.startsWith("Transition"))`;
const INPUT = `${ROW}?.querySelector("input")`;
async function openOptions(ieee) {
    await navigate(`/device/${encodeURIComponent(ieee)}`);
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await ev(`[...document.querySelectorAll(".dev-tabs a")].find((a) => a.textContent.trim() === "Options").click()`);
    await until(`document.querySelector(".tab-panel .tab-hint")`, "the Options tab");
}
const type = (value) => ev(`(() => { const e = ${INPUT}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const save = () => ev(`${ROW}.querySelector("button").click()`);
const sent = () => ev(`window.__sent`);
const toast = () => ev(`document.querySelector(".toast")?.textContent ?? null`);

// ── Task 11: the field, the number it sends, the empty input ───────────────
test("shows transition only for brightness devices", { skip, timeout: 40000 }, async () => {
    await openOptions(LAMP);
    assert.equal(await ev(`!!${ROW}`), true, "a lamp with brightness has the field");
    assert.equal(await ev(`${INPUT}.value`), "", "unset: empty");
    await openOptions(STRIP);
    assert.equal(await ev(`${INPUT}.value`), "2", "the strip's 2 s from device.get");
    await openOptions(PLUG);
    assert.equal(await ev(`!!${ROW}`), false, "a plug has no brightness, so no field");
});

test("sends device.options.set {ieee, transition: 1.5}", { skip, timeout: 40000 }, async () => {
    await openOptions(LAMP);
    await type("1.5");
    await save();
    await until(`window.__sent.length === 1`, "the options call");
    assert.deepEqual(await sent(), [{ ieee: LAMP, transition: 1.5 }], "a JSON number, not a string");
    await until(`document.querySelector(".toast-ok")`, "the success toast");
});

test("empty input sends transition: null", { skip, timeout: 40000 }, async () => {
    await openOptions(STRIP);
    await type("");
    await save();
    await until(`window.__sent.length === 1`, "the options call");
    assert.deepEqual(await sent(), [{ ieee: STRIP, transition: null }]);
    await until(`document.querySelector(".toast-ok")`, "the success toast");
});

test("the hub's refusal is shown in the toast", { skip, timeout: 40000 }, async () => {
    await openOptions(LAMP);
    await type("-1");   // the input's min is only a hint: the hub decides
    await save();
    await until(`document.querySelector(".toast-err")`, "the error toast");
    assert.match(await toast(), /transition: seconds 0 to 6553\.4, or null/, "the hub's own words");
    assert.deepEqual(await sent(), [{ ieee: LAMP, transition: -1 }], "the page sent it as typed");
});
