// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- review 2026-10-24 HS-12: the hub closes a WebSocket session on a frame over
// 32 KB (8 KB before zhac-components 8583cb5), so the editor's syntax check sends a longer
// source over REST instead of on the socket.
// The WebSocket client connects on start(): it gets a socket that is open and records what
// it sends; fetch records the REST calls. The theme store reads matchMedia and document.
import { test } from "node:test";
import assert from "node:assert/strict";

const sent = [];
const posts = [];
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: { dataset: {} } };
globalThis.location = { protocol: "http:", host: "hub.local" };
globalThis.WebSocket = class { static OPEN = 1; readyState = 1; addEventListener() {} send(t) { sent.push(t); } };
globalThis.fetch = async (url, init) => {
    posts.push({ url, init });
    return { ok: true, json: async () => ({ ok: false, err: `[string "check"]:3: 'end' expected`, line: 3 }) };
};

const { frameTooLarge } = await import("../src/ws/frame.js");
const { start } = await import("../src/ws/client.js");
start();
const { checkScript, saveScript } = await import("../src/stores/scripts.js");
const { status } = await import("../src/stores/status.js");

const longSrc = "x = 1\n".repeat(6000);   // 36,000 bytes

test("frameTooLarge counts UTF-8 bytes against the hub's 32 KB cap", () => {
    assert.equal(frameTooLarge("a".repeat(32768)), false);
    assert.equal(frameTooLarge("a".repeat(32769)), true);
    assert.equal(frameTooLarge("я".repeat(16385)), true, "16385 Cyrillic letters are 32770 bytes");
});

test("checkScript: a source too long for one frame is checked over REST, not sent on the socket", async () => {
    status.value = { uptime: 1, sku: "wired" };
    posts.length = 0;
    assert.deepEqual(await checkScript(longSrc), { ok: false, err: "'end' expected", line: 3 });
    assert.equal(sent.length, 0);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, "/api/scripts/check/check");
    assert.equal(posts[0].init.method, "POST");
    assert.equal(posts[0].init.body, longSrc);
});

test("checkScript: a long source goes over REST before the first status lands, too", async () => {
    status.value = null;
    posts.length = 0;
    assert.deepEqual(await checkScript(longSrc), { ok: false, err: "'end' expected", line: 3 });
    assert.equal(posts.length, 1);
    assert.equal(sent.length, 0);
});

test("saveScript: a text too long for one frame is checked before it goes over REST, which would store anything", async () => {
    posts.length = 0;
    await assert.rejects(saveScript("long", longSrc), /check:3:'end' expected/);
    assert.deepEqual(posts.map((p) => p.url), ["/api/scripts/check/check"], "nothing was written");
});
