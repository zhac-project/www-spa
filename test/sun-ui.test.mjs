// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- The hub's place for rules at sunrise and sunset, in a real browser (test/browser-harness.mjs): Settings › Time saves
// it, a text that is no place is not sent, and the Rules page says when a rule waits for it. Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

const HOOK = `(() => {
    window.__sent = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if (m.cmd === "settings.set") window.__sent.push(m.args); } catch (_) {}
        return send.call(this, data);
    };
})();`;

before(() => startHarness({ hook: HOOK, env: { DEMO_NO_PLACE: "1" } }));
after(stopHarness);

const FIELD = `document.querySelector('input[placeholder="50.45, 30.52"]')`;
const SAVE = `[...${FIELD}.closest(".card").querySelectorAll("button")].find((b) => b.textContent.trim() === "Save")`;
const type = (text) => ev(`(() => { const i = ${FIELD}; i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const NOTE = `[...document.querySelectorAll('[role="status"]')].some((c) => /location is not set/.test(c.textContent))`;

test("Settings saves the place, and only a place", { skip, timeout: 60000 }, async () => {
    await navigate("/rules");
    await until(NOTE, "the note: the demo's sunset rule has no place yet", 15000);

    await navigate("/settings");
    await until(FIELD, "the location field", 15000);
    await type("50,45 30,52");
    await until(`${SAVE}.disabled`, "Save switched off");
    assert.match(await ev(`${FIELD}.closest(".card").textContent`), /Two numbers with a point/);
    await type("50.4501, 30.5234");
    await until(`!${SAVE}.disabled`, "Save");
    await ev(`${SAVE}.click()`);
    await until(`window.__sent.length`, "the save");
    assert.equal((await ev(`window.__sent[0]`)).location, "50.4501, 30.5234");
    await until(`/sunrise 07:58, sunset 16:02/.test(${FIELD}.closest(".card").textContent)`, "today's times");

    await navigate("/rules");
    await until(`document.querySelector(".data-table")`, "the rules", 15000);
    assert.equal(await ev(NOTE), false, "the rule no longer waits");
});
