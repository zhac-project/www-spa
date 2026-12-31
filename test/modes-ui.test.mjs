// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Home modes in a real browser (test/browser-harness.mjs; the hub is tools/demo-server.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

const HOOK = `(() => {
    const puts = window.__puts = [];
    const get = window.fetch;
    window.fetch = function (url, init) {
        if (String(url) === "/api/modes" && init?.method === "PUT") puts.push(JSON.parse(init.body));
        return get.apply(this, arguments);
    };
})();`;
before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "Home modes")`;
const press = (label) => ev(`[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`);
const field = (row, label) => `[...${CARD}.querySelectorAll("[data-mode]")[${row}].querySelectorAll("label")].find((l) => l.textContent.trim().startsWith(${JSON.stringify(label)})).querySelector("input,select")`;
const set = (row, label, value, event = "input") => ev(`(() => { const i = ${field(row, label)}; i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event("${event}", { bubbles: true })); })()`);
const shows = (s) => until(`${CARD}?.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(s)})`, s);

async function open() {   // the page's script now and then fails to load from the Vite dev server: up to three times
    for (let tries = 1; ; tries++) {
        await navigate("/settings");
        try { await until(CARD, "the Home modes card", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("the first mode is filled in, a second one is empty; saving sends them and shows the values", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("No modes yet.");
    await press("Add mode");
    assert.equal(await ev(`${field(0, "Name")}.value`), "mode");
    await set(0, "Choices", "home,  away night");
    await press("Add mode");
    await set(1, "Name", "target");
    await set(1, "Type", "number", "change");
    await until(field(1, "From"), "the range");
    await set(1, "From", "5");
    await set(1, "To", "30");
    await press("Save");
    await shows("now home");
    await shows("now 5");
    assert.deepEqual(await ev(`window.__puts.at(-1)`), { modes: [
        { name: "mode", type: "list", options: ["home", "away", "night"] }, { name: "target", type: "number", min: 5, max: 30 }] });
});

test("the hub's refusal is shown and the rows stay as typed", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("now home");
    await set(0, "Name", "My mode");
    await press("Save");
    await shows("row 1: the name must be a letter");
    assert.equal(await ev(`${field(0, "Name")}.value`), "My mode");
});

test("the rows fit a phone @ 360×800; removing them all is a save too", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await open();
    await shows("now 5");
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
    await press("Remove");
    await until(`${CARD}.querySelectorAll("[data-mode]").length === 1`, "one row to go");
    await press("Remove");
    await press("Save");
    await until(`window.__puts.length === 1`, "the save");
    await shows("No modes yet.");
    assert.deepEqual(await ev(`window.__puts.at(-1)`), { modes: [] });
});
