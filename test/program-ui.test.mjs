// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The States tab of a Moes BHT-002 in a real page: its `program` object is a weekly schedule to edit, sent whole, and
// an object value of another key is shown as JSON. The demo hub has no such thermostat, so the hook turns one of its
// plugs into one (the device.get answer) and keeps what the page sends.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, sleep } from "./browser-harness.mjs";

const PLUG = "0xA4C138F3E2D10B77";
const PROGRAM = {};
for (const g of ["weekdays", "saturday", "sunday"])
    [[6, 0, 20], [8, 0, 15], [17, 30, 21.5], [22, 0, 17]].forEach(([h, m, t], i) =>
        Object.assign(PROGRAM, { [`${g}_p${i + 1}_hour`]: h, [`${g}_p${i + 1}_minute`]: m, [`${g}_p${i + 1}_temperature`]: t }));

const HOOK = `(() => {
    const parse = JSON.parse;
    window.__sent = [];
    JSON.parse = function (text, reviver) {
        const o = parse.call(JSON, text, reviver), d = o && o.data;
        if (d && d.exposes && String(d.ieee).toLowerCase() === "${PLUG.toLowerCase()}") {
            Object.assign(d, { vendor: "Moes", model: "BHT-002" });
            d.exposes = [{ name: "preset", type: "enum", access: 3, values: ["hold", "program"] },
                         { name: "program", type: "text", access: 3 }, { name: "zones", type: "text", access: 3 },
                         { name: "smoke", type: "binary", access: 1 }, { name: "identify", type: "enum", access: 2 }];
            d.attrs = { preset: "hold", zones: { a: [1, 2] } };
            if (!sessionStorage.noProgram) d.attrs.program = ${JSON.stringify(PROGRAM)};
        }
        return o;
    };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (x) {
        try { const m = parse(x); if (m.cmd === "device.attr.set") window.__sent.push(m.args); } catch (_) { /* not JSON */ }
        return send.call(this, x);
    };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const FIELD = (label) => `document.querySelector('input[aria-label="${label}"]')`;
const BUTTON = (text) => `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "${text}")`;
const type = (label, value) => ev(`(() => { const e = ${FIELD(label)}; e.value = "${value}"; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
async function statesTab() {
    await navigate(`/device/${encodeURIComponent(PLUG)}`);
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await ev(`[...document.querySelectorAll(".dev-tabs a")].find((a) => a.textContent.trim() === "States").click()`);
    await until(`${FIELD("Mon–Fri period 1 start")}`, "the schedule");
}

test("the reported program is a schedule of three rows; an edit goes out as the whole object", { skip, timeout: 60000 }, async () => {
    await statesTab();
    assert.equal(await ev(`${FIELD("Mon–Fri period 3 start")}.value`), "17:30");
    assert.equal(await ev(`${FIELD("Sun period 3 temperature")}.value`), "21.5");
    assert.equal(await ev(`${BUTTON("Save")}.disabled`), true);
    assert.match(await ev(`document.querySelector(".tab-panel").textContent`), /preset is program\s*\(now it is hold\)/);
    await type("Sat period 1 start", "08:15");
    await type("Sat period 1 temperature", "22.5");
    await sleep(100);
    await ev(`${BUTTON("Save")}.click()`);
    await until(`window.__sent.length === 1`, "the write");
    const [sent] = await ev(`window.__sent`);
    assert.equal(sent.key, "program");
    assert.deepEqual(sent.value, { ...PROGRAM, saturday_p1_hour: 8, saturday_p1_minute: 15, saturday_p1_temperature: 22.5 });
});

test("a value typed the moment the schedule appears stays", { skip, timeout: 60000 }, async () => {
    await navigate(`/device/${encodeURIComponent(PLUG)}`);
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await ev(`new MutationObserver((_, o) => {
        const e = ${FIELD("Sat period 1 start")};
        if (!e) return;
        o.disconnect();
        e.value = "08:15";
        e.dispatchEvent(new Event("input", { bubbles: true }));
    }).observe(document.body, { childList: true, subtree: true })`);
    await ev(`[...document.querySelectorAll(".dev-tabs a")].find((a) => a.textContent.trim() === "States").click()`);
    await until(`${BUTTON("Save")}?.disabled === false`, "the edit");
    await sleep(200);
    assert.equal(await ev(`${FIELD("Sat period 1 start")}.value`), "08:15");
});

test("the raw row is gone, and another object is shown as JSON, never [object Object]", { skip, timeout: 60000 }, async () => {
    await statesTab();
    const rows = await ev(`Object.fromEntries([...document.querySelectorAll(".dev-states tbody tr")].map((r) =>
        [r.querySelector("code").textContent, r.querySelector("input, select")?.value ?? ""]))`);
    assert.deepEqual(Object.keys(rows), ["preset", "smoke", "zones"]);
    assert.equal(rows.zones, '{"a":[1,2]}');
});

test("a thermostat that reported no program yet: every period is needed, then the whole week goes out", { skip, timeout: 60000 }, async () => {
    await ev(`sessionStorage.noProgram = "1"`);
    await statesTab();
    await type("Mon–Fri period 1 start", "06:00");
    await sleep(100);
    await ev(`${BUTTON("Save")}.click()`);
    await until(`document.body.textContent.includes("Mon–Fri: fill in all 4 periods")`, "what is missing");
    assert.equal(await ev(`window.__sent.length`), 0);
    for (let p = 1; p <= 4; ++p) {
        await type(`Mon–Fri period ${p} start`, `${String(5 * p).padStart(2, "0")}:00`);
        await type(`Mon–Fri period ${p} temperature`, String(16 + p));
    }
    await sleep(100);
    await ev(`${BUTTON("Copy Mon–Fri to Sat and Sun")}.click()`);
    await sleep(100);
    await ev(`${BUTTON("Save")}.click()`);
    await until(`window.__sent.length === 1`, "the write");
    const [{ value }] = await ev(`window.__sent`);
    assert.equal(Object.keys(value).length, 36);
    assert.deepEqual([value.sunday_p4_hour, value.sunday_p4_minute, value.sunday_p4_temperature], [20, 0, 20]);
});

test("a read-only property the device has not reported yet has a row that says so", { skip, timeout: 60000 }, async () => {
    await statesTab();
    const row = (k) => ev(`[...document.querySelectorAll(".dev-states tr")].find((r) => r.cells[0].textContent === "${k}")?.textContent ?? null`);
    assert.equal(await row("smoke"), "smokenot reported yetread-only");
    assert.equal(await row("identify"), null);   // write-only: the Commands tab
});
