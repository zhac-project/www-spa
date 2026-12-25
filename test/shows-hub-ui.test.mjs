// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the page shows what the hub has: saved options, a cleared log, group members by name and a script the
// hub refuses. A real browser against tools/demo-server.mjs (test/browser-harness.mjs). Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, sleep, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

before(() => startHarness({ hook: "" }));
after(stopHarness);

const LAMP = "0x000B57FFFE8C4D21";
const button = (text, root = "document") => `[...${root}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
const type = (el, value) => ev(`(() => { const e = ${el}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);

test("a saved option is still shown after a tab switch, as the hub keeps it", { skip, timeout: 40000 }, async () => {
    const INPUT = `[...document.querySelectorAll(".opt-throttle")].find((r) => r.textContent.startsWith("Transition"))?.querySelector("input")`;
    const tab = (name) => ev(`[...document.querySelectorAll(".dev-tabs a")].find((a) => a.textContent.trim() === "${name}").click()`);
    await navigate(`/device/${LAMP}`);
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await tab("Options");
    await until(INPUT, "the transition box");
    await type(INPUT, "1.55");
    await ev(`${INPUT}.closest(".opt-throttle").querySelector("button").click()`);
    await until(`document.querySelector(".toast-ok")`, "the success toast");
    await sleep(300);
    await tab("Info");
    await tab("Options");
    await until(INPUT, "the transition box again");
    assert.equal(await ev(`${INPUT}.value`), "1.6", "the hub keeps a tenth");
});

test("Clear on the Log page stays cleared over the next poll", { skip, timeout: 40000 }, async () => {
    const lines = `document.querySelectorAll(".log-line").length`;
    await navigate("/log");
    await until(`${lines} > 0`, "log lines");
    await ev(`${button("Clear")}.click()`);
    await sleep(5600);   // one poll
    assert.equal(await ev(lines), 0, "old lines came back");
});

test("group members show by name and are not offered again", { skip, timeout: 40000 }, async () => {
    await navigate("/zclgroups");
    await until(`document.querySelector(".group-chips .chip")`, "a group with a member");
    const chip = await ev(`document.querySelector(".group-chips .chip").firstChild.textContent`);
    assert.ok(!/^0x/i.test(chip), `the member shows as ${chip}`);
    const offered = await ev(`[...document.querySelectorAll(".group-chips + div option")].map((o) => o.value.toLowerCase())`);
    assert.ok(!offered.includes(LAMP.toLowerCase()), "a member is offered again");
});
