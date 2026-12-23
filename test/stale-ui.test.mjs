// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- what the page must not overwrite or keep showing when it is out of date, in a real browser against
// tools/demo-server.mjs (test/browser-harness.mjs). Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, sleep, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

// In the page: keeps the socket for a test to drop or to push on, and answers or records confirm().
const HOOK = `(() => {
    const hook = window.__hook = { asked: [], answer: false };
    window.confirm = (q) => { hook.asked.push(q); return hook.answer; };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) { hook.ws = this; return send.call(this, data); };
    const add = WebSocket.prototype.addEventListener;
    WebSocket.prototype.addEventListener = function (type, fn, opts) {
        if (type === "message") (this.__fns ||= []).push(fn);
        return add.call(this, type, fn, opts);
    };
    hook.push = (event, data) => {
        const m = new MessageEvent("message", { data: JSON.stringify({ event, data }) });
        hook.ws.__fns.forEach((fn) => fn.call(hook.ws, m));
    };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const button = (text, root = "document") => `[...${root}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
const type = (el, value) => ev(`(() => { const e = ${el}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);

test("a new script with the name of an existing one asks before it replaces it", { skip }, async () => {
    await navigate("/scripts");
    await until(`document.querySelector(".data-table code")`, "the script list");
    const name = await ev(`document.querySelector(".data-table code").textContent`);
    const stored = () => ev(`(() => { const r = ${button("Edit", `[...document.querySelectorAll(".data-table tr")].find((t) => t.querySelector("code")?.textContent === ${JSON.stringify(name)})`)}; r.click(); })()`)
        .then(() => until(`document.querySelector(".modal textarea")`, "the editor"))
        .then(() => ev(`document.querySelector(".modal textarea").value`))
        .finally(() => ev(`${button("Cancel")}.click()`));
    const before = await stored();
    await ev(`${button("+ New Script")}.click()`);
    await until(`document.querySelector(".modal textarea")`, "the new script");
    await type(`document.querySelector(".modal input.field-input")`, name);
    await type(`document.querySelector(".modal textarea")`, "-- another");
    await ev(`${button("Save")}.click()`);
    await sleep(300);
    assert.deepEqual(await ev(`window.__hook.asked`), [`Replace the script "${name}"?`]);
    assert.ok(await ev(`!!document.querySelector(".modal textarea")`), "a refused question keeps the editor open");
    await ev(`${button("Cancel")}.click()`);
    assert.equal(await stored(), before);
    await ev(`(window.__hook.answer = true, ${button("+ New Script")}.click())`);
    await until(`document.querySelector(".modal textarea")`, "the new script");
    await type(`document.querySelector(".modal input.field-input")`, name);
    await type(`document.querySelector(".modal textarea")`, "-- another");
    await ev(`${button("Save")}.click()`);
    await until(`!document.querySelector(".modal textarea")`, "the save");
    assert.equal(await stored(), "-- another");
});

test("a rename made elsewhere shows on the list and on the open device page", { skip }, async () => {
    const ieee = "0x00158D0007A1B2C3";
    const renamed = (name) => ev(`window.__hook.push("device.renamed", ${JSON.stringify({ ieee, name, friendly: name })})`);
    await navigate("/devices");
    await until(`document.body.textContent.includes("hallway_motion")`, "the device list");
    await renamed("Hall");
    await until(`[...document.querySelectorAll(".devlist a")].some((a) => a.textContent === "Hall")`, "the new name in the list", 2000);
    await ev(`location.hash = "#/device/${ieee}"`);
    await until(`document.querySelector(".editable-label-text")?.textContent === "Hall"`, "the device page");
    await renamed("Porch");
    await until(`document.querySelector(".editable-label-text")?.textContent === "Porch"`, "the new name on the device page", 2000);
});

test("after a reconnect the hub's fresh values show, not the ones from before the drop", { skip }, async () => {
    const ieee = "0xA4C138F3E2D10B77";   // kitchen_plug: a `power` reading and a `state` switch
    const power = () => ev(`[...document.querySelectorAll(".dev-states tr")].find((r) => r.querySelector("code")?.textContent === "power")?.querySelector(".ro-val")?.textContent`);
    const push = (v) => ev(`window.__hook.push("attr.bulk", [{ ieee: ${JSON.stringify(ieee)}, attrs: { power: ${v} } }])`);
    const drop = async () => {
        await ev(`(window.__hook.old = window.__hook.ws, window.__hook.old.close())`);
        await until(`!!document.querySelector(".ws-dot.disconnected")`, "the drop", 2000);
    };
    const back = () => until(`window.__hook.ws !== window.__hook.old && !!document.querySelector(".ws-dot.connected")`, "the reconnect");

    await navigate(`/device/${ieee}`);
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await ev(`[...document.querySelectorAll(".dev-tabs [role=tab]")].find((t) => t.textContent === "States").click()`);
    await until(`document.querySelector(".dev-states")`, "the values");
    const fresh = await power();
    await push(4321);
    await until(`document.querySelector(".dev-states").textContent.includes("4321")`, "the pushed value");
    await drop();
    assert.equal(await power(), "4321", "the last known value stays while the socket is down");
    await back();
    await until(`!document.querySelector(".dev-states").textContent.includes("4321")`, "the hub's own answer", 3000);
    assert.equal(await power(), fresh);
    await push(77);
    await until(`document.querySelector(".dev-states").textContent.includes("77")`, "a push after the answer");

    // The same on the tiles, which were not on the screen when the socket dropped.
    await push(4321);
    await drop();
    await back();
    await ev(`(localStorage.setItem("zhac_devices_view", "tiles"), location.hash = "#/devices")`);
    await ev(`[...document.querySelectorAll('input[name="devices-view"]')].find((i) => i.value === "tiles")?.click()`);
    const tile = `[...document.querySelectorAll(".dev-tile")].find((t) => t.querySelector(".dev-tile-name").textContent === "kitchen_plug")`;
    await until(`${tile}?.querySelector(".dev-tile-val")`, "the plug's tile");
    assert.ok(!(await ev(`${tile}.textContent`)).includes("4321"), "no value from before the drop");

    // And with the tiles on the screen: they ask again and get the values back.
    await push(4321);
    await until(`${tile}.textContent.includes("4321")`, "the pushed value on the tile");
    await drop();
    await back();
    await until(`${tile}?.textContent.includes(${JSON.stringify(fresh)}) && !${tile}.textContent.includes("4321")`, "the fresh value on the tile", 4000);
});
