// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The rule and script editors in a real page: a selection that ends outside the box leaves the dialog open, and closing
// one with unsaved changes asks first (Escape, backdrop, Cancel). The hook answers confirm() and records its questions.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, sleep, send, setViewport } from "./browser-harness.mjs";

const HOOK = `(() => {
    window.__asked = [];
    window.__answer = false;
    window.confirm = (m) => { window.__asked.push(m); return window.__answer; };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const OPEN = `!!document.querySelector(".modal")`;
const BUTTON = (text) => `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "${text}")`;
const TAB = (text) => `[...document.querySelectorAll(".modal .tabs .tab")].find((b) => b.textContent.trim() === "${text}")`;
const click = async (expr) => { await ev(`${expr}.click()`); await sleep(100); };
const type = async (selector, value) => {
    await ev(`(() => { const e = document.querySelector('${selector}'); e.value = ${JSON.stringify(value)};
        e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(100);
};
const choose = async (select, option) => {
    await ev(`(() => { const s = document.querySelectorAll(".modal select")[${select}], o = [...s.options].find((o) => ${option});
        s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await sleep(100);
};
const escape = async () => {
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(100);
};
const mouse = (type, { x, y }) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
const drag = async (from, to) => { await mouse("mousePressed", from); await mouse("mouseMoved", to); await mouse("mouseReleased", to); await sleep(100); };
const centre = (selector) => ev(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const BACKDROP = { x: 5, y: 5 };
const asked = () => ev(`window.__asked.length`);
const answer = (yes) => ev(`window.__answer = ${yes}`);

async function page(route, ready) {
    await navigate(route);
    await until(`document.body.textContent.includes("${ready}")`, ready);
}
const newScript = async () => { await page("/scripts", "plug_watchdog"); await click(BUTTON("+ New Script")); };
const editScript = async () => {
    await page("/scripts", "plug_watchdog");
    await click(BUTTON("Edit"));
    await until(`document.querySelector(".modal textarea")?.value`, "the script's text");
};
const newRule = async () => { await page("/rules", "Hallway light on motion"); await click(BUTTON("+ New Rule")); };
const editRule = async () => { await page("/rules", "Hallway light on motion"); await click(BUTTON("Edit")); };

test("a selection dragged past the box keeps the editor; a press and release on the backdrop closes it", { skip, timeout: 60000 }, async () => {
    await setViewport(1280, 900);
    await editScript();
    await drag(await centre(".modal textarea"), BACKDROP);
    assert.ok(await ev(OPEN), "the drag closed the dialog");
    assert.equal(await asked(), 0);
    await drag(BACKDROP, BACKDROP);
    assert.ok(!(await ev(OPEN)), "the backdrop no longer closes");
    assert.equal(await asked(), 0, "nothing changed, nothing to ask");
});

test("a tap on the backdrop still closes on a touch screen", { skip, timeout: 60000 }, async () => {
    await setViewport(390, 844);
    await page("/groups", "Collection");
    await click(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("New"))`);
    await until(OPEN, "the dialog");
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [BACKDROP] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await until(`!${OPEN}`, "the dialog to close");
    await setViewport(1280, 900);
});

test("a changed script asks on Escape, backdrop and Cancel, and stays open when refused", { skip, timeout: 60000 }, async () => {
    await editScript();
    await type(".modal textarea", "-- changed");
    await escape();
    assert.equal(await asked(), 1);
    await drag(BACKDROP, BACKDROP);
    assert.equal(await asked(), 2);
    await click(BUTTON("Cancel"));
    assert.equal(await asked(), 3);
    assert.equal(await ev(`document.querySelector(".modal textarea").value`), "-- changed");
    await answer(true);
    await escape();
    assert.ok(!(await ev(OPEN)));
});

test("the Lua editor keeps the first Escape for itself", { skip, timeout: 60000 }, async () => {
    await editScript();
    await type(".modal textarea", "-- changed");
    await ev(`document.querySelector(".modal textarea").focus()`);
    await escape();
    assert.equal(await asked(), 0);
    await escape();
    assert.equal(await asked(), 1);
    assert.ok(await ev(OPEN));
});

test("a new script from a template closes at once; editing it or typing a name asks", { skip, timeout: 60000 }, async () => {
    await newScript();
    await choose(0, `o.value === "0"`);
    await click(BUTTON("Cancel"));
    assert.ok(!(await ev(OPEN)));
    assert.equal(await asked(), 0);
    await click(BUTTON("+ New Script"));
    await choose(0, `o.value === "0"`);
    await type(".modal input.field-input", "my_light");
    await click(BUTTON("Cancel"));
    assert.equal(await asked(), 1);
    assert.ok(await ev(OPEN));
});

test("a saved script closes without a question", { skip, timeout: 60000 }, async () => {
    await newScript();
    await type(".modal input.field-input", "fresh_one");
    await type(".modal textarea", "-- new");
    await click(BUTTON("Save"));
    await until(`!${OPEN}`, "the save");
    assert.equal(await asked(), 0);
});

test("a changed rule asks: its name, its DSL", { skip, timeout: 60000 }, async () => {
    await editRule();
    await escape();
    assert.ok(!(await ev(OPEN)), "unchanged closes at once");
    assert.equal(await asked(), 0);
    await click(BUTTON("Edit"));
    await type("#rule-name", "Renamed");
    await escape();
    assert.equal(await asked(), 1);
    await answer(true);
    await escape();
    assert.ok(!(await ev(OPEN)));
    await answer(false);
    await click(BUTTON("Edit"));
    await type(".modal textarea", "ON x#y=1 DO publish a b ENDON");
    await click(BUTTON("Cancel"));
    assert.equal(await asked(), 3);
    assert.ok(await ev(OPEN));
    await click(BUTTON("Save"));
    await until(`!${OPEN}`, "the save");
    assert.equal(await asked(), 3);
});

test("a new rule from a template closes at once; changing its text asks", { skip, timeout: 60000 }, async () => {
    await newRule();
    await click(TAB("DSL"));
    await choose(0, `o.value === "0"`);
    await click(BUTTON("Cancel"));
    assert.ok(!(await ev(OPEN)));
    assert.equal(await asked(), 0);
    await click(BUTTON("+ New Rule"));
    await click(TAB("DSL"));
    await choose(0, `o.value === "0"`);
    await type(".modal textarea", "ON a#b=1 DO publish a b ENDON");
    await click(BUTTON("Cancel"));
    assert.equal(await asked(), 1);
});

test("the recipe builder: a recipe alone closes at once, a picked device asks", { skip, timeout: 60000 }, async () => {
    await newRule();
    await choose(0, `o.value === "motion_light"`);
    await escape();
    assert.ok(!(await ev(OPEN)));
    assert.equal(await asked(), 0);
    await click(BUTTON("+ New Rule"));
    await choose(0, `o.value === "motion_light"`);
    await until(`document.querySelectorAll(".modal select").length === 3`, "the device pickers");
    await choose(1, `o.value !== ""`);
    await click(BUTTON("Cancel"));
    assert.equal(await asked(), 1);
    assert.ok(await ev(OPEN));
    // Leaving the tab drops what was picked (the builder forgets it); the name the recipe filled in is not the person's.
    await click(TAB("DSL"));
    await click(BUTTON("Cancel"));
    assert.equal(await asked(), 1);
    assert.ok(!(await ev(OPEN)));
});
