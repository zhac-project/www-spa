// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// restoreBackup against a fake hub behind a fake WebSocket: which hub rule each saved rule is written to.
import { test, before } from "node:test";
import assert from "node:assert/strict";

let hub = [], nextId = 1, createReturnsId = true;
const rule = (name, dsl, enabled = true) => ({ id: nextId++, name, dsl, enabled });
const HUB = {
    "rule.list": () => hub.map((r) => ({ ...r })),
    "rule.create": (a) => {
        const r = rule(a.name, a.dsl, a.enabled !== false);
        hub.push(r);
        return createReturnsId ? { id: r.id, enabled: r.enabled } : {};
    },
    "rule.update": (a) => { Object.assign(hub.find((r) => r.id === a.id), { name: a.name, dsl: a.dsl }); return {}; },
    "rule.enable": (a) => { hub.find((r) => r.id === a.id).enabled = a.enabled; return {}; },
    "device.list": () => [],
    "group.list": () => [],
};

class FakeSocket extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = 0;
    constructor() { super(); queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event("open")); }); }
    send(text) {
        const { id, cmd, args } = JSON.parse(text);
        queueMicrotask(() => this.dispatchEvent(new MessageEvent("message",
            { data: JSON.stringify({ id, ok: true, data: HUB[cmd](args) }) })));
    }
    close() {}
}

let restoreBackup;
before(async () => {
    globalThis.WebSocket = FakeSocket;
    globalThis.location = { protocol: "http:", host: "hub", hash: "" };
    globalThis.window = { addEventListener() {} };
    globalThis.document = { documentElement: { dataset: {} } };
    globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
    ({ restoreBackup } = await import("../src/stores/backup.js"));
    (await import("../src/ws/client.js")).start();
});

const saved = (name, dsl, enabled = true) => ({ name, dsl, enabled });
const restore = (rules) => restoreBackup({ zhac_backup: 1, rules });
const onHub = () => hub.map((r) => [r.name, r.dsl, r.enabled]);
const set = (...rows) => { nextId = 1; createReturnsId = true; hub = rows.map((r) => rule(...r)); };

test("three rules with one name are restored onto themselves", async () => {
    set(["motion", "on", true], ["motion", "off", true], ["motion", "timer", true]);
    const out = await restore([saved("motion", "on"), saved("motion", "off"), saved("motion", "timer")]);
    assert.equal(out.rules, 3);
    assert.deepEqual(onHub(), [["motion", "on", true], ["motion", "off", true], ["motion", "timer", true]]);
});

test("an edited rule among same-named ones gets its text back, the others stay", async () => {
    set(["m", "edited", true], ["m", "b", true]);
    await restore([saved("m", "a"), saved("m", "b")]);
    assert.deepEqual(onHub(), [["m", "a", true], ["m", "b", true]]);
});

test("a hub with fewer rules gets the missing ones, each with its saved on/off", async () => {
    for (const ids of [true, false]) {   // a newer hub answers rule.create with the id, an older one does not
        set(["m", "b", true]);
        createReturnsId = ids;
        await restore([saved("m", "a", false), saved("m", "b"), saved("m", "c", false)]);
        assert.deepEqual(onHub(), [["m", "b", true], ["m", "a", false], ["m", "c", false]], `ids=${ids}`);
    }
});

test("the saved on/off goes to the rule that was matched, not to the first of that name", async () => {
    set(["m", "a", true], ["m", "b", true]);
    await restore([saved("m", "a"), saved("m", "b", false)]);
    assert.deepEqual(onHub(), [["m", "a", true], ["m", "b", false]]);
});

test("a hub with more rules keeps the extra ones", async () => {
    set(["m", "new", true], ["m", "a", true], ["other", "x", false]);
    await restore([saved("m", "a")]);
    assert.deepEqual(onHub(), [["m", "new", true], ["m", "a", true], ["other", "x", false]]);
});

test("an unnamed rule is written only over the same text", async () => {
    set(["", "since the backup", true], ["", "b", true]);
    await restore([saved("", "a"), saved("", "b")]);
    assert.deepEqual(onHub(), [["", "since the backup", true], ["", "b", true], ["", "a", true]]);
});
