// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- what the page must not overwrite or keep showing when it is out of date, in a real browser against
// tools/demo-server.mjs (test/browser-harness.mjs). Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, sleep, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

// In the page: keeps the socket for a test to drop or to push on, records what was sent, and answers or records confirm().
// hold: a command that stays unanswered; refuse: one the hub answers "busy" (from localStorage: already at the first load);
// mute: frames with this text never reach the page.
const HOOK = `(() => {
    const hook = window.__hook = { asked: [], answer: false, sent: [], held: [], hold: "", mute: "",
                                   refuse: localStorage.getItem("zt_refuse") || "" };
    window.confirm = (q) => { hook.asked.push(q); return hook.answer; };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        if (!this.url.endsWith("/ws")) return send.call(this, data);   // the dev server's own socket
        hook.ws = this;
        const m = JSON.parse(data);
        hook.sent.push(m.cmd);
        if (m.cmd === hook.hold) { hook.held.push(m.id); return; }
        if (m.cmd === hook.refuse) { setTimeout(() => hook.deliver({ id: m.id, ok: false, err: "busy" })); return; }
        return send.call(this, data);
    };
    const add = WebSocket.prototype.addEventListener;
    WebSocket.prototype.addEventListener = function (type, fn, opts) {
        if (type !== "message") return add.call(this, type, fn, opts);
        (this.__fns ||= []).push(fn);
        return add.call(this, type, (e) => { if (!hook.mute || !e.data.includes(hook.mute)) fn.call(this, e); }, opts);
    };
    hook.deliver = (frame) => {
        const m = new MessageEvent("message", { data: JSON.stringify(frame) });
        hook.ws.__fns.forEach((fn) => fn.call(hook.ws, m));
    };
    hook.push = (event, data) => hook.deliver({ event, data });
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
    await ev(`(window.__hook.answer = true, ${button("Cancel")}.click(), window.__hook.answer = false)`);   // discard the edit
    await until(`!document.querySelector(".modal textarea")`, "the editor to close");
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
    // Again and again: the demo's answer to the page's own question may come later, which a hub's cannot.
    await until(`(window.__hook.push("attr.bulk", [{ ieee: ${JSON.stringify(ieee)}, attrs: { power: 4321 } }]), new Promise((r) => setTimeout(() => r(document.querySelector(".dev-states").textContent.includes("4321")), 200)))`, "the pushed value");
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

// Safety: the editor must start from what the hub holds now, not from what the page loaded earlier.
const card = (name) => `[...document.querySelectorAll(".safety-card")].find((c) => c.querySelector(".safety-name").textContent === ${JSON.stringify(name)})`;
const editFlood = () => ev(`${button("Edit", card("Flood"))}.click()`);
const sirenTime = `[...document.querySelectorAll(".safety-editor label")].find((l) => l.textContent.startsWith("Alarm time"))?.querySelector("input")`;
// Another tab: the hub's config changed by `change` (JavaScript on `cfg`), with no push this page reloads on.
const elsewhere = (change) => ev(`new Promise((done, fail) => {
    const ws = new WebSocket(window.__hook.ws.url);
    const ask = (id, cmd, args) => ws.send(JSON.stringify({ id, cmd, args }));
    ws.addEventListener("open", () => ask(1, "alarm.get", {}));
    ws.addEventListener("message", (e) => {
        const m = JSON.parse(e.data);
        if (m.id === 1) { const cfg = m.data.config; delete cfg.codes_count; ${change}; ask(2, "alarm.config.set", { config: cfg }); }
        if (m.id === 2) { ws.close(); m.ok ? done(true) : fail(new Error(m.err)); }
    });
})`);
async function safety() {
    await navigate("/safety");
    await until(`document.querySelector(".safety-card") && !document.querySelector(".safety-add").disabled`, "the Safety page");   // a test below deletes Flood
    await sleep(500);   // the device exposes the editor waits for
}

test("the profile editor opens with the hub's current profile", { skip }, async () => {
    await safety();
    await elsewhere(`cfg.profiles.find((p) => p.name === "Flood").siren_time = 1234`);
    await editFlood();
    await until(sirenTime, "the editor");
    assert.equal(await ev(`${sirenTime}.value`), "1234");
});

test("the profile editor does not open when the hub does not answer", { skip }, async () => {
    await safety();
    await ev(`(window.__hook.refuse = "alarm.get")`);
    await editFlood();
    await until(`document.querySelector(".error-text")?.textContent === "busy"`, "the refusal", 2000);
    assert.ok(!(await ev(`!!document.querySelector(".safety-editor")`)));
});

test("a profile deleted elsewhere is said to be gone instead of being edited", { skip }, async () => {
    await safety();
    await ev(`(window.__hook.mute = "alarm.changed")`);   // the card must still be there to press Edit on
    await elsewhere(`cfg.profiles = cfg.profiles.filter((p) => p.name !== "Flood")`);
    await editFlood();
    await until(`document.body.textContent.includes("Flood was deleted")`, "the message", 2000);
    await until(`!${card("Flood")}`, "the card to go");
    assert.ok(!(await ev(`!!document.querySelector(".safety-editor")`)));
});

const PLUG = "0xA4C138F3E2D10B77";
const value = (key) => ev(`[...document.querySelectorAll(".dev-states tr")].find((r) => r.querySelector("code")?.textContent === ${JSON.stringify(key)})?.querySelector(".ro-val")?.textContent`);
const reconnect = async () => {
    await ev(`(window.__hook.old = window.__hook.ws, window.__hook.old.close())`);
    await until(`window.__hook.ws !== window.__hook.old && !!document.querySelector(".ws-dot.connected")`, "the reconnect");
};
async function states() {
    await navigate(`/device/${PLUG}`);
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await ev(`[...document.querySelectorAll(".dev-tabs [role=tab]")].find((t) => t.textContent === "States").click()`);
    await until(`document.querySelector(".dev-states")`, "the values");
}

test("a push before the fresh answer keeps the other values, and a device that is gone says so", { skip }, async () => {
    await states();
    // pushed again until it shows: the page can have the device's values before the device list, and until then a push finds no row
    await until(`(window.__hook.push("attr.bulk", [{ ieee: "${PLUG}", attrs: { power: 4321 } }]),
        document.querySelector(".dev-states").textContent.includes("4321"))`, "the pushed value");
    await ev(`(window.__hook.hold = "device.get")`);
    await reconnect();
    await until(`window.__hook.held.length === 1`, "the page to ask again");
    await ev(`window.__hook.push("attr.bulk", [{ ieee: "${PLUG}", attrs: { linkquality: 9 } }])`);
    await until(`document.querySelector(".dev-states").textContent.includes("linkquality")`, "the push");
    assert.equal(await value("power"), "4321");
    await ev(`window.__hook.deliver({ id: window.__hook.held[0], ok: false, err: "device not found" })`);
    await until(`document.querySelector(".error-text")?.textContent === "Failed to load: device not found"`, "the error", 2000);
});

test("a refresh that fails after a reconnect keeps the page, and what is being typed on it", { skip }, async () => {
    await navigate(`/device/${PLUG}`);
    await until(`document.querySelector(".editable-label button") && window.__hook.sent.includes("rule.list")`, "the name and the list");
    await ev(`document.querySelector(".editable-label button").click()`);
    await until(`document.querySelector(".editable-label input")`, "the name field");
    await type(`document.querySelector(".editable-label input")`, "Half a na");
    await ev(`(window.__hook.hold = "device.get")`);
    await reconnect();
    await until(`window.__hook.held.length === 1`, "the page to ask again");
    await ev(`window.__hook.deliver({ id: window.__hook.held[0], ok: false, err: "busy" })`);
    await until(`document.body.textContent.includes("Could not refresh this device: busy")`, "the message", 2000);
    assert.equal(await ev(`document.querySelector(".editable-label input")?.value`), "Half a na");
});

test("Enter in a name field that was not typed in does not undo a rename made meanwhile", { skip }, async () => {
    await navigate(`/device/${PLUG}`);
    await until(`document.querySelector(".editable-label button") && window.__hook.sent.includes("rule.list")`, "the name and the list");
    await ev(`document.querySelector(".editable-label button").click()`);
    await until(`document.querySelector(".editable-label input")`, "the name field");
    await ev(`window.__hook.push("device.renamed", { ieee: "${PLUG}", name: "Kettle" })`);
    await sleep(100);
    await ev(`document.querySelector(".editable-label input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
    await until(`document.querySelector(".editable-label-text")?.textContent === "Kettle"`, "the new name", 2000);
    assert.ok(!(await ev(`window.__hook.sent.includes("device.rename")`)));
});

test("after a reconnect the pickers use what they know and ask no device again", { skip }, async () => {
    await safety();
    await reconnect();
    await ev(`(location.hash = "#/info")`);
    await sleep(300);
    await ev(`(window.__hook.sent.length = 0, location.hash = "#/safety")`);
    await until(`document.querySelector(".safety-add") && !document.querySelector(".safety-add").disabled`, "the Safety page again");
    await sleep(500);
    assert.equal(await ev(`window.__hook.sent.filter((c) => c === "device.get").length`), 0);
});

test("a script list that never loaded is read before a new script is saved", { skip }, async () => {
    const save = async () => {
        await ev(`${button("+ New Script")}.click()`);
        await until(`document.querySelector(".modal textarea")`, "the new script");
        await type(`document.querySelector(".modal input.field-input")`, "heating_schedule");
        await type(`document.querySelector(".modal textarea")`, "-- another");
        await ev(`${button("Save")}.click()`);
        await sleep(300);
    };
    await navigate("/info");
    await ev(`localStorage.setItem("zt_refuse", "script.list")`);
    await navigate("/scripts");
    await until(`window.__hook.sent.includes("script.list")`, "the refused list");
    await ev(`localStorage.removeItem("zt_refuse")`);
    await save();
    assert.ok(await ev(`!!document.querySelector(".modal textarea")`), "not saved while the list cannot be read");
    assert.ok(await ev(`document.body.textContent.includes("Not saved")`));
    await ev(`(window.__hook.refuse = "", window.__hook.answer = true, ${button("Cancel")}.click(), window.__hook.answer = false)`);
    await until(`!document.querySelector(".modal textarea")`, "the editor to close");
    await ev(`window.__hook.asked.length = 0`);
    await save();
    assert.deepEqual(await ev(`window.__hook.asked`), [`Replace the script "heating_schedule"?`]);
});
