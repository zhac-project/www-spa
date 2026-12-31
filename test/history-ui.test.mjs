// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the 24 hour chart on the device page in a real browser (test/browser-harness.mjs). Skipped without a Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, setViewport, ev, until, REACH, reachReport } from "./browser-harness.mjs";

before(() => startHarness({}));
after(stopHarness);

const read = `document.querySelector(".chart-read").textContent`;

test("open it, choose a value, look at a time", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 740);
    await navigate("/device/0x00158D00045F6E7D");   // the demo's temperature sensor
    await until(`[...document.querySelectorAll("[role=tab]")].length`, "the tabs");
    await ev(`[...document.querySelectorAll("[role=tab]")].find((x) => x.textContent.trim() === "States").click()`);
    await until(`document.querySelector(".value-chart > summary")`, "the block");
    assert.equal(await ev(`!!document.querySelector(".chart")`), false, "nothing is asked for before it is opened");
    await ev(`document.querySelector(".value-chart > summary").click()`);
    await until(`document.querySelector(".chart-line")`, "the first value's line");
    assert.equal(await ev(`document.querySelector(".value-chart select").value`), "battery");
    await ev(`(() => { const s = document.querySelector(".value-chart select"); s.value = "temperature"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(`/^Now [\\d.,]+ °C, lowest/.test(${read})`, "the chosen value with its unit");
    await ev(`(() => { const p = document.querySelector(".chart-plot"), r = p.getBoundingClientRect();
        p.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + 20 })); })()`);
    await until(`/^\\d\\d:\\d\\d.* °C/.test(${read}) && document.querySelector(".chart-cross") && document.querySelector(".chart-dot")`, "the time under the pointer");
    const before = await ev(read);
    await ev(`(() => { const p = document.querySelector(".chart-plot"); for (let i = 0; i < 12; i++) p.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })); })()`);
    await until(`${read} !== ${JSON.stringify(before)}`, "the arrow keys");
    await ev(`document.querySelector(".chart-table > summary").click()`);
    assert.ok(await ev(`document.querySelectorAll(".chart-table tbody tr").length`) > 50);
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
});
