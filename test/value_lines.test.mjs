// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the ready lines of a device's value (src/value_lines.js): a rule, a script, an MQTT topic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { valueLines, lineKeys } from "../src/value_lines.js";

const IEEE = "0x00158d0001020304";
const lines = (d, key, opts = {}) => Object.fromEntries(
    valueLines({ ieee: IEEE, name: "hall", ...d }, key, { root: "zhac", perKey: true, ...opts }).map((l) => [l.id, l.text]));

test("a contact: read only, compared as 0 or 1", () => {
    const l = lines({ attrs: { contact: false }, exposes: [{ name: "contact", type: "binary", access: 1 }] }, "contact");
    assert.deepEqual(l, {
        rule: 'ON hall#contact=0 DO log contact ENDON',
        cond: "IF hall#contact=0",
        lua_get: 'zhac.get_attr("0x00158D0001020304", "contact")',
        lua_on: 'zhac.on_attr_change("0x00158D0001020304", "contact", function(ieee, key, value)\n    zhac.log("I", key .. " = " .. tostring(value))\nend)',
        mqtt: "zhac/devices/00158D0001020304/contact",
    });
});

test("a number gets a decimal point, which makes it mean what the page shows", () => {
    const d = { attrs: { temperature: 21.55, setpoint: 21, cold: -3 }, exposes: [
        { name: "temperature", type: "numeric", access: 1 }, { name: "setpoint", type: "numeric", access: 3 }] };
    assert.equal(lines(d, "temperature").rule, "ON hall#temperature>21.55 DO log temperature ENDON");
    assert.equal(lines(d, "setpoint").rule, "ON hall#setpoint>21.0 DO log setpoint ENDON");
    assert.equal(lines(d, "cold").cond, "IF hall#cold>-3.0");
    assert.equal(lines(d, "setpoint").set, "zigbee.set hall setpoint 21");
    assert.equal(lines(d, "setpoint").lua_set, 'zhac.set_attr("0x00158D0001020304", "setpoint", 21)');
    assert.equal(lines(d, "setpoint").mqtt_set, "zhac/devices/00158D0001020304/setpoint/set");
});

test("a text is quoted in a comparison, bare in zigbee.set", () => {
    const d = { attrs: { mode: "heat" }, exposes: [{ name: "mode", type: "enum", access: 3, values: ["off", "heat"] }] };
    const l = lines(d, "mode");
    assert.equal(l.rule, 'ON hall#mode="heat" DO log mode ENDON');
    assert.equal(l.set, "zigbee.set hall mode heat");
    assert.equal(l.lua_set, 'zhac.set_attr("0x00158D0001020304", "mode", "heat")');
});

test("a button press is a moment: no condition", () => {
    const l = lines({ attrs: {}, exposes: [{ name: "action", type: "enum", access: 1, values: ["single", "double"] }] }, "action");
    assert.equal(l.rule, 'ON hall#action="single" DO log action ENDON');
    assert.equal(l.cond, undefined);
});

test("not reported yet: a value the device can have, or any change", () => {
    const d = { attrs: {}, exposes: [{ name: "smoke", type: "binary", access: 1 }, { name: "power", type: "numeric", access: 1 }, { name: "text", type: "text", access: 3 }] };
    assert.equal(lines(d, "smoke").cond, "IF hall#smoke=1");
    assert.equal(lines(d, "power").cond, "IF hall#power>0.0");
    const l = lines(d, "text");
    assert.equal(l.rule, "ON hall#text DO log text ENDON");
    assert.equal(l.cond ?? l.set ?? l.lua_set, undefined, "nothing to compare with or to send");
});

test("a number past the hub's range is left out, a device named like a word of the rule language goes by its address", () => {
    const at = (v, name) => lines({ name, attrs: { n: v }, exposes: [{ name: "n", type: "numeric", access: 1 }] }, "n");
    assert.equal(at(21474836, "hall").cond, "IF hall#n>21474836.0");
    for (const v of [21474837, -21474837, 1e21]) assert.equal(at(v, "hall").rule, "ON hall#n DO log n ENDON");
    for (const name of ["Offline", "Event", "Mqtt", "Time"]) assert.equal(at(1, name).cond, "IF 0x00158D0001020304#n>1.0");
});

test("a text the rule language cannot hold is left out", () => {
    for (const v of ['say "hi"', "to DO list", "x".repeat(96), "two\nlines", "", { a: 1 }]) {
        const l = lines({ attrs: { t: v }, exposes: [{ name: "t", type: "text", access: 3 }] }, "t");
        assert.equal(l.rule, "ON hall#t DO log t ENDON");
        assert.equal(l.set, undefined);
    }
    const l = lines({ attrs: { t: "a b" }, exposes: [{ name: "t", type: "text", access: 3 }] }, "t");
    assert.equal(l.cond, 'IF hall#t="a b"');
    assert.equal(l.set, undefined, "an action takes one word");
    assert.equal(l.lua_set, 'zhac.set_attr("0x00158D0001020304", "t", "a b")');
});

test("the name only when a rule can use it and no other device has it", () => {
    const d = { attrs: { contact: true } };
    const of = (name, names) => lines({ ...d, name }, "contact", { names }).cond;
    assert.equal(of("Кухня_двері"), "IF Кухня_двері#contact=1");
    for (const bad of ["", "front door", "a#b", 'a"b', "a;b"]) assert.equal(of(bad), "IF 0x00158D0001020304#contact=1", bad);
    assert.equal(of("hall", ["hall", "x", "hall"]), "IF 0x00158D0001020304#contact=1", "two devices with one name");
});

test("without a topic per value the message with all of them; a write-only value has lines to set it only", () => {
    const d = { attrs: { contact: true }, exposes: [{ name: "contact", type: "binary", access: 1 }, { name: "identify", type: "enum", access: 2, values: ["blink"] }] };
    assert.equal(lines(d, "contact", { perKey: false, root: "home" }).mqtt, "home/devices/00158D0001020304/state");
    assert.deepEqual(Object.keys(lines(d, "identify")), ["set", "lua_set", "mqtt_set"]);
    assert.equal(lines(d, "contact", { root: null }).mqtt, undefined, "MQTT is off");
});

test("the keys: what it reported and what it can do, without a typed code", () => {
    assert.deepEqual(lineKeys({ attrs: { b: 1, action_code: "1234" }, exposes: [{ name: "a" }, { name: "b" }] }), ["a", "b"]);
});
