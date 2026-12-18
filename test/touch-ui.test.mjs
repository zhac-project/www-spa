// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- touch screens (@media (pointer: coarse)): controls are 44 px tall, inputs 16 px (a smaller one makes iOS zoom the page
// when it is focused), and no text is under 12 px. A desktop (a fine pointer) keeps today's sizes. test/browser-harness.mjs turns touch
// emulation on below 1024 px, which is what makes `pointer: coarse` match. Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport } from "./browser-harness.mjs";

const VALVE = "0xA4C138B9C4F7E801";   // the demo hub's radiator valve: its States tab has the setpoint row
const PLUG = "0xA4C138F3E2D10B77";    // the kitchen plug: a Zigbee device with a Link card

// The text a page shows once the hub's data has arrived (the textContent, so CSS capitals do not count).
const shows = (text) => until(`document.querySelector("main")?.textContent.includes(${JSON.stringify(text)})`, `"${text}" on the page`);
// `must`: what the page has to show for its check to mean something. A text that is not on the page cannot fail the size check, so
// a page that loses it (the demo hub changes, the dialog does not get as far) fails instead of passing empty.
// New Rule: a recipe, its sensor and its light picked, which is what makes the DSL preview show.
const choose = (select, option) => ev(`(() => {
    const s = document.querySelectorAll(".modal-box select")[${select}], o = [...s.options].find((o) => ${option});
    s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true }));
})()`);
const PAGES = [
    { name: "Devices", route: "/devices", open: () => shows("hallway_motion") },
    // DEMO_RULE_WARN=1: a rule names a device the hub does not have, so its row carries the "unknown device" warning.
    { name: "Rules", route: "/rules", must: [".rule-warn"], open: () => until(`document.querySelector(".rule-warn")`, "the unknown-device warning") },
    { name: "New Rule", route: "/rules", must: [".dsl-preview"], async open() {
        await shows("Hallway light on motion");
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ New Rule").click()`);
        await until(`document.querySelector(".modal-box")`, "the New Rule dialog");
        await choose(0, `o.value === "motion_light"`);
        await until(`document.querySelectorAll(".modal-box select").length === 3`, "the recipe's device pickers");
        await choose(1, `o.value !== ""`);
        await choose(2, `o.value !== ""`);
        await until(`document.querySelector(".modal-box .dsl-preview")`, "the recipe's DSL preview");
    } },
    { name: "Device States", route: `/device/${VALVE}`, async open() {
        const tab = `[...document.querySelectorAll(".dev-tabs [role=tab]")].find((a) => a.textContent.trim() === "States")`;
        await until(tab, "the States tab");
        await ev(`${tab}.click()`);
        await until(`[...document.querySelectorAll(".dev-states tr")].some((tr) => tr.querySelector("code")?.textContent === "current_heating_setpoint")`,
                    "the thermostat's setpoint row");
    } },
    { name: "Settings", route: "/settings", open: () => shows("Ethernet") },
    // Cards and views that came with the master of 2026-12-18: Identify and the crash card, the Link and firmware cards, the tile view, the install code panel, the Lua editor.
    { name: "Info", route: "/info", must: [".crash-card, .card"], open: () => shows("Uptime") },
    { name: "Device Info", route: `/device/${PLUG}`, must: [".link-card"], open: () => until(`document.querySelector(".link-card")`, "the Link card") },
    { name: "Devices Tiles", route: "/devices", must: [".dev-tile .toggle", ".view-switch span"], async open() {
        await shows("hallway_motion");
        await ev(`document.querySelector(".view-switch input[value=tiles]").click()`);
        await until(`document.querySelector(".dev-tiles .dev-tile .toggle")`, "a tile with a switch");
    } },
    { name: "Install code", route: "/devices", must: [".card input"], async open() {
        await shows("hallway_motion");
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Install code").click()`);
        await until(`document.querySelector(".card input")`, "the install code panel");
    } },
    { name: "Script editor", route: "/scripts", must: [".lua-editor-area textarea"], async open() {
        await shows("plug_watchdog");
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Edit").click()`);
        await until(`document.querySelector(".lua-editor-area textarea")`, "the Lua editor");
    } },
];

// In the page: what is too small for a finger, and what is too small to read. Each list holds descriptors ("tag.class text").
const measure = (must = []) => `(() => {
    const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";
    const name = (el) => {
        const t = (el.getAttribute("aria-label") || el.textContent || el.value || el.placeholder || "").trim().replace(/\\s+/g, " ").slice(0, 24);
        return el.tagName.toLowerCase() + (el.classList.length ? "." + [...el.classList].join(".") : "") + (t ? " " + JSON.stringify(t) : "");
    };
    const px = (el) => parseFloat(getComputedStyle(el).fontSize);
    const short = [...document.querySelectorAll("button, .toggle, [role=tab], .view-switch span")]
        .filter((el) => shown(el) && !el.disabled && el.getBoundingClientRect().height < 43.5)
        .map((el) => name(el) + " " + el.getBoundingClientRect().height.toFixed(1) + " px");
    const input = [...document.querySelectorAll("input, select, textarea")]
        .filter((el) => shown(el) && !["checkbox", "radio", "range"].includes(el.type) && px(el) < 16)
        .map((el) => name(el) + " " + px(el) + " px");
    const text = [...document.querySelectorAll("body *")]
        .filter((el) => !["SCRIPT", "STYLE", "OPTION"].includes(el.tagName) && shown(el) &&
                        [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== "") && px(el) < 12)
        .map((el) => name(el) + " " + px(el) + " px");
    const absent = ${JSON.stringify(must)}.filter((sel) => ![...document.querySelectorAll(sel)].some(shown));
    return { short, input, text, absent };
})()`;
const list = (what, items) => `${items.length} ${what}: ${items.slice(0, 5).join(", ")}${items.length > 5 ? `, +${items.length - 5} more` : ""}`;

before(() => startHarness({ hook: "", env: { DEMO_RULE_WARN: "1" } }));
after(stopHarness);

// The precondition of the rest: the emulated screens count as touch screens, the desktop does not. (hover: none) matches at 1280 in
// headless Chrome too, so it cannot tell the two apart.
test("coarse pointer is emulated on phones and tablets, not on a desktop", { skip, timeout: 40000 }, async () => {
    const coarse = () => ev(`matchMedia("(pointer: coarse)").matches`);
    for (const [w, h] of [[360, 800], [390, 844], [820, 1180], [844, 390]]) {
        await setViewport(w, h);
        assert.equal(await coarse(), true, `(pointer: coarse) at ${w}×${h}`);
    }
    await setViewport(1280, 900);
    assert.equal(await coarse(), false, "(pointer: coarse) at 1280×900");
});

for (const page of PAGES) {
    test(`touch sizes: ${page.name} @ 390×844`, { skip, timeout: 40000 }, async () => {
        await setViewport(390, 844);
        await navigate(page.route);
        await page.open();
        await ev(`localStorage.removeItem("zhac.devices.view")`);   // the Tiles page picked the tile view: the next page starts on the table
        await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);   // layout settled
        const m = await ev(measure(page.must));
        const failures = [m.absent.length && `not shown, so not measured: ${m.absent.join(", ")}`, m.short.length && list("control(s) under 44 px", m.short), m.input.length && list("input(s) under 16 px", m.input),
                          m.text.length && list("text(s) under 12 px", m.text)].filter(Boolean);
        assert.deepEqual(failures, [], `${page.name} @ 390×844`);
    });
}

// The Lua editor draws the colours in a <pre> under a transparent textarea: they line up only while both have the same font size, and
// the 16 px floor above (iOS zooms into anything smaller) applies to the textarea alone unless the editor box itself is 16 px.
test("Lua editor: the textarea and the highlight layer share one font size @ 390×844", { skip, timeout: 40000 }, async () => {
    await setViewport(390, 844);
    await navigate("/scripts");
    await shows("plug_watchdog");
    await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Edit").click()`);
    await until(`document.querySelector(".lua-editor-area textarea")`, "the Lua editor");
    const px = (sel) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).fontSize`);
    const [area, layer, gutter] = [await px(".lua-editor-area textarea"), await px(".lua-editor-area pre"), await px(".lua-editor-gutter")];
    assert.deepEqual([layer, gutter], [area, area], "font size of the highlight layer and the line numbers vs the textarea");
    assert.equal(area, "16px");
});

// The switch is 44 px tall to tap and still draws as the 38 x 21 pill: the slider sits in the middle of its label.
test("switch keeps its look in a 44 px hit area @ 390×844", { skip, timeout: 40000 }, async () => {
    await setViewport(390, 844);
    await navigate("/rules");
    await shows("Hallway light on motion");
    const m = await ev(`(() => {
        const t = document.querySelector(".toggle").getBoundingClientRect(), s = document.querySelector(".toggle .toggle-slider").getBoundingClientRect();
        return { hit: t.height, drawn: s.height, width: s.width, above: s.top - t.top, below: t.bottom - s.bottom };
    })()`);
    assert.ok(m.hit >= 43.5, `the label is ${m.hit} px tall`);
    assert.deepEqual([m.drawn, m.width], [21, 38], "the drawn switch (height, width)");
    assert.ok(Math.abs(m.above - m.below) < 1, `the switch sits ${m.above} px from the top of its label and ${m.below} px from the bottom`);
});

// A desktop keeps the 26 px edit/delete squares of the device list and the 24 px Edit/Del buttons of the rule list.
test("fine pointer keeps today's sizes @ 1280×900", { skip, timeout: 40000 }, async () => {
    await setViewport(1280, 900);
    await navigate("/devices");
    await shows("hallway_motion");
    assert.equal(await ev(`matchMedia("(pointer: coarse)").matches`), false, "(pointer: coarse)");
    const height = (selector) => ev(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().height`);
    const act = await height(".act-btn");
    assert.ok(act < 44, `an .act-btn is ${act} px tall on a desktop`);
    await navigate("/rules");
    await shows("Hallway light on motion");
    const small = await height("button.small");
    assert.ok(small < 44, `a button.small is ${small} px tall on a desktop`);
});
