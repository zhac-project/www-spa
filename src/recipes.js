// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Beginner recipes: a rule the owner assembles from pickers (which sensor,
// which light, how long) instead of editing DSL. Everything here is pure:
// it turns picked values into the same `ON … DO … ENDON` text the DSL tab
// takes, and the hub's parser stays the only authority on what is valid.
//
// Devices are referenced by IEEE address, not by name: the DSL takes either
// (RULES_DSL.md), an address survives a rename, and action refs cannot hold
// spaces while names can. The Rules page shows names in place of addresses.

import { msg, t, tn } from "./i18n.js";
import { isChannelOf } from "./utils.js";

// Access bits as exposes report them (z2m convention).
const ACCESS_SET = 2;

// The keys of `device` a picker offers, in expose order. A sensor field takes
// its `expose` and each channel of it, each its own choice (water_leak_alarm_1
// and _2, occupancy_left: isChannelOf); a `writable` field takes `expose` only,
// when the hub can set it (state_l1 is a gang, not the `state` a rule sets).
// A `timer` field also needs the key in device.get's `timers`: the hub takes
// off_in only for those.
export function fieldKeys(field, device) {
    const ex = (device && device.exposes) || [];
    return ex.filter(x => x && (field.writable ? x.name === field.expose && (x.access & ACCESS_SET) !== 0
                                               : isChannelOf(x.name, field.expose)))
             .filter(x => !field.timer || (device.timers || []).includes(x.name))
             .map(x => x.name);
}

// Does this device suit a picker?
export const deviceFits = (field, device) => fieldKeys(field, device).length > 0;

// A picked device: its IEEE address for the field's own key, `<ieee>#<key>`
// for a channel. A rule's trigger takes that as it is (on); the text shows the
// name and the key (describe).
export const choiceValue = (field, ieee, key) => key === field.expose ? ieee : `${ieee}#${key}`;
const on = (value, key) => String(value).includes("#") ? value : `${value}#${key}`;

const dev = (key, label, expose, writable = false) => ({ key, label, kind: "device", expose, writable });

export const RECIPES = [
    {
        // Rules fire on a change of value, so each rule takes one edge of
        // `occupancy`: motion starts → light on, and a waiting off is cancelled
        // with `off_in 0`; motion stops → `off_in <minutes>`. That is the
        // device's timer, which the hub keeps over a restart (a rule's `timer`
        // is lost). Sensors that never report "no motion" get one from the
        // hub's no-motion interval (device options).
        id: "motion_light",
        title: msg("Light on with motion, off a few minutes after it stops"),
        fields: [dev("sensor", msg("Motion sensor"), "occupancy"),
                 { ...dev("light", msg("Light or plug"), "state", true), timer: true },
                 { key: "minutes", label: msg("Off after no motion for (minutes)"), kind: "minutes", def: 5, min: 1, max: 120 }],
        rules: (v, ctx) => [
            { name: ctx.name,
              dsl: `ON ${on(v.sensor, "occupancy")}=1 DO zigbee.set ${v.light} state 1 ; zigbee.set ${v.light} off_in 0 ENDON` },
            { name: `${ctx.name} (motion stopped)`,
              dsl: `ON ${on(v.sensor, "occupancy")}=0 DO zigbee.set ${v.light} off_in ${v.minutes} ENDON` },
        ],
        describe: (v, n) => tn(Number(v.minutes), "When {sensor} sees motion, turn {light} on, and turn it off {n} minute after the motion stops.",
            "When {sensor} sees motion, turn {light} on, and turn it off {n} minutes after the motion stops.",
            { sensor: n(v.sensor), light: n(v.light) }),
        test: v => ({ ieee: v.light, key: "state", value: true }),
    },
    {
        id: "motion_follow",
        title: msg("Light follows motion (on while there is motion)"),
        fields: [dev("sensor", msg("Motion sensor"), "occupancy"), dev("light", msg("Light or plug"), "state", true)],
        rules: (v, ctx) => [{ name: ctx.name, dsl: `ON ${on(v.sensor, "occupancy")} DO zigbee.set ${v.light} state %value% ENDON` }],
        describe: (v, n) => t("{light} is on while {sensor} sees motion and goes off when the sensor stops seeing it (that delay is the sensor's own, usually a minute or two).",
            { light: n(v.light), sensor: n(v.sensor) }),
        test: v => ({ ieee: v.light, key: "state", value: true }),
    },
    {
        id: "button_toggle",
        title: msg("Button toggles a light"),
        fields: [dev("button", msg("Button or switch"), "action"), dev("light", msg("Light or plug"), "state", true)],
        rules: (v, ctx) => [{ name: ctx.name, dsl: `ON ${on(v.button, "action")}="single" DO zigbee.toggle ${v.light} state ENDON` }],
        describe: (v, n) => t("Each single press of {button} turns {light} on if it is off, and off if it is on.", { button: n(v.button), light: n(v.light) }),
        test: v => ({ ieee: v.light, key: "state", value: true }),
    },
    {
        id: "door_light",
        title: msg("Light on when a door opens"),
        fields: [dev("door", msg("Door or window sensor"), "contact"), dev("light", msg("Light or plug"), "state", true)],
        rules: (v, ctx) => [{ name: ctx.name, dsl: `ON ${on(v.door, "contact")}=0 DO zigbee.set ${v.light} state 1 ENDON` }],
        describe: (v, n) => t("When {door} opens, turn {light} on.", { door: n(v.door), light: n(v.light) }),
        test: v => ({ ieee: v.light, key: "state", value: true }),
    },
    {
        id: "scheduled_off",
        title: msg("Switch something off at the same time every day"),
        fields: [dev("light", msg("Light or plug"), "state", true), { key: "time", label: msg("At"), kind: "time", def: "22:30" }],
        rules: (v, ctx) => {
            const [h, m] = v.time.split(":").map(Number);
            return [{ name: ctx.name, dsl: `ON Time#Cron=0 ${m} ${h} * * * DO zigbee.set ${v.light} state 0 ENDON` }];
        },
        describe: (v, n) => t("Every day at {time}, turn {light} off. Needs the hub's clock (Settings → Time).", { time: v.time, light: n(v.light) }),
        test: v => ({ ieee: v.light, key: "state", value: false }),
    },
    {
        id: "leak_valve",
        title: msg("Water leak: close the valve and raise an alert"),
        fields: [dev("sensor", msg("Leak sensor"), "water_leak"), dev("valve", msg("Valve or pump plug"), "state", true)],
        rules: (v, ctx) => [{ name: ctx.name, dsl: `ON ${on(v.sensor, "water_leak")}=1 DO zigbee.set ${v.valve} state 0 ; publish home/alert water_leak ENDON` }],
        describe: (v, n) => t('When {sensor} reports water, switch {valve} off and publish "water_leak" on MQTT topic home/alert.', { sensor: n(v.sensor), valve: n(v.valve) }),
        test: v => ({ ieee: v.valve, key: "state", value: false }),
    },
];

// Every field filled? Returns the first missing field's label, or "".
export function missingField(recipe, values) {
    for (const f of recipe.fields) {
        const v = values[f.key];
        if (f.kind === "device" && !v) return f.label;
        if (f.kind === "minutes" && !(Number.isInteger(Number(v)) && v >= f.min && v <= f.max)) return f.label;
        if (f.kind === "time" && !/^\d{1,2}:\d{2}$/.test(String(v || ""))) return f.label;
    }
    return "";
}

// The rules a recipe produces. `ctx.name` is the rule name the owner typed.
export function buildRules(recipe, values, ctx) {
    const v = { ...values, minutes: Number(values.minutes) };
    return recipe.rules(v, ctx);
}

// A channel's choice (choiceValue) reads as the device's name and the key.
export function describe(recipe, values, nameOf = r => r) {
    const n = ref => { const [ieee, key] = String(ref).split("#"); return key ? `${nameOf(ieee)} (${key})` : nameOf(ref); };
    return recipe.describe({ ...values, minutes: Number(values.minutes) }, n);
}

const SYSTEM_TRIGGERS = new Set(["time", "system", "event", "rules", "mqtt"]);

// Device references a rule text mentions: the trigger's `<ref>#attr` and those of
// its IF part (unless it is a system word) and every `zigbee.set|toggle <ref>`.
// Refs are names or IEEE addresses, as written.
export function referencedRefs(dsl) {
    const refs = [];
    const s = String(dsl || "");
    const conds = /\sIF\s+(.+?)\s+DO\s/.exec(s);
    for (const part of [s.replace(/^\s*ON\s+/, ""), ...(conds ? conds[1].split(/\s+(?:AND|OR)\s+/) : [])]) {
        const ref = part.split("#")[0].trim();
        if (part.includes("#") && !SYSTEM_TRIGGERS.has(ref.toLowerCase())) refs.push(ref);
    }
    for (const m of s.matchAll(/\bzigbee\.(?:set|toggle)\s+(\S+)/g)) refs.push(m[1]);
    return [...new Set(refs)];
}

// Which of a rule's device refs match no device the hub knows. `devices` are
// rows with `ieee` and `name`; matching ignores case.
export function unknownRefs(dsl, devices) {
    const known = new Set();
    for (const d of devices || []) {
        if (d.ieee) known.add(String(d.ieee).toLowerCase());
        if (d.name) known.add(String(d.name).toLowerCase());
    }
    return referencedRefs(dsl).filter(r => !known.has(r.toLowerCase()));
}

// The rule text with IEEE addresses replaced by device names, for display.
export function humanize(dsl, devices) {
    let s = String(dsl || "");
    for (const d of devices || []) {
        if (d.ieee && d.name) s = s.split(d.ieee).join(d.name);
    }
    return s;
}
