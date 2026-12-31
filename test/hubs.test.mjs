// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Neighbour hubs: the REST calls and the hub's error words (src/hubs.js) against a stubbed fetch.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { loadHubs, hubsDo, hubError } from "../src/hubs.js";

let calls, reply;
const realFetch = globalThis.fetch;
beforeEach(() => {
    calls = [];
    reply = { status: 200, body: { group: false } };
    globalThis.localStorage = { getItem: (k) => (k === "zhac_token" ? "tok123" : null) };
    globalThis.fetch = async (url, init) => {
        calls.push({ url, ...init });
        return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
    };
});
after(() => { globalThis.fetch = realFetch; delete globalThis.localStorage; });

test("GET /api/hubs, with the API key", async () => {
    assert.deepEqual(await loadHubs(), { group: false });
    assert.deepEqual([calls[0].method, calls[0].url, calls[0].headers["X-Api-Key"], calls[0].cache], ["GET", "/api/hubs", "tok123", "no-store"]);
});

test("an operation is a POST of its name and its words", async () => {
    await hubsDo("join", { code: "zhac-group-00", name: "house_a" });
    assert.deepEqual([calls[0].method, calls[0].url], ["POST", "/api/hubs"]);
    assert.deepEqual(JSON.parse(calls[0].body), { op: "join", code: "zhac-group-00", name: "house_a" });
    await hubsDo("search");
    assert.deepEqual(JSON.parse(calls[1].body), { op: "search" });
});

test("a refusal carries the hub's word, and hubError says it in the page's words", async () => {
    reply = { status: 400, body: { error: "bad_code" } };
    await assert.rejects(hubsDo("join", {}), (e) => e.message === "bad_code" && e.status === 400);
    assert.equal(hubError("bad_code"), "This is not a group code");
    reply = { status: 503, body: { error: "safe_mode" } };
    await assert.rejects(loadHubs(), (e) => hubError(e.message) === "Not available: the hub is in safe mode");
    assert.equal(hubError("a word of a newer firmware"), "a word of a newer firmware");
    assert.equal(hubError("constructor"), "constructor");
});
