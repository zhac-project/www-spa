// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the Firmware update card in a real browser (see ota-policy-ui.test.mjs), the cases around it: the hub's own
// devices have no card, a hub that cannot answer shows a line and no endless spinner, what became of "Update to" reaches the
// page when the update worker refuses it after the hub said ok (the demo hub races it: DEMO_OTA_START_RACE), and a window that
// ends at 24:00 is saved as 24:00. Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

const LAMP = "0x000B57FFFE8C4D21", ALARM = "0x025A484143414C00";

// Before the page's own scripts: records what the card sends but device.ota.get; answers its confirms; and with the flag
// localStorage.__breakGet turns the card's device.ota.get into a command the hub does not know (an error, as a hub that cannot answer).
const HOOK = `(() => {
    const log = window.__log = { sent: [], confirms: [], answer: true };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try {
            const m = JSON.parse(data);
            if (m.cmd === "device.ota.get" && localStorage.getItem("__breakGet")) return send.call(this, JSON.stringify({ ...m, cmd: "device.ota.nope" }));
            if (String(m.cmd).startsWith("device.ota.") && m.cmd !== "device.ota.get") log.sent.push({ cmd: m.cmd, args: m.args });
        } catch (_) {}
        return send.call(this, data);
    };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
})();`;

before(() => startHarness({ hook: HOOK, env: { DEMO_OTA_EXTRA: "1", DEMO_OTA_START_RACE: "1" } }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".dev-card div")].find((c) => c.querySelector(":scope > h4")?.textContent.trim() === "Firmware update")`;
const sent = () => ev(`window.__log.sent`);
const press = (start) => ev(`[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(${JSON.stringify(start)})).click()`);

async function open(ieee) {
    for (let tries = 1; ; tries++) {   // the page's script now and then fails to load from the Vite dev server: load it again, up to three times
        await navigate(`/device/${encodeURIComponent(ieee)}`);
        try { await until(`document.querySelector(".dev-tabs")`, "the device page", 5000); break; } catch (err) { if (tries >= 3) throw err; }
    }
    await until(`document.querySelector(".kv-table")`, "the Info tab");
}

test("a device on the hub itself has no Firmware update card", { skip, timeout: 40000 }, async () => {
    await open(ALARM);
    await new Promise((r) => setTimeout(r, 600));   // the card, if there were one, would have asked by now
    assert.equal(await ev(`${CARD} ? true : false`), false);
    assert.doesNotMatch(await ev(`document.body.textContent`), /Firmware update/);
    assert.equal(await ev(`document.querySelector(".spinner") ? true : false`), false, "and nothing keeps spinning");
});

test("a hub that cannot answer shows a line of text, not a spinner for good", { skip, timeout: 40000 }, async () => {
    await ev(`localStorage.setItem("__breakGet", "1")`);
    try {
        await navigate(`/device/${encodeURIComponent(LAMP)}`);
        await until(CARD, "the Firmware update card");
        await until(`/Could not read the firmware status/.test(${CARD}.textContent)`, "the line");
        assert.equal(await ev(`${CARD}.querySelector(".spinner") ? true : false`), false, "no spinner");
    } finally {
        await ev(`localStorage.removeItem("__breakGet")`);
    }
});

test("an update the worker refuses after the hub said ok shows why, without the page having seen a session", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    await until(`${CARD}?.querySelector("table")`, "the card's answer");
    await press("Update to");
    await until(`window.__log.sent.length === 1`, "the start call");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.start", args: { ieee: LAMP } }]);
    assert.doesNotMatch(await ev(`${CARD}.textContent`), /did not start/, "not yet: the worker still has it");
    await until(`/The update did not start\\./.test(${CARD}.textContent)`, "the reason, found by the card's own polling", 12000);
    assert.match(await ev(`${CARD}.textContent`), /No newer version is known for this device/, "in words");
});

test("a window that ends at 24:00 is saved as 24:00, not 00:00", { skip, timeout: 40000 }, async () => {
    await open(LAMP);
    await ev(`new Promise((ok, no) => {
        const w = new WebSocket(location.protocol.replace("http", "ws") + "//" + location.host + "/ws");
        w.onmessage = () => { w.close(); ok(); };
        w.onerror = no;
        w.onopen = () => w.send(JSON.stringify({ id: 9001, cmd: "device.ota.policy.set", args: { ieee: ${JSON.stringify(LAMP)}, policy: "auto", start: "00:00", end: "24:00" } }));
    })`);
    await open(LAMP);   // read back from the hub
    await until(`${CARD}?.querySelector("table")`, "the card's answer");
    assert.deepEqual(await ev(`[...${CARD}.querySelectorAll("input[type=time]")].map((i) => i.value)`), ["00:00", "00:00"], "the clock shows 24:00 as 00:00");
    await press("Save");
    await until(`window.__log.sent.length === 1`, "the policy call");
    assert.deepEqual(await sent(), [{ cmd: "device.ota.policy.set", args: { ieee: LAMP, policy: "auto", start: "00:00", end: "24:00" } }]);
    await until(`document.querySelector(".toast-ok")`, "the hub took it");
});
