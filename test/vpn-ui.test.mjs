// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › VPN in a real browser (test/browser-harness.mjs; the hub is tools/demo-server.mjs, whose tunnel comes up at
// the second look after a file with an [Interface]).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

const HOOK = `(() => {
    const log = window.__log = { confirms: [], answer: true };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
})();`;
before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "VPN (WireGuard)")`;
const press = async (label) => {
    await until(`[...${CARD}.querySelectorAll("button")].some((b) => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`, label);
    await ev(`[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`);
};
const paste = async (value) => {
    await until(`${CARD}.querySelector("textarea")`, "the form");
    await ev(`(() => { const a = ${CARD}.querySelector("textarea"); a.value = ${JSON.stringify(value)}; a.dispatchEvent(new Event("input", { bubbles: true })); })()`);
};
const shows = (s, what = s) => until(`${CARD}?.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(s)})`, what);
const FILE = "[Interface]\nPrivateKey = AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=\nAddress = 10.8.0.5/24\n[Peer]\nEndpoint = vpn.example.org:51820\n";

// The page's script now and then fails to load from the Vite dev server: load it again, up to three times.
async function open() {
    for (let tries = 1; ; tries++) {
        await navigate("/settings");
        try { await until(CARD, "the VPN card", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("a file the hub refuses: the reason in words, and the text stays to be corrected", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("Sign-in is off", "the warning about sign-in");
    await paste("hello");
    await press("Connect");
    await until(`document.querySelector(".toast")?.textContent.includes("private key")`, "the reason");
    assert.equal(await ev(`${CARD}.querySelector("textarea").value`), "hello");
});

test("a good file: connecting, then up, with a link to the hub's address; the file is gone from the page", { skip, timeout: 40000 }, async () => {
    await open();
    await paste(FILE);
    await press("Connect");
    await shows("connecting");
    await shows("connected", "the tunnel to come up");
    await shows("vpn.example.org:51820");
    assert.equal(await ev(`${CARD}.querySelector("a").getAttribute("href")`), "http://10.8.0.5/");
    assert.equal(await ev(`document.documentElement.innerHTML.includes("AQEBAQEB")`), false);
    assert.equal(await ev(`!!${CARD}.querySelector("textarea")`), false);
});

test("the card fits a phone @ 360×800, the form for another file as well", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await open();
    await press("Replace the file");
    await until(`${CARD}.querySelector("textarea")`, "the form");
    const m = await ev(REACH);
    assert.ok(m.overflow <= 0 && !m.unreachable.length, reachReport(m));
    await press("Cancel");
    await until(`!${CARD}.querySelector("textarea")`, "the form to go");
});

test("removing asks first; a no changes nothing", { skip, timeout: 40000 }, async () => {
    await open();
    await shows("vpn.example.org");
    await ev(`window.__log.answer = false`);
    await press("Remove");
    assert.equal(await ev(`window.__log.confirms.length`), 1);
    await shows("vpn.example.org");
    await ev(`window.__log.answer = true`);
    await press("Remove");
    await until(`${CARD}.querySelector("textarea")`, "the empty card");
});
