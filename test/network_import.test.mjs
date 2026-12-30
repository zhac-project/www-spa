// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// R2: z2m / ZHA files -> the hub's "zhac-network-import" v1 JSON. Every key here is the fake one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOpenBackup, parseZ2mDatabase, parseZ2mNames, buildImport, warningText, leftOutHints, importJson } from "../src/network_import.js";

const KEY = "000102030405060708090a0b0c0d0e0f";

const backupFile = (over = {}) => JSON.stringify({
    metadata: { version: 1, format: "zigpy/open-coordinator-backup", source: "zigbee-herdsman@test",
                internal: { date: "2026-12-01T10:00:00.000Z" } },
    coordinator_ieee: "00124b0012345678", pan_id: "1a62", extended_pan_id: "dddddddddddddddd",
    nwk_update_id: 4, security_level: 5, channel: 11, channel_mask: [11],
    network_key: { key: KEY, sequence_number: 0, frame_counter: 123456 },
    devices: [
        { nwk_address: "c9e8", ieee_address: "00158d0001234567", is_child: true },
        { nwk_address: "0b01", ieee_address: "00158D0000AAAA01", is_child: false, link_key: { key: KEY, rx_counter: 0, tx_counter: 0 } },
    ],
    ...over,
});

const db = [
    '{"id":1,"type":"Coordinator","ieeeAddr":"0x00124b0012345678","nwkAddr":0,"manufId":0,"epList":[1],"endpoints":{"1":{"epId":1,"profId":260,"devId":5,"inClusterList":[],"outClusterList":[]}},"interviewCompleted":true,"meta":{}}',
    '{"id":2,"type":"EndDevice","ieeeAddr":"0x00158d0001234567","nwkAddr":51688,"manufId":4447,"manufName":"LUMI","powerSource":"Battery","modelId":"lumi.sensor_magnet.aq2","epList":[1],"endpoints":{"1":{"epId":1,"profId":260,"devId":24321,"inClusterList":[0,3,6],"outClusterList":[0,4],"clusters":{},"binds":[]}},"interviewCompleted":true,"meta":{}}',
    "",
    '{"id":3,"type":"Router","ieeeAddr":"0x00158d0000aaaa01","nwkAddr":2817,"powerSource":"Mains (single phase)"}',
    '{"id":4,"type":"Group","groupID":1,"members":[],"meta":{}}',
    '{"id":5,"type":"Router","ieeeAddr":"0x00158d0000bbbb02","nwkAddr":1,"endpoints":{"11":{"epId":11,"profId":49246,"devId":528,"inClusterList":[0,3,4,5,6,8,768],"outClusterList":[25]},"242":{"epId":242,"profId":41440,"devId":97,"inClusterList":[],"outClusterList":[33]}}}',
    '{"id":6,"type":"Router","ieeeAddr":"0x00158d0000cccc03","nwkAddr":2',   // cut off mid-line
    "",
].join("\n");

// The same 8 bytes the other way round: how herdsman writes an ember adapter's IEEEs, and any EZSP extended PAN.
const flip = (h) => h.match(/../g).reverse().join("");
// One line of z2m's database.db (nwkAddr is a number there).
const dbLine = (type, ieee, nwkAddr, more = {}) => JSON.stringify({ type, ieeeAddr: "0x" + ieee, nwkAddr, ...more });
const linkKey = { key: KEY, rx_counter: 0, tx_counter: 0 };

// herdsman-shaped backups (utils/backup.ts toUnifiedBackup): PAN id and NWK hex unpadded, metadata.internal names the
// adapter. Invented addresses, the fake key.
const herdsman = (internal) => ({ version: 1, format: "zigpy/open-coordinator-backup", source: "zigbee-herdsman@6.1.0",
                                  internal: { date: "2026-12-01T10:00:00.000Z", ...internal } });
// Z-Stack: everything most significant byte first; lists direct children and link-key holders only.
const zstackFile = (over = {}) => backupFile({
    metadata: herdsman({ znpVersion: 2 }), stack_specific: { zstack: { tclk_seed: KEY } },
    pan_id: "a62", extended_pan_id: "0123456789abcdef",
    devices: [
        { nwk_address: "1b3", ieee_address: "00158d0001234567", is_child: true },
        { nwk_address: "b01", ieee_address: "00158d0000aaaa01", is_child: false, link_key: linkKey },
    ],
    ...over,
});
const zstackDb = [
    dbLine("Coordinator", "00124b0012345678", 0),
    dbLine("EndDevice", "00158d0001234567", 0x1b3, { manufName: "LUMI", modelId: "lumi.sensor_magnet.aq2", powerSource: "Battery" }),
    dbLine("Router", "00158d0000aaaa01", 0xb01),
    dbLine("Router", "00158d0000bbbb02", 0x2c3),
].join("\n");
// ember: coordinator and device IEEEs reversed, extended PAN in raw EZSP order (reversed), every NWK null.
const EMBER_COORD = "8c65a3fffe0a0b0c";   // as database.db writes it, most significant byte first
const emberFile = (over = {}) => backupFile({
    metadata: herdsman({ ezspVersion: 13 }), stack_specific: { ezsp: { hashed_tclk: KEY } },
    coordinator_ieee: flip(EMBER_COORD), pan_id: "a62", extended_pan_id: flip("0123456789abcdef"),
    devices: [
        { nwk_address: null, ieee_address: flip("00158d0001234567"), is_child: false, link_key: linkKey },
        { nwk_address: null, ieee_address: flip("00158d0000aaaa01"), is_child: false, link_key: linkKey },
    ],
    ...over,
});
const emberDb = zstackDb.replace("00124b0012345678", EMBER_COORD);
// The old ezsp adapter: no devices; its coordinator order was never checked (here most significant first).
const oldEzspFile = () => emberFile({ metadata: herdsman({ ezspVersion: 8 }), coordinator_ieee: EMBER_COORD, devices: [] });
// deCONZ: most significant byte first, no devices.
const DECONZ_COORD = "00212effff0a0b0c";
const deconzFile = () => backupFile({ metadata: herdsman({}), stack_specific: {}, coordinator_ieee: DECONZ_COORD, pan_id: "a62", devices: [] });
const deconzDb = zstackDb.replace("00124b0012345678", DECONZ_COORD);
// zigpy (ZHA) with an EZSP radio: stack_specific.ezsp, but zigpy writes everything most significant byte first.
const zigpyEzspFile = () => backupFile({
    metadata: { version: 1, format: "zigpy/open-coordinator-backup", source: "bellows@0.44.0",
                internal: { creation_time: "2026-12-01T10:00:00+00:00" } },
    stack_specific: { ezsp: { hashed_tclk: KEY } }, coordinator_ieee: EMBER_COORD, extended_pan_id: "0123456789abcdef",
});
const z2m = (file, dbText) => buildImport({ source: "zigbee2mqtt", backup: parseOpenBackup(file), db: dbText === undefined ? undefined : parseZ2mDatabase(dbText) });

test("open_backup_parses_network_and_devices", () => {
    const b = parseOpenBackup(backupFile());
    assert.deepEqual(b.network, {
        coordinator_ieee: "00124b0012345678", pan_id: "1a62", extended_pan_id: "dddddddddddddddd", channel: 11, nwk_update_id: 4,
        network_key: KEY, network_key_seq: 0, nwk_frame_counter: 123456,
    });
    assert.deepEqual(b.devices.map(({ ieee, nwk }) => ({ ieee, nwk })), [
        { ieee: "00158d0001234567", nwk: "c9e8" },
        { ieee: "00158d0000aaaa01", nwk: "0b01" },   // upper case in, lower case out
    ]);
    assert.equal(b.created, Date.parse("2026-12-01T10:00:00.000Z") / 1000);
    assert.equal(parseOpenBackup(backupFile({ metadata: { internal: {} } })).created, undefined);
    // a numeric NWK address and 0x-prefixed hex are accepted too
    const odd = parseOpenBackup(backupFile({ coordinator_ieee: "0x00124B0012345678",
        devices: [{ nwk_address: 3, ieee_address: "0x00158d0001234567" }, { nwk_address: null, ieee_address: "00158d0000aaaa01" }] }));
    assert.equal(odd.network.coordinator_ieee, "00124b0012345678");
    assert.deepEqual(odd.devices.map((d) => d.nwk), ["0003", null], "a row without a known NWK stays: database.db may know it");
});

test("unpadded_pan_and_nwk_are_padded", () => {
    // herdsman writes panId.toString(16) and networkAddress.toString(16): no leading zeros
    const b = parseOpenBackup(backupFile({ pan_id: "a62", devices: [
        { nwk_address: "1b3", ieee_address: "00158d0001234567" },
        { nwk_address: "7", ieee_address: "00158d0000aaaa01" },
    ] }));
    assert.equal(b.network.pan_id, "0a62");
    assert.deepEqual(b.devices.map((d) => d.nwk), ["01b3", "0007"]);
    assert.equal(parseOpenBackup(backupFile({ pan_id: "0x1B3" })).network.pan_id, "01b3");
    // still refused: empty, more than 4 digits, not hex
    for (const pan_id of ["", "0x", " ", "12345", "a6g"])
        assert.throws(() => parseOpenBackup(backupFile({ pan_id })), /pan_id/, JSON.stringify(pan_id));
    const bad = parseOpenBackup(backupFile({ devices: [
        { nwk_address: "", ieee_address: "00158d0000000001" },
        { nwk_address: "1b3c5", ieee_address: "00158d0000000002" },
        { nwk_address: "1g3", ieee_address: "00158d0000000003" },
    ] }));
    assert.ok(bad.devices.every((d) => d.nwk === null), "none of them is an address");
});

test("database_db_tolerates_partial_lines", () => {
    const m = parseZ2mDatabase(db);
    assert.equal(m.coordinator, "00124b0012345678");
    assert.deepEqual([...m.devices.keys()], ["00158d0001234567", "00158d0000aaaa01", "00158d0000bbbb02"],
        "the coordinator, the Group, the empty and the cut-off lines are skipped");
    assert.deepEqual(m.devices.get("00158d0001234567"), {
        type: "end_device", nwk: "c9e8", manufacturer: "LUMI", manufacturer_code: 4447, model: "lumi.sensor_magnet.aq2",
        power_source: "battery",
        endpoints: [{ ep: 1, profile: 260, device_id: 24321, in: [0, 3, 6], out: [0, 4] }],
    });
    // no manufacturer, no model, no endpoints: only what is there
    assert.deepEqual(m.devices.get("00158d0000aaaa01"), { type: "router", nwk: "0b01", power_source: "mains", endpoints: [] });
    // the Hue-style GreenPower proxy endpoint 242 is above what the hub takes (1..240)
    assert.deepEqual(m.devices.get("00158d0000bbbb02").endpoints.map((e) => e.ep), [11]);
    assert.equal(parseZ2mDatabase("").devices.size, 0);
    assert.equal(parseZ2mDatabase("").coordinator, undefined);
    assert.throws(() => parseZ2mDatabase("<html>not a database</html>\nsecond line"), /database/);
});

test("yaml_names_parsed", () => {
    const yaml = [
        "homeassistant: true",
        "devices:",
        "  '0x00158d0001234567':",
        "    friendly_name: Kitchen door   # the north one",
        "    retain: true",
        '  "0x00158D0000AAAA01":',
        '    friendly_name: "Hall: \\"main\\" light"',
        "  0x00158d0000bbbb02:",
        "    homeassistant:",
        "      name: ignored",
        "    friendly_name: 'Bob''s lamp'",
        "  '0x00158d0000cccc03':",
        "    retain: true",
        "groups:",
        "  '1':",
        "    friendly_name: not a device",
        "    devices:",
        "      - 0x00158d0001234567/1",
        "",
    ].join("\r\n");
    assert.deepEqual([...parseZ2mNames(yaml)], [
        ["00158d0001234567", "Kitchen door"],
        ["00158d0000aaaa01", 'Hall: "main" light'],
        ["00158d0000bbbb02", "Bob's lamp"],
    ]);
    // a devices.yaml has the same entries without the `devices:` line
    assert.equal(parseZ2mNames("'0x00158d0001234567':\n  friendly_name: Lamp\n").get("00158d0001234567"), "Lamp");
});

test("yaml_without_devices_block", () => {
    assert.equal(parseZ2mNames("homeassistant: true\nmqtt:\n  base_topic: zigbee2mqtt\ndevices: devices.yaml\ngroups: groups.yaml\n").size, 0);
    assert.equal(parseZ2mNames("").size, 0);
});

test("build_import_matches_v1_shape", () => {
    const backup = parseOpenBackup(backupFile());
    const names = parseZ2mNames("devices:\n  '0x00158d0001234567':\n    friendly_name: Kitchen door\n");
    const { imp, noNwk, nwkTaken } = buildImport({ source: "zigbee2mqtt", backup, db: parseZ2mDatabase(db), names });
    assert.deepEqual(imp, {
        format: "zhac-network-import", version: 1, source: "zigbee2mqtt", created: 1796119200,
        network: { coordinator_ieee: "00124b0012345678", pan_id: "1a62", extended_pan_id: "dddddddddddddddd", channel: 11, nwk_update_id: 4,
                   network_key: KEY, network_key_seq: 0, nwk_frame_counter: 123456 },
        devices: [
            { ieee: "00158d0001234567", nwk: "c9e8", name: "Kitchen door", type: "end_device", manufacturer: "LUMI",
              manufacturer_code: 4447, model: "lumi.sensor_magnet.aq2", power_source: "battery",
              endpoints: [{ ep: 1, profile: 260, device_id: 24321, in: [0, 3, 6], out: [0, 4] }] },
            { ieee: "00158d0000aaaa01", nwk: "0b01", type: "router", power_source: "mains", endpoints: [] },
            // only database.db knows it
            { ieee: "00158d0000bbbb02", nwk: "0001", type: "router", power_source: "unknown",
              endpoints: [{ ep: 11, profile: 49246, device_id: 528, in: [0, 3, 4, 5, 6, 8, 768], out: [25] }] },
        ],
    });
    assert.equal(noNwk, 0);
    assert.equal(nwkTaken, 0);
});

test("build_import_without_details_is_the_zha_case", () => {
    const backup = parseOpenBackup(backupFile());
    const { imp } = buildImport({ source: "zha", backup });
    assert.equal(imp.source, "zha");
    // nothing but the backup: a child of the coordinator is an end device, the rest routers; all unknown otherwise
    assert.deepEqual(imp.devices, [
        { ieee: "00158d0001234567", nwk: "c9e8", type: "end_device", power_source: "unknown", endpoints: [] },
        { ieee: "00158d0000aaaa01", nwk: "0b01", type: "router", power_source: "unknown", endpoints: [] },
    ]);
    assert.ok(!JSON.stringify(imp).includes("link_key"), "per-device link keys are not carried");
});

test("build_import_drops_rows_the_hub_would_refuse", () => {
    const backup = parseOpenBackup(backupFile({ devices: [
        { nwk_address: "0000", ieee_address: "00158d0000000001" },   // NWK 0000
        { nwk_address: "fff8", ieee_address: "00158d0000000002" },   // above fff7
        { nwk_address: "0002", ieee_address: "00124b0012345678" },   // the coordinator itself
        { nwk_address: "0003", ieee_address: "0000000000000000" },
        { nwk_address: "0004", ieee_address: "ffffffffffffffff" },
        { nwk_address: "0005", ieee_address: "00158d0000000005" },
        { nwk_address: "0006", ieee_address: "00158d0000000005" },   // repeated IEEE
    ] }));
    assert.deepEqual(buildImport({ source: "zha", backup }).imp.devices.map((d) => d.nwk), ["0005"]);
});

test("power_source_mapping", () => {
    const line = (ps) => JSON.stringify({ type: "Router", ieeeAddr: "0x00158d0000000001", powerSource: ps });
    const map = (ps) => parseZ2mDatabase(line(ps)).devices.get("00158d0000000001").power_source;
    assert.equal(map("Battery"), "battery");
    assert.equal(map("Mains (single phase)"), "mains");
    assert.equal(map("Mains (3 phase)"), "mains");
    assert.equal(map("DC Source"), "unknown");
    assert.equal(map("Emergency mains constantly powered"), "unknown");
    assert.equal(map("Unknown"), "unknown");
    assert.equal(map(undefined), "unknown");
});

test("bad_json_throws_readable_error", () => {
    assert.throws(() => parseOpenBackup("{not json"), /not valid JSON/);
    assert.throws(() => parseOpenBackup(""), /not valid JSON/);
    assert.throws(() => parseOpenBackup("[]"), /coordinator backup/);
    assert.throws(() => parseOpenBackup(backupFile({ network_key: undefined })), /network_key/);
    assert.throws(() => parseOpenBackup(backupFile({ network_key: { key: "0102", sequence_number: 0, frame_counter: 1 } })), /network_key/);
    assert.throws(() => parseOpenBackup(backupFile({ pan_id: "zzzz" })), /pan_id/);
    assert.throws(() => parseOpenBackup(backupFile({ channel: "11" })), /channel/);
    // the key never leaks into an error text
    try { parseOpenBackup(backupFile({ pan_id: "zzzz" })); } catch (e) { assert.ok(!e.message.includes(KEY)); }
});

test("open_backup_counts_rows_left_out", () => {
    const b = parseOpenBackup(backupFile({ devices: [
        { nwk_address: "c9e8", ieee_address: "00158d0001234567" },
        { nwk_address: null, ieee_address: "00158d0000000001" },      // a real device with no NWK: counted
        { ieee_address: "00158d0000000002" },                         // no NWK key at all: counted
        { nwk_address: "zz", ieee_address: "00158d0000000003" },      // an NWK that is not hex: counted
        { nwk_address: null, ieee_address: "00158d0000000001" },      // the same device again: counted once
        { nwk_address: null, ieee_address: "00158d0001234567" },      // the same device as the first row, which has its NWK: not lost
        { nwk_address: null, ieee_address: "00124b0012345678" },      // the coordinator
        { nwk_address: null, ieee_address: "0000000000000000" },      // junk the hub refuses anyway
        { nwk_address: null, ieee_address: "ffffffffffffffff" },
        { nwk_address: null, ieee_address: "not an ieee" },
    ] }));
    const r = buildImport({ source: "zha", backup: b });
    assert.deepEqual(r.imp.devices.map((d) => d.ieee), ["00158d0001234567"]);
    assert.equal(r.noNwk, 3);
    assert.equal(buildImport({ source: "zha", backup: parseOpenBackup(backupFile()) }).noNwk, 0);
});

test("left_out_hints_say_how_many", () => {
    assert.deepEqual(leftOutHints(0, 0), []);
    assert.deepEqual(leftOutHints(3, 2), [
        "3 devices have no known network address and are left out; pair them again after the import.",
        "2 devices have the same network address as another device and are left out; pair them again after the import if they are still in use.",
    ]);
    assert.deepEqual(leftOutHints(1, 1), [
        "1 device has no known network address and is left out; pair it again after the import.",
        "1 device has the same network address as another device and is left out; pair it again after the import if it is still in use.",
    ]);
    assert.equal(leftOutHints(0, 4).length, 1);
});

test("ember_backup_reversed_by_database_coordinator", () => {
    const { imp, noNwk } = z2m(emberFile(), emberDb);
    assert.equal(imp.network.coordinator_ieee, EMBER_COORD);
    assert.equal(imp.network.extended_pan_id, "0123456789abcdef", "raw EZSP order, reversed");
    assert.equal(imp.network.pan_id, "0a62");
    assert.deepEqual(imp.devices.slice(0, 2).map((d) => d.ieee), ["00158d0001234567", "00158d0000aaaa01"]);
    assert.equal(noNwk, 0, "each reversed backup row found its database.db entry");
    // the old ezsp adapter: database.db says its coordinator is already the right way round; the extended PAN is
    // reversed all the same
    const old = z2m(oldEzspFile(), emberDb).imp;
    assert.equal(old.network.coordinator_ieee, EMBER_COORD);
    assert.equal(old.network.extended_pan_id, "0123456789abcdef");
});

test("ember_backup_takes_nwks_from_database", () => {
    const r = z2m(emberFile(), emberDb);   // every backup row has nwk_address null
    assert.deepEqual(r.imp.devices.map(({ ieee, nwk, type }) => ({ ieee, nwk, type })), [
        { ieee: "00158d0001234567", nwk: "01b3", type: "end_device" },
        { ieee: "00158d0000aaaa01", nwk: "0b01", type: "router" },
        { ieee: "00158d0000bbbb02", nwk: "02c3", type: "router" },
    ]);
    assert.equal(r.noNwk, 0);
    assert.equal(r.nwkTaken, 0);
});

test("deconz_backup_takes_devices_from_database", () => {
    const r = z2m(deconzFile(), deconzDb);   // devices: []
    assert.equal(r.imp.network.coordinator_ieee, DECONZ_COORD);
    assert.deepEqual(r.imp.devices.map((d) => [d.ieee, d.nwk]),
        [["00158d0001234567", "01b3"], ["00158d0000aaaa01", "0b01"], ["00158d0000bbbb02", "02c3"]]);
    assert.equal(r.imp.devices[0].model, "lumi.sensor_magnet.aq2");
});

test("zstack_backup_adds_database_devices_it_lacks", () => {
    const r = z2m(zstackFile(), zstackDb);
    assert.deepEqual(r.imp.devices.map((d) => [d.ieee, d.nwk, d.type]), [
        ["00158d0001234567", "01b3", "end_device"],
        ["00158d0000aaaa01", "0b01", "router"],
        ["00158d0000bbbb02", "02c3", "router"],   // not in the backup: added with database.db's address
    ]);
    assert.equal(r.noNwk + r.nwkTaken, 0);
});

test("zstack_backup_with_database_unchanged", () => {
    const { imp } = z2m(zstackFile(), zstackDb);
    assert.equal(imp.network.coordinator_ieee, "00124b0012345678");
    assert.equal(imp.network.extended_pan_id, "0123456789abcdef");
    assert.deepEqual(imp.devices.slice(0, 2).map((d) => d.ieee), ["00158d0001234567", "00158d0000aaaa01"]);
    assert.deepEqual(z2m(zstackFile()).imp.network, imp.network, "without database.db: the same");
});

test("mismatched_database_refused", () => {
    const otherDb = zstackDb.replace("00124b0012345678", "00124b00ffff0001");
    for (const file of [zstackFile(), emberFile(), deconzFile()]) {
        assert.throws(() => z2m(file, otherDb), (e) => /different networks/.test(e.message) && !e.message.includes(KEY));
    }
});

test("ezsp_backup_without_database_refused", () => {
    for (const file of [emberFile(), oldEzspFile()]) {
        assert.throws(() => z2m(file), /database\.db/);
        assert.throws(() => buildImport({ source: "zha", backup: parseOpenBackup(file) }), /database\.db/, "a Zigbee2MQTT file picked as ZHA");
        // a database.db without its Coordinator line cannot tell the byte order either
        assert.throws(() => z2m(file, emberDb.split("\n").slice(1).join("\n")), /database\.db/);
    }
});

test("zigpy_ezsp_backup_stays_big_endian", () => {
    for (const source of ["zha", "zigbee2mqtt"]) {
        const { imp } = buildImport({ source, backup: parseOpenBackup(zigpyEzspFile()) });
        assert.equal(imp.network.coordinator_ieee, EMBER_COORD);
        assert.equal(imp.network.extended_pan_id, "0123456789abcdef");
        assert.deepEqual(imp.devices.map((d) => d.ieee), ["00158d0001234567", "00158d0000aaaa01"]);
    }
    // the marker is herdsman's own: an ezspVersion from another writer changes nothing
    const other = JSON.parse(zigpyEzspFile());
    other.metadata.internal.ezspVersion = 13;
    assert.equal(buildImport({ source: "zha", backup: parseOpenBackup(JSON.stringify(other)) }).imp.network.extended_pan_id, "0123456789abcdef");
});

test("duplicate_ieee_counted_once", () => {
    const r = z2m(zstackFile({ devices: [
        { nwk_address: null, ieee_address: "00158d0001234567" },
        { nwk_address: "1b3", ieee_address: "00158d0001234567" },   // the same device with its address
        { nwk_address: null, ieee_address: "00158d0000000009" },    // no address anywhere: left out, counted once
        { nwk_address: null, ieee_address: "00158d0000000009" },
    ] }), [dbLine("Coordinator", "00124b0012345678", 0), dbLine("EndDevice", "00158d0001234567", 0x1b3),
           dbLine("Router", "00158d0000000009", null)].join("\n"));
    assert.deepEqual(r.imp.devices.map((d) => d.ieee), ["00158d0001234567"]);
    assert.equal(r.noNwk, 1);
    assert.equal(r.nwkTaken, 0);
});

test("nwk_collision_keeps_the_backup_row", () => {
    const r = z2m(zstackFile({ devices: [
        { nwk_address: null, ieee_address: "00158d000000000c" },    // its address would come from database.db: 1b3
        { nwk_address: "1b3", ieee_address: "00158d0001234567" },   // the backup row's own 1b3 comes first
    ] }), [dbLine("Coordinator", "00124b0012345678", 0), dbLine("Router", "00158d000000000c", 0x1b3),
           dbLine("Router", "00158d000000000d", 0x1b3)].join("\n"));
    assert.deepEqual(r.imp.devices.map((d) => [d.ieee, d.nwk]), [["00158d0001234567", "01b3"]]);
    assert.equal(r.nwkTaken, 2);
    assert.equal(r.noNwk, 0);
});

test("endpoints_are_capped_at_eight_after_the_range_filter", () => {
    const eps = {};
    for (let i = 1; i <= 10; i++) eps[i] = { epId: i, profId: 260, devId: 1, inClusterList: [6], outClusterList: [] };
    eps[242] = { epId: 242, profId: 41440, devId: 97, inClusterList: [], outClusterList: [33] };
    const line = JSON.stringify({ type: "Router", ieeeAddr: "0x00158d0000000001", endpoints: eps });
    const got = parseZ2mDatabase(line).devices.get("00158d0000000001").endpoints;
    assert.deepEqual(got.map((e) => e.ep), [1, 2, 3, 4, 5, 6, 7, 8], "242 is filtered first, then the lowest eight stay");
    // 8 or fewer: untouched
    const eight = JSON.stringify({ type: "Router", ieeeAddr: "0x00158d0000000001", endpoints: Object.fromEntries([...Array(8)].map((_, i) => [i + 1, { epId: i + 1 }])) });
    assert.equal(parseZ2mDatabase(eight).devices.get("00158d0000000001").endpoints.length, 8);
});

test("too_large_import_says_the_limit_and_the_way_out", () => {
    const small = { format: "zhac-network-import", version: 1, devices: [] };
    assert.equal(importJson(small), JSON.stringify(small));
    assert.equal(importJson({ pad: "x".repeat(256 * 1024 - 10) }).length, 256 * 1024, "the hub's cap itself is fine");
    assert.throws(() => importJson({ pad: "x".repeat(256 * 1024 - 9) }), (e) =>
        /256 KiB/.test(e.message) && /without database\.db/.test(e.message) && /Z-Stack/.test(e.message));
    // the hub counts bytes: two-byte letters fill it twice as fast
    assert.throws(() => importJson({ pad: "ä".repeat(128 * 1024) }), /256 KiB/);
});

test("hub_warning_codes_get_sentences", () => {
    assert.equal(warningText("key_seq"), "key_seq", "gone: the hub refuses such a file now (key_seq_unsupported)");
    assert.match(warningText("no_endpoints"), /identifies them when they next send something/);
    assert.match(warningText("no_endpoints"), /wake it and press Re-interview on its page/);
    assert.doesNotMatch(warningText("no_endpoints"), /button/, "no 'press its button': Re-interview is the way");
    for (const code of ["clusters_cut", "names_cut", "no_endpoints"]) {
        const t = warningText(code);
        assert.ok(t.length > 30 && !t.includes("_"), `${code}: a sentence, not the code`);
        assert.match(t, /\.$/);
    }
    assert.equal(warningText("something_new"), "something_new", "an unknown code shows as it is");
    assert.equal(warningText("constructor"), "constructor", "no hit on Object.prototype");
});
