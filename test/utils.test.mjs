// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtSkip, reloadText, reloadKind, heldText, mergeTick, isChannelOf, reportsKey, attrSetQueued, attrSetToast, attrText }
    from "../src/utils.js";

test("rule skip codes read as short phrases", () => {
    assert.equal(fmtSkip(""), "");
    assert.equal(fmtSkip(undefined), "");
    assert.equal(fmtSkip("unchanged"), "last report: no change");
    assert.equal(fmtSkip("condition_false"), "last report: condition not met");
    assert.equal(fmtSkip("waiting"), "counting the time after FOR");
    assert.equal(fmtSkip("if_false"), "last time: the IF part did not hold");
    assert.equal(fmtSkip("action_error:zigbee.set"), "last run: zigbee.set failed");
    assert.equal(fmtSkip("something_new"), "something_new");   // a newer firmware's code shows as is
});

test("Apply's toast says how many scripts started, how many failed, or that the hub is still at it", () => {
    assert.equal(reloadText({ loaded: 3, total: 3 }), "Scripts restarted: 3 of 3 started");
    assert.equal(reloadText({ loaded: 2, total: 3 }), "Scripts restarted: 2 of 3 started. 1 failed: see Log.");
    assert.equal(reloadText({ queued: true }), "The hub is still restarting scripts");
    assert.equal(reloadText(undefined), "The hub is still restarting scripts");
});

test("Apply's toast is an error when a script did not start, neutral while the hub is still at it", () => {
    assert.equal(reloadKind({ loaded: 3, total: 3 }), "ok");
    assert.equal(reloadKind({ loaded: 0, total: 0 }), "ok");   // no scripts: nothing failed
    assert.equal(reloadKind({ loaded: 2, total: 3 }), "err");
    assert.equal(reloadKind({ loaded: 0, total: 1 }), "err");
    assert.equal(reloadKind({ queued: true }), "info");
    assert.equal(reloadKind(undefined), "info");
});

test("a status tick keeps what it leaves out, but a tick without scripts_held ends the hold", () => {
    const shown = { remote_scripts: true, uptime: 5, scripts_held: "pump" };
    // While held the firmware puts scripts_held in every tick: the banner stays.
    assert.deepEqual(mergeTick(shown, { uptime: 15, scripts_held: "pump" }),
                     { remote_scripts: true, uptime: 15, scripts_held: "pump" });
    // A cloud Apply ended the hold: the next tick has no scripts_held, and the banner goes (status.get not needed).
    assert.deepEqual(mergeTick(shown, { uptime: 25 }), { remote_scripts: true, uptime: 25 });
    // Firmware that never holds: nothing changes but the merge.
    assert.deepEqual(mergeTick({ a: 1 }, { b: 2 }), { a: 1, b: 2 });
});

test("the Scripts page says why the hub held its scripts", () => {
    assert.equal(heldText("pump"),
        "Scripts are not running: the hub restarted twice in a row while they were starting, the last time " +
        "while loading \"pump\". Fix or delete that script, then press Apply.");
    assert.equal(heldText(""),
        "Scripts are not running: the hub restarted twice in a row while they were starting. Fix or delete " +
        "the script that crashed it, then press Apply.");
});

// The same rule as the hub's zcl_attr_key_channel (zhac-components zap_common/zcl_attribute.h), with z2m's lists.
test("a key's channels: z2m's <key>_alarm_<n> and an endpoint label's <key>_<n> / _l<n> / _left / _right", () => {
    for (const [key, base] of [["water_leak", "water_leak"], ["water_leak_alarm_1", "water_leak"], ["water_leak_alarm_2", "water_leak"],
        ["contact_l1", "contact"], ["water_leak_l2", "water_leak"], ["occupancy_10", "occupancy"], ["occupancy_left", "occupancy"],
        ["occupancy_right", "occupancy"], ["battery_low_1", "battery_low"], ["carbon_monoxide_alarm_2", "carbon_monoxide"],
        ["contact_alarm_1", "contact"], ["gas_alarm_2", "gas"], ["smoke_alarm_1", "smoke"], ["occupancy_alarm_2", "occupancy"]])
        assert.ok(isChannelOf(key, base), key);
    const bases = ["contact", "occupancy", "presence", "vibration", "water_leak", "smoke", "gas", "carbon_monoxide", "tamper", "battery_low"];
    // Every other z2m property that starts with one of these bases (oracle z2m_exposes.json), the task's examples, shapes.
    for (const key of ["carbon_monoxide_value", "contact_last_changed", "contact_mode", "gas_counter_set", "gas_density",
        "gas_sensitivity", "gas_sensor_state", "gas_value", "gas_valve_state", "occupancy_and", "occupancy_distance",
        "occupancy_hold_time", "occupancy_in", "occupancy_level", "occupancy_or", "occupancy_out", "occupancy_sensitivity",
        "occupancy_status", "occupancy_timeout", "presence_delay", "presence_detect_sensitivity_level", "presence_detection_options",
        "presence_distance", "presence_event", "presence_hold_time", "presence_hold_time_level", "presence_illuminance_switch",
        "presence_keep_time", "presence_potential", "presence_sensitivity", "presence_sensitivity_10", "presence_sensitivity_3",
        "presence_sensitivity_4", "presence_sensitivity_5", "presence_sensitivity_6", "presence_sensitivity_7",
        "presence_sensitivity_8", "presence_sensitivity_9", "presence_sensor_sensitivity", "presence_state", "presence_status",
        "presence_switch", "presence_threshold", "presence_time", "presence_timeout", "smoke_alarm_silenced", "smoke_battery",
        "smoke_concentration", "smoke_density", "smoke_density_dbm", "smoke_level", "smoke_sensor_state", "smoke_state",
        "smoke_unit", "smoke_value", "tamper_alarm", "tamper_alarm_switch", "tamper_last_changed", "vibration_count",
        "vibration_delay", "vibration_detection", "vibration_detection_enabled", "vibration_detection_sensitivity",
        "vibration_gear", "vibration_intensity", "vibration_limit", "vibration_mode", "vibration_sensitivity", "vibration_siren",
        "vibration_siren_duration", "water_leak_alarm_control", "water_leak_buzzer", "water_leak_buzzer_alarm_mode",
        "water_leak_alarm_delay", "contact_sensitivity", "water_leak_alarm", "smoke_alarm", "gas_alarm", "water_leak_detected",
        "vibration_detected", "smoke_active", "gas_active", "presence_5min", "contact_open", "occupancy_off",
        "water_leak_", "water_leak_alarm_", "water_leak_l", "water_leak_1234", "water_leak_alarm_x", "water_leaks",
        "water_leak_l1x", "contact_L1", "", undefined])
        assert.ok(!bases.some((b) => isChannelOf(key, b)), String(key));
});

test("a device reports a key when it has it or a channel of it (DeviceDetail's \"No motion since\")", () => {
    assert.ok(reportsKey([{ name: "occupancy" }], "occupancy"));
    assert.ok(reportsKey([{ name: "battery" }, { name: "occupancy_left" }], "occupancy"));   // TERNCY-PP01
    assert.ok(!reportsKey([{ name: "occupancy_timeout" }, { name: "occupancy_level" }], "occupancy"));
    assert.ok(!reportsKey(undefined, "occupancy") && !reportsKey([null], "occupancy"));
});

test("a queued device setting toasts neutral 'shown once the device confirms', a done one green 'Set'", () => {
    assert.equal(attrSetQueued({ status: "queued" }), true);
    assert.equal(attrSetQueued(undefined), false);   // the hub's plain {"ok":true} resolves with no data
    assert.deepEqual(attrSetToast("switch_type", "momentary", { status: "queued" }),
                     ["Sent — shown once the device confirms", "info"]);
    assert.deepEqual(attrSetToast("switch_type", "momentary", undefined), ["Set switch_type = momentary", "ok"]);
    assert.deepEqual(attrSetToast("calibration", undefined, undefined), ["Set calibration", "ok"]);
});

test("attrText: an object or list value is shown as its JSON, never [object Object]", () => {
    assert.equal(attrText({ a: 1 }), '{"a":1}');
    assert.equal(attrText([1, 2]), "[1,2]");
    assert.equal(attrText("heat"), "heat");
    assert.equal(attrText(21.5), "21.5");
    assert.equal(attrText(false), "false");
    assert.equal(attrText(null), "");
    assert.equal(attrText(undefined), "");
});
