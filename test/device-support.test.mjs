// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the device page's support badge, its gap lines and the "Copy device report" text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { supportBadge, gapLine, deviceReport } from "../src/device_support.js";

const CHECK = "Please check this report before you post it in public: it lists values your device reported.";

test("badge for every support value", () => {
    assert.deepEqual(supportBadge("definition"), { kind: "ok", text: "Supported" });
    assert.deepEqual(supportBadge("generic_complete"), { kind: "ok", text: "Generic support" });
    assert.deepEqual(supportBadge("generic_partial"), { kind: "warn", text: "Partly supported" });
    assert.deepEqual(supportBadge("none"), { kind: "err", text: "Not supported yet" });
    assert.deepEqual(supportBadge("unknown"), { kind: "warn", text: "Interview incomplete" });
    assert.equal(supportBadge(undefined), null);
    assert.deepEqual(supportBadge("future_value"), { kind: "warn", text: "future_value" });
});

test("gap lines for every reason", () => {
    assert.equal(gapLine({ reason: "unmapped_cluster", ep: 1, cluster: 1794 }), "Endpoint 1: cluster 0x0702 has no generic support.");
    assert.equal(gapLine({ reason: "output_clusters", ep: 1, clusters: [6, 8] }), "Endpoint 1 sends commands the hub ignores: 0x0006, 0x0008.");
    assert.equal(gapLine({ reason: "unhandled", cluster: 64529, kind: "attr", id: 247, mfr: 4447, count: 12 }),
        "Cluster 0xFC11: attribute 0x00F7 (manufacturer 0x115F) not decoded, 12 times.");
    assert.equal(gapLine({ reason: "unhandled", cluster: 6, kind: "cmd", count: 1 }), "Cluster 0x0006: a frame too short to read, once.");
    assert.equal(gapLine({ reason: "unhandled", cluster: 6, kind: "cmd", id: 2, count: 1 }), "Cluster 0x0006: command 0x0002 not decoded, once.");
    assert.equal(gapLine({ reason: "tuya_dp", dps: [7, 101] }), "Unknown Tuya datapoints: 7, 101.");
    assert.equal(gapLine({ reason: "brand_new" }), "brand_new");
    // Every reason of the hub's device.get contract has words of its own.
    const all = [
        { reason: "interview_incomplete" },
        { reason: "unmapped_cluster", ep: 1, cluster: 1794 },
        { reason: "mfr_cluster", ep: 1, cluster: 61184 },
        { reason: "output_clusters", ep: 1, clusters: [6, 8] },
        { reason: "synth_limit", ep: 2, cluster: 1794 },
        { reason: "more", count: 80 },
        { reason: "tuya_dp", dps: [7, 101] },
        { reason: "unhandled", cluster: 64529, kind: "attr", id: 247, count: 3 },
    ];
    for (const g of all) {
        const line = gapLine(g);
        assert.ok(line && line !== g.reason, g.reason);
    }
    assert.equal(gapLine({ reason: "interview_incomplete" }), "The interview is not finished: the hub does not know the model yet.");
    assert.equal(gapLine({ reason: "mfr_cluster", ep: 1, cluster: 61184 }), "Endpoint 1: cluster 0xEF00 is manufacturer-specific.");
    assert.equal(gapLine({ reason: "synth_limit", ep: 2, cluster: 1794 }), "Endpoint 2: cluster 0x0702 is beyond what the generic support takes.");
    assert.equal(gapLine({ reason: "more", count: 80 }), "80 more not shown.");
});

const fixture = () => ({
    model_id: "TS0601", manufacturer: "_TZE200_abcdefgh", power_source: 3, app_version: 70,
    support: "generic_partial", interview: "identity_ready",
    support_gaps: [{ reason: "mfr_cluster", ep: 1, cluster: 0xEF00 }, { reason: "tuya_dp", dps: [101] }],
    eps: [1], clusters: [[0, 4, 5, 61184]], clusters_out: [[10, 25]],
    attrs: { dp_101: 1, temperature: 21.5 }, secret_keys: [],
});

test("report lists the fields", () => {
    const r = deviceReport(fixture(), "v2026121601");
    const lines = r.split("\n");
    for (const l of [
        "### ZHAC device report",
        "- Model: `TS0601`",
        "- Manufacturer: `_TZE200_abcdefgh`",
        "- App version: 70",
        "- Power source: 3",
        "- Hub firmware: v2026121601",
        "- Support: generic_partial (interview: identity_ready)",
        "#### Gaps",
        "- Endpoint 1: cluster 0xEF00 is manufacturer-specific.",
        "- Unknown Tuya datapoints: 101.",
        "#### Endpoints",
        "- 1: in 0x0000 0x0004 0x0005 0xEF00; out 0x000A 0x0019",
        "#### Attributes seen (2)",
        "- `dp_101`: `1`",
        "- `temperature`: `21.5`",
    ]) assert.ok(lines.includes(l), l);
    assert.ok(!r.includes("Definition:"));
    assert.ok(r.endsWith(CHECK + "\n"));
    assert.ok(r.includes("\n\n" + CHECK));
});

test("report optional fields", () => {
    const d = { ...fixture(), support: "definition", vendor: "Tuya", model: "TS0601" };
    assert.ok(deviceReport(d, "v1").split("\n").includes("- Definition: Tuya / TS0601"));
    const bare = { ...fixture(), app_version: undefined, power_source: undefined, interview: undefined, support_gaps: [] };
    const r = deviceReport(bare, undefined).split("\n");
    assert.ok(r.includes("- App version: unknown"));
    assert.ok(r.includes("- Power source: unknown"));
    assert.ok(r.includes("- Support: generic_partial"));
    assert.ok(!r.some((l) => l.startsWith("- Hub firmware")));
    assert.ok(r.includes("- none"));
    assert.ok(!r.includes("- Endpoint 1: cluster 0xEF00 is manufacturer-specific."));
});

test("report never leaks", () => {
    const d = {
        ...fixture(), ieee: "0x00124B0001A2B3C4", nwk: 0x7E3D, name: "Kitchen sensor", friendly: "Kitchen sensor",
        secret_keys: ["pin_code_l1"],
        attrs: { pin_code_l1: "4321", parent: "00124b0001a2b3c4", ip_address: "192.168.1.23", mac: "aa:bb:cc:dd:ee:ff",
                 note: "next to 0x00124B0001A2B3C5", eui: "00-12-4B-00-01-A2-B3-C6", dashed: "bb-cc-dd-ee-ff-00", nested: { ip: "10.0.0.7" } },
    };
    const r = deviceReport(d, "v2026121601");
    const low = r.toLowerCase();
    for (const s of ["00124b0001a2b3c4", "00124b0001a2b3c5", "00-12-4b-00-01-a2-b3-c6", "0x7e3d", "32317", "kitchen sensor", "4321",
                     "192.168.1.23", "10.0.0.7", "aa:bb:cc:dd:ee:ff", "bb-cc-dd-ee-ff-00"]) assert.ok(!low.includes(s), s);
    assert.ok(r.includes("- `pin_code_l1`: `<hidden>`"));
    assert.ok(r.includes("- `note`: `next to <hidden>`"));
});

test("report cleans the device's own text too", () => {
    const d = { ...fixture(), model_id: "TS`0601\n", manufacturer: "x".repeat(300), support: "definition", vendor: "a\tb", model: "10.1.1.1" };
    const r = deviceReport(d).split("\n");
    assert.ok(r.includes("- Model: `TS'0601 `"));
    assert.ok(r.includes("- Manufacturer: `" + "x".repeat(119) + "…`"));
    assert.ok(r.includes("- Definition: a b / <hidden>"));
});

test("report caps attrs", () => {
    const attrs = {};
    for (let i = 149; i >= 0; i--) attrs["k" + String(i).padStart(3, "0")] = i;
    const r = deviceReport({ ...fixture(), attrs }).split("\n");
    assert.ok(r.includes("#### Attributes seen (150)"));
    const keys = r.filter((l) => l.startsWith("- `k"));
    assert.equal(keys.length, 100);
    assert.equal(keys[0], "- `k000`: `0`");
    assert.equal(keys[99], "- `k099`: `99`");
    assert.ok(r.includes("- 50 more not shown."));

    const one = deviceReport({ ...fixture(), attrs: { long: "y".repeat(500), odd: "a\nb`c" } }).split("\n");
    assert.ok(one.includes("- `long`: `" + "y".repeat(119) + "…`"));
    assert.ok(one.includes("- `odd`: `a b'c`"));
    const m = one.find((l) => l.startsWith("- `long`: `"));
    assert.equal(m.slice("- `long`: `".length, -1).length, 120);
});

test("report copes with a thin device.get reply", () => {
    const r = deviceReport({ support: "unknown", support_gaps: [{ reason: "interview_incomplete" }] }, "v1").split("\n");
    assert.ok(r.includes("- Support: unknown"));
    assert.ok(r.includes("- The interview is not finished: the hub does not know the model yet."));
    assert.ok(r.includes("#### Attributes seen (0)"));
});
