// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECIPES, buildRules, choiceValue, describe, deviceFits, fieldKeys, humanize, missingField,
         referencedRefs, unknownRefs } from "../src/recipes.js";
import { RULE_TEMPLATES } from "../src/templates.js";

const S = "0x00158D0007A1B2C3", L = "0x00158D000A000003";
const byId = id => RECIPES.find(r => r.id === id);

test("every recipe builds well-formed rules", () => {
    const values = { sensor: S, light: L, button: S, door: S, valve: L, minutes: 5, time: "22:30" };
    for (const r of RECIPES) {
        const rules = buildRules(r, values, { name: "Test" });
        assert.ok(rules.length >= 1, r.id);
        for (const x of rules) {
            assert.match(x.dsl, /^ON .+ DO .+ ENDON$/, `${r.id}: ${x.dsl}`);
            assert.ok(x.name.startsWith("Test"), r.id);
        }
        assert.equal(missingField(r, values), "");
        assert.ok(describe(r, values, ref => ({ [S]: "sensor", [L]: "lamp" })[ref] || ref).includes("lamp") ||
                  describe(r, values).length > 10, r.id);
    }
});

test("motion light: on with motion, the device's off timer after it stops", () => {
    // Rules fire on a change, so each rule reacts to one edge of occupancy: motion starts → light on and the waiting
    // off cancelled (off_in 0); motion stops → off_in N minutes. The hub keeps off_in over a restart; a rule timer is lost.
    const rules = buildRules(byId("motion_light"), { sensor: S, light: L, minutes: "2" }, { name: "Hall" });
    assert.deepEqual(rules, [
        { name: "Hall", dsl: `ON ${S}#occupancy=1 DO zigbee.set ${L} state 1 ; zigbee.set ${L} off_in 0 ENDON` },
        { name: "Hall (motion stopped)", dsl: `ON ${S}#occupancy=0 DO zigbee.set ${L} off_in 2 ENDON` },
    ]);
    assert.match(describe(byId("motion_light"), { sensor: S, light: L, minutes: "2" }), /2 minutes after .*stops/);
    for (const minutes of [0, 2.5, 121, ""])   // off_in takes whole minutes; the field says 1 to 120
        assert.equal(missingField(byId("motion_light"), { sensor: S, light: L, minutes }),
                     "Off after no motion for (minutes)", String(minutes));
});

test("the motion light offers only devices the hub can time", () => {
    const light = byId("motion_light").fields[1];
    const lamp = { exposes: [{ name: "state", access: 3 }] };
    assert.deepEqual(fieldKeys(light, { ...lamp, timers: ["state"] }), ["state"]);
    assert.deepEqual(fieldKeys(light, lamp), [], "a battery or fan device has no `timers`");
    assert.deepEqual(fieldKeys(light, { ...lamp, timers: ["state_l1"] }), []);
    assert.deepEqual(fieldKeys(byId("motion_follow").fields[1], lamp), ["state"], "no timer, no need");
});

test("scheduled off turns a time into a cron", () => {
    const [r] = buildRules(byId("scheduled_off"), { light: L, time: "7:05" }, { name: "Off" });
    assert.equal(r.dsl, `ON Time#Cron=0 5 7 * * * DO zigbee.set ${L} state 0 ENDON`);
    assert.equal(missingField(byId("scheduled_off"), { light: L, time: "" }), "At");
    assert.equal(missingField(byId("motion_light"), { sensor: S, light: L, minutes: 0 }), "Off after no motion for (minutes)");
    assert.equal(missingField(byId("motion_light"), { light: L, minutes: 5 }), "Motion sensor");
});

test("deviceFits reads exposes and the SET bit", () => {
    const lamp = { exposes: [{ name: "state", access: 3 }], timers: ["state"] };
    const sensor = { exposes: [{ name: "occupancy", access: 1 }, { name: "state", access: 1 }] };
    const light = byId("motion_light").fields[1], motion = byId("motion_light").fields[0];
    assert.equal(deviceFits(light, lamp), true);
    assert.equal(deviceFits(light, sensor), false, "state is read-only on the sensor");
    assert.equal(deviceFits(motion, sensor), true);
    assert.equal(deviceFits(motion, lamp), false);
    assert.equal(deviceFits(motion, {}), false);
});

test("a sensor field offers each channel of its key; the rule watches the one picked", () => {
    const leak = byId("leak_valve"), field = leak.fields[0], valve = leak.fields[1];
    const lpc = { exposes: [{ name: "water_leak_alarm_1", access: 1 }, { name: "water_leak_alarm_2", access: 1 },
                            { name: "water_leak_alarm_control", access: 1 }, { name: "state", access: 3 }] };
    assert.deepEqual(fieldKeys(field, lpc), ["water_leak_alarm_1", "water_leak_alarm_2"]);
    assert.ok(deviceFits(field, lpc));
    assert.deepEqual(fieldKeys(field, { exposes: [{ name: "water_leak", access: 1 }] }), ["water_leak"]);
    assert.deepEqual(fieldKeys(field, { exposes: [{ name: "water_leak_alarm_delay", access: 3 }] }), []);
    const twoGang = { exposes: [{ name: "state_l1", access: 3 }, { name: "state_l2", access: 3 }] };
    assert.equal(deviceFits(valve, twoGang), false, "a writable field takes its key only: state_l1 is a gang, not this recipe's state");
    // A channel's choice is "<ieee>#<key>": the rule's trigger, and the device's name with the key in the text.
    assert.equal(choiceValue(field, S, "water_leak"), S);
    assert.equal(choiceValue(field, S, "water_leak_alarm_2"), `${S}#water_leak_alarm_2`);
    const v = { sensor: `${S}#water_leak_alarm_2`, valve: L };
    const [r] = buildRules(leak, v, { name: "Leak" });
    assert.equal(r.dsl, `ON ${S}#water_leak_alarm_2=1 DO zigbee.set ${L} state 0 ; publish home/alert water_leak ENDON`);
    assert.match(describe(leak, v, ref => ({ [S]: "boiler room", [L]: "main valve" })[ref] || ref),
                 /^When boiler room \(water_leak_alarm_2\) reports water, switch main valve off/);
    assert.deepEqual(unknownRefs(r.dsl, [{ ieee: S, name: "boiler room" }, { ieee: L, name: "main valve" }]), []);
    for (const id of ["motion_light", "motion_follow"]) {
        const rules = buildRules(byId(id), { sensor: `${S}#occupancy_left`, light: L, minutes: 1 }, { name: "M" });
        assert.ok(rules.some(x => x.dsl.startsWith(`ON ${S}#occupancy_left`)) && !rules.some(x => x.dsl.includes("#occupancy_left#")), id);
    }
    const [d] = buildRules(byId("door_light"), { door: `${S}#contact_l1`, light: L }, { name: "D" });
    assert.equal(d.dsl, `ON ${S}#contact_l1=0 DO zigbee.set ${L} state 1 ENDON`);
});

test("referencedRefs / unknownRefs / humanize", () => {
    assert.deepEqual(referencedRefs("ON kitchen switch#action=\"single\" DO zigbee.set kitchen_light state 1 ENDON"),
                     ["kitchen switch", "kitchen_light"]);
    assert.deepEqual(referencedRefs("ON Time#Cron=0 30 22 * * * DO zigbee.set LIGHT state 0 ENDON"), ["LIGHT"]);
    assert.deepEqual(referencedRefs("ON Rules#Timer=1 DO zigbee.toggle a state ; zigbee.set b state 0 ENDON"), ["a", "b"]);
    assert.deepEqual(referencedRefs("ON System#Boot DO publish x y ENDON"), []);
    assert.deepEqual(referencedRefs("ON hall motion#occupancy=1 FOR 5m IF Time#Sunset..Sunrise AND back door#contact=1 AND Home#mode!=away DO zigbee.set lamp state 1 ENDON"),
        ["hall motion", "back door", "Home", "lamp"]);
    for (const t of RULE_TEMPLATES) assert.ok(referencedRefs(t.dsl).length >= 1, t.name);
    const devices = [{ ieee: S, name: "hall motion" }, { ieee: L, name: "hall_light" }];
    assert.deepEqual(unknownRefs(`ON ${S}#occupancy=1 DO zigbee.set hall_light state 1 ENDON`, devices), []);
    assert.deepEqual(unknownRefs("ON MOTION_SENSOR#occupancy=1 DO zigbee.set hall_light state 1 ENDON", devices), ["MOTION_SENSOR"]);
    assert.equal(humanize(`ON ${S}#occupancy=1 DO zigbee.set ${L} state 1 ENDON`, devices),
                 "ON hall motion#occupancy=1 DO zigbee.set hall_light state 1 ENDON");
});
