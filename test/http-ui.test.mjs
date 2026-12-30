// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- The hosts that rules and scripts may call, in a real browser (test/browser-harness.mjs): Settings › Misc saves
// the list as typed, and a list the hub refuses is said to be refused. Skipped when there is no Chrome.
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

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const FIELD = `document.querySelector('input[placeholder="192.168.1.60, *.example.com"]')`;
const SAVE = `[...${FIELD}.closest(".card").querySelectorAll("button")].find((b) => b.textContent.trim() === "Save hosts")`;
const type = (text) => ev(`(() => { const i = ${FIELD}; i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);

test("Settings saves the hosts that rules may call", { skip, timeout: 60000 }, async () => {
    await navigate("/settings");
    await until(FIELD, "the field", 15000);
    assert.equal(await ev(`${FIELD}.value`), "");
    await type(" 192.168.1.60:8080, *.example.com ");
    await ev(`${SAVE}.click()`);
    await until(`window.__sent.length`, "the save");
    assert.deepEqual(await ev(`window.__sent[0]`), { http_allow: "192.168.1.60:8080, *.example.com" });

    await type("http://192.168.1.60/");
    await ev(`${SAVE}.click()`);
    await until(`/bad settings/.test(document.body.textContent)`, "the hub's refusal");

    await navigate("/rules");
    await navigate("/settings");
    await until(`${FIELD} && ${FIELD}.value === "192.168.1.60:8080, *.example.com"`, "the saved list", 15000);
});
