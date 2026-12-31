// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ready lines for one value of a device, to paste into a rule, a script or an MQTT client. Pure (test/value_lines.test.mjs).
// The forms are the hub's: zhac-docs RULES_DSL.md, LUA_API.md, MQTT_API.md.
import { msg } from "./i18n.js";

const MOMENTS = ["action", "click", "event", "scene"];   // the hub keeps no state of them: no IF
const hex = (ieee) => String(ieee || "").trim().replace(/^0x/i, "").toUpperCase().padStart(16, "0");
const RULE_WORDS = ["Event", "Mqtt", "Offline", "Time"];   // before a "#" they are no device
const word = (s) => /^[^\s#;"%]+$/u.test(s);

// The value as the lines use it: what the device reported, else one it can have, else undefined.
function sample(v, e) {
    if (e?.type === "binary") return v == null ? true : !!v;
    if (v != null && v !== "") return v;
    if (e?.type === "numeric") return e.value_min ?? 0;
    return e?.values?.[0];
}

// "=1", ">21.5", '="heat"', or "" when a rule cannot compare with it. A number always has a decimal point: then it is in
// the units the page shows, whatever scale the hub keeps it in.
function comparison(v) {
    switch (typeof v) {
        case "boolean": return v ? "=1" : "=0";
        case "number":  return Math.abs(v) > 21474836.47 ? "" : `>${Number.isInteger(v) ? v.toFixed(1) : v}`;
        case "string":  return /["\n\r]| DO /.test(v) || new TextEncoder().encode(v).length > 95 ? "" : `="${v}"`;
        default:        return "";
    }
}

const ruleValue = (v) => typeof v === "boolean" ? (v ? "1" : "0") : typeof v === "number" ? String(v)
    : typeof v === "string" && word(v) && v.length <= 95 ? v : null;
const luaValue = (v) => v == null || typeof v === "object" ? null : JSON.stringify(v);

// action_code is a PIN somebody typed.
export const lineKeys = (d) => [...new Set([...Object.keys(d.attrs || {}), ...(d.exposes || []).map((e) => e?.name)])]
    .filter((k) => k && k !== "action_code").sort();

// root: the MQTT root topic, null when MQTT is off. perKey: the hub publishes each value on a topic of its own.
// names: the names of all devices.
export function valueLines(d, key, { root, perKey, names = [] }) {
    const e = (d.exposes || []).find((x) => x?.name === key);
    const reads = !e || (e.access & 1) !== 0, sets = !!e && (e.access & 2) !== 0;
    const id = hex(d.ieee), lua = `"0x${id}", "${key}"`;
    const ref = word(d.name || "") && !RULE_WORDS.includes(d.name) && names.filter((n) => n === d.name).length < 2 ? d.name : `0x${id}`;
    const v = sample(d.attrs?.[key], e), cmp = comparison(v), rv = ruleValue(v), lv = luaValue(v);
    return [
        reads && { id: "rule", label: msg("Rule"), text: `ON ${ref}#${key}${cmp} DO log ${key} ENDON` },
        reads && cmp && !MOMENTS.includes(key) && { id: "cond", label: msg("Condition in a rule"), text: `IF ${ref}#${key}${cmp}` },
        sets && rv !== null && { id: "set", label: msg("Action in a rule"), text: `zigbee.set ${ref} ${key} ${rv}` },
        reads && { id: "lua_get", label: msg("Script: read it"), text: `zhac.get_attr(${lua})` },
        reads && { id: "lua_on", label: msg("Script: when it changes"),
                   text: `zhac.on_attr_change(${lua}, function(ieee, key, value)\n    zhac.log("I", key .. " = " .. tostring(value))\nend)` },
        sets && lv !== null && { id: "lua_set", label: msg("Script: set it"), text: `zhac.set_attr(${lua}, ${lv})` },
        root && reads && { id: "mqtt", label: msg("MQTT topic"), text: `${root}/devices/${id}/${perKey ? key : "state"}` },
        root && sets && { id: "mqtt_set", label: msg("MQTT topic to set it"), text: `${root}/devices/${id}/${key}/set` },
    ].filter(Boolean);
}
