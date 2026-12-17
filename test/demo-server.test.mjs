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
    const g = (await call("device.get", { ieee: "0xA4C138C7E1A25B3D" })).data.link;   // garage_sensor
    assert.deepEqual(g.weak, ["lqi", "failures"]);
    assert.deepEqual([g.direct, g.failed, g.deliveries], [false, 9, 38]);
    assert.ok(g.last_hop > 0 && Number.isInteger(g.rssi) && Number.isInteger(g.heard_s));
    const lamp = (await call("device.get", { ieee: "0x000B57FFFE8C4D21" })).data.link;
    assert.deepEqual([lamp.direct, lamp.last_hop, lamp.weak], [true, 0, []]);
    assert.equal((await call("device.get", { ieee: "0x025A484143414C00" })).data.link, undefined, "the hub's own device has none");
    assert.deepEqual((await call("status.get")).data.link_thresholds, { lqi: 80, rssi: -85, route_changes: 12, fail_pct: 20, rejoins: 3 });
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
