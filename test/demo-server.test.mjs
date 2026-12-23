// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the demo hub (tools/demo-server.mjs) answers a profile config as the firmware does.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
let demo, ws, seq = 0, base;
const waits = new Map();
const call = (cmd, args = {}) => new Promise((resolve) => {
    const id = ++seq;
    waits.set(id, resolve);
    ws.send(JSON.stringify({ id, cmd, args }));
});

before(async () => {
    const port = await new Promise((res) => {
        const s = net.createServer();
        s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
    });
    base = `http://127.0.0.1:${port}`;
    demo = spawn(process.execPath, ["tools/demo-server.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(port) } });
    await new Promise((resolve, reject) => {
        demo.stdout.on("data", (d) => { if (/demo hub/.test(d)) resolve(); });
        demo.on("exit", (code) => reject(new Error(`demo server exited with ${code}`)));
    });
    ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    ws.addEventListener("message", (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id != null && waits.has(m.id)) { waits.get(m.id)(m); waits.delete(m.id); }
    });
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
});

after(() => { ws?.close(); demo?.kill(); });

test("alarm.config.set refuses a profile id the firmware would refuse, in its words", async () => {
    const { data } = await call("alarm.get");
    const { codes_count: _n, ...config } = data.config;
    const withId = (id) => ({ config: { ...config, profiles: config.profiles.map((p, i) => (i === 1 ? { ...p, id } : p)) } });
    for (const id of ["", "Away2", "1abc", "a-b", "abcdefghijklmn", undefined]) {   // undefined: no id at all
        const r = await call("alarm.config.set", withId(id));
        assert.equal(r.ok, false, `id ${JSON.stringify(id)}`);
        assert.equal(r.err, "profiles[1]: id must be 1-13 of a-z, 0-9 and _, starting with a letter");
    }
    // alarm_core.cpp kReserved: the stage 1 attributes and states, and attribute names the device layer treats as its own
    for (const id of ["alarm_state", "alarm_sensor", "armed", "disarmed", "arming", "pending", "triggered", "pin_code", "action_code", "color_hex"]) {
        const r = await call("alarm.config.set", withId(id));
        assert.equal(r.ok, false, `id ${id}`);
        assert.equal(r.err, `profiles[1]: id ${id} is reserved`);
    }
    assert.equal((await call("alarm.get")).data.config.profiles[1].id, "home", "a refused config changes nothing");
    assert.equal((await call("alarm.config.set", withId("a_1"))).ok, true, "a good id is taken");
    assert.equal((await call("alarm.get")).data.config.profiles[1].id, "a_1");
});

test("/api/sound lists the 16 built-ins and takes a volume and mute as the hub does", async () => {
    const rest = async (method, path, body) => {
        const r = await fetch(base + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: r.status, body: await r.json() };
    };
    const g = (await rest("GET", "/api/sound")).body;
    assert.deepEqual([g.present, g.volume, g.max_volume, g.muted, g.playing], [true, 40, 70, false, null]);
    assert.equal(g.sounds.length, 16);
    assert.deepEqual(g.sounds.find((x) => x.name === "siren"), { name: "siren", ms: 3000, loop: true, urgent: true });
    assert.deepEqual(g.sounds.filter((x) => x.urgent).map((x) => x.name), ["alarm", "siren", "fire", "co"]);
    assert.deepEqual((await rest("PUT", "/api/sound", { volume: 100, muted: true })).body.volume, 70, "held to the cap");
    assert.equal((await rest("GET", "/api/sound")).body.muted, true);
    const bad = await rest("PUT", "/api/sound", { volume: 101 });
    assert.deepEqual([bad.status, bad.body.error], [400, "volume must be 0-100"]);
    assert.equal((await rest("POST", "/api/sound/play", { name: "beep" })).body.ok, true);
    assert.equal((await rest("POST", "/api/sound/stop")).body.ok, true);
});

test("the demo hub answers hub.identify and zigbee.install_code.add, and its status offers Identify", async () => {
    assert.equal((await call("status.get")).data.identify, true);
    const id = await call("hub.identify");
    assert.deepEqual([id.ok, typeof id.data.sound, typeof id.data.led], [true, "boolean", "boolean"]);
    const ic = await call("zigbee.install_code.add", { code: "83FED3407A939723A5C639B26916D505C3B5", ieee: "0x00124B0001020304" });
    assert.deepEqual([ic.ok, ic.data.ieee, ic.data.bytes, ic.data.crc_fixed], [true, "0x00124B0001020304", 18, false]);
    const none = await call("zigbee.install_code.add", { code: "  " });
    assert.deepEqual([none.ok, none.err], [false, "install code: code required"]);
});

// R8: the shapes of zhac-wired-core's net.map.passive, device.get `link`, the list's `weak` and status.link_thresholds
test("the demo hub's passive map: nothing sent, a routed device carries via and is no edge", async () => {
    const { ok, data: m } = await call("net.map.passive");
    assert.equal(ok, true);
    assert.deepEqual([m.duration_ms, m.truncated, m.nodes[0].type], [0, false, "coordinator"]);
    const ids = new Set(m.nodes.map((n) => n.ieee));
    const routed = m.nodes.filter((n) => n.via);
    assert.ok(routed.length >= 2 && routed.every((n) => ids.has(n.via) && m.nodes.find((r) => r.ieee === n.via).type === "router"));
    assert.ok(m.links.every((l) => l.src === m.nodes[0].ieee && !routed.some((n) => n.ieee === l.dst)), "no link for a routed device");
    assert.ok(m.links.length > 0 && m.links.every((l) => Number.isInteger(l.rssi) && Number.isInteger(l.age_s) && Number.isInteger(l.lqi)));
    assert.ok(m.not_seen.length >= 1 && m.not_seen.every((n) => !ids.has(n.ieee)));
    const scan = (await call("net.map.get")).data;
    assert.deepEqual([scan.scanning, scan.map], [false, null], "no scan yet: the active map stays separate");
});

test("the demo hub's device.get has link, the list has weak only on a weak row, status has link_thresholds", async () => {
    const list = (await call("device.list")).data;
    const weak = list.filter((r) => r.weak);
    assert.deepEqual(weak.map((r) => r.name).sort(), ["bath_floor", "garage_sensor", "study_radiator"]);
    assert.ok(weak.every((r) => r.weak.length > 0), "a row with nothing weak has no `weak` key at all");
    const g = (await call("device.get", { ieee: "0xA4C138C7E1A25B3D" })).data.link;   // garage_sensor: routed, no route record
    assert.deepEqual(g.weak, ["routes", "rejoins"]);
    assert.deepEqual([g.direct, g.failed, g.deliveries, g.last_hop], [false, 0, 12, undefined], "no record: no last_hop");
    assert.ok(Number.isInteger(g.rssi) && Number.isInteger(g.heard_s));
    const rad = (await call("device.get", { ieee: "0xEC1BBDFFFE2DAD79" })).data.link;   // study_radiator: routed, a route record
    assert.deepEqual([rad.direct, rad.last_hop, rad.weak], [false, 0x1C07, ["routes"]], "a record names living_room_lamp");
    const bath = (await call("device.get", { ieee: "0xA4C138D2B7C61F06" })).data.link;   // bath_floor: mains, heard directly
    assert.deepEqual([bath.direct, bath.last_hop, bath.weak], [true, 0, ["lqi", "failures"]]);
    const lamp = (await call("device.get", { ieee: "0x000B57FFFE8C4D21" })).data.link;
    assert.deepEqual([lamp.direct, lamp.last_hop, lamp.weak], [true, 0, []]);
    const hall = (await call("device.get", { ieee: "0x00158D00083F2A61" })).data.link;   // hall_button: no table places it
    assert.deepEqual([hall.direct, hall.last_hop], [false, undefined], "no table names it: not direct, no relay claimed");
    assert.equal((await call("device.get", { ieee: "0x025A484143414C00" })).data.link, undefined, "the hub's own device has none");
    assert.deepEqual((await call("status.get")).data.link_thresholds, { lqi: 80, rssi: -85, route_changes: 12, fail_pct: 20, rejoins: 3 });
});

// What the hub can say about a device it reaches through a relay: the signal flags (lqi, rssi) are for devices it hears
// directly (a frame's RSSI is the relay's link), a sleepy battery device's failed sends are not counted, and last_hop is there
// only when a table named it.
test("the demo hub only shows link combinations the hub can produce", async () => {
    const list = (await call("device.list")).data.filter((r) => !r.local);
    assert.ok(list.length >= 10);
    for (const r of list) {
        const d = (await call("device.get", { ieee: r.ieee })).data;
        const l = d.link;
        assert.equal(typeof l.direct, "boolean", `${r.name}: direct is always there once the hub has polled`);
        if (!l.direct) assert.ok(!l.weak.includes("lqi") && !l.weak.includes("rssi"), `${r.name}: a routed device has no signal flag`);
        if (d.power_source === 3) assert.ok(!l.weak.includes("failures"), `${r.name}: a battery device is never flagged for failures`);
        if (l.direct) assert.equal(l.last_hop, 0, `${r.name}: a neighbour of the hub`);
    }
});

test("settings.set takes link_thresholds as the hub does: all or nothing, ranges, no unknown key", async () => {
    const lt = async () => (await call("status.get")).data.link_thresholds;
    assert.equal((await call("settings.set", { link_thresholds: { lqi: 70 } })).ok, true);
    assert.equal((await lt()).lqi, 70);
    for (const bad of [{ lqi: 256 }, { lqi: 80.5 }, { lqi: "80" }, { rssi: -20 }, { rssi: -120 }, { fail_pct: 101 }, { nope: 1 }, { rejoins: 3, lqi: -1 }]) {
        const r = await call("settings.set", { link_thresholds: bad });
        assert.deepEqual([r.ok, r.err], [false, "bad settings"], JSON.stringify(bad));
    }
    assert.deepEqual(await lt(), { lqi: 70, rssi: -85, route_changes: 12, fail_pct: 20, rejoins: 3 }, "a refusal changes nothing");
    assert.equal((await call("settings.set", { link_thresholds: { rssi: 0, rejoins: 0 } })).ok, true, "0 turns a flag off");
    assert.deepEqual(await lt(), { lqi: 70, rssi: 0, route_changes: 12, fail_pct: 20, rejoins: 0 });
    await call("settings.set", { link_thresholds: { lqi: 80, rssi: -85, rejoins: 3 } });
});

// R10: the update check and policy (device.get `ota`, device.ota.*): the demo answers as the hub does, codes included.
test("the demo hub answers the update check and policy commands as the hub does", async () => {
    const LAMP = "0x000B57FFFE8C4D21", PLUG = "0xA4C138F3E2D10B77";
    const fail = async (cmd, args) => { const r = await call(cmd, args); assert.equal(r.ok, false, `${cmd} ${JSON.stringify(args)}`); return r.err; };
    const st = (await call("status.get")).data;
    assert.deepEqual([st.device_ota, st.ota_extra_feeds], [true, false], "the card is offered; the lists not confirmed yet start off");

    const o = (await call("device.get", { ieee: LAMP })).data.ota;
    assert.equal(o.current.file_version, 0x24040011);
    assert.deepEqual(o.available, { file_version: 0x24070011, size: 297322, source: "IKEA" });
    assert.deepEqual([o.policy, o.check.state, o.start], ["manual", "idle", undefined]);
    assert.equal((await call("device.get", { ieee: "0x025A484143414C00" })).data.ota, undefined, "the hub's own device has none");
    assert.equal(await fail("device.ota.get", { ieee: "0x025A484143414C00" }), "a device on the hub itself: not a Zigbee device", "and device.ota.get refuses it, as the hub does");
    assert.deepEqual(o.update_start, { queued: false, reason: null }, "nothing was started");
    const plug = (await call("device.get", { ieee: PLUG })).data.ota;
    assert.deepEqual([plug.current, plug.available], [null, null], "no list for a Tuya plug: nothing known");

    assert.equal(await fail("device.ota.check", { ieee: LAMP }), "no_source", "IKEA's list is off");
    assert.equal(await fail("device.ota.start", { ieee: LAMP }), "no_source");
    await call("settings.set", { ota_extra_feeds: true });
    assert.equal((await call("status.get")).data.ota_extra_feeds, true);
    assert.equal(await fail("device.ota.check", { ieee: PLUG }), "no_source", "no list covers the plug");

    assert.equal((await call("device.ota.check", { ieee: LAMP })).ok, true);
    assert.equal((await call("device.ota.get", { ieee: LAMP })).data.check.state, "checking");
    assert.equal(await fail("device.ota.check", { ieee: LAMP }), "busy", "one check at a time");
    assert.equal((await call("device.ota.start", { ieee: LAMP })).ok, true);
    const g = (await call("device.ota.get", { ieee: PLUG })).data;
    assert.deepEqual([g.session.state, g.session.ieee, g.session.pct], ["fetching", LAMP, 0], "the engine's update, whichever device asks");
    assert.equal(await fail("device.ota.start", { ieee: LAMP }), "too_many", "one update at a time");
    assert.equal((await fetch(`${base}/api/device/ota`).then((r) => r.json())).state, "fetching", "and as the REST GET says it");
    assert.equal((await fetch(`${base}/api/device/ota/cancel`, { method: "POST" }).then((r) => r.json())).state, "cancelled");

    for (const bad of [{ policy: "sometimes" }, {}, { policy: null }]) assert.equal(await fail("device.ota.policy.set", { ieee: LAMP, ...bad }), "bad_policy");
    for (const bad of [{}, { start: "02:00" }, { start: "02:00", end: "02:00" }, { start: "24:00", end: "05:00" }, { start: "2:00", end: "05:00" }, { start: 120, end: 300 }]) {
        assert.equal(await fail("device.ota.policy.set", { ieee: LAMP, policy: "auto", ...bad }), "bad_window", JSON.stringify(bad));
    }
    assert.equal((await call("device.ota.policy.set", { ieee: LAMP, policy: "auto", start: "22:30", end: "24:00" })).ok, true);
    const p = (await call("device.get", { ieee: LAMP })).data.ota;
    assert.deepEqual([p.policy, p.start, p.end], ["auto", "22:30", "24:00"]);
    assert.equal((await call("device.ota.policy.set", { ieee: LAMP, policy: "manual", start: "zz" })).ok, true);
    assert.deepEqual((await call("device.get", { ieee: LAMP })).data.ota.start, undefined, "manual has no window");
    await call("settings.set", { ota_extra_feeds: false });
});

test("device.get lists the timer gangs of mains on/off devices", async () => {
    const timers = async (ieee) => (await call("device.get", { ieee })).data.timers;
    assert.deepEqual(await timers("0xA4C138F3E2D10B77"), ["state"]);
    assert.deepEqual(await timers("0x000B57FFFE8C4D21"), ["state"], "a mains lamp has them too");
    assert.deepEqual(await timers("0x00158D0007A1B2C3") ?? [], [], "a battery sensor has none");
});
