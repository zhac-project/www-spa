// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Neighbour hubs in a real browser (test/browser-harness.mjs; the hub is tools/demo-server.mjs, where any code is
// a group with house_b, and house_c that does not answer).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

const HOOK = `(() => {
    const log = window.__log = { confirms: [], answer: true, ops: [] };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
    const get = window.fetch;
    window.fetch = function (url, init) {
        if (String(url) === "/api/hubs" && init?.method === "POST") log.ops.push(JSON.parse(init.body).op);
        return get.apply(this, arguments);
    };
})();`;
before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "Neighbour hubs")`;
const text = () => ev(`${CARD}.textContent.replace(/\\s+/g, " ")`);
const press = (label) => ev(`[...${CARD}.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.textContent.trim()) === ${JSON.stringify(label)}).click()`);
const type = (label, value) => ev(`(() => {
    const i = [...${CARD}.querySelectorAll("label")].find((l) => l.textContent.trim().startsWith(${JSON.stringify(label)})).querySelector("input");
    i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event("input", { bubbles: true }));
})()`);
const shows = (s, what = s) => until(`${CARD}?.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(s)})`, what);
const op = (body) => ev(`fetch("/api/hubs", { method: "POST", body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.json())`);

// The page's script now and then fails to load from the Vite dev server: load it again, up to three times.
async function open() {
    for (let tries = 1; ; tries++) {
        await navigate("/settings");
        try { await until(CARD, "the Neighbour hubs card", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("no group: a bad name is refused with the rule for names, a good one makes a group", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("Create a group");
    await type("Name of this hub", "House A");
    await press("Create a group");
    await until(`document.querySelector(".toast")?.textContent.includes("a letter first")`, "the rule for names");
    await type("Name of this hub", "house_a");
    await press("Create a group");
    await shows("This hub: house_a");
    await shows("No other hub yet");
});

test("the code is shown only on request, and Hide takes it away", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("This hub: house_a");
    assert.doesNotMatch(await text(), /zhac-group-/);
    await press("Show the code");
    await shows("zhac-group-000102030405060708090a0b0c0d0e0f", "the group's code");
    await press("Hide");
    await until(`!${CARD}.textContent.includes("zhac-group-")`, "the code to go");
});

test("leaving asks first; a no changes nothing", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("This hub: house_a");
    await ev(`window.__log.answer = false`);
    await press("Leave the group");
    assert.equal(await ev(`window.__log.confirms.length`), 1);
    assert.deepEqual((await ev(`window.__log.ops`)).filter((o) => o === "leave"), []);
    await ev(`window.__log.answer = true`);
    await press("Leave the group");
    await shows("Create a group");
});

test("joining with a code: the neighbours, who answers, and what was lost", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("Join a group");
    await type("Name of this hub", "house_a");
    await press("Join a group");
    await type("Group code", " zhac-group-000102030405060708090a0b0c0d0e0f ");
    await press("Join");
    await shows("This hub: house_a");
    await shows("house_b");
    const rows = await ev(`[...${CARD}.querySelectorAll("[data-hub]")].map((r) => r.textContent.replace(/\\s+/g, " ").trim())`);
    assert.equal(rows.length, 2);
    assert.match(rows[0], /house_b.*192\.0\.2\.11.*answers/);
    assert.match(rows[1], /house_c.*192\.0\.2\.12.*no answer.*3 events did not reach it/);
});

test("the card asks for a search when it opens; add by address reports a hub of another group", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("house_b");
    await until(`window.__log.ops.includes("search")`, "the search");
    await press("Add by address");
    await type("Address of the other hub", "192.0.2.99");
    await press("Add");
    await shows("192.0.2.99: This hub is in another group", "what came of the address");
});

test("removing and renaming", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("house_c");
    await press("Remove house_c");
    await until(`!${CARD}.textContent.includes("house_c")`, "house_c to go");
    assert.match(await ev(`window.__log.confirms[0]`), /house_c/);
    await press("Rename");
    await type("Name of this hub", "house_b");
    await press("Save");
    await until(`document.querySelector(".toast")?.textContent.includes("Another hub in the group has this name")`, "the refusal");
    await type("Name of this hub", "barn");
    await press("Save");
    await shows("This hub: barn");
});

test("a list with neighbours fits a phone @ 360×800", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await open();
    await shows("house_b");
    await press("Show the code");
    await shows("zhac-group-");
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
    await op({ op: "leave" });
});
