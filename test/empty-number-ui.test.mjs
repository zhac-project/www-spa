// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The device page sends no number the person did not type: an empty or unreadable box sends nothing and says why. The hook
// gives the demo hub's kitchen plug the rows and cards this needs (the device.get answer) and keeps what the page sends.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, sleep, send } from "./browser-harness.mjs";

const PLUG = "0xA4C138F3E2D10B77";

const HOOK = `(() => {
    const parse = JSON.parse;
    window.__sent = [];
    JSON.parse = function (text, reviver) {
        const o = parse.call(JSON, text, reviver), d = o && o.data;
        if (d && d.exposes && String(d.ieee).toLowerCase() === "${PLUG.toLowerCase()}") {
            d.exposes = [{ name: "calibration", type: "numeric", access: 3 }, { name: "beep", type: "numeric", access: 2 },
                         { name: "state", type: "binary", access: 3 }, { name: "brightness", type: "numeric", access: 3 },
                         { name: "occupancy", type: "binary", access: 1 }];
            d.attrs = { state: 0, brightness: 100, occupancy: 0 };
            d.transition = 2;
            d.no_occupancy_since = 60;
        }
        return o;
    };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (x) {
        try { const m = parse(x); if (/attr\\.set|options\\.set|bind$|groups\\.(add|remove|refresh)/.test(m.cmd)) window.__sent.push([m.cmd, m.args]); } catch (_) { /* not JSON */ }
        return send.call(this, x);
    };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const BUTTON = (text, root = "document") => `[...${root}.querySelectorAll("button")].find((b) => b.textContent.trim() === "${text}")`;
const ROW = (name) => `[...document.querySelectorAll(".dev-states tbody tr")].find((r) => r.querySelector("code").textContent === "${name}")`;
const CARD = (label) => `[...document.querySelectorAll(".opt-throttle")].find((c) => c.querySelector("span").textContent === "${label}")`;
const LABELLED = (label) => `[...document.querySelectorAll(".tab-panel label")].find((l) => l.textContent.trim().startsWith("${label}")).querySelector("input")`;
const click = async (expr) => { await ev(`${expr}.click()`); await sleep(150); };
const type = async (el, value) => {
    await ev(`(() => { const e = ${el}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(100);
};
// Real key input: the only way to leave a number box holding text it cannot read.
const garble = async (el) => {
    await type(el, "");
    await ev(`${el}.focus()`);
    await send("Input.insertText", { text: "e" });
    await sleep(100);
    assert.ok(await ev(`${el}.validity.badInput`), "the box holds unreadable text");
};
const sent = () => ev(`window.__sent.splice(0)`);
const said = (text) => until(`document.body.textContent.includes(${JSON.stringify(text)})`, `"${text}"`, 3000);
async function tab(name, ready) {
    await navigate(`/device/${PLUG}`);
    const t = `[...(document.querySelector(".dev-tabs")?.querySelectorAll("[role=tab]") ?? [])].find((a) => a.textContent.trim() === "${name}")`;
    await until(t, "the device page");
    await ev(`${t}.click()`);
    await until(ready, `the ${name} tab`);
}

test("Set on an empty setting sends nothing and says why; a typed 0 is sent", { skip, timeout: 60000 }, async () => {
    await tab("States", ROW("calibration"));
    const box = `${ROW("calibration")}.querySelector("input")`;
    await click(BUTTON("Set", ROW("calibration")));
    await said("Enter a number for calibration");
    await ev(`${box}.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
    await garble(box);
    await click(BUTTON("Set", ROW("calibration")));
    assert.deepEqual(await sent(), []);
    await type(box, "0");
    await click(BUTTON("Set", ROW("calibration")));
    assert.deepEqual((await sent()).map(([, a]) => [a.key, a.value]), [["calibration", 0]]);
});

test("a cleared command field sends nothing; the 0 it shows at first is sent", { skip, timeout: 60000 }, async () => {
    await tab("Commands", ROW("beep"));
    await click(BUTTON("Send", ROW("beep")));
    assert.deepEqual((await sent()).map(([, a]) => a.value), [0]);
    await type(`${ROW("beep")}.querySelector("input")`, "");
    await click(BUTTON("Send", ROW("beep")));
    await said("Enter a number for beep");
    assert.deepEqual(await sent(), []);
});

test("a cleared endpoint adds, refreshes and binds nothing", { skip, timeout: 60000 }, async () => {
    await tab("Groups", BUTTON("Add"));
    await type(LABELLED("Group ID"), "101");
    await type(LABELLED("EP"), "");
    await click(BUTTON("Add"));
    await click(BUTTON("Refresh from device"));
    await said("Enter an endpoint 1–240");
    assert.deepEqual(await sent(), []);
    await type(LABELLED("EP"), "2");
    await click(BUTTON("Add"));
    assert.deepEqual((await sent()).map(([, a]) => [a.ep, a.gid]), [[2, 101]]);

    await tab("Bind", BUTTON("Bind"));
    await type(LABELLED("EP"), "");
    await click(BUTTON("Bind"));
    await said("Enter an endpoint 1–240");
    await type(LABELLED("EP"), "1");
    await type(LABELLED("Cluster"), "");
    await click(BUTTON("Bind"));
    await said("Enter a cluster id in hex");
    await type(LABELLED("Cluster"), "0x0006");
    assert.deepEqual(await sent(), []);
    // The hub binds to itself only: no target goes out, and Unbind is the same command with `unbind`.
    await click(BUTTON("Bind"));
    await click(BUTTON("Unbind from the hub"));
    assert.deepEqual((await sent()).map(([, a]) => a),
                     [false, true].map((unbind) => ({ ieee: PLUG, unbind, src_ep: 1, cluster: 6 })));
    assert.equal(await ev(`document.querySelectorAll(".tab-panel select, .tab-panel table").length`), 0);
});

test("unreadable text does not switch an option off; an empty box still does", { skip, timeout: 60000 }, async () => {
    for (const [label, key, empty] of [["Transition (s)", "transition", null], ["No motion since (s)", "no_occupancy_since", 0]]) {
        await tab("Options", CARD(label));
        const box = `${CARD(label)}.querySelector("input")`;
        await garble(box);
        await click(BUTTON("Save", CARD(label)));
        assert.deepEqual(await sent(), [], label);
        await type(box, "1");
        await type(box, "");
        await click(BUTTON("Save", CARD(label)));
        assert.deepEqual((await sent()).map(([, a]) => a[key]), [empty], label);
    }
});
