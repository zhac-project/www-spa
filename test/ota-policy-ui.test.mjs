// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Device › Info › Firmware update in a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev
// server, the hub from tools/demo-server.mjs): what the device runs and the update on offer with its source, "Check for updates",
// the update policy (Manual / Automatic with a window) and "Update to", and Settings' switch for the two lists that are off by
// default. Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

// The demo hub's devices (tools/demo-server.mjs): the IKEA lamp runs 0x24040011 and its maker's list offers 0x24070011 (the demo starts
// with IKEA's list on: DEMO_OTA_EXTRA); the kitchen plug is a Tuya device, which no list covers.
const LAMP = "0x000B57FFFE8C4D21", PLUG = "0xA4C138F3E2D10B77";

// Runs in the page before its own scripts: keeps every device.ota.* call but the card's polling device.ota.get (and settings.set) the page
// sends, as the hub gets it, and every confirm it asks (answered with log.answer).
const HOOK = `(() => {
    const log = window.__log = { sent: [], confirms: [], answer: true };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if ((String(m.cmd).startsWith("device.ota.") && m.cmd !== "device.ota.get") || m.cmd === "settings.set") log.sent.push({ cmd: m.cmd, args: m.args }); } catch (_) {}
        return send.call(this, data);
    };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
})();`;

before(() => startHarness({ hook: HOOK, env: { DEMO_OTA_EXTRA: "1" } }));
after(stopHarness);

// ── what a test does in the page ───────────────────────────────────────────
const CARD = `[...document.querySelectorAll(".dev-card div")].find((c) => c.querySelector(":scope > h4")?.textContent.trim() === "Firmware update")`;
const sent = () => ev(`window.__log.sent`);
const buttons = () => ev(`[...${CARD}.querySelectorAll("button")].map((b) => b.textContent.trim())`);
const button = (start) => `[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(${JSON.stringify(start)}))`;
const press = (start) => ev(`${button(start)}.click()`);
const text = () => ev(`${CARD}.textContent`);
const timeInputs = () => ev(`[...${CARD}.querySelectorAll("input[type=time]")].map((i) => i.value)`);
const pick = (value) => ev(`(() => { const s = ${CARD}.querySelector("select"); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const toast = () => ev(`document.querySelector(".toast")?.textContent ?? null`);

async function open(ieee) {
    for (let tries = 1; ; tries++) {   // the page's script now and then fails to load from the Vite dev server: load it again, up to three times
        await navigate(`/device/${encodeURIComponent(ieee)}`);
        try { await until(`document.querySelector(".dev-tabs")`, "the device page", 5000); break; } catch (err) { if (tries >= 3) throw err; }
    }
    await until(CARD, "the Firmware update card");
    await until(`${CARD}.querySelector("table")`, "the card's answer from the hub");
}

test("the card shows what the lamp runs, the update on offer and its source", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    const t = await text();
    assert.match(t, /0x24040011/, "the version it runs");
    assert.match(t, /0x24070011/, "the version on offer");
    assert.match(t, /IKEA/, "and whose list it is from");
    assert.deepEqual(await buttons(), ["Check for updates", "Update to 0x24070011", "Update from a file…", "Save"]);
    assert.equal(await ev(`${CARD}.querySelector("select").value`), "manual", "the policy starts manual");
    assert.deepEqual(await timeInputs(), [], "no window for Manual");
});

test("Check for updates sends device.ota.check, and a refusal is shown in words", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    await press("Check for updates");
    await until(`window.__log.sent.length >= 1`, "the check call");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.check", args: { ieee: LAMP } }]);
    await until(`/Checked/.test(${CARD}.textContent)`, "the card's answer after the check");

    await open(PLUG);   // a Tuya plug: no list covers it
    assert.deepEqual(await timeInputs(), []);
    await press("Check for updates");
    await until(`document.querySelector(".toast-err")`, "the error toast");
    assert.match(await toast(), /no update list for this device/i, "the hub's code in words");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.check", args: { ieee: PLUG } }]);
    assert.equal((await buttons()).some((b) => b.startsWith("Update to")), false, "nothing on offer for it");
});

test("Automatic shows two time inputs, Save sends the window; Manual hides them", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    await pick("auto");
    await until(`${CARD}.querySelectorAll("input[type=time]").length === 2`, "the two time inputs");
    assert.deepEqual(await timeInputs(), ["02:00", "05:00"], "a night window to start from");
    assert.match(await text(), /Starts only inside this window, when the device is online and no other update runs\. The window uses the hub's time zone\./);
    await press("Save");
    await until(`window.__log.sent.length === 1`, "the policy call");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.policy.set", args: { ieee: LAMP, policy: "auto", start: "02:00", end: "05:00" } }]);
    await until(`document.querySelector(".toast-ok")`, "the success toast");
    await until(`${CARD}.querySelector("select").value === "auto" && ${CARD}.querySelectorAll("input[type=time]").length === 2`,
                "the card, as the hub holds it now");

    await open(LAMP);   // read back from the hub
    assert.equal(await ev(`${CARD}.querySelector("select").value`), "auto");
    assert.deepEqual(await timeInputs(), ["02:00", "05:00"]);
    await pick("manual");
    await until(`${CARD}.querySelectorAll("input[type=time]").length === 0`, "the time inputs gone");
    await press("Save");
    await until(`window.__log.sent.length === 1`, "the policy call");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.policy.set", args: { ieee: LAMP, policy: "manual" } }]);
});

test("the hub's refusal of a window is shown", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    await pick("auto");
    await until(`${CARD}.querySelectorAll("input[type=time]").length === 2`, "the two time inputs");
    await ev(`(() => { const e = ${CARD}.querySelectorAll("input[type=time]")[1]; e.value = "02:00"; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await press("Save");
    await until(`document.querySelector(".toast-err")`, "the error toast");
    assert.match(await toast(), /start and an end/, "bad_window in words");
});

test("Update to asks first, then sends device.ota.start; the update shows, and other devices see the hub is busy", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    await ev(`window.__log.answer = false`);
    await press("Update to");
    await until(`window.__log.confirms.length === 1`, "the question");
    assert.match(await ev(`window.__log.confirms[0]`), /0x24070011/, "it names the version");
    assert.match(await ev(`window.__log.confirms[0]`), /10 to 60 minutes/, "and how long it takes");
    assert.deepEqual(await sent(), [], "No: nothing sent");

    await ev(`window.__log.answer = true`);
    await press("Update to");
    await until(`window.__log.sent.length === 1`, "the start call");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.start", args: { ieee: LAMP } }]);
    await until(`/Downloading|Waiting for the device|Sending the image/.test(${CARD}.textContent)`, "the update's state in words");
    assert.equal((await buttons()).includes("Cancel update"), true, "it can be cancelled while it runs");
    assert.equal((await buttons()).some((b) => b.startsWith("Update to")), false, "and not started twice");

    // the engine is busy for every other device (the demo's update runs for about 25 s)
    await open(PLUG);
    assert.match(await text(), /Another device is updating/);
    assert.match(await text(), /one update at a time/);
    assert.equal(await ev(`${button("Update from a file")}.disabled`), true);
});

test("Settings: the switch for IKEA's and LEDVANCE's lists sends ota_extra_feeds", { skip, timeout: 40000 }, async () => {
    await navigate("/settings");
    const BOX = `[...document.querySelectorAll("input[type=checkbox]")].find((i) => i.getAttribute("aria-label") === "More update sources")`;
    await until(BOX, "the switch");
    assert.equal(await ev(`${BOX}.checked`), true, "the demo started with them on");
    assert.match(await ev(`document.body.textContent`), /IKEA \(plain http\) and LEDVANCE; off by default/, "with its note");
    await ev(`${BOX}.click()`);
    await until(`window.__log.sent.some((m) => m.cmd === "settings.set")`, "the settings call");
    assert.deepEqual(await sent(), [{ cmd: "settings.set", args: { ota_extra_feeds: false } }]);
    await until(`${BOX}.checked === false`, "the switch, as the hub holds it now");
});
