// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Wall panels in a real browser (test/browser-harness.mjs; the hub is tools/demo-server.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

const HOOK = `(() => {
    const log = window.__log = { confirms: [], answer: true, posts: [] };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
    const get = window.fetch;
    window.fetch = function (url, init) {
        if (String(url) === "/api/panels" && init?.method === "POST") log.posts.push(JSON.parse(init.body));
        return get.apply(this, arguments);
    };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (text) {   // "lost": the page's first question for the devices gets no answer
        if (sessionStorage.getItem("lost") && String(text).includes('"device.list"')) { sessionStorage.removeItem("lost"); return; }
        return send.apply(this, arguments);
    };
})();`;
before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "Wall panels")`;
const press = (label) => ev(`[...${CARD}.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.textContent.trim()) === ${JSON.stringify(label)}).click()`);
const shows = (s, what = s) => until(`${CARD}?.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(s)})`, what);
const gone = (s) => until(`!${CARD}.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(s)})`, `"${s}" to go`);
const tick = (n) => ev(`${CARD}.querySelectorAll("[data-devices] input")[${n}].click()`);
const last = () => ev(`window.__log.posts.at(-1)`);

// The page's script now and then fails to load from the Vite dev server: load it again, up to three times.
async function open() {
    for (let tries = 1; ; tries++) {
        await navigate("/settings");
        try { await until(CARD, "the Wall panels card", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("off: only the switch; on: the address for the panel", { skip, timeout: 40000 }, async () => {
    await open();
    await until(`${CARD}.querySelector("input[type=checkbox]") && !${CARD}.querySelector("input[type=checkbox]").checked`, "the switch, off");
    assert.equal(await ev(`${CARD}.querySelectorAll("button").length`), 0);
    await ev(`${CARD}.querySelector("input[type=checkbox]").click()`);
    await shows("ws://192.0.2.10:8090");
    assert.deepEqual(await last(), { op: "enable", on: true });
    await shows("No panel yet");
});

test("a new panel: a name, devices, then its token, once", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("No panel yet");
    await press("Add a panel");
    await until(`${CARD}.querySelectorAll("[data-devices] input").length > 3`, "the devices");
    await tick(0); await tick(1);
    await shows("2 of 64");
    await press("Save");
    await until(`document.querySelector(".toast")?.textContent.includes("1 to 32")`, "the rule for names");
    await ev(`(() => { const i = ${CARD}.querySelector("input[type=text]"); i.value = "Hall"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await press("Save");
    await shows("000102030405060708090a0b0c0d0e0f", "the token");
    const sent = await last();
    assert.deepEqual([sent.op, sent.name, sent.devices.length], ["add", "Hall", 2]);
    await press("Hide");
    await gone("000102030405060708090a0b0c0d0e0f");
    await shows("Hall");
    await shows("not connected");
});

test("other devices, another token, and taking a panel away, which asks first", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("Hall");
    await press("Edit Hall");
    await shows("2 of 64");
    await tick(0);
    await shows("1 of 64");
    await press("Save");
    await until(`window.__log.posts.length === 1`, "the change");
    const sent = await last();
    assert.deepEqual([sent.op, sent.id, sent.name, sent.devices.length], ["update", 1, "Hall", 1]);
    await until(`[...${CARD}.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === "New token for Hall")`, "the list again");
    await press("New token for Hall");
    await shows("000102030405060708090a0b0c0d0e0f", "the new token");
    await ev(`window.__log.answer = false`);
    await press("Remove Hall");
    assert.equal(await ev(`window.__log.confirms.length`), 2);
    assert.equal((await last()).op, "token");
    await ev(`window.__log.answer = true`);
    await press("Remove Hall");
    await shows("No panel yet");
});

test("the token stays until it is hidden; the form waits for the devices", { skip, timeout: 40000 }, async () => {
    await ev(`sessionStorage.setItem("lost", "1")`);
    await open();
    await shows("No panel yet");
    assert.equal(await ev(`sessionStorage.getItem("lost")`), null, "the first question was lost");
    await press("Add a panel");
    await until(`${CARD}.querySelectorAll("[data-devices] input").length > 3`, "the devices");
    await tick(0);
    await ev(`(() => { const i = ${CARD}.querySelector("input[type=text]"); i.value = "Hall"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await press("Save");
    await shows("000102030405060708090a0b0c0d0e0f", "the token");
    await press("Edit Hall");
    await press("Save");
    await until(`window.__log.posts.length === 2 && [...${CARD}.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === "Edit Hall" && !b.disabled)`, "the list again");
    assert.ok(await ev(`${CARD}.textContent.includes("000102030405060708090a0b0c0d0e0f")`), "the token is still there");
    await press("Remove Hall");
    await shows("No panel yet");
    await gone("000102030405060708090a0b0c0d0e0f");
});

test("the form fits a phone @ 360×800", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await open();
    await shows("No panel yet");
    await press("Add a panel");
    await until(`${CARD}.querySelectorAll("[data-devices] input").length > 3`, "the devices");
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
});
