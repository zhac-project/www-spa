// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Zigbee network in a real browser (test/browser-harness.mjs): another channel, a new key, how the hub's
// progress shows, and that nothing is sent without a yes. Skipped when there is no Chrome (CHROME_BIN names one).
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
    assert.match(await text(), /it can be guessed/);
    await press("New network key");
    await until(`window.__log.sent.length`, "the call");
    assert.deepEqual(await ev(`window.__log.sent`), [{ cmd: "zigbee.settings.set", args: { new_key: true } }]);
    await until(`/Done\\./.test(${CARD}.textContent)`, "the end", 10000);
    assert.doesNotMatch(await text(), /it can be guessed/);
});
