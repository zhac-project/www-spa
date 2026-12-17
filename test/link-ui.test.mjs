// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- weak-link UI in a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev server, the hub
// from tools/demo-server.mjs): the Live map, the weak-link badge, the device page's Link card and the Settings card.
// Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, send } from "./browser-harness.mjs";

// The demo hub's devices (tools/demo-server.mjs): garage_sensor is weak (lqi, failures) and routed through living_room_strip;
// the lamp is heard directly and weak in nothing; hall_button is too quiet for the passive map.
const GARAGE = "0xA4C138C7E1A25B3D", LAMP = "0x000B57FFFE8C4D21";

// Runs in the page before its own scripts: keeps every settings.set the page sends, as the hub gets it.
const HOOK = `(() => {
    const sent = window.__sent = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if (m.cmd === "settings.set") sent.push(m.args); } catch (_) {}
        return send.call(this, data);
    };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const Q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const texts = (sel) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent.trim())`);
const click = (sel, label) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(label)}).click()`);
const type = (sel, value) => ev(`(() => { const e = ${Q(sel)}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);

// The page's script now and then fails to load from the Vite dev server and the document stays empty: load it again, up to three times.
async function open(route, ready) {
    for (let tries = 1; ; tries++) {
        await navigate(route);
        try { await until(ready, "the page", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("Devices: a weak device shows a weak link badge with the reasons, a healthy one none", { skip, timeout: 40000 }, async () => {
    await open("/devices", `${Q(".devlist tbody tr")}`);
    await until(`document.querySelectorAll(".devlist tbody tr").length >= 10`, "the device rows");
    const badges = await ev(`[...document.querySelectorAll(".devlist tbody tr")].filter((r) => r.querySelector(".col-lqi .badge")).map((r) => ({
        name: r.querySelector("a").textContent.trim(), text: r.querySelector(".col-lqi .badge").textContent.trim(),
        title: r.querySelector(".col-lqi .badge").title, lqi: r.querySelector(".col-lqi").textContent.trim() }))`);
    assert.deepEqual(badges.map((b) => b.name).sort(), ["bath_floor", "garage_sensor", "study_radiator"]);
    const g = badges.find((b) => b.name === "garage_sensor");
    assert.deepEqual([g.text, g.title], ["weak link", "Weak signal, Commands often fail"]);
    assert.match(g.lqi, /^61/, "the LQI number stays beside the badge");
});

test("device page: the Link card gives signal, last hop, counters and a badge for each flag", { skip, timeout: 40000 }, async () => {
    await open(`/device/${encodeURIComponent(GARAGE)}`, Q(".link-card"));
    const rows = await ev(`Object.fromEntries([...document.querySelectorAll(".link-card tr")].map((r) => [r.querySelector("th").textContent.trim(), r.querySelector("td").textContent.trim()]))`);
    assert.match(rows["Signal"], /^-85 dBm · LQI 61/);
    assert.equal(rows["Last hop"], "living_room_strip (0x4C3D)", "a relay the device list knows is named");
    assert.equal(rows["Deliveries, 24 h"], "9 failed of 38 deliveries");
    assert.equal(rows["Rejoins, 24 h"], "0");
    assert.deepEqual(await texts(".link-card .badge-warn"), ["Weak signal", "Commands often fail"]);
    await open(`/device/${encodeURIComponent(LAMP)}`, Q(".link-card"));
    assert.equal(await ev(`${Q(".link-card")}.querySelector(".badge") === null`), true, "nothing weak: no badge");
    assert.equal(await ev(`[...document.querySelectorAll(".link-card tr")].find((r) => r.querySelector("th").textContent.trim() === "Last hop").querySelector("td").textContent.trim()`), "the hub");
});

test("Map: Live shows what the hub hears, with no scan button; Scan is still there", { skip, timeout: 40000 }, async () => {
    await open("/map", `${Q(".netmap")} && [...document.querySelectorAll(".netmap button")].some((b) => b.textContent.trim() === "Scan network")`);
    assert.equal(await ev(`document.querySelectorAll(".netmap-svgbox").length`), 0, "no scan yet: no graph");
    await click(".netmap-source button", "Live");
    await until(Q(".netmap-svgbox"), "the live graph");
    assert.match((await texts(".netmap-bar"))[0], /Live view: what the hub already hears, nothing is sent/);
    const buttons = await texts(".netmap-bar button");
    assert.ok(buttons.includes("Refresh") && !buttons.includes("Scan network"), buttons.join("|"));
    assert.equal(await ev(`document.querySelectorAll(".nm-node").length`), 14, "the hub and 13 devices; hall_button is not heard");
    assert.equal(await ev(`document.querySelectorAll(".nm-edge").length`), 10, "the 10 devices in the hub's table; the 3 routed ones are no edge");
    // the tooltip of a link carries LQI, dBm and age; the tooltip of a routed node says via
    const edge = await ev(`document.querySelector(".nm-edge title").textContent`);
    assert.match(edge, /^LQI \d+ · -\d+ dBm · heard .+ ago$/);
    assert.equal(await ev(`[...document.querySelectorAll(".nm-node")].find((n) => n.dataset.ieee === ${JSON.stringify(GARAGE)}).querySelector("title").textContent`),
                 "garage_sensor · End device · via living_room_strip");
    assert.equal(await ev(`[...document.querySelectorAll(".nm-node")].find((n) => n.dataset.ieee === ${JSON.stringify(LAMP)}).querySelector("title").textContent`),
                 "living_room_lamp · Router");
    // the by-parent list names the next hop; not seen is worded for the live view
    assert.ok((await texts(".nm-tree .nm-row")).some((t) => /garage_sensor.*via living_room_strip/.test(t)));
    assert.match((await texts(".netmap-notseen h3"))[0], /^Not heard · 1$/);
    // the details of a tapped node
    const at = await ev(`(() => { const r = [...document.querySelectorAll(".nm-node")].find((n) => n.dataset.ieee === ${JSON.stringify(GARAGE)}).querySelector("circle:not(.ring)").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    await until(Q(".netmap-info"), "the node details");
    assert.match((await texts(".netmap-info"))[0], /via living_room_strip/);
    // back to Scan: its button, no live bar
    await click(".netmap-source button", "Scan");
    await until(`[...document.querySelectorAll(".netmap button")].some((b) => b.textContent.trim() === "Scan network")`, "the scan button");
    assert.doesNotMatch((await texts(".netmap-bar"))[0], /Live view/);
    // the scan itself still works (the demo hub's scan answers at once): its own summary, the routed device now has a link
    await click(".netmap-bar button", "Scan network");
    await until(Q(".netmap-svgbox"), "the scan map");
    assert.match((await texts(".netmap-bar"))[0], /Last scan .*took 6\.4 s/);
    assert.equal(await ev(`document.querySelectorAll(".nm-edge").length`), 13, "the scan asks the routers: all 13 devices have a link");
    assert.match((await texts(".netmap-notseen h3"))[0], /^Not seen in scan · 1$/);
});

test("Settings: the Weak-link flags card sends only what changed and shows the hub's refusal as it is", { skip, timeout: 40000 }, async () => {
    await open("/settings", `[...document.querySelectorAll(".card h3")].some((h) => h.textContent.trim() === "Weak-link flags")`);
    const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "Weak-link flags")`;
    assert.deepEqual(await ev(`[...${CARD}.querySelectorAll("input")].map((i) => i.value)`), ["80", "-85", "12", "20", "3"], "the hub's limits");
    assert.match(await ev(`${CARD}.textContent`), /0 turns a flag off/);
    const field = (i) => `(${CARD}.querySelectorAll("input")[${i}])`;
    const set = (i, v) => ev(`(() => { const e = ${field(i)}; e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    const save = async () => {
        await ev(`${CARD}.querySelector("button").click()`);
        await until(`!${CARD}.querySelector("button").disabled`, "the save to end");   // the hub's answer and the status re-read are in
    };
    const sent = () => ev(`window.__sent.filter((a) => a.link_thresholds)`);
    // a blank field: refused by the page, nothing sent
    await set(0, "");
    await save();
    await until(`${CARD}.querySelector(".error-text")`, "the error");
    assert.equal(await ev(`${CARD}.querySelector(".error-text").textContent`), "Enter a number");
    assert.deepEqual(await sent(), []);
    // a number the hub refuses: its words, as they are
    await set(0, "300");
    await save();
    await until(`${CARD}.querySelector(".error-text")?.textContent === "bad settings"`, "the hub's error");
    assert.deepEqual(await sent(), [{ link_thresholds: { lqi: 300 } }]);
    // a good one: only that number goes, the card shows the hub's value after
    await set(0, "70");
    await save();
    assert.equal(await ev(`${CARD}.querySelector(".error-text")`), null, "the error is gone");
    assert.deepEqual((await sent())[1], { link_thresholds: { lqi: 70 } });
    assert.equal(await ev(`${field(0)}.value`), "70", "the value the hub kept");
    // 0 is allowed (that flag is off)
    await set(4, "0");
    await save();
    assert.deepEqual((await sent())[2], { link_thresholds: { rejoins: 0 } });
    assert.equal(await ev(`${field(4)}.value`), "0");
});
