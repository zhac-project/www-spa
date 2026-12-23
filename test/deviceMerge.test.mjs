// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- pure merge behind the attr.bulk push (stores/devices.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeAttrBulk, carryAttrs, withoutAttr } from "../src/utils/deviceMerge.js";

const plug  = { ieee: "0x00158D0007A1B2C3", name: "plug", attrs: { state: 0 }, lqi: 90, last_seen: 100 };
const other = { ieee: "0x00158D0007A1B2C4", name: "lamp", attrs: { state: 1 }, lqi: 70, last_seen: 100 };

test("an entry merges into its row, IEEE case-insensitive; other rows keep their refs", () => {
    const out = mergeAttrBulk([plug, other], [{ ieee: "0x00158d0007a1b2c3", attrs: { state: 1 }, last_seen: 200 }]);
    assert.deepEqual(out[0], { ...plug, attrs: { state: 1 }, last_seen: 200 });
    assert.equal(out[1], other);
});

test("entries for one device fold in order", () => {
    const out = mergeAttrBulk([plug], [
        { ieee: plug.ieee, attrs: { state: 1, power: 5 }, lqi: 80 },
        { ieee: plug.ieee, attrs: { power: 7 } },
    ]);
    assert.deepEqual(out[0].attrs, { state: 1, power: 7 });
    assert.equal(out[0].lqi, 80);
});

test("withoutAttr takes one value away and nothing else", () => {
    const d = { ...plug, attrs: { state: 0, old: 5 } };
    assert.deepEqual(withoutAttr(d, "old"), plug);
    assert.deepEqual(d.attrs, { state: 0, old: 5 });   // a new object: the signal must see a change
    for (const key of ["none", "toString", undefined]) assert.equal(withoutAttr(d, key), d);
    for (const none of [null, undefined, { ieee: "x" }]) assert.equal(withoutAttr(none, "old"), none);
});

test("nothing to apply leaves the list as it is", () => {
    const list = [plug];
    assert.equal(mergeAttrBulk(list, []), list);
    assert.equal(mergeAttrBulk(list, null), list);
    assert.equal(mergeAttrBulk(list, [{ ieee: plug.ieee }]), list);   // no attrs: not an update
});

// research 2026-11-18 B7: a mains device that let its availability ping go unanswered
test("offline from the ping: set, cleared, and kept by an entry that does not say", () => {
    let list = mergeAttrBulk([plug], [{ ieee: plug.ieee, offline: true, attrs: {} }]);
    assert.equal(list[0].offline, true);
    assert.deepEqual(list[0].attrs, plug.attrs);
    list = mergeAttrBulk(list, [{ ieee: plug.ieee, attrs: { power: 3 } }]);
    assert.equal(list[0].offline, true);
    list = mergeAttrBulk(list, [{ ieee: plug.ieee, offline: false, last_seen: 300, attrs: {} }]);
    assert.equal(list[0].offline, false);
    assert.equal(list[0].last_seen, 300);
});

test("carryAttrs: a fresh list keeps what the old rows had reported", () => {
    const fresh = [{ ieee: "0x00158d0007a1b2c3", name: "plug", lqi: 99 }, { ieee: "0x1", name: "new" }, { ieee: other.ieee, name: "lamp", attrs: { state: 0 } }];
    const out = carryAttrs([plug, other], fresh);
    assert.deepEqual(out[0], { ieee: "0x00158d0007a1b2c3", name: "plug", lqi: 99, attrs: { state: 0 } }, "IEEE case-insensitive; the list's own fields stay");
    assert.equal(out[1], fresh[1], "a row without history is as it came");
    assert.deepEqual(out[2].attrs, { state: 0 }, "attrs in the list itself win over the old ones");
    assert.deepEqual(carryAttrs([], fresh), fresh);
    assert.deepEqual(carryAttrs(null, fresh), fresh);
});

// R8: the weak-link flags ride on the list row like lqi
test("weak survives a push merge, and an entry that carries it replaces it", () => {
    const weakRow = { ...plug, weak: ["lqi", "rejoins"] };
    let list = mergeAttrBulk([weakRow], [{ ieee: plug.ieee, attrs: { power: 3 } }]);
    assert.deepEqual(list[0].weak, ["lqi", "rejoins"]);
    list = mergeAttrBulk(list, [{ ieee: plug.ieee, weak: ["routes"], attrs: {} }]);
    assert.deepEqual(list[0].weak, ["routes"]);
    list = mergeAttrBulk(list, [{ ieee: plug.ieee, weak: [], attrs: {} }]);
    assert.deepEqual(list[0].weak, [], "an empty list clears the badge");
    // a fresh device.list row has no `weak` when nothing is weak, and carryAttrs does not bring the old one back
    assert.equal(carryAttrs([weakRow], [{ ieee: plug.ieee, name: "plug" }])[0].weak, undefined);
});
