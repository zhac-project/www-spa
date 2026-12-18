// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { otaError, otaStateText, otaPct, otaCheckText, otaAgo, otaStartText, otaForm, otaInputTime } from "../src/device_ota.js";

test("every error code the hub sends has words", () => {
    for (const code of ["no_device", "octet_stream_required", "not_an_ota_file", "incomplete", "too_large", "unknown_device",
                        "radio_down", "radio_busy", "busy", "no_memory"]) {
        const t = otaError({ error: code }, 400);
        assert.ok(t && t !== code && !t.startsWith("HTTP"), code);
    }
    assert.equal(otaError({ error: "new_code" }, 400), "new_code");
    assert.equal(otaError(null, 502), "HTTP 502");
});

test("pct stays within 0..100", () => {
    assert.equal(otaPct({ pct: 42 }), 42);
    assert.equal(otaPct({ pct: 140 }), 100);
    assert.equal(otaPct({ pct: -3 }), 0);
    assert.equal(otaPct({}), 0);
    assert.equal(otaPct(null), 0);
});

const base = { ieee: "0x00158D0001020304", manuf: 0x117c, image_type: 0x2101, file_version: 0x23086631, fits: true };

test("waiting: before and after the device asked", () => {
    assert.match(otaStateText({ ...base, state: "waiting" }), /press one of its buttons/);
    assert.match(otaStateText({ ...base, state: "waiting", device_version: 0x22000000 }), /runs 0x22000000/);
});

test("waiting: the device asks for another image, both shown", () => {
    const t = otaStateText({ ...base, state: "waiting", fits: false, device_manuf: 0x1002, device_image_type: 0x0001,
                             device_version: 1 });
    assert.match(t, /0x1002/);
    assert.match(t, /0x0001/);
    assert.match(t, /0x117C/);
    assert.match(t, /0x2101/);
});

test("sending shows the percentage", () => {
    assert.match(otaStateText({ ...base, state: "sending", pct: 37 }), /37 %/);
});

test("done: whole image, then running the new version, or already on it", () => {
    assert.match(otaStateText({ ...base, state: "done", device_version: 0x22000000 }), /restarts/);
    assert.match(otaStateText({ ...base, state: "done", device_version: 0x23086631 }), /runs 0x23086631/);
    assert.match(otaStateText({ ...base, state: "done", reason: "same_version" }), /already runs/);
});

test("failed: the reason in words", () => {
    assert.match(otaStateText({ ...base, state: "failed", reason: "device_status", device_status: 0x96 }), /check/);
    assert.match(otaStateText({ ...base, state: "failed", reason: "device_status", device_status: 0x81 }), /0x81/);
    assert.match(otaStateText({ ...base, state: "failed", reason: "device_left" }), /left/);
    assert.match(otaStateText({ ...base, state: "failed", reason: "device_aborted" }), /stopped/);
    assert.match(otaStateText({ ...base, state: "failed", reason: "odd" }), /odd/);
});

test("failed: the device runs a newer version; the download stopped", () => {
    const t = otaStateText({ ...base, state: "failed", reason: "device_newer", device_version: 0x23090000 });
    assert.match(t, /0x23090000/);
    assert.match(t, /0x23086631/);
    assert.match(t, /newer/);
    assert.match(otaStateText({ ...base, state: "failed", reason: "device_silent" }), /stopped asking/);
});

test("cancelled, idle", () => {
    assert.match(otaStateText({ ...base, state: "cancelled" }), /keeps its firmware/);
    assert.equal(otaStateText({ state: "idle" }), "");
});

// ── the update check and policy (R10): the codes the WebSocket commands send ──

test("every code the update-check and policy commands send has words", () => {
    for (const code of ["too_many", "no_source", "no_update", "no_identity", "clock_not_set", "hub_busy", "bad_window",
                        "bad_policy", "index_too_large", "index_bad", "unreachable", "local_only"]) {
        const t = otaError({ error: code }, 400);
        assert.ok(t && t !== code && !t.startsWith("HTTP"), code);
    }
});

test("fetching, and the reasons an automatic or started update ends", () => {
    assert.match(otaStateText({ ...base, state: "fetching" }), /Downloading/);
    for (const [reason, re] of [["window_closed", /window closed/], ["not_asked", /did not ask/], ["mismatch", /not the one/],
                                ["bad_sum", /checksum/], ["download_failed", /download/], ["image_too_large", /larger/]]) {
        const t = otaStateText({ ...base, state: "failed", reason });
        assert.match(t, re, reason);
        assert.match(t, /keeps its firmware/, reason);
    }
    assert.match(otaStateText({ ...base, state: "failed", reason: "radio_down" }), /radio/, "a refusal code the engine gives shows its words");
});

test("the last check in words", () => {
    assert.equal(otaCheckText(null), "");
    assert.equal(otaCheckText({ state: "idle" }), "");
    assert.match(otaCheckText({ state: "checking" }), /Checking/);
    assert.equal(otaCheckText({ state: "ok", age_s: 125 }), "Checked 2 min ago.");
    assert.equal(otaCheckText({ state: "ok" }), "Checked.");
    assert.match(otaCheckText({ state: "failed", reason: "no_identity" }), /press one of its buttons/);
    assert.match(otaCheckText({ state: "failed", reason: "unreachable" }), /reach/);
    assert.match(otaCheckText({ state: "failed", reason: "odd" }), /odd/);
});

test("how long ago", () => {
    assert.equal(otaAgo(0), "just now");
    assert.equal(otaAgo(59), "just now");
    assert.equal(otaAgo(60), "1 min ago");
    assert.equal(otaAgo(3599), "59 min ago");
    assert.equal(otaAgo(3600), "1 h ago");
    assert.equal(otaAgo(86399), "23 h ago");
    assert.equal(otaAgo(2 * 86400 + 5), "2 days ago");
    assert.equal(otaAgo(-5), "just now");
    assert.equal(otaAgo(undefined), "just now");
});

// ── the hub's other words: the codes a command can answer besides the engine's, and a check that ran out of memory ──

test("every other code the hub answers has words: a bad address, no memory, an options store that refused, a hub-local device", () => {
    for (const code of ["bad ieee", "oom", "options apply failed", "a device on the hub itself: not a Zigbee device", "no_memory"]) {
        const t = otaError({ error: code }, 400);
        assert.ok(t && t !== code && !t.startsWith("HTTP"), code);
    }
    assert.match(otaError({ error: "a device on the hub itself: not a Zigbee device" }, 400), /hub itself/);
    // a check that ran out of memory is not "too large": it has its own words
    assert.notEqual(otaCheckText({ state: "failed", reason: "no_memory" }), otaCheckText({ state: "failed", reason: "index_too_large" }));
    assert.doesNotMatch(otaCheckText({ state: "failed", reason: "no_memory" }), /no_memory/);
});

// ── "Update to": what became of it (device.ota.get `update_start`: {queued, reason}) ──

test("update_start: nothing to say until the worker refused it; the reason in words", () => {
    assert.equal(otaStartText(null), "");
    assert.equal(otaStartText({ queued: false, reason: null }), "");
    assert.equal(otaStartText({ queued: true, reason: null }), "");
    for (const code of ["no_update", "too_many", "busy", "unknown_device", "radio_down", "radio_busy", "download_failed", "window_closed",
                        "image_too_large", "no_memory", "not_an_ota_file", "mismatch", "bad_sum", "cancelled"]) {
        const t = otaStartText({ queued: false, reason: code });
        assert.match(t, /^The update did not start/, code);
        assert.notEqual(t, `The update did not start. ${code}`, `${code} is in words`);
    }
    assert.match(otaStartText({ queued: false, reason: "odd_code" }), /odd_code/, "an unknown code is shown as it is");
});

// ── the policy form: 24:00 survives a re-save ──

test("a window to 24:00 stays 24:00 in the form; only the clock input shows 00:00", () => {
    const f = otaForm({ policy: "auto", start: "00:00", end: "24:00" });
    assert.deepEqual(f, { policy: "auto", start: "00:00", end: "24:00" });
    assert.equal(otaInputTime(f.end), "00:00", "a time input cannot hold 24:00");
    assert.equal(otaInputTime("05:00"), "05:00");
    assert.deepEqual(otaForm({ policy: "manual" }), { policy: "manual", start: "02:00", end: "05:00" }, "manual: a night window to start from");
});
