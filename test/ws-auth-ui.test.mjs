// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the WebSocket and a token the hub refuses (test/browser-harness.mjs; the hub is tools/demo-server.mjs with
// DEMO_AUTH=token: sign-in on, one valid token, a WS auth that answers "auth failed" and drops an unauthenticated socket after 2 s,
// and /api/__test/auth to change the hub's state and to count the WS auth attempts). The page used to send the refused token again
// every few seconds for ever, and the hub counts each of them against the browser's IP (a lockout). Skipped without Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, sleep, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";

const TOKEN = "0123456789abcdef0123456789abcdef";   // the demo hub's valid token
const STALE = "ffffffffffffffffffffffffffffffff";

before(() => startHarness({ hook: "", env: { DEMO_AUTH: "token" } }));
after(stopHarness);

// The hub's state is set (it drops every socket) and its count of WS auth attempts starts again from 0.
const hub = (state = {}) => ev(`fetch("/api/__test/auth", { method: "POST", body: ${JSON.stringify(JSON.stringify(state))} }).then((r) => r.json())`);
const attempts = () => ev(`fetch("/api/__test/auth").then((r) => r.json()).then((s) => s.attempts)`);
const login = () => ev(`!!document.querySelector(".login-card")`);
const stored = () => ev(`localStorage.getItem("zhac_token")`);
const dot = `document.querySelector(".ws-dot.connected")`;

// The page with `token` in localStorage and the hub in its default state: a first load gives the page an origin to write to.
async function open(token, route = "/devices") {
    await navigate(route);
    await ev(`localStorage.setItem("zhac_token", ${JSON.stringify(token)})`);
    await hub();
    await navigate(route);
}

test("a valid token: the app loads and the socket stays authenticated", { skip, timeout: 40000 }, async () => {
    await open(TOKEN);
    await until(`document.body.innerText.includes("kitchen_plug")`, "the devices, which come over the socket");
    await sleep(4000);   // past the 2 s in which the hub drops a socket that has not authenticated
    assert.ok(await ev(dot), "the socket is still connected");
    assert.equal(await login(), false);
    assert.equal(await attempts(), 1, "one auth, on the one connection");
});

test("a stale token at start: the sign-in card says so, the token is gone, the hub is not asked again and again", { skip, timeout: 40000 }, async () => {
    await open(STALE);
    await until(`document.querySelector(".login-card")`, "the sign-in card");
    assert.match(await ev(`document.querySelector(".login-card .error-text")?.textContent || ""`), /no longer valid/);
    assert.equal(await stored(), null, "the stale token is removed");
    await sleep(8000);
    assert.ok(await attempts() <= 1, "no loop of refused tokens");
    assert.equal(await login(), true);
});

test("a token that stops working while the app is open: the same", { skip, timeout: 40000 }, async () => {
    await open(TOKEN);
    await until(`document.body.innerText.includes("kitchen_plug")`, "the devices");
    await hub({ token: STALE });   // rotated elsewhere; the hub drops the socket, the page reconnects with the old token
    await until(`document.querySelector(".login-card")`, "the sign-in card", 10000);
    assert.match(await ev(`document.querySelector(".login-card .error-text")?.textContent || ""`), /no longer valid/);
    assert.equal(await stored(), null, "the stale token is removed");
    await sleep(8000);
    assert.ok(await attempts() <= 1, "no loop of refused tokens");
    assert.equal(await ev(`!!${dot}`), false, "no socket is trying again");
});

test("the hub locks this IP out: no sign-in card, the token is kept, one try, not a loop", { skip, timeout: 40000 }, async () => {
    await open(TOKEN);
    await until(`document.body.innerText.includes("kitchen_plug")`, "the devices");
    await hub({ locked: true });   // a valid token is refused too, and REST says 429
    await sleep(10000);
    assert.equal(await login(), false, "a lockout is not a bad token");
    assert.equal(await stored(), TOKEN);
    assert.ok(await attempts() <= 1, "one refused try, then the page waits out the lockout");
});

test("a refusal of a good token (REST says 200) is retried after 5 s", { skip, timeout: 40000 }, async () => {
    await open(TOKEN);
    await until(`document.body.innerText.includes("kitchen_plug")`, "the devices");
    await hub({ refuse: 1 });      // the next WS auth is refused although the token is right
    await sleep(5000);             // the page tries at 1 s and is refused; the old 1 s reconnect would try again at 4 s (the hub drops the socket at 3 s), the wait is 5 s: 6 s
    assert.equal(await attempts(), 1, "no second try yet");
    await until(`fetch("/api/__test/auth").then((r) => r.json()).then((s) => s.attempts === 2)`, "the second try", 12000);
    await until(dot, "the socket again");
    assert.equal(await login(), false);
    assert.equal(await stored(), TOKEN);
});

test("a boot while this IP is locked out: the splash says to wait, no sign-in card, the token is kept", { skip, timeout: 40000 }, async () => {
    await navigate("/devices");
    await ev(`localStorage.setItem("zhac_token", ${JSON.stringify(TOKEN)})`);
    await hub({ locked: true });   // REST answers 429 for the good token
    await navigate("/devices");
    await until(`document.querySelector(".splash .error-text")?.textContent.includes("Too many")`, "the wait message");
    assert.equal(await login(), false, "a lockout is not a bad token: no sign-in card (its login would be refused too)");
    assert.equal(await stored(), TOKEN, "the token is kept");
    await hub();
});
