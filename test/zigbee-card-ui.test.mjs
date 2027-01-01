// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Zigbee network in a real browser (test/browser-harness.mjs): another channel, a new key, how loud the
// channels are, how the hub's progress shows, and that nothing is sent without a yes. Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

const HOOK = `(() => {
    const log = window.__log = { sent: [], confirms: [], answer: true };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if (String(m.cmd).startsWith("zigbee.")) log.sent.push({ cmd: m.cmd, args: m.args }); } catch (_) {}
        return send.call(this, data);
    };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
})();`;

before(() => startHarness({ hook: HOOK, env: { DEMO_KEY_OLD: "1" } }));
after(stopHarness);

const CARD = `[...document.querySelectorAll("section, .card")].find((c) => /^Zigbee network/.test(c.textContent.trim()))`;
const button = (name) => `[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(name)})`;
const press = (name) => ev(`${button(name)}.click()`);
const text = () => ev(`${CARD}.textContent`);

async function open() {
    await navigate("/settings");
    await until(`${CARD}?.querySelector("select")`, "the Zigbee network card", 15000);
}

test("a channel is sent after a yes, and the card follows the hub", { skip, timeout: 40000 }, async () => {
    await open();
    assert.equal(await ev(`${CARD}.querySelector("select").value`), "15", "the channel in use");
    assert.equal(await ev(`${button("Change channel")}.disabled`), true, "nothing chosen yet");
    await ev(`(() => { const s = ${CARD}.querySelector("select"); s.value = "25"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(`!${button("Change channel")}.disabled`, "the button");

    await ev(`window.__log.answer = false`);
    await press("Change channel");
    assert.deepEqual(await ev(`window.__log.sent`), [], "no without a yes");

    await ev(`window.__log.answer = true`);
    await press("Change channel");
    await until(`window.__log.sent.length`, "the call");
    assert.deepEqual(await ev(`window.__log.sent`), [{ cmd: "zigbee.settings.set", args: { channel: 25 } }]);
    assert.match(await ev(`window.__log.confirms.at(-1)`), /channel 25\?.*mains power/s, "the question says what must be on");
    await until(`/moving to the new channel/.test(${CARD}.textContent)`, "the progress");
    assert.equal(await ev(`${button("New network key")}.disabled`), true, "one change at a time");
    await until(`/Done\\. Make a new full backup/.test(${CARD}.textContent)`, "the end", 10000);
    assert.equal(await ev(`${CARD}.querySelector("select").value`), "25");
});

test("an old key is named, and a new one takes the note away", { skip, timeout: 40000 }, async () => {
    await open();
    assert.match(await text(), /can be guessed/);
    await press("New network key");
    await until(`window.__log.sent.length`, "the call");
    assert.deepEqual(await ev(`window.__log.sent`), [{ cmd: "zigbee.settings.set", args: { new_key: true } }]);
    await until(`/getting the new key/.test(${CARD}.textContent)`, "the progress");   // not yet the "Done." of the change before
    await until(`/Done\\./.test(${CARD}.textContent)`, "the end", 10000);
    assert.doesNotMatch(await text(), /can be guessed/);
});

test("the noise of the channels: no question, a row for each, the hub's advice", { skip, timeout: 40000 }, async () => {
    await open();
    const own = await ev(`${CARD}.querySelector("select").value`);
    await press("Measure noise");
    await until(`/listens to one channel after the other/.test(${CARD}.textContent)`, "the progress");
    assert.deepEqual(await ev(`window.__log.sent.map((m) => m.cmd)`), ["zigbee.channel_scan"]);
    assert.deepEqual(await ev(`window.__log.confirms`), [], "listening changes nothing");
    assert.equal(await ev(`${button("Change channel")}.disabled && ${button("New network key")}.disabled`), true);
    await until(`${CARD}.querySelector(".noise-table")`, "the table", 10000);
    const rows = await ev(`[...${CARD}.querySelectorAll(".noise-table tbody tr")].map((r) => [...r.cells].map((c) => c.textContent).join("|"))`);
    assert.equal(rows.length, 16);
    assert.equal(rows[0], "11|-78||");
    assert.equal(rows[14], "25|-93||" + (own === "25" ? "in use" : "quieter"));
    assert.equal(rows[15], "26|–||", "the radio gave no value");
    assert.equal(rows.filter((r) => r.endsWith("|in use")).length, 1);
    assert.match(await text(), /Make a new full backup/, "what the change before it asks for stays");
});
