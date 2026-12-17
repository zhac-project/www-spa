// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// R7: the Devices page's "Install code" panel sends what was typed; the hub parses and judges it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installCodeArgs } from "../src/install_code.js";

test("empty code is refused before sending", () => {
    assert.deepEqual(installCodeArgs({ code: "", ieee: "0x00124b0001020304", fixCrc: true }), { error: "Enter the install code" });
    assert.deepEqual(installCodeArgs({ code: "  \n\t " }), { error: "Enter the install code" });
    assert.deepEqual(installCodeArgs({}), { error: "Enter the install code" });
    assert.deepEqual(installCodeArgs(), { error: "Enter the install code" });
    assert.deepEqual(installCodeArgs({ code: null }), { error: "Enter the install code" });
});

test("code is trimmed and not parsed", () => {
    const qr = "Z:6C5CB1FFFE44FDFD$I:5492072F8DE72829FEE139CF8ACA4F43EF21%M:1";
    assert.deepEqual(installCodeArgs({ code: `  ${qr}\n` }), { args: { code: qr } });
    // a wrong-looking code goes to the hub unchanged: the hub says what is wrong
    assert.deepEqual(installCodeArgs({ code: "not hex 12" }), { args: { code: "not hex 12" } });
    assert.deepEqual(installCodeArgs({ code: "83fe d340" }), { args: { code: "83fe d340" } });
});

test("ieee and fix_crc are sent only when set", () => {
    const code = "83FED3407A939723A5C639B26916D505C3B5";
    assert.deepEqual(installCodeArgs({ code, ieee: "", fixCrc: false }), { args: { code } });
    assert.deepEqual(installCodeArgs({ code, ieee: "   " }), { args: { code } });
    assert.deepEqual(installCodeArgs({ code, ieee: " 0x00124B0001020304 " }), { args: { code, ieee: "0x00124B0001020304" } });
    assert.deepEqual(installCodeArgs({ code, fixCrc: true }), { args: { code, fix_crc: true } });
    assert.deepEqual(installCodeArgs({ code, ieee: "0x00124B0001020304", fixCrc: true }),
                     { args: { code, ieee: "0x00124B0001020304", fix_crc: true } });
    assert.ok(!("fix_crc" in installCodeArgs({ code, fixCrc: false }).args));
});
