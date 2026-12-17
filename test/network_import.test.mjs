// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// R2: z2m / ZHA files -> the hub's "zhac-network-import" v1 JSON. Every key here is the fake one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOpenBackup, parseZ2mDatabase, parseZ2mNames, buildImport, warningText, notInBackup, leftOutHints } from "../src/network_import.js";

const KEY = "000102030405060708090a0b0c0d0e0f";

const backupFile = (over = {}) => JSON.stringify({
    metadata: { version: 1, format: "zigpy/open-coordinator-backup", source: "zigbee-herdsman@test",
                internal: { date: "2026-12-01T10:00:00.000Z" } },
    coordinator_ieee: "00124b0012345678", pan_id: "1a62", extended_pan_id: "dddddddddddddddd",
    nwk_update_id: 0, security_level: 5, channel: 11, channel_mask: [11],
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

test("open_backup_parses_network_and_devices", () => {
    const b = parseOpenBackup(backupFile());
    assert.deepEqual(b.network, {
        coordinator_ieee: "00124b0012345678", pan_id: "1a62", extended_pan_id: "dddddddddddddddd", channel: 11,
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
    assert.deepEqual(odd.devices.map((d) => d.nwk), ["0003"], "a device without a known NWK is left out");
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
    assert.deepEqual([...m.keys()], ["00158d0001234567", "00158d0000aaaa01", "00158d0000bbbb02"],
        "the coordinator, the Group, the empty and the cut-off lines are skipped");
    assert.deepEqual(m.get("00158d0001234567"), {
        type: "end_device", manufacturer: "LUMI", manufacturer_code: 4447, model: "lumi.sensor_magnet.aq2",
        power_source: "battery",
        endpoints: [{ ep: 1, profile: 260, device_id: 24321, in: [0, 3, 6], out: [0, 4] }],
    });
    // no manufacturer, no model, no endpoints: only what is there
    assert.deepEqual(m.get("00158d0000aaaa01"), { type: "router", power_source: "mains", endpoints: [] });
    // the Hue-style GreenPower proxy endpoint 242 is above what the hub takes (1..240)
    assert.deepEqual(m.get("00158d0000bbbb02").endpoints.map((e) => e.ep), [11]);
    assert.equal(parseZ2mDatabase("").size, 0);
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
    const details = parseZ2mDatabase(db);
    const names = parseZ2mNames("devices:\n  '0x00158d0001234567':\n    friendly_name: Kitchen door\n");
    assert.deepEqual(buildImport({ source: "zigbee2mqtt", backup, details, names }), {
        format: "zhac-network-import", version: 1, source: "zigbee2mqtt", created: 1796119200,
        network: { coordinator_ieee: "00124b0012345678", pan_id: "1a62", extended_pan_id: "dddddddddddddddd", channel: 11,
                   network_key: KEY, network_key_seq: 0, nwk_frame_counter: 123456 },
        devices: [
            { ieee: "00158d0001234567", nwk: "c9e8", name: "Kitchen door", type: "end_device", manufacturer: "LUMI",
              manufacturer_code: 4447, model: "lumi.sensor_magnet.aq2", power_source: "battery",
              endpoints: [{ ep: 1, profile: 260, device_id: 24321, in: [0, 3, 6], out: [0, 4] }] },
            { ieee: "00158d0000aaaa01", nwk: "0b01", type: "router", power_source: "mains", endpoints: [] },
        ],
    });
});

test("build_import_without_details_is_the_zha_case", () => {
    const backup = parseOpenBackup(backupFile());
    const imp = buildImport({ source: "zha", backup });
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
    assert.deepEqual(buildImport({ source: "zha", backup }).devices.map((d) => d.nwk), ["0005"]);
});

test("power_source_mapping", () => {
    const line = (ps) => JSON.stringify({ type: "Router", ieeeAddr: "0x00158d0000000001", powerSource: ps });
    const map = (ps) => parseZ2mDatabase(line(ps)).get("00158d0000000001").power_source;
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
    assert.deepEqual(b.devices.map((d) => d.ieee), ["00158d0001234567"]);
    assert.equal(b.skipped, 3);
    assert.equal(parseOpenBackup(backupFile()).skipped, 0);
});

test("database_devices_missing_from_the_backup_are_counted", () => {
    const backup = parseOpenBackup(backupFile());
    const details = parseZ2mDatabase(db);   // 3 devices; the backup holds two of them
    const built = buildImport({ source: "zigbee2mqtt", backup, details });
    assert.equal(notInBackup(details, built.devices), 1);
    assert.equal(notInBackup(undefined, built.devices), 0, "ZHA has no database");
    assert.equal(notInBackup(new Map(), built.devices), 0);
});

test("left_out_hints_say_how_many", () => {
    assert.deepEqual(leftOutHints(0, 0), []);
    assert.deepEqual(leftOutHints(3, 2), [
        "3 entries of the backup have no network address and are left out; those devices must be paired again.",
        "2 devices in database.db are not in the backup; pair them again after the import.",
    ]);
    assert.deepEqual(leftOutHints(1, 1), [
        "1 entry of the backup has no network address and is left out; that device must be paired again.",
        "1 device in database.db is not in the backup; pair it again after the import.",
    ]);
    assert.equal(leftOutHints(0, 4).length, 1);
});

test("endpoints_are_capped_at_eight_after_the_range_filter", () => {
    const eps = {};
    for (let i = 1; i <= 10; i++) eps[i] = { epId: i, profId: 260, devId: 1, inClusterList: [6], outClusterList: [] };
    eps[242] = { epId: 242, profId: 41440, devId: 97, inClusterList: [], outClusterList: [33] };
    const line = JSON.stringify({ type: "Router", ieeeAddr: "0x00158d0000000001", endpoints: eps });
    const got = parseZ2mDatabase(line).get("00158d0000000001").endpoints;
    assert.deepEqual(got.map((e) => e.ep), [1, 2, 3, 4, 5, 6, 7, 8], "242 is filtered first, then the lowest eight stay");
    // 8 or fewer: untouched
    const eight = JSON.stringify({ type: "Router", ieeeAddr: "0x00158d0000000001", endpoints: Object.fromEntries([...Array(8)].map((_, i) => [i + 1, { epId: i + 1 }])) });
    assert.equal(parseZ2mDatabase(eight).get("00158d0000000001").endpoints.length, 8);
});

test("hub_warning_codes_get_sentences", () => {
    assert.equal(warningText("key_seq"), "The network key was rotated before; the hub keeps the key counter.");
    for (const code of ["clusters_cut", "names_cut", "no_endpoints"]) {
        const t = warningText(code);
        assert.ok(t.length > 30 && !t.includes("_"), `${code}: a sentence, not the code`);
        assert.match(t, /\.$/);
    }
    assert.equal(warningText("something_new"), "something_new", "an unknown code shows as it is");
    assert.equal(warningText("constructor"), "constructor", "no hit on Object.prototype");
});
