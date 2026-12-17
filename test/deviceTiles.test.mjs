// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- which rows a device tile on the Devices page shows, and the Table | Tiles preference; the last tests drive the page in
// a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev server, the hub from tools/demo-server.mjs),
// and are skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, sleep, startHarness, stopHarness, send, navigate, ev, until } from "./browser-harness.mjs";
import { tileRows, tileStatus, viewPref, setViewPref } from "../src/utils/deviceTiles.js";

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

test("exposes_that_are_not_a_list_give_no_rows", () => {
    for (const junk of [{}, "state", 5, true, { length: 2 }]) assert.deepEqual(tileRows(junk, { state: 1 }), { rows: [], more: 0 });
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

test("tile_status_line", () => {
    const ago = Math.floor(Date.now() / 1000) - 300;
    const dev = (x) => ({ ieee: "0x1", last_seen: ago, lqi: 142, ...x });
    // A battery device: the percent (what it reported wins over the list's), then LQI and last seen.
    assert.deepEqual(tileStatus(dev({ battery: 87 }), { battery: 64 }, { power_source: "Battery" }).slice(0, 2), ["Battery 64 %", "LQI 142"]);
    assert.deepEqual(tileStatus(dev({ battery: 87, power_source: "Battery" }), {}).slice(0, 2), ["Battery 87 %", "LQI 142"]);
    assert.match(tileStatus(dev({}), {}).at(-1), /^seen \d+m \d+s ago$/);
    // Battery known by the report alone, 0 % when it says so; a list's 0 is "unknown", so only the word.
    assert.equal(tileStatus(dev({ battery: 0 }), { battery: 0 })[0], "Battery 0 %");
    assert.deepEqual(tileStatus(dev({ battery: 0, last_seen: 0 }), {}, { power_source: "Battery" }), ["LQI 142", "battery"]);
    // Mains: the word comes last.
    assert.deepEqual(tileStatus(dev({ last_seen: 0 }), {}, { power_source: "Mains (single phase)" }), ["LQI 142", "mains"]);
    assert.equal(tileStatus(dev({ power_source: "Mains (single phase)" }), {}).at(-1), "mains");
    // Nothing known: nothing said. The hub's own devices have no radio link to report.
    assert.deepEqual(tileStatus({ ieee: "0x1" }, undefined), []);
    assert.deepEqual(tileStatus(dev({ local: true, lqi: 0, last_seen: 0 }), {}), []);
    assert.deepEqual(tileStatus(dev({ lqi: 0, last_seen: 0 }), {}), ["LQI 0"]);
});

// ── the Devices page in a browser ──────────────────────────────────────────
// The demo hub's devices (tools/demo-server.mjs).
const PLUG = "kitchen_plug", PLUG_IEEE = "0xA4C138F3E2D10B77", LAMP = "living_room_lamp", BUTTON = "hall_button";
const VIEW = "zhac.devices.view";

// Runs in the page before its own scripts. Records every command the page sends; a test can hold the device.get calls back
// (localStorage "test.hold"; window.__maxHeld = the most held at once, so the most in flight), refuse the device.get of some
// devices (localStorage "test.fail": ieees, comma-separated), answer device.attr.set itself (window.__reply: the hub's reply,
// without the id), and push events into the page the way the hub does (window.__push).
const HOOK = `(() => {
    const sent = window.__sent = [], held = window.__held = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        window.__ws = this;
        try {
            const m = JSON.parse(data);
            if (m.cmd) sent.push({ cmd: m.cmd, args: m.args });
            const refuse = (err) => { const ws = this; setTimeout(() => ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ id: m.id, ok: false, err }) })), 20); };
            if (m.cmd === "device.get" && (localStorage.getItem("test.fail") || "").split(",").includes(m.args.ieee)) { refuse("no answer"); return; }
            if (m.cmd === "device.get" && localStorage.getItem("test.hold")) {
                held.push(() => send.call(this, data));
                window.__maxHeld = Math.max(window.__maxHeld || 0, held.length);
                return;
            }
            if (m.cmd === "device.attr.set" && window.__reply) {
                const ws = this, reply = { id: m.id, ...window.__reply };
                setTimeout(() => ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(reply) })), 20);
                return;
            }
        } catch (_) {}
        return send.call(this, data);
    };
    window.__push = (event, data) => window.__ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ event, data }) }));
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const Q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const tile = (name) => `[...document.querySelectorAll(".dev-tile")].find((t) => t.querySelector(".dev-tile-name").textContent === ${JSON.stringify(name)})`;
const gets = () => ev(`window.__sent.filter((m) => m.cmd === "device.get").map((m) => m.args.ieee)`);
const sets = () => ev(`window.__sent.filter((m) => m.cmd === "device.attr.set").map((m) => m.args)`);
const toast = () => ev(`document.querySelector(".toast")?.textContent ?? null`);
// A page with the given view chosen (and the hold-back flag), on a fresh document.
async function open(view, { hold = false } = {}) {
    await navigate("/devices");
    await until(`window.__ws && document.querySelector(".toolbar")`, "the Devices page");
    await ev(`(() => { localStorage.setItem(${JSON.stringify(VIEW)}, ${JSON.stringify(view)}); localStorage.${hold ? 'setItem("test.hold", "1")' : 'removeItem("test.hold")'}; })()`);
    await navigate("/devices");
    await until(view === "tiles" ? Q(".dev-tile") : Q(".devlist"), `the ${view} view`);
}
const loaded = () => until(`document.querySelectorAll(".dev-tile").length > 0 && !document.querySelector(".dev-tile-loading")`, "the tiles' exposes");
const checked = (name, label) => ev(`${tile(name)}.querySelector('input[aria-label="${label}, ${name}"]').checked`);
const click = (js) => ev(`(${js}).click()`);

test("tiles_view_uses_device_details_once", { skip, timeout: 60000 }, async () => {
    // The table view never asks for a device's exposes.
    await open("table");
    await sleep(600);
    assert.deepEqual(await gets(), [], "no device.get on the table");

    // Tiles, held back: each tile shows its status line and a muted "loading…" until its exposes come.
    await open("tiles", { hold: true });
    await until(`window.__held.length > 0`, "the exposes being asked for");
    assert.match(await ev(`${tile(PLUG)}.textContent`), /LQI 176/, "the status line is there at once");
    assert.equal(await ev(`${tile(PLUG)}.querySelector(".dev-tile-loading")?.textContent`), "loading…");
    assert.equal(await ev(`!!${tile(PLUG)}.querySelector("input")`), false, "no control before the exposes");
    // A reply fills its tile at once, while the others still wait.
    const before = await ev(`document.querySelectorAll(".dev-tile-loading").length`);
    await ev(`window.__held.shift()()`);
    await until(`document.querySelectorAll(".dev-tile-loading").length === ${before - 1}`, "the first tile filled in");
    await ev(`localStorage.removeItem("test.hold"); window.__held.splice(0).forEach((f) => f())`);
    await loaded();
    assert.equal(await ev(`!!${tile(PLUG)}.querySelector(".dev-tile-loading")`), false);

    // One device.get per device, and none more for a new render: Table and back, and a report from the hub.
    const ieees = await ev(`[...document.querySelectorAll(".dev-tile-name")].map((a) => decodeURIComponent(a.getAttribute("href").split("/").pop()))`);
    assert.ok(ieees.length >= 10, "the demo hub's devices are tiles");
    await click(Q('input[name="devices-view"][value="table"]'));
    await until(Q(".devlist"), "the table");
    await click(Q('input[name="devices-view"][value="tiles"]'));
    await loaded();
    await ev(`window.__push("attr.bulk", [{ ieee: ${JSON.stringify(PLUG_IEEE)}, attrs: { power: 99.5 } }])`);
    await until(`/99\\.5/.test(${tile(PLUG)}.textContent)`, "the new power on the tile");
    await sleep(300);
    assert.deepEqual((await gets()).sort(), [...ieees].sort(), "each device once");
});

test("toggle_waits_for_reported_state", { skip, timeout: 60000 }, async () => {
    await open("tiles");
    await loaded();
    assert.equal(await checked(PLUG, "State"), true, "the plug reports on");

    // A queued reply (a sleepy device): the switch goes back to what the hub reported, until the device confirms.
    await ev(`window.__reply = { ok: true, data: { status: "queued" } }`);
    await click(`${tile(PLUG)}.querySelector("input[aria-label='State, ${PLUG}']")`);
    await until(`window.__sent.some((m) => m.cmd === "device.attr.set")`, "the command");
    assert.deepEqual(await sets(), [{ ieee: PLUG_IEEE, key: "state", value: false }], "the same command the device page sends");
    await until(`/confirms/.test(document.querySelector(".toast")?.textContent ?? "")`, "the queued toast");
    assert.equal(await checked(PLUG, "State"), true, "queued is not on/off yet: the reported on stays");
    await ev(`window.__push("attr.bulk", [{ ieee: ${JSON.stringify(PLUG_IEEE)}, attrs: { state: 0 } }])`);
    await until(`!${tile(PLUG)}.querySelector("input[aria-label='State, ${PLUG}']").checked`, "the switch following the report");

    // A refusal puts it back too, and says why.
    await ev(`window.__reply = { ok: false, err: "boom" }`);
    await click(`${tile(PLUG)}.querySelector("input[aria-label='State, ${PLUG}']")`);
    await until(`/Set failed: boom/.test(document.querySelector(".toast")?.textContent ?? "")`, "the error toast");
    assert.equal(await checked(PLUG, "State"), false, "refused: still off");

    // An answered command moves it at once; the hub's report then agrees.
    await ev(`window.__reply = { ok: true, data: {} }`);
    await click(`${tile(PLUG)}.querySelector("input[aria-label='State, ${PLUG}']")`);
    await until(`${tile(PLUG)}.querySelector("input[aria-label='State, ${PLUG}']").checked`, "the switch on");
    assert.deepEqual((await sets()).at(-1), { ieee: PLUG_IEEE, key: "state", value: true });
    await ev(`window.__push("attr.bulk", [{ ieee: ${JSON.stringify(PLUG_IEEE)}, attrs: { state: 1 } }])`);
    await sleep(100);
    assert.equal(await checked(PLUG, "State"), true);
});

test("light_slider_sends_on_change_and_never_zero", { skip, timeout: 60000 }, async () => {
    await open("tiles");
    await loaded();
    const slider = `${tile(LAMP)}.querySelector("input[type=range]")`;
    assert.equal(await ev(`${slider}.getAttribute("aria-label")`), `Brightness, ${LAMP}`);
    assert.equal(await ev(`${slider}.min`), "1", "the lowest step is 1 %, never 0");
    await ev(`window.__reply = { ok: true, data: {} }`);
    // Dragging: input events only move the figure.
    for (const v of [10, 5, 1]) await ev(`(() => { const e = ${slider}; e.value = ${v}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(400);
    assert.deepEqual(await sets(), [], "nothing sent while dragging");
    assert.match(await ev(`${tile(LAMP)}.textContent`), /1 %/);
    // Release: one write, in the device's own scale (1 % of 254 is 3), the light already on.
    await ev(`${slider}.dispatchEvent(new Event("change", { bubbles: true }))`);
    await until(`window.__sent.some((m) => m.cmd === "device.attr.set")`, "the brightness write");
    await sleep(300);
    assert.deepEqual(await sets(), [{ ieee: "0x000B57FFFE8C4D21", key: "brightness", value: 3 }]);
});

test("long_name_truncates", { skip, timeout: 60000 }, async () => {
    const long = "Upstairs bathroom heated towel rail thermostat with a very long name that cannot fit a tile";
    await open("tiles");
    await loaded();
    await ev(`window.__ws.send(JSON.stringify({ id: 9001, cmd: "device.rename", args: { ieee: ${JSON.stringify(PLUG_IEEE)}, name: ${JSON.stringify(long)} } }))`);
    await sleep(200);
    await open("tiles");
    await loaded();
    const name = `${tile(long)}.querySelector(".dev-tile-name")`;
    assert.equal(await ev(`${name}.title`), long, "the full name is in the title");
    assert.equal(await ev(`getComputedStyle(${name}).textOverflow`), "ellipsis");
    assert.equal(await ev(`${name}.scrollWidth > ${name}.clientWidth`), true, "it is cut");
    assert.equal(await ev(`!!${tile(long)}.querySelector(".badge")`), true, "the online/offline badge stays in view");
    const r = await ev(`(() => { const t = ${tile(long)}.getBoundingClientRect(), b = ${tile(long)}.querySelector(".badge").getBoundingClientRect(); return { right: t.right, badge: b.right }; })()`);
    assert.ok(r.badge <= r.right, "the badge is inside the tile");
    assert.equal(await ev(`document.documentElement.scrollWidth <= innerWidth`), true, "the page does not scroll sideways");
    // One column on a phone.
    await send("Emulation.setDeviceMetricsOverride", { width: 400, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    assert.equal(await ev(`new Set([...document.querySelectorAll(".dev-tile")].map((t) => t.getBoundingClientRect().left)).size`), 1, "one column");
    assert.equal(await ev(`document.documentElement.scrollWidth <= innerWidth`), true, "no sideways scroll at 400 px");
    await send("Emulation.clearDeviceMetricsOverride");
    await ev(`window.__ws.send(JSON.stringify({ id: 9002, cmd: "device.rename", args: { ieee: ${JSON.stringify(PLUG_IEEE)}, name: ${JSON.stringify(PLUG)} } }))`);
});

test("tile_opens_the_device_page", { skip, timeout: 60000 }, async () => {
    await open("tiles");
    await loaded();
    const link = `${tile(BUTTON)}.querySelector(".dev-tile-name")`;
    assert.equal(await ev(`${link}.tagName`), "A", "a real link: Tab reaches it");
    assert.match(await ev(`${link}.getAttribute("href")`), /^#\/device\/0x/);
    // The whole tile is the link's target: a click on the tile's own padding lands on it.
    assert.equal(await ev(`(() => { const r = ${tile(BUTTON)}.getBoundingClientRect(); return document.elementFromPoint(r.left + 8, r.bottom - 8) === ${link}; })()`), true);
    // ...but not on a control: the switch is above it.
    assert.equal(await ev(`(() => { const t = ${tile(PLUG)}.querySelector(".toggle").getBoundingClientRect();
        return ${tile(PLUG)}.querySelector(".toggle").contains(document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)); })()`), true);
    await ev(`(() => { const r = ${tile(BUTTON)}.getBoundingClientRect(); document.elementFromPoint(r.left + 8, r.bottom - 8).click(); })()`);
    await until(`location.hash.startsWith("#/device/")`, "the device page");
});

test("switch_persists_choice", { skip, timeout: 60000 }, async () => {
    await navigate("/devices");
    await until(`window.__ws && ${Q(".toolbar")}`, "the Devices page");
    await ev(`localStorage.removeItem(${JSON.stringify(VIEW)}); localStorage.removeItem("test.hold")`);
    await navigate("/devices");
    await until(Q(".devlist"), "the table");
    const radios = () => ev(`[...document.querySelectorAll('[role=radiogroup] input[name="devices-view"]')].map((r) => [r.value, r.checked, r.labels[0].textContent.trim()])`);
    assert.deepEqual(await radios(), [["table", true, "Table"], ["tiles", false, "Tiles"]], "Table by default");
    assert.equal(await ev(`${Q('[role=radiogroup]:has(input[name="devices-view"])')}.getAttribute("aria-label")`), "Devices view");
    assert.equal(await ev(`localStorage.getItem(${JSON.stringify(VIEW)})`), null, "looking is not choosing");

    await click(Q('input[name="devices-view"][value="tiles"]'));
    await until(Q(".dev-tile"), "the tiles");
    assert.equal(await ev(`!!${Q(".devlist")}`), false);
    assert.equal(await ev(`localStorage.getItem(${JSON.stringify(VIEW)})`), "tiles");
    await navigate("/devices");   // a new document: the choice comes back
    await until(Q(".dev-tile"), "the tiles again");
    assert.deepEqual(await radios(), [["table", false, "Table"], ["tiles", true, "Tiles"]]);

    await click(Q('input[name="devices-view"][value="table"]'));
    await until(Q(".devlist"), "the table again");
    assert.equal(await ev(`localStorage.getItem(${JSON.stringify(VIEW)})`), "table");
    // The filter and the count work in both views.
    await click(Q('input[name="devices-view"][value="tiles"]'));
    await until(Q(".dev-tile"), "the tiles");
    await ev(`(() => { const e = ${Q('input[aria-label="Filter devices"]')}; e.value = "plug"; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(`document.querySelectorAll(".dev-tile").length === 1`, "one tile left by the filter");
});

test("tile_of_a_device_that_did_not_answer_stops_loading", { skip, timeout: 60000 }, async () => {
    await navigate("/devices");
    await until(`window.__ws && ${Q(".toolbar")}`, "the Devices page");
    await ev(`localStorage.setItem(${JSON.stringify(VIEW)}, "tiles"); localStorage.setItem("test.fail", ${JSON.stringify(PLUG_IEEE)})`);
    await navigate("/devices");
    await until(`document.querySelectorAll(".dev-tile").length > 0 && document.querySelectorAll(".dev-tile-loading").length === 0`, "the run to end");
    assert.equal(await ev(`!!${tile(PLUG)}.querySelector("input")`), false, "nothing to show for it");
    assert.match(await ev(`${tile(PLUG)}.textContent`), /LQI 176/, "but its status line is");
    assert.equal(await ev(`!!${tile(LAMP)}.querySelector("input[type=range]")`), true, "the others are loaded");
    await ev(`localStorage.removeItem("test.fail")`);
});

// ── loadDetails (stores/devices.js), driven in the page: Rules and Safety use it too ───────────────────────────────
// A page that does not load details itself (Info), with the store's module at hand as window.__m.
async function bare({ hold = false, fail = "" } = {}) {
    await navigate("/info");
    await until(`window.__ws`, "a page");
    await ev(`(() => { localStorage.removeItem("test.hold"); localStorage.removeItem("test.fail");
        ${hold ? 'localStorage.setItem("test.hold", "1");' : ""} ${fail ? `localStorage.setItem("test.fail", ${JSON.stringify(fail)});` : ""} })()`);
    await navigate("/info");
    await until(`window.__ws`, "a page again");
    await ev(`(async () => { window.__m = await import("/src/stores/devices.js"); await window.__m.bootstrapDevices(); })()`);
}
// Starts a loadDetails() and notes when it ends.
const start = () => ev(`(() => { window.__done = false; window.__run = window.__m.loadDetails().then(() => { window.__done = true; }); })()`);
const have = () => ev(`Object.keys(window.__m.deviceDetails.value)`);
const total = () => ev(`window.__m.devices.value.length`);
// Answers the held calls one at a time, as they are asked, until the run is over.
async function drain() {
    for (const end = Date.now() + 20000; !(await ev(`window.__done`)); await sleep(15)) {
        if (Date.now() > end) throw new Error("the run did not end");
        await ev(`window.__held.shift()?.()`);
    }
}

test("load_details_caps_parallel_calls", { skip, timeout: 60000 }, async () => {
    await bare({ hold: true });
    assert.ok((await total()) >= 10, "a hub with ten or more devices");
    await start();
    await until(`window.__held.length >= 3`, "the first calls");
    await sleep(300);
    assert.equal(await ev(`window.__held.length`), 3, "three asked, the rest wait for them");
    await drain();
    assert.equal(await ev(`window.__maxHeld`), 3, "never more than three at once");
    assert.equal((await have()).length, await total(), "every device in the end");
    assert.equal((await gets()).length, await total(), "each device asked once");
});

test("load_details_publishes_incrementally", { skip, timeout: 60000 }, async () => {
    await bare({ hold: true });
    await start();
    await until(`window.__held.length >= 3`, "the first calls");
    assert.deepEqual(await have(), [], "nothing before a reply");
    const first = (await gets())[0];
    await ev(`window.__held.shift()()`);
    await until(`Object.keys(window.__m.deviceDetails.value).length === 1`, "the first reply in the store");
    assert.deepEqual(await have(), [first], "that device, while the run goes on");
    assert.equal(await ev(`window.__done`), false, "the run is not over");
    assert.ok(await ev(`!!window.__m.deviceDetails.value[${JSON.stringify(first)}].exposes`), "with its exposes");
    await drain();
});

test("load_details_does_not_cache_failures", { skip, timeout: 60000 }, async () => {
    await bare({ fail: PLUG_IEEE });
    await start();
    await ev(`window.__run`);
    assert.equal((await have()).length, (await total()) - 1, "all but the one that failed");
    assert.equal((await have()).includes(PLUG_IEEE), false, "it is missing, not an empty entry");
    assert.equal((await gets()).filter((i) => i === PLUG_IEEE).length, 1, "asked once in that run, no retry loop");
    // The next call asks for it again (and for nothing else).
    await ev(`localStorage.removeItem("test.fail")`);
    await start();
    await ev(`window.__run`);
    assert.equal((await have()).includes(PLUG_IEEE), true, "now it is in");
    assert.equal((await gets()).filter((i) => i === PLUG_IEEE).length, 2, "asked again");
    assert.equal((await gets()).length, (await total()) + 1, "and only it");
});

test("load_details_covers_a_device_that_joins_mid_run", { skip, timeout: 60000 }, async () => {
    const NEW = "0x00124B0099887766";
    await bare({ hold: true });
    await start();
    await until(`window.__held.length >= 3`, "the first calls");
    await ev(`window.__push("device.added", { ieee: ${JSON.stringify(NEW)}, name: "newcomer" })`);
    await drain();
    assert.equal((await gets()).filter((i) => i === NEW).length, 1, "the same run asked for it, once");
});
