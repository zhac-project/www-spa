// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- words for the hub's weak-link flags, the rows of the device page's Link card, and the Settings payload
// for the flag limits (src/linkFlags.js, pure).
import { test } from "node:test";
import assert from "node:assert/strict";
import { flagText, flagsText, linkRows, thresholdPatch, ageText, THRESHOLD_FIELDS } from "../src/linkFlags.js";

test("flag names map to words", () => {
    assert.equal(flagText("lqi"), "Weak signal");
    assert.equal(flagText("routes"), "Route keeps changing");
    assert.equal(flagText("failures"), "Commands often fail");
    assert.equal(flagText("rejoins"), "Rejoins often");
    assert.equal(flagText("rssi"), "Low signal strength");
    assert.equal(flagText("something_new"), "something_new", "a name the page does not know is shown as the hub sent it");
    assert.equal(flagsText(["lqi", "rejoins"]), "Weak signal, Rejoins often");
    assert.equal(flagsText([]), "");
});

test("age reads in seconds, minutes, hours", () => {
    assert.equal(ageText(14), "14 s ago");
    assert.equal(ageText(60), "1 min ago");
    assert.equal(ageText(185), "3 min ago");
    assert.equal(ageText(7300), "2 h ago");
});

const FULL = { rssi: -78, rssi_avg: -80, lqi: 82, heard_s: 14, direct: false, last_hop: 0x1C07,
               route_changes: 2, deliveries: 40, failed: 3, rejoins: 1, weak: ["lqi"] };
const val = (rows, key) => rows.find((r) => r.key === key)?.value;

test("linkRows lists only what the hub sent", () => {
    const rows = linkRows(FULL);
    assert.deepEqual(rows.map((r) => r.key), ["signal", "heard", "hop", "deliveries", "routes", "rejoins"]);
    assert.equal(val(rows, "signal"), "-78 dBm · LQI 82 · average -80 dBm");
    assert.equal(val(rows, "heard"), "14 s ago");
    assert.equal(val(rows, "deliveries"), "3 of 40 sends failed");
    assert.equal(val(rows, "routes"), "2");
    assert.equal(val(rows, "rejoins"), "1");
    // a device the hub has not heard since it started: counters only, no Signal / Last heard
    const quiet = linkRows({ route_changes: 0, deliveries: 0, failed: 0, rejoins: 0, weak: [] });
    assert.deepEqual(quiet.map((r) => r.key), ["deliveries", "routes", "rejoins"]);
    assert.equal(val(quiet, "deliveries"), "none yet");
    const { rssi, rssi_avg, ...noRssi } = FULL;
    assert.equal(val(linkRows(noRssi), "signal"), "LQI 82", "no rssi: the LQI alone");
    const { lqi, rssi: _r, rssi_avg: _a, ...noSignal } = FULL;
    assert.equal(linkRows(noSignal).some((r) => r.key === "signal"), false, "no rssi and no lqi: no Signal row");
    assert.deepEqual(linkRows(null), []);
});

const label = (rows, key) => rows.find((r) => r.key === key)?.label;

test("the signal is the hub's reception: a routed device's is its relay's link, said so", () => {
    assert.equal(label(linkRows({ ...FULL, direct: true, last_hop: 0 }), "signal"), "Signal at the hub");
    assert.equal(label(linkRows(FULL), "signal"), "Signal at the hub (the relay's link)", "direct false: the frame came from the relay");
    const { direct, ...unpolled } = FULL;
    assert.equal(label(linkRows(unpolled), "signal"), "Signal at the hub", "no poll yet: nothing is claimed about the path");
});

test("a send count reads as N of M sends failed, and none yet when there is none", () => {
    assert.equal(val(linkRows({ ...FULL, deliveries: 12, failed: 0 }), "deliveries"), "0 of 12 sends failed");
    assert.equal(label(linkRows(FULL), "deliveries"), "Sends, 24 h");
    assert.equal(val(linkRows({ ...FULL, deliveries: 0, failed: 0 }), "deliveries"), "none yet");
});

test("last relay: the record's relay next to the device; 0 = none, straight to the hub", () => {
    assert.equal(label(linkRows(FULL), "hop"), "Last relay");
    assert.equal(val(linkRows({ ...FULL, direct: true, last_hop: 0 }), "hop"), "none, direct to the hub");
    assert.equal(val(linkRows({ ...FULL, last_hop: 0x1C07 }), "hop"), "0x1C07", "a relay: its short address");
    assert.equal(val(linkRows({ ...FULL, last_hop: 0x1C07 }, () => "living_room_lamp"), "hop"), "living_room_lamp (0x1C07)");
    assert.equal(val(linkRows({ ...FULL, last_hop: 0x1C07 }, () => null), "hop"), "0x1C07", "a relay the hub list does not hold");
    const { direct, last_hop, ...unresolved } = FULL;
    assert.equal(linkRows(unresolved).some((r) => r.key === "hop"), false, "no last_hop: no row");
});

const CUR = { lqi: 80, rssi: -85, route_changes: 12, fail_pct: 20, rejoins: 3 };
const same = () => Object.fromEntries(Object.entries(CUR).map(([k, v]) => [k, String(v)]));

test("settings payload sends only changed numbers", () => {
    assert.deepEqual(thresholdPatch(CUR, { ...same(), lqi: "70" }), { link_thresholds: { lqi: 70 } });
    assert.deepEqual(thresholdPatch(CUR, { ...same(), rssi: "-90", rejoins: "0" }), { link_thresholds: { rssi: -90, rejoins: 0 } });
    assert.equal(thresholdPatch(CUR, same()), null, "nothing changed: nothing to send");
    assert.throws(() => thresholdPatch(CUR, { ...same(), lqi: "" }), { message: "Enter a number" });
    assert.throws(() => thresholdPatch(CUR, { ...same(), rejoins: "  " }), { message: "Enter a number" });
    assert.throws(() => thresholdPatch(CUR, { ...same(), fail_pct: "abc" }), { message: "Enter a number" });
    // a number the hub will refuse (80.5, 300) goes to the hub as typed: it answers with its own error
    assert.deepEqual(thresholdPatch(CUR, { ...same(), lqi: "300" }), { link_thresholds: { lqi: 300 } });
    assert.deepEqual(thresholdPatch(CUR, { ...same(), lqi: "80.5" }), { link_thresholds: { lqi: 80.5 } });
});

test("the Settings card has one field for each limit the hub reports", () => {
    assert.deepEqual(THRESHOLD_FIELDS.map((f) => f.key), ["lqi", "rssi", "route_changes", "fail_pct", "rejoins"]);
    assert.ok(THRESHOLD_FIELDS.every((f) => f.label));
});

test("each limit shows the range the hub accepts (zb_link_stats.h set_field)", () => {
    const range = Object.fromEntries(THRESHOLD_FIELDS.map((f) => [f.key, f.range]));
    assert.deepEqual(range, {
        lqi: "0 to 255",
        rssi: "0 (off), or -110 to -30",
        route_changes: "0 to 99",
        fail_pct: "0 to 100",
        rejoins: "0 to 99",
    });
});
