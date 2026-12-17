// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- which rows a device tile on the Devices page shows, and the Table | Tiles preference.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tileRows, viewPref, setViewPref } from "../src/utils/deviceTiles.js";

// access bits: 1 = state, 2 = set
const ro = (name, type, extra = {}) => ({ name, type, access: 1, ...extra });
const rw = (name, type, extra = {}) => ({ name, type, access: 3, ...extra });
const num = (name, unit, extra = {}) => ro(name, "numeric", { unit, ...extra });
const keys = (r) => r.rows.map((x) => x.key);
// Every expose has reported, so the selection alone is under test.
const reported = (exposes) => Object.fromEntries(exposes.map((e) => [e.property || e.name, 1]));

test("no_exposes_gives_no_rows", () => {
    assert.deepEqual(tileRows([], {}), { rows: [], more: 0 });
    assert.deepEqual(tileRows(undefined, undefined), { rows: [], more: 0 });
    assert.deepEqual(tileRows(null, null), { rows: [], more: 0 });
    assert.deepEqual(tileRows([null, {}, { type: "numeric" }], {}), { rows: [], more: 0 });
});

test("plug_gives_toggle_then_power_values", () => {
    const ex = [rw("state", "binary"), num("power", "W"), num("energy", "kWh"), num("voltage", "V"), num("current", "A")];
    const r = tileRows(ex, reported(ex));
    assert.deepEqual(r.rows, [
        { kind: "toggle", key: "state", label: "State", writable: true },
        { kind: "value", key: "power", label: "Power", unit: "W", writable: false },
        { kind: "value", key: "energy", label: "Energy", unit: "kWh", writable: false },
        { kind: "value", key: "voltage", label: "Voltage", unit: "V", writable: false },
    ]);
    assert.equal(r.more, 1);
});

test("light_is_one_row_with_range", () => {
    const ex = [rw("state", "binary"), rw("brightness", "numeric", { value_min: 0, value_max: 254 }),
        rw("color_temp", "numeric", { unit: "mired" })];
    const r = tileRows(ex, reported(ex));
    assert.deepEqual(r.rows, [
        { kind: "light", key: "state", levelKey: "brightness", label: "Light", min: 0, max: 254, writable: true },
    ]);
    assert.equal(r.more, 0);
    // The hub's own range wins, and a missing one falls back to the Zigbee 0..254.
    assert.equal(tileRows([rw("state", "binary"), rw("brightness", "numeric", { value_max: 100 })], {}).rows[0].max, 100);
    assert.equal(tileRows([rw("state", "binary"), rw("brightness", "numeric")], {}).rows[0].max, 254);
    // A brightness with no power switch beside it is a setting, not a light.
    assert.deepEqual(tileRows([rw("brightness", "numeric")], {}).rows, []);
    // A read-only state beside a brightness is not a light either.
    assert.equal(tileRows([ro("state", "binary"), rw("brightness", "numeric")], { state: "ON" }).rows[0].kind, "binary");
});

test("multi_gang_toggles", () => {
    const flat = [rw("state_l1", "binary"), rw("state_l2", "binary"), rw("state_l3", "binary"), num("power", "W")];
    const r = tileRows(flat, reported(flat));
    assert.deepEqual(r.rows.map((x) => [x.kind, x.key, x.label]),
        [["toggle", "state_l1", "L1"], ["toggle", "state_l2", "L2"], ["toggle", "state_l3", "L3"], ["value", "power", "Power"]]);
    // The same switch as a z2m composite: the endpoint-suffixed `property` is the key.
    const comp = [{ type: "switch", features: [
        { name: "state", property: "state_l1", type: "binary", access: 3 },
        { name: "state", property: "state_l2", type: "binary", access: 3 },
    ] }];
    assert.deepEqual(tileRows(comp, {}).rows.map((x) => [x.kind, x.key, x.label]),
        [["toggle", "state_l1", "L1"], ["toggle", "state_l2", "L2"]]);
    // Each gang counts against the limit of four.
    const six = Array.from({ length: 6 }, (_, i) => rw(`state_l${i + 1}`, "binary"));
    const r6 = tileRows(six, {});
    assert.equal(r6.rows.length, 4);
    assert.equal(r6.more, 2);
});

test("light_composite_and_gang_lights", () => {
    const comp = [{ type: "light", features: [
        { name: "state", property: "state", type: "binary", access: 7 },
        { name: "brightness", property: "brightness", type: "numeric", access: 7, value_min: 0, value_max: 254 },
    ] }];
    assert.deepEqual(tileRows(comp, {}).rows,
        [{ kind: "light", key: "state", levelKey: "brightness", label: "Light", min: 0, max: 254, writable: true }]);
    const two = [rw("state_l1", "binary"), rw("brightness_l1", "numeric"), rw("state_l2", "binary"), rw("brightness_l2", "numeric")];
    assert.deepEqual(tileRows(two, {}).rows.map((x) => [x.kind, x.key, x.levelKey, x.label]),
        [["light", "state_l1", "brightness_l1", "Light 1"], ["light", "state_l2", "brightness_l2", "Light 2"]]);
});

test("sensor_values_keep_units", () => {
    const ex = [num("temperature", "°C"), num("humidity", "%"), num("pressure", "hPa"), num("local_temperature_calibration", "")];
    const r = tileRows(ex, reported(ex));
    assert.deepEqual(r.rows.map((x) => [x.kind, x.key, x.label, x.unit]), [
        ["value", "temperature", "Temperature", "°C"],
        ["value", "humidity", "Humidity", "%"],
        ["value", "pressure", "Pressure", "hPa"],
    ]);
    assert.ok(r.rows.every((x) => x.writable === false));
    // Without a unit a number has nothing to say on a tile; a writable one is a setting.
    assert.deepEqual(tileRows([ro("angle", "numeric"), rw("current_heating_setpoint", "numeric", { unit: "°C" })], {}).rows, []);
    // A label the hub sends wins over the humanised name.
    assert.equal(tileRows([num("co2", "ppm", { label: "CO2" })], { co2: 400 }).rows[0].label, "CO2");
    assert.equal(tileRows([num("power_factor", "")], { power_factor: 1 }).rows.length, 0);
    assert.equal(tileRows([num("power_factor", "%")], { power_factor: 1 }).rows[0].label, "Power factor");
});

test("read_only_binaries_are_binary_rows", () => {
    const ex = [ro("contact", "binary"), ro("occupancy", "binary"), ro("water_leak", "binary"), ro("smoke", "binary")];
    const r = tileRows(ex, reported(ex));
    assert.deepEqual(r.rows.map((x) => [x.kind, x.key, x.label, x.writable]), [
        ["binary", "contact", "Contact", false],
        ["binary", "occupancy", "Occupancy", false],
        ["binary", "water_leak", "Water leak", false],
        ["binary", "smoke", "Smoke", false],
    ]);
});

test("config_and_diagnostic_skipped", () => {
    const ex = [
        num("temperature", "°C"),
        num("device_temperature", "°C", { category: "diagnostic" }),
        rw("state", "binary", { category: "config" }),
        ro("tamper", "binary", { category: "diagnostic" }),
        ro("contact", "binary"),
    ];
    assert.deepEqual(keys(tileRows(ex, reported(ex))), ["temperature", "contact"]);
});

test("write_only_skipped", () => {
    const ex = [{ name: "state", type: "binary", access: 2 }, { name: "identify", type: "enum", access: 2, values: ["identify"] },
        { name: "power", type: "numeric", access: 2, unit: "W" }, num("voltage", "V")];
    assert.deepEqual(keys(tileRows(ex, reported(ex))), ["voltage"]);
});

test("battery_and_lqi_not_rows", () => {
    const ex = [num("battery", "%"), num("linkquality", "lqi"), num("temperature", "°C")];
    assert.deepEqual(keys(tileRows(ex, reported(ex))), ["temperature"]);
    assert.deepEqual(tileRows([num("battery", "%"), num("linkquality", "lqi")], { battery: 90, linkquality: 120 }), { rows: [], more: 0 });
});

test("max_four_and_more_count", () => {
    const ex = Array.from({ length: 7 }, (_, i) => num(`v${i}`, "W"));
    const r = tileRows(ex, reported(ex));
    assert.deepEqual(keys(r), ["v0", "v1", "v2", "v3"]);
    assert.equal(r.more, 3);
    const two = tileRows(ex, reported(ex), 2);
    assert.deepEqual(keys(two), ["v0", "v1"]);
    assert.equal(two.more, 5);
    const exact = tileRows(ex.slice(0, 4), reported(ex));
    assert.equal(exact.rows.length, 4);
    assert.equal(exact.more, 0);
});

test("action_row_last", () => {
    const ex = [ro("action", "enum", { values: ["single", "double"] }), ro("contact", "binary"), num("temperature", "°C"),
        rw("state", "binary")];
    const r = tileRows(ex, reported(ex));
    assert.deepEqual(r.rows.map((x) => [x.kind, x.key]),
        [["toggle", "state"], ["value", "temperature"], ["binary", "contact"], ["action", "action"]]);
    assert.deepEqual(r.rows.at(-1), { kind: "action", key: "action", label: "Action", writable: false });
    // A button has nothing but its action.
    assert.deepEqual(keys(tileRows([ro("action", "enum", { values: ["single"] }), num("battery", "%")], { action: "single" })), ["action"]);
    // Other read-only enums are not tile material.
    assert.deepEqual(tileRows([ro("power_source", "enum", { values: ["mains"] })], { power_source: "mains" }).rows, []);
});

test("what_has_not_reported_is_left_out_except_writable", () => {
    const ex = [rw("state", "binary"), num("power", "W"), num("voltage", "V"), ro("contact", "binary"), ro("action", "enum")];
    const r = tileRows(ex, { power: 0, voltage: null, contact: false });
    assert.deepEqual(keys(r), ["state", "power", "contact"]);   // 0 and false are reports; null and absent are not
    assert.equal(r.more, 0);
    assert.deepEqual(keys(tileRows(ex, undefined)), ["state"]);
});

test("view_pref_defaults_and_survives_bad_storage", () => {
    const mem = (init = {}) => {
        const m = new Map(Object.entries(init));
        return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), m };
    };
    const K = "zhac.devices.view";
    assert.equal(viewPref(mem()), "table");
    assert.equal(viewPref(mem({ [K]: "tiles" })), "tiles");
    assert.equal(viewPref(mem({ [K]: "table" })), "table");
    for (const junk of ["", "Tiles", "TILES", " tiles", "grid", "1", "null", "{}"]) assert.equal(viewPref(mem({ [K]: junk })), "table");
    assert.equal(viewPref(mem({ other: "tiles" })), "table");
    // No storage, or storage that throws (private mode, quota, disabled cookies).
    assert.equal(viewPref(null), "table");
    assert.equal(viewPref(undefined), "table");
    assert.equal(viewPref({ getItem() { throw new Error("denied"); } }), "table");
    assert.equal(viewPref({}), "table");
    // Writes land under the same key, junk becomes the default, and failures are swallowed.
    const s = mem();
    setViewPref(s, "tiles");
    assert.equal(s.m.get(K), "tiles");
    assert.equal(viewPref(s), "tiles");
    setViewPref(s, "table");
    assert.equal(viewPref(s), "table");
    setViewPref(s, "grid");
    assert.equal(s.m.get(K), "table");
    assert.doesNotThrow(() => setViewPref(null, "tiles"));
    assert.doesNotThrow(() => setViewPref({ setItem() { throw new Error("quota"); } }, "tiles"));
    assert.doesNotThrow(() => setViewPref({}, "tiles"));
});
