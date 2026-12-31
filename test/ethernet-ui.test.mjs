// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Ethernet, the hub's address, in a real browser (the hub is tools/demo-server.mjs: only its own
// address passes a trial there).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

const HOOK = `(() => {
    const now = Date.now, puts = window.__puts = [];
    Date.now = () => now() + (window.__later || 0);
    const get = window.fetch;
    window.fetch = async function (url, init) {
        if (String(url) !== "/api/net/address") return get.apply(this, arguments);
        if (window.__gone) throw new TypeError("Failed to fetch");
        if (init?.method === "PUT") puts.push(JSON.parse(init.body));
        else if (window.__note) return new Response(JSON.stringify({ mode: "dhcp", now: { mode: "dhcp", ip: "192.168.1.47" }, note: window.__note }));
        return get.apply(this, arguments);
    };
})();`;
before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "Ethernet")`;
const press = (label) => ev(`[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`);
const field = (label) => `[...${CARD}.querySelectorAll(".net-form label")].find((l) => l.textContent.trim().startsWith(${JSON.stringify(label)})).querySelector("input,select")`;
const set = (label, value, event = "input") => ev(`(() => { const i = ${field(label)}; i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event("${event}", { bubbles: true })); })()`);
const shows = (s) => until(`${CARD}?.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(s)})`, s, 8000);

async function open() {
    for (let tries = 1; ; tries++) {
        await navigate("/settings");
        try { await until(`${CARD}?.querySelector(".net-form")`, "the address form", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("fixed starts from the address the hub has; keeping that one needs nothing more", { skip, timeout: 40000 }, async () => {
    await open();
    assert.equal(await ev(`${CARD}.querySelectorAll("button").length`), 0);
    await set("Address of the hub", "fixed", "change");
    await until(field("Netmask"), "the fields");
    assert.deepEqual(await ev(`["Address", "Netmask", "Gateway", "DNS server"].map((l) => l === "Address" ? ${CARD}.querySelector(".net-form input").value : null)`),
        ["192.168.1.47", null, null, null]);
    assert.equal(await ev(`${field("Netmask")}.value`), "255.255.255.0");
    assert.equal(await ev(`${field("Gateway")}.value`), "192.168.1.1");
    await press("Save");
    await shows("The hub is trying a new address. Open 192.168.1.47 and sign in there");   // this page is on localhost
    await until(`${CARD}.querySelector(".net-form select")?.value === "fixed"`, "the kept setting", 8000);
    assert.deepEqual(await ev(`window.__puts`), [{ mode: "fixed", ip: "192.168.1.47", netmask: "255.255.255.0", gateway: "192.168.1.1", dns: "192.168.1.1" }]);
});

test("another address: where to go, on a phone too; the hub's refusal is shown", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await open();
    const ip = (v) => ev(`(() => { const i = ${CARD}.querySelector(".net-form input"); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await ip("192.168.1");
    await press("Save");
    await shows("ip must be an address");
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
    await set("Gateway", "");
    await shows("Without a gateway the hub cannot notice");
    await set("Gateway", "192.168.1.1");
    await ip("192.168.1.60");
    await press("Save");
    await shows("Open 192.168.1.60 and sign in there within 5 min");
    assert.equal(await ev(`${CARD}.querySelector(".net-trial a").href`), "http://192.168.1.60/");
});

test("no answer for longer than the trial takes: the hub is at the new address, and this page stops asking", { skip, timeout: 40000 }, async () => {
    await ev(`window.__gone = true, window.__later = 400e3`);
    await shows("it has probably kept its new address. Open 192.168.1.60.");
});

test("a change that was undone says so", { skip, timeout: 40000 }, async () => {
    await navigate("/settings");
    await shows("The hub is trying a new address");
    await ev(`window.__note = "not_opened"`);
    await until(`${CARD}?.textContent.includes("nobody signed in at the new address")`, "the note", 10000);
});
