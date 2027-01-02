// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A fake ZHAC hub for working on the web UI without hardware, and for the
// README screenshots. Plain node, no dependencies.
//
//   npm run build && npm run demo      # built UI on http://localhost:8080
//   npm run demo & npm run dev         # hot-reload UI on :5173, proxied here
//   DEMO_EMPTY=1 npm run demo          # a fresh hub with nothing paired
//   DEMO_RADIO_DOWN=1 npm run demo     # the radio crashed at start (C6 not flashed)
//   DEMO_CLOCK_UNSET=1 npm run demo    # no time from the internet yet: schedules wait
//   DEMO_CLOCK_STUCK=1 npm run demo    # ... and the hub refuses the browser's clock
//   DEMO_NTP_DHCP=1 npm run demo       # the router offers a time server (DHCP option 42)
//   DEMO_OTA_PENDING=1 npm run demo    # a freshly updated firmware is still on trial
//   DEMO_OTA_ROLLBACK=1 npm run demo   # the last update was undone; status says why
//   DEMO_AUTH=setup npm run demo       # fresh hub: sign-in on, no password, set-up window open
//   DEMO_AUTH=closed npm run demo      # ... powered on > 10 min ago: set-up refused until a power cycle
//   DEMO_AUTH=storage npm run demo     # sign-in storage unreadable: locked, serial token only
//   DEMO_AUTH=token npm run demo       # sign-in on, password set, one valid token: wrong token = 401 / WS "auth failed", a socket that has not
//                                      # authenticated is dropped after 2 s; POST /api/__test/auth (the auth test, test/ws-auth-ui.test.mjs) sets the state
//   DEMO_STORAGE_ERROR=1 npm run demo  # NVS unusable at boot: Settings offers "Erase storage and restart"
//   DEMO_JOIN=unsupported npm run demo # "Add a device": the joining device has no definition
//   DEMO_JOIN=none npm run demo        # "Add a device": nothing joins (the two-minute timeout path)
//   DEMO_DOOR_OPEN=1 npm run demo      # Safety: the front door is open, so a profile with it arms only when forced
//   DEMO_ALARM_TRIP=1 npm run demo     # Safety: 5 s after an arm a sensor of that profile goes off (trigger delay, alarm)
//   DEMO_CRASH=older npm run demo      # Info: the stored crash is from an earlier boot (default: from this boot)
//   DEMO_CRASH=none npm run demo       # Info: no crash dump stored, so no Last crash card
//   DEMO_OTA_EXTRA=1 npm run demo      # Firmware update: IKEA's and LEDVANCE's update lists start on (Settings keeps them off)
//   DEMO_LONG_NAME=1 npm run demo      # kitchen_plug gets a 47-character name with no spaces, and a rule names it (the phone viewport guard)
//   DEMO_RULE_WARN=1 npm run demo      # a rule names a device the hub does not have: its row shows the "unknown device" warning (the touch test)
//   DEMO_NETMAP=1 npm run demo         # the hub has the network-map ops, so the header shows its 12th link, Map (the nav guard)
//
// Payload shapes mirror zhac-wired-core's real replies (ws_bridge.cpp,
// api_status.cpp): same keys, same units, floats already divided by 100.
// Keep them in sync when the firmware changes a DTO, or the UI will be
// developed against data no hub sends.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { RESERVED } from "../src/alarm.js";   // the ids the hub refuses (alarm_core.cpp kReserved)

const PORT = Number(process.env.PORT || 8080);
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const now = () => Math.floor(Date.now() / 1000);
const BOOT = now() - 3 * 86400 - 5 * 3600;
const STARTED = now();   // the set-up window counts from a real power-on, not the faked uptime

// ── fixtures ───────────────────────────────────────────────────────────────
const num = (name, unit, extra = {}) => ({ name, type: "numeric", access: 1, ...(unit ? { unit } : {}), ...extra });
const diag = (name, unit) => num(name, unit, { category: "diagnostic" });
const DEVICES = [
    { ieee: "0x00158D0007A1B2C3", nwk: 0x3F1A, name: "hallway_motion", vendor: "Aqara", model: "RTCGQ11LM",
      manufacturer: "LUMI", model_id: "lumi.sensor_motion.aq2", power_source: "Battery", lqi: 142, battery: 87, seen: 40,
      exposes: [{ name: "occupancy", type: "binary", access: 1 }, num("illuminance", "lx"), diag("battery", "%"), diag("voltage", "mV")],
      attrs: { occupancy: 0, illuminance: 112, battery: 87, voltage: 3005 } },
    { ieee: "0x000B57FFFE8C4D21", nwk: 0x1C07, name: "living_room_lamp", vendor: "IKEA", model: "LED1836G9",
      manufacturer: "IKEA of Sweden", model_id: "TRADFRI bulb E27 WW 806lm", power_source: "Mains (single phase)", lqi: 208, battery: 0, seen: 12,
      exposes: [{ name: "state", type: "binary", access: 3 }, { name: "brightness", type: "numeric", access: 3, value_min: 0, value_max: 254 }],
      timers: ["state"],
      attrs: { state: 1, brightness: 180 } },
    // A colour light: the States tab shows the light card (power, brightness, Colour/White, picker, kelvin).
    { ieee: "0xa4c13853daa18635", nwk: 0x4C3D, name: "living_room_strip", vendor: "Tuya", model: "TS0505B",
      manufacturer: "_TZ3210_r5afgmkl", model_id: "TS0505B", power_source: "Mains (single phase)", lqi: 148, battery: 0, seen: 20,
      exposes: [
          { name: "state", type: "binary", access: 3 },
          { name: "brightness", type: "numeric", access: 3, value_min: 0, value_max: 254 },
          { name: "color_temp", type: "numeric", access: 3, unit: "mired", value_min: 153, value_max: 500 },
          { name: "color_x", type: "numeric", access: 3 }, { name: "color_y", type: "numeric", access: 3 },
          { name: "color_mode", type: "enum", access: 1, values: ["hs", "xy", "color_temp"] },
          { name: "color_hex", type: "color", access: 3 },
          { name: "do_not_disturb", type: "binary", access: 2, category: "config" },
          { name: "color_power_on_behavior", type: "enum", access: 3, values: ["initial", "previous", "customized"], category: "config" },
      ],
      timers: ["state"],
      transition: 2,   // the Options tab shows it filled in
      attrs: { state: 1, brightness: 183, color_temp: 333, color_x: 0.56, color_y: 0.39, color_mode: "xy",
               color_hex: "#ff8a3d", color_power_on_behavior: "previous", linkquality: 148 } },
    { ieee: "0xA4C138F3E2D10B77", nwk: 0x8E42, name: "kitchen_plug", vendor: "Tuya", model: "TS011F_plug_1",
      manufacturer: "_TZ3000_cehuw1lw", model_id: "TS011F", power_source: "Mains (single phase)", lqi: 176, battery: 0, seen: 8,
      exposes: [{ name: "state", type: "binary", access: 3 }, num("power", "W"), num("energy", "kWh"), num("voltage", "V"), num("current", "A"),
                { name: "power_outage_memory", type: "enum", access: 3, category: "config", values: ["on", "off", "restore"] }],
      timers: ["state"],   // the device page shows the Timers tab for it
      attrs: { state: 1, power: 61.4, energy: 12.87, voltage: 231.2, current: 0.31, power_outage_memory: "restore" } },
    { ieee: "0xA4C1386F0D3E2A19", nwk: 0x5B90, name: "front_door", vendor: "Tuya", model: "TS0203",
      manufacturer: "HOBEIAN", model_id: "ZG-102ZM", power_source: "Battery", lqi: 96, battery: 100, seen: 1800,
      exposes: [{ name: "contact", type: "binary", access: 1 }, { name: "tamper", type: "binary", access: 1 }, { name: "battery_low", type: "binary", access: 1, category: "diagnostic" }],
      attrs: { contact: process.env.DEMO_DOOR_OPEN ? 0 : 1, tamper: 0, battery_low: 0 } },
    { ieee: "0x00158D00045F6E7D", nwk: 0x2A6D, name: "bedroom_climate", vendor: "Aqara", model: "WSDCGQ11LM",
      manufacturer: "LUMI", model_id: "lumi.weather", power_source: "Battery", lqi: 121, battery: 64, seen: 300,
      exposes: [num("temperature", "°C"), num("humidity", "%"), num("pressure", "hPa"), diag("battery", "%")],
      attrs: { temperature: 21.37, humidity: 48.2, pressure: 1012.4, battery: 64 } },
    { ieee: "0xA4C138B9C4F7E801", nwk: 0x6D13, name: "radiator_valve", vendor: "Tuya", model: "TS0601_thermostat",
      manufacturer: "_TZE200_ckud7u2l", model_id: "TS0601", power_source: "Battery", lqi: 88, battery: 72, seen: 600,
      exposes: [{ name: "current_heating_setpoint", type: "numeric", access: 3, unit: "°C", value_min: 5, value_max: 35, value_step: 1 },
                num("local_temperature", "°C"), { name: "system_mode", type: "enum", access: 3, values: ["auto", "heat", "off"] },
                { name: "child_lock", type: "binary", access: 3, category: "config" }, diag("battery", "%")],
      attrs: { current_heating_setpoint: 21, local_temperature: 19.5, system_mode: "heat", child_lock: 0, battery: 72 } },
    // Weekly program: the device page shows the schedule editor for writable schedule_<day> strings.
    { ieee: "0xEC1BBDFFFE2DAD79", nwk: 0x12EC, name: "study_radiator", vendor: "Saswell", model: "SEA801-Zigbee/SEA802-Zigbee",
      manufacturer: "_TYST11_KGbxAXL2", model_id: "GbxAXL2", power_source: "Battery", lqi: 120, battery: 0, seen: 90,
      exposes: [{ name: "current_heating_setpoint", type: "numeric", access: 3, unit: "°C" }, num("local_temperature", "°C"),
                { name: "schedule_enable", type: "binary", access: 3 },
                ...["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
                    .map((day) => ({ name: `schedule_${day}`, type: "text", access: 3 }))],
      attrs: { current_heating_setpoint: 21, local_temperature: 20.4, schedule_enable: 1,
               ...Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday"]
                   .map((day) => [`schedule_${day}`, "06:00/21.0 08:00/17.0 17:00/21.0 22:00/17.0"])),
               schedule_saturday: "08:00/21.0 12:00/20.0 17:00/21.0 23:00/17.0",
               schedule_sunday: "08:00/21.0 12:00/20.0 17:00/21.0 22:00/17.0" } },
    // A Zigbee2MQTT-style weekly program: six periods a day, shown and saved exactly as the device reports them.
    { ieee: "0xA4C138D2B7C61F06", nwk: 0x4C21, name: "bath_floor", vendor: "Tuya", model: "TS0601_thermostat_3",
      manufacturer: "_TZE200_4utwozi2", model_id: "TS0601", power_source: "Mains (single phase)", lqi: 70, battery: 0, seen: 20,
      exposes: [{ name: "current_heating_setpoint", type: "numeric", access: 3, unit: "°C" }, num("local_temperature", "°C"),
                ...["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
                    .map((day) => ({ name: `schedule_${day}`, type: "text", access: 3,
                                     description: `Schedule for ${day}, example: "06:00/21.0 08:00/16.0 12:00/21.0 14:00/16.0 18:00/21.0 22:00/16.0"` }))],
      attrs: { current_heating_setpoint: 24, local_temperature: 22.1,
               ...Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
                   .map((day) => [`schedule_${day}`, "06:00/21.0 08:00/16.0 12:00/21.0 14:00/16.0 18:00/21.0 22:00/16.0"])) } },
    // A Tuya siren (Safety: signal `alarm`, melody and volume) and a button (Safety: arm with a button).
    { ieee: "0xA4C1381C5D7E9F20", nwk: 0x3B55, name: "hall_siren", vendor: "NEO", model: "NAS-AB02B0",
      manufacturer: "_TZE200_d0yu2xgi", model_id: "TS0601", power_source: "Mains (single phase)", lqi: 164, battery: 0, seen: 25,
      exposes: [{ name: "alarm", type: "binary", access: 3 },
                { name: "melody", type: "enum", access: 3, values: Array.from({ length: 18 }, (_, i) => String(i + 1)) },
                { name: "volume", type: "enum", access: 3, values: ["low", "medium", "high"] },
                { name: "duration", type: "numeric", access: 3, unit: "s", value_min: 0, value_max: 1800 }],
      attrs: { alarm: 0, melody: "5", volume: "high", duration: 60 } },
    { ieee: "0x00158D00083F2A61", nwk: 0x6F02, name: "hall_button", vendor: "Aqara", model: "WXKG11LM",
      manufacturer: "LUMI", model_id: "lumi.sensor_switch.aq2", power_source: "Battery", lqi: 118, battery: 91, seen: 3600,
      exposes: [{ name: "action", type: "enum", access: 1, values: ["single", "double", "triple", "quadruple", "hold", "release"] },
                diag("battery", "%")],
      attrs: { battery: 91 } },
    // Hazard sensors (Safety: the Flood and Fire profiles).
    { ieee: "0x00158D0006B7C8D9", nwk: 0x4E21, name: "kitchen_leak", vendor: "Aqara", model: "SJCGQ11LM",
      manufacturer: "LUMI", model_id: "lumi.sensor_wleak.aq1", power_source: "Battery", lqi: 132, battery: 95, seen: 900,
      exposes: [{ name: "water_leak", type: "binary", access: 1 }, { name: "battery_low", type: "binary", access: 1, category: "diagnostic" },
                diag("battery", "%")],
      attrs: { water_leak: 0, battery_low: 0, battery: 95 } },
    { ieee: "0x00158D0008D1E2F3", nwk: 0x5C34, name: "hall_smoke", vendor: "Aqara", model: "JTYJ-GD-01LM/BW",
      manufacturer: "LUMI", model_id: "lumi.sensor_smoke", power_source: "Battery", lqi: 110, battery: 100, seen: 1200,
      exposes: [{ name: "smoke", type: "binary", access: 1 }, { name: "battery_low", type: "binary", access: 1, category: "diagnostic" },
                diag("battery", "%")],
      attrs: { smoke: 0, battery_low: 0, battery: 100 } },
    // No definition, only the generic support, and two gaps (device.get: support "generic_partial"): the badge, the gap lines
    // and "Copy device report" on its Info tab.
    { ieee: "0xA4C138C7E1A25B3D", nwk: 0x2D6E, name: "garage_sensor", vendor: "", model: "",
      manufacturer: "_TZ3000_demopart", model_id: "TS0201", power_source: "Battery", lqi: 61, battery: 80, seen: 420,
      exposes: [num("temperature", "°C"), diag("battery", "%")], attrs: { temperature: 1850, battery: 80 },
      support: "generic_partial", app_version: 70, clusters: [[0, 1, 6, 1794]], clusters_out: [[10, 25]],
      gaps: [{ reason: "unmapped_cluster", ep: 1, cluster: 0x0702 },
             { reason: "unhandled", cluster: 0xFC11, kind: "attr", id: 0x00F7, mfr: 0x115F, count: 3 }] },
];
const RULES = [
    { id: 1, enabled: true, trigger_type: 0, rule_type: 0, name: "Hallway light on motion",
      dsl: "ON hallway_motion#occupancy=1 DO zigbee.set living_room_lamp state 1 ENDON" },
    { id: 2, enabled: true, trigger_type: 0, rule_type: 0, name: "Door open alert",
      dsl: "ON front_door#contact=0 DO publish home/alert front_door_open ENDON" },
    { id: 3, enabled: false, trigger_type: 2, rule_type: 0, name: "Lamp off at 23:30",
      dsl: "ON Time#Cron=0 30 23 * * * DO zigbee.set living_room_lamp state 0 ENDON" },
    { id: 4, enabled: true, trigger_type: 8, rule_type: 0, name: "Lamp on at sunset",
      dsl: "ON Time#Sunset DO zigbee.set living_room_lamp state 1 ENDON" },
];
const SCRIPTS = {
    heating_schedule: `-- Lower the radiator valve at night, raise it in the morning.
local VALVE = "0xA4C138B9C4F7E801"   -- radiator_valve

zhac.on_cron("0 0 6 * * *", function()
    zhac.set_attr(VALVE, "current_heating_setpoint", 21)
end)

zhac.on_cron("0 30 22 * * *", function()
    zhac.set_attr(VALVE, "current_heating_setpoint", 17)
end)
`,
    plug_watchdog: `-- Warn when the kitchen plug draws more than 2 kW.
-- Float attributes reach Lua x100: 200000 means 2000.00 W.
zhac.on_attr_change("0xA4C138F3E2D10B77", "power", function(ieee, key, value)
    if value > 200000 then
        zhac.publish("home/alert", "kitchen_plug overload")
    end
end)
`,
};
if (process.env.DEMO_EMPTY) DEVICES.length = 0;   // first-boot look: nothing paired yet
const plug = DEVICES.find((d) => d.name === "kitchen_plug");
if (process.env.DEMO_LONG_NAME && plug) {
    plug.name = "kitchen_plug_in_the_far_corner_by_the_back_door";
    // A rule that names it, so the Rules page shows the long name too (a rule's DSL carries the friendly name).
    RULES.push({ id: 4, enabled: true, trigger_type: 0, rule_type: 0, name: "Kitchen plug on",
                 dsl: `ON ${plug.name}#state=1 DO publish home/alert kitchen_plug_on ENDON` });
}
if (process.env.DEMO_RULE_WARN) {
    RULES.push({ id: RULES.length + 1, enabled: true, trigger_type: 0, rule_type: 0, name: "Garage door alert",
                 dsl: "ON garage_door#contact=0 DO publish home/alert garage_open ENDON" });   // no garage_door among the DEVICES
}
// The hub's own Alarm device (alarm.cpp): always there, PROTO_LOCAL, so the rows say `local`. Its exposes and
// attributes follow the profiles (syncAlarmDevice).
const ALARM_IEEE = "0x025A484143414C00";
DEVICES.push({ ieee: ALARM_IEEE, nwk: 0xFFFE, name: "Alarm", vendor: "ZHAC", model: "ZHAC-ALARM", manufacturer: "ZHAC",
    model_id: "ZHAC-ALARM", power_source: "Mains (single phase)", lqi: 0, battery: 0, seen: 30, local: true,
    exposes: [], attrs: {} });
// ── R8: link statistics (device.get `link`, the list's `weak`) and the passive map (net.map.passive) ──
// Per device: the router it is reached through (`via`, a name; none = in the hub's own neighbour table; `record`: a route
// record names that relay, so last_hop is sent), the counters of the last 24 h and the flags the hub would raise at its default
// limits. The hub computes all this; the demo only plays it back, and only with combinations the hub can produce: a routed
// device has no signal flag (a frame's RSSI is its relay's link), a battery device is never flagged for failures (a sleepy
// device's failed sends are not counted), and last_hop is only there when a table named it.
const LINK = {
    garage_sensor:  { via: "living_room_strip", deliveries: 12, failed: 0, route_changes: 13, rejoins: 4, weak: ["routes", "rejoins"] },
    study_radiator: { via: "living_room_lamp", record: true, deliveries: 52, failed: 0, route_changes: 15, rejoins: 1, weak: ["routes"] },
    bath_floor:     { deliveries: 60, failed: 14, route_changes: 0, rejoins: 1, weak: ["lqi", "failures"] },
    radiator_valve: { via: "bath_floor", deliveries: 31, failed: 0, route_changes: 1, rejoins: 0 },
};
const rssiOf = (lqi) => Math.round(lqi * 64 / 255 - 100);   // the hub derives LQI from RSSI (esp_zb_lqi.h)
const viaOf = (d) => (LINK[d.name]?.via ? DEVICES.find((x) => x.name === LINK[d.name].via) : null);
const placed = (d) => d.seen < 3000;   // a device unheard for ~an hour is in no table of the hub
function linkOf(d) {
    const f = LINK[d.name] || {}, via = viaOf(d), rssi = rssiOf(d.lqi), direct = placed(d) && !via;
    return { rssi, rssi_avg: rssi - 1, lqi: d.lqi, heard_s: d.seen, direct,
             ...(direct ? { last_hop: 0 } : via && f.record ? { last_hop: via.nwk } : {}),
             route_changes: f.route_changes ?? 0, deliveries: f.deliveries ?? 24, failed: f.failed ?? 0, rejoins: f.rejoins ?? 0,
             weak: f.weak ?? [] };
}
// The passive map (live) has no routing-table edges: a routed device carries `via`, the node id of its next hop. The scan
// (live = false) asks the routers, so it has a link from the router and no rssi or age. A device unheard for ~an hour is not_seen.
const COORD = { ieee: "0x00124B0023C0FFEE", nwk: 0, type: "coordinator", name: "Hub", model: "", known: true, failed: false };
function mapOf(live) {
    const zb = DEVICES.filter((d) => !d.local), heard = zb.filter(placed);
    const nodes = heard.map((d) => ({ ieee: d.ieee, nwk: d.nwk, type: d.power_source === "Battery" ? "end_device" : "router",
        name: d.name, model: d.model, known: true, failed: false, ...(live && viaOf(d) ? { via: viaOf(d).ieee } : {}) }));
    const links = heard.filter((d) => !live || !viaOf(d)).map((d) => {
        const via = !live && viaOf(d);
        return { src: via ? via.ieee : COORD.ieee, dst: d.ieee, lqi: d.lqi, ...(live ? { rssi: rssiOf(d.lqi), age_s: d.seen } : {}),
                 rel: d.power_source === "Battery" ? "child" : "none", depth: via ? 2 : 1 };
    });
    return { ts: now(), duration_ms: live ? 0 : 6400, truncated: false, nodes: [COORD, ...nodes], links,
             not_seen: zb.filter((d) => !placed(d)).map((d) => ({ ieee: d.ieee, name: d.name, last_seen: now() - d.seen })) };
}
let scanMap = null;
// settings.set link_thresholds (link_settings.h, zb_link_stats.h set_field): integers in range, all or nothing.
let demoLink = { lqi: 80, rssi: -85, route_changes: 12, fail_pct: 20, rejoins: 3 };
const LINK_RANGE = { lqi: [0, 255], rssi: [-110, -30], route_changes: [0, 99], fail_pct: [0, 100], rejoins: [0, 99] };
function linkThresholds(v) {
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const next = { ...demoLink };
    for (const [k, n] of Object.entries(v)) {
        const r = LINK_RANGE[k];
        if (!r || !Number.isInteger(n) || !((k === "rssi" && n === 0) || (n >= r[0] && n <= r[1]))) return null;
        next[k] = n;
    }
    return next;
}

// The core dump the hub holds (system.crash.get / .clear, GET /api/system/coredump); the demo's bytes are text, not a real ELF dump.
const CRASH_DUMP = Buffer.from("ZHAC demo core dump, not a real one\n");
let crash = process.env.DEMO_CRASH === "none" ? null
    : { id: "3fa9c1d2", fresh: process.env.DEMO_CRASH !== "older", task: "TaskZigbee", pc: "0x4200a1b6", cause: "Load access fault", elf: "5e3a9b07c1" };

const GROUPS = { groups: [{ id: 1, name: "living_room", members: DEVICES.slice(1, 3).map((d) => d.ieee) }] };
let permitUntil = 0;

const zigbeeNet = { zigbee_channel: 15, zigbee_key_old: !!process.env.DEMO_KEY_OLD };
function status() {
    return {
        sku: "wired", net_transport: "ethernet", target: "esp32p4", cores: 2, revision: 130,
        fw_version: "v2026091801", uptime: now() - BOOT, synced: true,
        cpu_c0: 3, cpu_c1: 1, heap: 18_400_000, heap_min: 18_100_000,
        int_free: 214_000, int_min: 188_000, int_blk: 96_000,
        psram_free: 18_200_000, psram_min: 17_900_000, psram_blk: 16_700_000, psram_total: 33_554_432,
        stack_hwm: 1440, stack_hwm_task: "TaskZigbee",
        ip: "192.168.1.47", mac: "30:ED:A0:F4:3D:D9", hostname: "zhac",
        wifi: true, link_up: true, link_speed: 100, link_duplex: "full",
        mqtt_connected: true, mqtt_active: true, mqtt_enabled: true, mqtt_root_topic: "zhac",
        ws_clients: 1, device_count: DEVICES.length,
        zigbee_present: true, zigbee_ok: !process.env.DEMO_RADIO_DOWN,
        ...zigbeeNet,
        ...(process.env.DEMO_RADIO_DOWN ? { radio_error: "radio_crashed" } : {}),
        ...(crash && crash.fresh ? { reset_reason: "panic", last_crash: { task: crash.task, pc: crash.pc, cause: crash.cause, elf: crash.elf } } : {}),   // the boot the crash caused
        clock_set: demoClockSet,
        device_history: true,
        device_ota: true, ota_extra_feeds: ota.extra,   // Firmware update card (R10), and Settings' switch for IKEA's and LEDVANCE's lists
        ntp_server: demoNtpServer,
        location: demoPlace, ...(demoPlace ? { sunrise: "07:58", sunset: "16:02" } : {}),   // the firmware works them out
        http_allow: demoHosts,
        timezone: demoTz,   // the firmware formats local_time in it; the demo just uses this machine's clock
        ...(demoClockSet ? { local_time: new Date().toLocaleString("sv-SE").slice(0, 16) } : {}),
        metrics_mqtt_enabled: demoMetricsMqtt, metrics_mqtt_interval_s: demoMetricsSecs,
        ...(process.env.DEMO_NTP_DHCP && demoNtpServer === "pool.ntp.org" ? { ntp_dhcp_server: "192.168.1.1" } : {}),
        ota: true, vpn: true, fw: "v2026091801", identify: true, link_thresholds: demoLink,
        ...(process.env.DEMO_STORAGE_ERROR ? { storage_error: true } : {}),
        ota_state: process.env.DEMO_OTA_PENDING ? "pending" : "verified",
        ...(process.env.DEMO_OTA_ROLLBACK ? { ota_rollback_reason: "Zigbee radio not ready (it was before the update)" } : {}),
        auth_enabled: false,
        metrics_enabled: demoMetrics, log_mqtt_enabled: false, log_ws_enabled: true,
        mqtt_broker: "mqtt://192.168.1.10", mqtt_client_id: "", ha_discovery: true, ha_prefix: "homeassistant",
    };
}
const row = (d) => ({ ieee: d.ieee, nwk: d.nwk, friendly: d.name, name: d.name, model: d.model, model_id: d.model_id, known: !!d.model,
    manufacturer: d.manufacturer, vendor: d.vendor, last_seen: now() - d.seen, lqi: d.lqi,
    battery: d.battery, ep_count: 1, ...(d.local ? { local: true } : {}),
    ...(LINK[d.name]?.weak?.length ? { weak: LINK[d.name].weak } : {}) });   // R8: only on a row with something weak
// The hub sends power_source as the ZCL number (ws_bridge.cpp): 3 battery, 1 mains; the fixtures keep the words.
const detail = (d) => ({ ...row(d), model_id: d.model_id, mfr: 0, power_source: d.power_source === "Battery" ? 3 : 1,
    type: d.power_source === "Battery" ? "EndDevice" : "Router", bat_pct: d.battery,
    eps: [1], clusters: d.clusters ?? [[0, 1, 6]], clusters_out: d.clusters_out ?? [[]], secret_keys: [],
    // How well the hub supports the device (device.get): none for the hub's own devices; "definition" unless a device says otherwise
    ...(d.local ? {} : { support: d.support ?? "definition", support_gaps: d.gaps ?? [], interview: "identity_ready" }),
    ...(d.app_version != null ? { app_version: d.app_version } : {}),
    ...(d.local ? {} : { link: linkOf(d) }),
    ...(d.local ? {} : { ota: otaObject(d, false) }),
    attrs: d.attrs, exposes: d.exposes, transition: d.transition ?? null, timers: d.timers });
function logs() {
    const t0 = 100000;   // fixed, as a hub's stored lines are
    const lines = [
        "I (1204) eth: link up 100 Mbit full duplex", "I (1510) eth: got ip 192.168.1.47",
        "I (1522) mdns: zhac.local -> 192.168.1.47", "I (2310) esp_zb: network up, pan 0x27bf channel 12",
        "I (2388) esp_zb: restored 6 device(s) from NVS", "I (2410) mqtt_gw: connected to mqtt://192.168.1.10",
        "I (9120) rules: hallway_motion#occupancy=1 -> Hallway light on motion",
        "W (91233) esp_zb: front_door did not answer read (sleepy device)",
    ];
    return { logs: lines.map((l, i) => `${t0 - (lines.length - i) * 700} ${l}`) };
}

// ── WS commands ────────────────────────────────────────────────────────────
const find = (ieee) => DEVICES.find((d) => d.ieee.toLowerCase() === String(ieee || "").toLowerCase());
let demoClockSet = !process.env.DEMO_CLOCK_UNSET;
let demoNtpServer = "pool.ntp.org";
let demoHosts = "";   // which hosts http.get and http.post may call
let demoTz = "";
let demoPlace = process.env.DEMO_NO_PLACE ? "" : "50.45,30.52";   // where the hub is, for Time#Sunrise and Time#Sunset
let demoMetrics = false, demoMetricsMqtt = false, demoMetricsSecs = 60;

// ── Safety (alarm.cpp / alarm_core.cpp): one state machine per profile ────
const CLIENTS = new Set();   // each open page's push(), for alarm.changed
const broadcast = (event, data) => { for (const push of CLIENTS) push(event, data); };
const ALARM_STATES = ["disarmed", "arming", "armed", "pending", "triggered"];
const SOUNDING = ["pending", "triggered"];
const named = (name, row) => DEVICES.filter((d) => d.name === name).map((d) => ({ ieee: d.ieee, ...row }));
const profile = (id, name, cls, extra, sensors) => ({ id, name, class: cls, ...(cls === "intrusion" ? { role: "" } : {}),
    arm_delay: 0, trigger_delay: 0, siren_time: 30, notify_arm: false, ...extra, sensors,
    outputs: named("hall_siren", { kind: "alarm", melody: "5", volume: "high" }) });
const door = named("front_door", { entry: true });
const ALARM_CFG = {   // alarm.get's config shape, with the codes the hub never sends
    profiles: [
        profile("away", "Away", "intrusion", { role: "away", arm_delay: 10, trigger_delay: 10 },
                [...door, ...named("hallway_motion", { entry: false })]),
        profile("home", "Home", "intrusion", { role: "home", trigger_delay: 10 }, door),
        profile("night", "Night", "intrusion", { role: "night", trigger_delay: 10 }, door),
        profile("flood", "Flood", "water", { notify_arm: true }, named("kitchen_leak", { entry: false })),
        profile("fire", "Fire", "fire", { notify_arm: true }, named("hall_smoke", { entry: false })),
    ],
    keypads: [], codes: ["1234"],
};
const ALARM = new Map();   // profile id -> its state, countdown, cause, bypassed sensors and timer
const pstate = (id) => {
    if (!ALARM.has(id)) ALARM.set(id, { state: "disarmed", since: now(), until: 0, cause: "", bypassed: [], timer: null });
    return ALARM.get(id);
};
const profileOf = (id) => {
    const p = ALARM_CFG.profiles.find((x) => x.id === id);
    if (!p) throw new Error("no such profile");
    return p;
};
function alarmStatus() {   // alarm_status_json: left only while counting, cause/sensor only for pending/triggered
    const profiles = ALARM_CFG.profiles.map((p) => {
        const a = pstate(p.id);
        const s = { id: p.id, name: p.name, class: p.class, state: a.state, since: demoClockSet ? a.since : 0 };
        if (a.state !== "disarmed" && a.state !== "armed") s.left = Math.max(0, a.until - now());
        if (a.cause) Object.assign(s, { cause: a.cause, sensor: find(a.cause)?.name || a.cause });
        return { ...s, bypassed: a.bypassed };
    });
    // The summary is the first intrusion profile that is not disarmed (alarm_summary_name).
    const top = profiles.find((s) => s.class === "intrusion" && s.state !== "disarmed");
    return { state: !top ? "disarmed" : top.state === "armed" ? `armed_${top.id}` : top.state,
             ...(top?.sensor ? { sensor: top.sensor } : {}), profiles };
}
function syncAlarmDevice(s) {   // alarm.cpp local_exposes, and the attributes it publishes
    const d = find(ALARM_IEEE);
    d.exposes = [...s.profiles.map((p) => ({ name: p.id, type: "enum", access: 7, values: ALARM_STATES })),
        { name: "alarm_state", type: "enum", access: 7, values: ["disarmed", "arming",
            ...s.profiles.filter((p) => p.class === "intrusion").map((p) => `armed_${p.id}`), "pending", "triggered"] },
        { name: "alarm_sensor", type: "text", access: 1 }];
    d.attrs = { ...Object.fromEntries(s.profiles.map((p) => [p.id, p.state])), alarm_state: s.state, alarm_sensor: s.sensor || "" };
}
function alarmChanged() {
    const s = alarmStatus();
    syncAlarmDevice(s);
    broadcast("alarm.changed", s);
}
// A profile's change: its new state, its countdown and what follows it.
function go(id, state, secs = 0, then = null, cause = "") {
    const a = pstate(id);
    clearTimeout(a.timer);
    Object.assign(a, { state, cause, since: now(), until: now() + secs, timer: then ? setTimeout(then, secs * 1000) : null });
    if (state === "disarmed") a.bypassed = [];
    alarmChanged();
}
function armed(id) {
    go(id, "armed");
    if (process.env.DEMO_ALARM_TRIP) pstate(id).timer = setTimeout(() => trip(id), 5000);
}
function trip(id) {   // a sensor of the profile goes off: a delayed one first, it shows the trigger delay
    const p = profileOf(id), a = pstate(id);
    const guards = (p.sensors || []).filter((x) => !a.bypassed.includes(x.ieee));
    const s = guards.find((x) => x.entry) || guards[0];
    if (!s) return;
    const alarm = () => go(id, "triggered", p.siren_time, () => go(id, "armed"), s.ieee);
    if (s.entry && p.trigger_delay) go(id, "pending", p.trigger_delay, alarm, s.ieee);
    else alarm();
}
function alarmArm(id, force) {
    const p = profileOf(id), a = pstate(id);
    if (a.state === "armed" || a.state === "arming") return { armed: true };
    const sounding = (x) => SOUNDING.includes(pstate(x.id).state);
    if (sounding(p) || (p.class === "intrusion" && ALARM_CFG.profiles.some((x) => x.class === "intrusion" && sounding(x))))
        throw new Error("an alarm is on: disarm first");
    // Only open contacts block, and only without force; forced, they are left unguarded until disarm.
    const open = (p.sensors || []).filter((s) => find(s.ieee)?.attrs.contact === 0).map((s) => s.ieee);
    if (open.length && !force) return { armed: false, open: open.map((ieee) => (find(ieee)?.name ? { ieee, name: find(ieee).name } : { ieee })) };
    if (p.class === "intrusion") {   // intrusion profiles replace each other
        for (const x of ALARM_CFG.profiles) if (x !== p && x.class === "intrusion" && pstate(x.id).state !== "disarmed") go(x.id, "disarmed");
    }
    a.bypassed = open;
    if (p.arm_delay) go(id, "arming", p.arm_delay, () => armed(id));
    else armed(id);
    return { armed: true };
}
pstate("flood").state = "armed";   // the hazard profile guards; Fire shows "Not guarding"
syncAlarmDevice(alarmStatus());

// ── R10: update check and policy (device.get `ota`, device.ota.*, the firmware's ota_json.h and ota_feed.cpp) ──
// The hub knows what a device runs only once the device has asked for an update. Here the IKEA lamp asked 14 minutes before the
// demo started and its maker's list offers a newer version; the other devices have no list (Aqara and Tuya publish none). IKEA's
// list is one of the two the hub keeps off until Settings turns on "More update sources", so with it off a check answers no_source.
// One update at a time, as the hub: downloading 3 s, waiting for the device 3 s, sending 20 s, then done; Cancel ends it.
const OTA_LAMP = "living_room_lamp";
const OTA_IKEA = { manuf: 0x117C, type: 0x1001, avail: 0x24070011, size: 297322 };
// DEMO_OTA_START_RACE: the update worker refuses "Update to" 1.5 s after the hub said ok (no_update, as when another start won
// the race), so `update_start` shows queued, then the reason; the hub's own words for it are in ota_json.h.
const ota = { extra: !!process.env.DEMO_OTA_EXTRA, cur: 0x24040011, seenAt: now() - 840, checkAt: 0, checkUntil: 0, session: null,
              startUntil: 0, startReason: "", policy: new Map() };   // policy: lowercase ieee -> { auto, start, end } (minutes)
const OTA_BUSY = ["fetching", "waiting", "sending"];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMinutes = (t) => {   // "HH:MM", 00:00 to 24:00; null for anything else
    const m = /^(\d\d):(\d\d)$/.exec(String(t));
    return m && +m[2] < 60 && (+m[1] < 24 || (+m[1] === 24 && +m[2] === 0)) ? +m[1] * 60 + +m[2] : null;
};
function otaSession() {   // as GET /api/device/ota, or null while idle
    const s = ota.session;
    if (!s) return null;
    if (s.ended) return s.ended;
    const t = (Date.now() - s.t0) / 1000;
    const base = { ieee: s.ieee, manuf: OTA_IKEA.manuf, image_type: OTA_IKEA.type, file_version: OTA_IKEA.avail, size: OTA_IKEA.size,
                   fits: true, reason: "", device_status: 0, elapsed_s: Math.floor(t) };
    if (t < 3) return { ...base, state: "fetching", offset: 0, pct: 0 };
    const asked = { device_manuf: OTA_IKEA.manuf, device_image_type: OTA_IKEA.type };
    if (t < 6) return { ...base, state: "waiting", offset: 0, pct: 0 };
    const done = Math.min(1, (t - 6) / 20);
    if (done < 1) return { ...base, ...asked, device_version: ota.cur, state: "sending", offset: Math.floor(OTA_IKEA.size * done), pct: Math.floor(done * 100) };
    ota.cur = OTA_IKEA.avail;   // the device runs it after the restart
    return { ...base, ...asked, device_version: OTA_IKEA.avail, state: "done", offset: OTA_IKEA.size, pct: 100 };
}
const otaCancel = () => {
    const s = otaSession();
    if (s && OTA_BUSY.includes(s.state)) ota.session.ended = { ...s, state: "cancelled" };
};
function otaCheck() {   // the lamp's last look at its list
    if (Date.now() < ota.checkUntil) return { state: "checking" };
    if (ota.checkUntil) { ota.checkAt = Math.floor(ota.checkUntil / 1000); ota.checkUntil = 0; }
    return ota.checkAt ? { state: "ok", age_s: now() - ota.checkAt } : { state: "idle" };
}
// device.get's `ota`; with `session` also device.ota.get's answer
function otaObject(d, withSession) {
    const lamp = d.name === OTA_LAMP;
    otaSession();   // first: a finished update moves ota.cur
    const pol = ota.policy.get(d.ieee.toLowerCase());
    const queued = Date.now() < ota.startUntil;
    const o = {
        current: lamp ? { manuf: OTA_IKEA.manuf, image_type: OTA_IKEA.type, file_version: ota.cur, seen_s: now() - ota.seenAt } : null,
        available: lamp && ota.cur < OTA_IKEA.avail ? { file_version: OTA_IKEA.avail, size: OTA_IKEA.size, source: "IKEA" } : null,
        check: lamp ? otaCheck() : { state: "idle" },
        policy: pol?.auto ? "auto" : "manual",
        ...(pol?.auto ? { start: hhmm(pol.start), end: hhmm(pol.end) } : {}),
        update_start: { queued: lamp && queued, reason: lamp && !queued && ota.startReason ? ota.startReason : null },
    };
    if (withSession) o.session = otaSession();
    return o;
}
// device.ota.check / device.ota.start: the hub's refusals as codes
function otaJob(a, start) {
    const d = find(a.ieee);
    if (!d) throw new Error("no_source");
    if (d.local) throw new Error("a device on the hub itself: not a Zigbee device");
    if (d.name !== OTA_LAMP || !ota.extra) throw new Error("no_source");
    if (start) {
        if (!(ota.cur < OTA_IKEA.avail)) throw new Error("no_update");
        if (OTA_BUSY.includes(otaSession()?.state)) throw new Error("too_many");
        ota.startReason = "";
        if (process.env.DEMO_OTA_START_RACE) { ota.startUntil = Date.now() + 1500; ota.startReason = "no_update"; return {}; }
        ota.session = { ieee: d.ieee, t0: Date.now() };
    } else {
        if (otaCheck().state === "checking") throw new Error("busy");
        ota.checkUntil = Date.now() + 1500;
    }
    return {};
}

const COMMANDS = {
    "status.get": status,
    // Same rule as the firmware (zap_clock.h): fills an unset clock only.
    "time.set": (a) => {
        const ok = !demoClockSet && !process.env.DEMO_CLOCK_STUCK &&
                   Number(a.epoch) >= 1577836800 && Number(a.epoch) < 4102444800;
        if (ok) demoClockSet = true;
        return { set: ok };
    },
    "settings.set": (a) => {
        if (a.link_thresholds !== undefined) {   // checked before anything else changes
            const next = linkThresholds(a.link_thresholds);
            if (!next) throw new Error("bad settings");
            demoLink = next;
        }
        if (typeof a.http_allow === "string") {
            if (/[/\s]\S*$/.test(a.http_allow.replace(/,\s*/g, ","))) throw new Error("bad settings");   // the firmware's check, roughly
            demoHosts = a.http_allow;
        }
        if (a.ntp_server !== undefined) demoNtpServer = String(a.ntp_server) || "pool.ntp.org";
        if (typeof a.timezone === "string") demoTz = a.timezone;
        if (typeof a.location === "string") demoPlace = a.location.replace(" ", "");
        if (typeof a.metrics_enabled === "boolean") demoMetrics = a.metrics_enabled;
        if (typeof a.ota_extra_feeds === "boolean") ota.extra = a.ota_extra_feeds;
        if (typeof a.metrics_mqtt_enabled === "boolean") demoMetricsMqtt = a.metrics_mqtt_enabled;
        if (Number.isInteger(a.metrics_mqtt_interval_s)) demoMetricsSecs = Math.min(60, Math.max(1, a.metrics_mqtt_interval_s));
        return {};
    },
    // The map tab: the scan (not run yet until asked), and the passive map, answered at once with nothing sent (R8).
    "net.map.get": () => ({ scanning: false, progress: null, map: scanMap }),
    "net.map.scan": (a, push) => { setTimeout(() => { scanMap = mapOf(false); push("net.map.done", { ok: true }); }, 400); return {}; },
    "net.map.passive": () => mapOf(true),
    "device.list": () => DEVICES.map(row),
    "device.get": (a) => { const d = find(a.ieee); if (!d) throw new Error("device not found"); return detail(d); },
    "device.history": (a) => {   // a made-up day: a wave for every number the device reports
        const d = find(a.ieee), keys = Object.keys(d?.attrs || {}).filter((k) => typeof d.attrs[k] === "number" && (d.exposes || []).find((e) => e.name === k)?.type !== "binary");
        const out = { step: 600, phase: 240, keys };
        if (!keys.includes(a.key)) return out;
        const v = d.attrs[a.key], wave = (x) => Number((v * (1 + 0.12 * Math.sin(x / 23))).toFixed(2));
        const points = [];
        for (let ago = 120; ago >= 0; ago--) if (ago % 7 < 5) points.push([ago, wave(ago) * 0.99, wave(ago) * 1.01, wave(ago)].map((n) => Number(n.toFixed(2))));
        return { ...out, key: a.key, before: wave(121), points };
    },
    "device.reinterview": (a) => { if (!find(a.ieee)) throw new Error("unknown or sleepy"); return {}; },
    "device.rename": (a) => { const d = find(a.ieee); if (d) d.name = a.name; return {}; },
    // The hub's options door (device_options.cpp), `transition` only: seconds 0..6553.4 (kept to a tenth) or null = none; the rest is refused.
    "device.options.set": (a) => {
        const d = find(a.ieee); if (!d) throw new Error("device not found");
        if (!("transition" in a)) throw new Error("demo hub: only transition is simulated");
        const t = a.transition;
        if (t !== null && !(typeof t === "number" && t >= 0 && t < 6553.45)) throw new Error("transition: seconds 0 to 6553.4, or null");
        d.transition = t === null ? null : Math.round(t * 10) / 10;
        return {};
    },
    // R10: the update check and policy (LAN only on the hub; the cloud link relays none of them)
    "device.ota.get": (a) => {
        const d = find(a.ieee);
        if (d?.local) throw new Error("a device on the hub itself: not a Zigbee device");   // kZigbeeOnly in ws_bridge.cpp
        return otaObject(d ?? { name: "", ieee: String(a.ieee) }, true);
    },
    "device.ota.check": (a) => otaJob(a, false),
    "device.ota.start": (a) => otaJob(a, true),
    "device.ota.policy.set": (a) => {
        const d = find(a.ieee); if (!d) throw new Error("options apply failed");
        if (d.local) throw new Error("a device on the hub itself: not a Zigbee device");
        if (a.policy !== "manual" && a.policy !== "auto") throw new Error("bad_policy");
        if (a.policy === "manual") { ota.policy.delete(d.ieee.toLowerCase()); return {}; }
        const start = toMinutes(a.start), end = toMinutes(a.end);
        if (start === null || end === null || start >= 1440 || start === end) throw new Error("bad_window");
        ota.policy.set(d.ieee.toLowerCase(), { auto: true, start, end });
        return {};
    },
    "device.attr.set": (a, push) => {
        const d = find(a.ieee); if (!d) throw new Error("device not found");
        d.attrs[a.key] = a.value; push("attr.changed", { ieee: d.ieee, key: a.key, value: a.value });
        return {};
    },
    "device.groups.list": () => ({ groups: [] }),
    // As the hub prints them (dgm_store.cpp): lower case, unlike device.list.
    "groups.all": () => ({ groups: [{ gid: 1, members: [{ ieee: "0x000b57fffe8c4d21", ep: 1 }] },
                                    { gid: 2, members: [{ ieee: "0x000b57fffe8c4d21", ep: 2 }] }] }),
    ...(process.env.DEMO_NETMAP ? { "net.map.get": () => ({ scanning: false, map: null }) } : {}),
    "rule.list": () => RULES,
    "rule.create": (a, push) => {
        const r = { id: Math.max(0, ...RULES.map((x) => x.id)) + 1, enabled: true, trigger_type: 0,
                    rule_type: 0, name: a.name || "", dsl: a.dsl || "" };
        RULES.push(r); push("rule.added", r); return {};
    },
    "rule.update": (a, push) => {
        const r = RULES.find((x) => x.id === a.id); if (!r) throw new Error("no such rule");
        Object.assign(r, { name: a.name ?? r.name, dsl: a.dsl ?? r.dsl }); push("rule.updated", r); return {};
    },
    "rule.enable": (a, push) => {
        const r = RULES.find((x) => x.id === a.id); if (!r) throw new Error("no such rule");
        r.enabled = !!a.enabled; push("rule.updated", { id: r.id, enabled: r.enabled }); return {};
    },
    "alarm.get": () => {
        const { codes, ...config } = ALARM_CFG;
        return { ...alarmStatus(), config: { ...config, codes_count: codes.length } };
    },
    "alarm.arm": (a) => alarmArm(a.id || a.mode, !!a.force),   // stage 1's `mode` is read as the id
    // No id: every intrusion profile is disarmed and every other one that sounds is silenced.
    "alarm.disarm": (a) => {
        for (const p of a.id ? [profileOf(a.id)] : ALARM_CFG.profiles) {
            const s = pstate(p.id).state;
            if (a.id || p.class === "intrusion") { if (s !== "disarmed") go(p.id, "disarmed"); }
            else if (SOUNDING.includes(s)) go(p.id, "armed");
        }
        return {};
    },
    "alarm.silence": (a) => {   // pending or triggered ends now: back to armed
        profileOf(a.id);
        if (SOUNDING.includes(pstate(a.id).state)) go(a.id, "armed");
        return {};
    },
    // The whole config, kept as it comes; left-out codes keep the stored ones. Refused while an alarm runs, as the
    // hub refuses it (alarm.cpp alarm_config_set), which also arms a new profile that is not intrusion. Of the
    // hub's checks on the config only the id's are here: its form, a reserved one and a taken one, in the hub's
    // words (alarm_core.cpp alarm_cfg_from_json).
    "alarm.config.set": (a) => {
        const c = a.config;
        if (!c || typeof c !== "object") throw new Error("missing config");
        if (ALARM_CFG.profiles.some((p) => ["arming", ...SOUNDING].includes(pstate(p.id).state)))
            throw new Error("an alarm is running: disarm or wait, then save");
        (c.profiles || []).forEach((p, i, all) => {
            if (typeof p.id !== "string" || !/^[a-z][a-z0-9_]{0,12}$/.test(p.id)) throw new Error(`profiles[${i}]: id must be 1-13 of a-z, 0-9 and _, starting with a letter`);
            if (RESERVED.includes(p.id)) throw new Error(`profiles[${i}]: id ${p.id} is reserved`);
            if (all.findIndex((x) => x.id === p.id) < i) throw new Error(`profiles[${i}]: id ${p.id} is taken`);
        });
        const was = ALARM_CFG.profiles.map((p) => p.id);
        const { codes, codes_count: _n, ...rest } = c;
        Object.assign(ALARM_CFG, { profiles: [], keypads: [] }, rest, codes ? { codes } : {});
        for (const id of was) {
            if (!ALARM_CFG.profiles.some((p) => p.id === id)) { clearTimeout(pstate(id).timer); ALARM.delete(id); }
        }
        for (const p of ALARM_CFG.profiles) if (!was.includes(p.id) && p.class !== "intrusion") alarmArm(p.id, false);
        alarmChanged();
        return {};
    },
    "group.create": (a) => {
        const g = { id: Math.max(0, ...GROUPS.groups.map((x) => x.id)) + 1, name: a.name, members: [] };
        GROUPS.groups.push(g); return g;
    },
    "group.update": (a) => {
        const g = GROUPS.groups.find((x) => x.id === a.id); if (!g) throw new Error("no such group");
        if (a.name) g.name = a.name; if (a.members) g.members = a.members; return g;
    },
    "script.list": () => Object.entries(SCRIPTS).map(([name, src]) => ({ name, size: src.length })),
    "script.read": (a) => ({ name: a.name, src: SCRIPTS[a.name] ?? "" }),
    // Not a Lua parser: a block without its `end` is the one error the demo reports, on the last line.
    "script.check": (a) => {
        const src = String(a.src ?? "").replace(/--.*$/gm, "");
        const open = (src.match(/\b(function|if|do|repeat)\b/g) || []).length;
        const shut = (src.match(/\b(end|until)\b/g) || []).length;
        return open > shut ? { ok: false, line: src.split("\n").length, err: "'end' expected near <eof>" } : { ok: true };
    },
    "script.write": (a, push) => {
        const c = COMMANDS["script.check"](a);
        if (!c.ok) throw new Error(`check:${c.line}:${c.err}`);
        const event = a.name in SCRIPTS ? "script.updated" : "script.added";
        SCRIPTS[a.name] = String(a.src);
        push(event, { name: a.name, size: a.src.length });
        return {};
    },
    "group.list": () => GROUPS,
    "logs.get": logs,
    "diagnostics.unhandled.get": () => ({ entries: [] }),
    "system.storage_reset": () => ({}),
    "system.crash.get": () => crash ? { present: true, ...crash, size: CRASH_DUMP.length } : { present: false },
    "system.crash.clear": () => { crash = null; return {}; },   // like system.storage_reset: the hub sends no data
    // The hub's answer: the beeps (a muted speaker plays none) and the LED blink; the demo board has both.
    "hub.identify": () => ({ sound: !SOUND.muted, led: true }),
    // Judges nothing: the hub does that. An empty code gets its error text, any other the IEEE it was given (or one).
    "zigbee.settings.set": (a) => {   // the real hub takes 40 s for a key, 10 s for a channel; here 4 s
        const what = a.new_key === true ? "key" : "channel";
        zigbeeNet.zigbee_change = { what, state: "running" };
        setTimeout(() => {
            if (what === "key") zigbeeNet.zigbee_key_old = false;
            else zigbeeNet.zigbee_channel = a.channel;
            zigbeeNet.zigbee_change = { what, state: "done" };
        }, 4000);
        return {};
    },
    "zigbee.channel_scan": () => {   // the real hub takes 25 s
        zigbeeNet.zigbee_noise = { state: "running" };
        setTimeout(() => {
            zigbeeNet.zigbee_noise = { state: "done", best: 25, values:
                [-78, -58, -49, -52, -71, -64, -55, -50, -54, -76, -88, -90, -87, -91, -93, null] };
        }, 4000);
        return {};
    },
    "zigbee.install_code.add": (a) => {
        if (!String(a.code ?? "").trim()) throw new Error("install code: code required");
        return { ieee: a.ieee || "0x00124B0001020304", bytes: 18, crc_fixed: !!a.fix_crc };
    },
    "zigbee.permit_join": (a, push) => {
        permitUntil = Date.now() + (a.duration | 0) * 1000;
        // A device joins 6 s after pairing opens and finishes its interview 5 s
        // later, the way a real join fills the row in stages (DEMO_JOIN=none
        // keeps the demo silent, DEMO_JOIN=unsupported reports a model the hub
        // has no definition for).
        if ((a.duration | 0) > 0 && process.env.DEMO_JOIN !== "none" && !DEVICES.some(d => d.name === "new_device")) {
            const d = { ieee: "0x00158D00099DEMO1", nwk: 0x7A21, name: "", vendor: "", model: "", manufacturer: "",
                        model_id: "", power_source: "Battery", lqi: 88, battery: 100, seen: 0, exposes: [], attrs: {} };
            setTimeout(() => { if (Date.now() > permitUntil) return; DEVICES.push(d); push("device.added", row(d)); }, 6000);
            setTimeout(() => {
                if (!DEVICES.includes(d)) return;
                d.manufacturer = "_TZ3000_demo0001"; d.model_id = "TS0201";
                if (process.env.DEMO_JOIN !== "unsupported") {
                    d.name = "new_device"; d.vendor = "Tuya"; d.model = "TS0201";
                    d.exposes = [num("temperature", "°C"), num("humidity", "%"), diag("battery", "%")];
                    d.attrs = { temperature: 2210, humidity: 4800, battery: 100 };
                }
                push("device.updated", row(d));
            }, 11000);
        }
        return {};
    },
    "zigbee.permit_join.status": () => {
        const left = Math.max(0, Math.ceil((permitUntil - Date.now()) / 1000));
        return { open: left > 0, remaining_sec: left };
    },
    "net.status": () => ({ transport: "ethernet", link_up: true, has_ip: true, ip: "192.168.1.47",
        netmask: "255.255.255.0", gateway: "192.168.1.1", mac: "30:ED:A0:F4:3D:D9",
        speed_mbps: 100, duplex: "full", hostname: "zhac" }),
    "wifi.status": () => ({ mode: "eth", ssid: "", ip: "192.168.1.47", rssi: 0,
        sta_configured: true, sta_connected: true, sta_ssid: "", ap_ssid: "" }),
};

// ── minimal WebSocket (RFC 6455): text frames, ping, close ─────────────────
function wsSend(sock, obj) {
    const body = Buffer.from(JSON.stringify(obj));
    const n = body.length;
    const head = n < 126 ? Buffer.from([0x81, n])
        : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255])
        : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
    sock.write(Buffer.concat([head, body]));
}
function wsFrames(buf) {           // -> { frames: [{op, data}], rest }
    const frames = [];
    while (buf.length >= 2) {
        const op = buf[0] & 0x0f, masked = buf[1] & 0x80;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        const need = off + (masked ? 4 : 0) + len;
        if (buf.length < need) break;
        let data = buf.subarray(off + (masked ? 4 : 0), need);
        if (masked) { const m = buf.subarray(off, off + 4); data = Buffer.from(data.map((b, i) => b ^ m[i & 3])); }
        frames.push({ op, data });
        buf = buf.subarray(need);
    }
    return { frames, rest: buf };
}
// DEMO_AUTH=token: the hub's token and what the test sets (token, locked = this IP is locked out, refuse = refuse the next n auths).
const DEMO_TOKEN = "0123456789abcdef0123456789abcdef";
const AUTH = { token: DEMO_TOKEN, locked: false, refuse: 0, attempts: 0 };
const SOCKETS = new Set();
function onUpgrade(req, sock) {
    if (req.url !== "/ws") return sock.destroy();
    const tokenMode = process.env.DEMO_AUTH === "token";
    let authed = !tokenMode;
    if (tokenMode) {   // the hub closes a socket that has not authenticated within a few seconds
        SOCKETS.add(sock);
        setTimeout(() => { if (!authed) sock.end(Buffer.from([0x88, 0])); }, 2000).unref();
    }
    const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const push = (event, data) => wsSend(sock, { event, data });
    let pending = Buffer.alloc(0);
    sock.on("data", (chunk) => {
        const { frames, rest } = wsFrames(Buffer.concat([pending, chunk]));
        pending = rest;
        for (const { op, data } of frames) {
            if (op === 0x8) return sock.end(Buffer.from([0x88, 0]));
            if (op === 0x9) { sock.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
            if (op !== 0x1) continue;
            let msg; try { msg = JSON.parse(data.toString()); } catch { continue; }
            if (msg.id == null) continue;
            const fn = COMMANDS[msg.cmd];
            if (msg.cmd === "auth") {
                if (!tokenMode) { wsSend(sock, { id: msg.id, ok: true }); continue; }
                AUTH.attempts++;
                const refuse = AUTH.refuse > 0 && AUTH.refuse--;
                authed = !refuse && !AUTH.locked && msg.args?.token === AUTH.token;   // a locked IP is refused even with the right token
                wsSend(sock, authed ? { id: msg.id, ok: true } : { id: msg.id, ok: false, err: "auth failed" });
                continue;
            }
            if (!authed) { wsSend(sock, { id: msg.id, ok: false, err: "unauthorized" }); continue; }
            if (!fn) { wsSend(sock, { id: msg.id, ok: false, err: `demo hub: ${msg.cmd} not simulated` }); continue; }
            try { wsSend(sock, { id: msg.id, ok: true, data: fn(msg.args || {}, push) }); }
            catch (e) { wsSend(sock, { id: msg.id, ok: false, err: e.message }); }
        }
    });
    sock.on("error", () => {});
    const tick = setInterval(() => push("status.tick", { uptime: now() - BOOT, cpu_c0: 2 + (now() % 4) }), 5000);
    CLIENTS.add(push);
    sock.on("close", () => { clearInterval(tick); CLIENTS.delete(push); SOCKETS.delete(sock); });
}

// ── Hub sounds: the 16 built-ins of the firmware's sound_synth.cpp (name, one pass in ms, can loop, urgent) ──
const SOUND_TABLE = [["beep", 120, 1, 0], ["double_beep", 300, 1, 0], ["triple_beep", 400, 1, 0], ["chime", 1000, 0, 0],
    ["doorbell", 1500, 0, 0], ["westminster", 4250, 0, 0], ["notify", 280, 0, 0], ["success", 400, 0, 0], ["error", 500, 0, 0],
    ["warning", 1050, 1, 0], ["armed", 280, 0, 0], ["disarmed", 200, 0, 0], ["alarm", 500, 1, 1], ["siren", 3000, 1, 1],
    ["fire", 2500, 1, 1], ["co", 700, 1, 1]];
const SOUND = { volume: 40, max_volume: 70, muted: false };
const soundState = () => ({ present: true, ...SOUND, playing: null,
    sounds: SOUND_TABLE.map(([name, ms, loop, urgent]) => ({ name, ms, loop: !!loop, urgent: !!urgent })) });

// ── Neighbour hubs: whoever joins with a code finds two neighbours, one of them silent; a new group is empty ──
const NO_GROUP = { group: false };
let MODES = [];
const NET_NOW = { ip: "192.168.1.47", netmask: "255.255.255.0", gateway: "192.168.1.1", dns: "192.168.1.1" };
const NET = { saved: { mode: "dhcp" }, trial: null, until: 0, note: "" };
// Settings › Wall panels: every token is the same one; a panel is never connected.
const PANELS = { enabled: false, running: false, ip: "192.0.2.10", port: 8090, max: 4, max_devices: 64, panels: [] };
function panelsOp(b) {   // the answer, or an error word
    const at = PANELS.panels.findIndex((p) => p.id === b.id), named = /^.{1,32}$/.test(b.name ?? "");
    const token = (id) => ({ id, token: "000102030405060708090a0b0c0d0e0f" });
    switch (b.op) {
    case "enable": PANELS.enabled = PANELS.running = b.on; return PANELS;
    case "add": {
        if (!named) return "bad_name";
        const id = [1, 2, 3, 4].find((i) => !PANELS.panels.some((p) => p.id === i));
        if (!id) return "full";
        PANELS.panels.push({ id, name: b.name, connected: false, firmware: "", model: "", entities: 0, left_out: 0, devices: b.devices });
        return token(id);
    }
    }
    if (at < 0) return "not_found";
    if (b.op === "token") return token(b.id);
    if (b.op === "remove") PANELS.panels.splice(at, 1);
    if (b.op === "update") { if (!named) return "bad_name"; Object.assign(PANELS.panels[at], { name: b.name, devices: b.devices }); }
    return PANELS;
}
const HUBS_CODE = "zhac-group-000102030405060708090a0b0c0d0e0f";
let HUBS = NO_GROUP;
const hubGroup = (name, hubs) => ({ group: true, name, searching: false, hubs });
function hubsOp(b) {   // the new state, or an error word
    const named = /^[a-z][a-z0-9_-]{0,14}$/.test(b.name ?? "");
    switch (b.op) {
    case "create": case "join":
        if (HUBS.group) return "in_group";
        if (!named) return "bad_name";
        if (b.op === "create") return hubGroup(b.name, []);
        if (!/^zhac-group-[0-9a-f]{32}$/i.test((b.code ?? "").trim())) return "bad_code";
        return hubGroup(b.name, [{ name: "house_b", ip: "192.0.2.11", up: true, error: "", lost: 0, ago_s: 2 },
                                 { name: "house_c", ip: "192.0.2.12", up: false, error: "no_answer", lost: 3, ago_s: 7300 }]);
    }
    if (b.op === "leave") return NO_GROUP;
    if (!HUBS.group) return "no_group";
    switch (b.op) {
    case "rename": return !named ? "bad_name" : HUBS.hubs.some((h) => h.name === b.name) ? "name_taken" : { ...HUBS, name: b.name };
    case "remove": return HUBS.hubs.some((h) => h.name === b.name) ? { ...HUBS, hubs: HUBS.hubs.filter((h) => h.name !== b.name) } : "unknown_hub";
    case "add": return /^\d+(\.\d+){3}$/.test(b.ip ?? "") ? { ...HUBS, note: { ip: b.ip, error: "other_group" } } : "bad_ip";
    case "search": return { ...HUBS, note: undefined };
    default: return "bad_request";
    }
}
// ── VPN: any file with an [Interface] is taken, and the tunnel is up at the second look ──
let VPN = null;
const vpnState = () => VPN ? { state: VPN.looks++ ? "up" : "connecting", address: "10.8.0.5", server: "vpn.example.org", port: 51820 } : { state: "none" };

// ── HTTP: the REST calls the UI makes, then static dist/ ───────────────────
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };
const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const json = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
    const authMode = process.env.DEMO_AUTH;   // undefined | "setup" | "closed"
    const setupLeft = authMode === "setup" ? Math.max(0, 600 - (now() - STARTED)) : 0;
    if (url.pathname === "/api/status") return json(200, { ...status(), wifi_mode: "eth",
        auth_enabled: !!authMode, auth_setup_required: authMode === "setup" || authMode === "closed", auth_setup_secs_left: setupLeft,
        ...(authMode === "storage" ? { auth_storage_error: true } : {}) });
    if (url.pathname === "/api/auth/setup" && req.method === "POST") {
        if (!authMode) return json(403, { error: "already_set" });
        if (setupLeft === 0) return json(403, { error: "setup_closed" });
        return json(200, { ok: true, token: DEMO_TOKEN });
    }
    if (authMode === "token" && url.pathname === "/api/__test/auth") {   // test only: set the hub's auth state (it drops every socket) / read the count
        if (req.method === "POST") {
            let body = ""; for await (const c of req) body += c;
            Object.assign(AUTH, { token: DEMO_TOKEN, locked: false, refuse: 0, attempts: 0 }, JSON.parse(body || "{}"));
            for (const s of SOCKETS) s.destroy();
        }
        return json(200, { attempts: AUTH.attempts });
    }
    if (url.pathname === "/api/devices") {
        if (authMode === "token" && AUTH.locked) return json(429, { error: "too_many_attempts" });   // checked first, as the hub does
        if (authMode === "token" && req.headers["x-api-key"] !== AUTH.token) return json(401, { error: "unauthorized" });
        return json(200, DEVICES.map(row));
    }
    if (url.pathname === "/api/system/coredump") {
        if (!crash) return json(404, { error: "no_dump" });
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store",
                             "Content-Disposition": `attachment; filename="zhac-coredump-${crash.id}.bin"` });
        return res.end(CRASH_DUMP);
    }
    if (url.pathname === "/api/device/ota" && req.method === "GET") return json(200, otaSession() ?? { state: "idle" });
    if (url.pathname === "/api/device/ota/cancel" && req.method === "POST") { otaCancel(); return json(200, otaSession() ?? { state: "idle" }); }
    if (url.pathname.startsWith("/api/scripts/") && req.method === "POST") {
        let body = ""; for await (const c of req) body += c;
        SCRIPTS[decodeURIComponent(url.pathname.slice(13))] = body;
        return json(200, { ok: true });
    }
    if (url.pathname === "/api/sound" || url.pathname.startsWith("/api/sound/")) {   // Settings › Sound, as the hub's api_sound.cpp answers
        const sub = url.pathname.slice(10);
        let body = ""; for await (const c of req) body += c;
        if (sub === "" && req.method === "GET") return json(200, soundState());
        if (sub === "" && req.method === "PUT") {
            let b; try { b = JSON.parse(body); } catch { b = null; }
            if (!b || typeof b !== "object" || Array.isArray(b)) return json(400, { error: "body must be a JSON object under 256 bytes" });
            if ("volume" in b && !(Number.isInteger(b.volume) && b.volume >= 0 && b.volume <= 100)) return json(400, { error: "volume must be 0-100" });
            if ("muted" in b && typeof b.muted !== "boolean") return json(400, { error: "muted must be true or false" });
            if ("volume" in b) SOUND.volume = Math.min(b.volume, SOUND.max_volume);
            if ("muted" in b) SOUND.muted = b.muted;
            return json(200, soundState());
        }
        if (sub === "/play" && req.method === "POST") return json(200, { ok: true });
        if (sub === "/stop" && req.method === "POST") return json(200, { ok: true });
    }
    if (url.pathname === "/api/hubs") {
        if (req.method === "GET") return json(200, HUBS);
        let body = ""; for await (const c of req) body += c;
        const b = JSON.parse(body);
        if (b.op === "code" && HUBS.group) return json(200, { code: HUBS_CODE });
        const next = hubsOp(b);
        if (typeof next === "string") return json(400, { error: next });
        return json(200, HUBS = next);
    }
    if (url.pathname === "/api/panels") {
        if (req.method === "GET") return json(200, PANELS);
        let body = ""; for await (const c of req) body += c;
        const out = panelsOp(JSON.parse(body));
        return typeof out === "string" ? json(400, { error: out }) : json(200, out);
    }
    if (url.pathname === "/api/net/address") {   // Settings › Ethernet; the demo cannot move, so only its own address passes a trial
        if (req.method === "PUT") {
            let body = ""; for await (const c of req) body += c;
            const a = JSON.parse(body);
            if (a.mode === "fixed" && !/^(\d{1,3}\.){3}\d{1,3}$/.test(a.ip)) return json(400, { error: "ip must be an address such as 192.168.0.20" });
            NET.until = Date.now() + 300e3; NET.trial = a; NET.note = "";
            return json(200, { trial_s: 300 });
        }
        if (NET.trial && (NET.trial.mode === "dhcp" || NET.trial.ip === NET_NOW.ip)) { NET.saved = NET.trial; NET.trial = null; }
        if (NET.trial && Date.now() > NET.until) { NET.trial = null; NET.note = "not_opened"; }
        return json(200, { ...NET.saved, now: { mode: NET.saved.mode, ...NET_NOW }, note: NET.note,
            ...(NET.trial && { trial: { ...NET.trial, left: Math.ceil((NET.until - Date.now()) / 1000) } }) });
    }
    if (url.pathname === "/api/modes") {   // Settings › Home modes; the hub's own check of a name, and of nothing else
        if (req.method === "PUT") {
            let body = ""; for await (const c of req) body += c;
            const next = JSON.parse(body).modes;
            const bad = next.findIndex((m) => !/^[a-z][a-z0-9_]{0,22}$/.test(m.name));
            if (bad >= 0) return json(400, { error: `row ${bad + 1}: the name must be a letter, then up to 22 of a-z 0-9 _` });
            MODES = next.map((m) => ({ ...m, value: MODES.find((o) => o.name === m.name && o.type === m.type)?.value ??
                (m.type === "list" ? m.options[0] : m.type === "number" ? m.min : false) }));
        }
        return json(200, { max: 16, modes: MODES });
    }
    if (url.pathname === "/api/vpn") {
        let body = ""; for await (const c of req) body += c;
        if (req.method === "PUT" && !body.includes("[Interface]")) return json(400, { error: "private_key" });
        if (req.method === "PUT") VPN = { looks: 0 };
        if (req.method === "DELETE") VPN = null;
        return json(200, vpnState());
    }
    if (url.pathname.startsWith("/api/")) return json(501, { error: "not simulated by the demo hub" });
    const rel = normalize(url.pathname === "/" ? "index.html" : url.pathname.slice(1));
    if (rel.startsWith("..")) { res.writeHead(400); return res.end(); }
    for (const file of [join(DIST, rel), join(DIST, "index.html")]) {
        try {
            const data = await readFile(file);
            res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
            return res.end(data);
        } catch { /* try the SPA fallback */ }
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("dist/ not found - run `npm run build` first, or use `npm run dev` for the UI\n");
});
server.on("upgrade", onUpgrade);
server.listen(PORT, () => console.log(`demo hub on http://localhost:${PORT}  (${DEVICES.length} devices, auth off)`));
