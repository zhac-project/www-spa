// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Settings › Wall panels: the hub's error words, and the rows of the device list (src/panels.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { panelError, panelRows, panelUrl } from "../src/panels.js";

const DEVICES = [
    { ieee: "0x00158D0000000002", name: "Window" },
    { ieee: "0x00158D0000000001", name: "Boiler", model: "TS011F" },
    { ieee: "0x00158D0000000003" },
];

test("every device by its name, what is chosen first", () => {
    const rows = panelRows(DEVICES, ["0x00158d0000000002"]);
    assert.deepEqual(rows.map((r) => [r.label, r.on]), [["Window", true], ["0x00158D0000000003", false], ["Boiler", false]]);
});

test("a chosen device that the hub does not have any more stays in the list, to be taken out", () => {
    const rows = panelRows(DEVICES, ["0x00158D00000000FF"]);
    assert.deepEqual([rows[0].label, rows[0].on, rows[0].gone, rows.length], ["0x00158D00000000FF", true, true, 4]);
});

test("the address the panel wants, and the hub's words", () => {
    assert.equal(panelUrl({ ip: "192.0.2.20", port: 8090 }), "ws://192.0.2.20:8090");
    assert.equal(panelError("full"), "The hub takes no more panels");
    assert.equal(panelError("a word of a newer firmware"), "a word of a newer firmware");
});
