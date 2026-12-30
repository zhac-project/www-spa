// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › VPN: the REST calls and the hub's error words (src/vpn.js) against a stubbed fetch.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { loadVpn, saveVpn, removeVpn, vpnError } from "../src/vpn.js";

let calls, reply;
const realFetch = globalThis.fetch;
beforeEach(() => {
    calls = [];
    reply = { status: 200, body: { state: "none" } };
    globalThis.localStorage = { getItem: (k) => (k === "zhac_token" ? "tok123" : null) };
    globalThis.fetch = async (url, init) => {
        calls.push({ url, ...init });
        return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
    };
});
after(() => { globalThis.fetch = realFetch; delete globalThis.localStorage; });

test("the client file goes as it is, not as JSON", async () => {
    await saveVpn("[Interface]\nPrivateKey = x\n");
    assert.deepEqual([calls[0].method, calls[0].url, calls[0].body, calls[0].headers["Content-Type"], calls[0].headers["X-Api-Key"]],
                     ["PUT", "/api/vpn", "[Interface]\nPrivateKey = x\n", "text/plain", "tok123"]);
});

test("reading and removing", async () => {
    assert.deepEqual(await loadVpn(), { state: "none" });
    await removeVpn();
    assert.deepEqual(calls.map((c) => [c.method, c.url, c.body]), [["GET", "/api/vpn", undefined], ["DELETE", "/api/vpn", undefined]]);
});

test("every word the hub can refuse with has a text", async () => {
    for (const word of ["private_key", "address", "peer", "peers", "public_key", "psk", "endpoint", "allowed", "mtu", "too_long",
                        "bad_request", "not_saved", "not_running"]) assert.notEqual(vpnError(word), word, word);
    assert.equal(vpnError("constructor"), "constructor");
    reply = { status: 400, body: { error: "peers" } };
    await assert.rejects(saveVpn("x"), (e) => e.message === "peers" && e.status === 400);
});
