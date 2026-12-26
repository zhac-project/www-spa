// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Zigbee device firmware update, on hubs that report device_ota (research 2026-11-18 C2): words for the hub's
// update state and error codes. The hub decides everything (device_ota_core.h); the page only words it.
import { msg, t, tn } from "./i18n.js";

const hex = (n, w) => "0x" + (Number(n) >>> 0).toString(16).toUpperCase().padStart(w, "0");

const ERRORS = {
    no_device: msg("No device was named."),
    octet_stream_required: msg("The page sent the file in a form the hub does not take."),
    not_an_ota_file: msg("This is not a Zigbee OTA file: there is no OTA header in it."),
    incomplete: msg("The file did not arrive whole. Try again."),
    too_large: msg("The file is larger than 4 MB."),
    unknown_device: msg("The hub does not know this device."),
    radio_down: msg("The Zigbee radio is not running."),
    radio_busy: msg("The Zigbee radio is busy. Try again in a moment."),
    busy: msg("The hub is busy with another update or check. Wait for it to end, then try again."),
    no_memory: msg("The hub has no memory to spare for this right now. Try again in a moment."),
    // the update check and policy (WebSocket commands, R10), and why a check ends failed
    no_source: msg("The hub has no update list for this device: none for its maker, or it is one of the two that Settings keeps off (IKEA, LEDVANCE)."),
    no_update: msg("No newer version is known for this device. Check for updates first."),
    too_many: msg("The hub runs one update at a time. Wait for the other to end, or cancel it on its page."),
    clock_not_set: msg("The hub's clock is not set yet, so it cannot ask the maker's server. Try again in a moment."),
    hub_busy: msg("The hub is updating itself or restoring a backup. Try again when it is done."),
    no_identity: msg("The hub does not know yet which firmware this device runs: the device tells it when it asks for an update. A device that sleeps asks when it wakes: press one of its buttons, then check again."),
    index_too_large: msg("The maker's update list is too large for the hub."),
    index_bad: msg("The maker's update list could not be read."),
    unreachable: msg("The hub could not reach the maker's server."),
    bad_policy: msg("The policy must be Manual or Automatic."),
    bad_window: msg("The window needs a start and an end, as hours and minutes, and they must differ."),
    local_only: msg("This can only be changed from the hub's own page."),
    // the other words of a WebSocket answer
    "bad ieee": msg("The hub could not read this device's address."),
    oom: msg("The hub ran out of memory for this answer. Try again in a moment."),
    "options apply failed": msg("The hub could not save the setting: it does not know the device, or its storage refused the write."),
    "a device on the hub itself: not a Zigbee device": msg("This device is part of the hub itself, not a Zigbee device: it has no firmware to update."),
};

export function otaError(j, status) {
    const code = j && j.error;
    if (!code) return `HTTP ${status}`;
    return ERRORS[code] ? t(ERRORS[code]) : code;
}

export function otaPct(s) {
    const p = Math.round(Number(s && s.pct) || 0);
    return Math.max(0, Math.min(100, p));
}

// The device's Upgrade End statuses (ZCL): why it refused the image.
const DEVICE_STATUS = {
    0x95: msg("it stopped the update"),
    0x96: msg("the image failed the device's own check"),
    0x99: msg("it needs another image first"),
};

const FAILED = {
    device_left: msg("The device left the hub. It keeps its firmware."),
    device_aborted: msg("The download stopped before the end. The device keeps its firmware; try again."),
    device_silent: msg("The device stopped asking for the image for 10 minutes. It keeps its firmware; try again."),
    // an update from the maker's list (R10)
    window_closed: msg("The update window closed before the device took the image. It keeps its firmware."),
    not_asked: msg("The device did not ask for the image within 30 minutes (a sleeping device asks when it wakes). It keeps its firmware."),
    mismatch: msg("The file the hub downloaded is not the one the maker's list named, so it was not sent. The device keeps its firmware."),
    bad_sum: msg("The file the hub downloaded does not match its checksum, so it was not sent. The device keeps its firmware."),
    download_failed: msg("The download from the maker's server failed. The device keeps its firmware; try again later."),
    image_too_large: msg("The maker's file is larger than the hub takes (1 MB). The device keeps its firmware."),
    cancelled: msg("It was cancelled while it downloaded. The device keeps its firmware."),
};

// One line for the hub's update state (GET /api/device/ota).
export function otaStateText(s) {
    switch (s && s.state) {
    case "waiting":
        if (s.fits === false) {
            return t("The device asks for manufacturer {manuf}, image type {type}; this file is for {fileManuf}, image type {fileType}. It will not take it: cancel, and pick the file made for this device.",
                     { manuf: hex(s.device_manuf, 4), type: hex(s.device_image_type, 4), fileManuf: hex(s.manuf, 4), fileType: hex(s.image_type, 4) });
        }
        if (s.device_version != null) return t("Waiting for the device. It runs {version}.", { version: hex(s.device_version, 8) });
        return t("Waiting for the device to ask for the image. A device that sleeps asks when it wakes: press one of its buttons.");
    case "fetching":
        return t("Downloading the image from the maker's server. Keep the hub powered.");
    case "sending":
        return t("Sending the image: {n} %. Keep the device powered.", { n: otaPct(s) });
    case "done":
        if (s.reason === "same_version") return t("The device already runs this version ({version}).", { version: hex(s.file_version, 8) });
        if (s.device_version === s.file_version) return t("Updated: the device runs {version} now.", { version: hex(s.file_version, 8) });
        return t("The device has the whole image ({version}) and restarts with it.", { version: hex(s.file_version, 8) });
    case "failed":
        if (s.reason === "device_status") {
            const why = DEVICE_STATUS[s.device_status];
            return why ? t("The device refused the image: {why}. It keeps its firmware.", { why: t(why) })
                       : t("The device refused the image: status {code}. It keeps its firmware.", { code: hex(s.device_status, 2) });
        }
        if (s.reason === "device_newer") {
            return t("The device runs {version}, newer than this file ({fileVersion}). It keeps its firmware: the hub does not install older versions.",
                     { version: hex(s.device_version, 8), fileVersion: hex(s.file_version, 8) });
        }
        if (FAILED[s.reason]) return t(FAILED[s.reason]);
        if (ERRORS[s.reason]) return t("{error} The device keeps its firmware.", { error: t(ERRORS[s.reason]) });
        return s.reason ? t("The update failed ({reason}).", { reason: s.reason }) : t("The update failed (no reason given).");
    case "cancelled":
        return t("Cancelled. The device keeps its firmware.");
    default:
        return "";
    }
}

// How long ago, from seconds.
export function otaAgo(s) {
    const n = Math.max(0, Math.floor(Number(s) || 0));
    if (n < 60) return t("just now");
    if (n < 3600) return t("{n} min ago", { n: Math.floor(n / 60) });
    if (n < 86400) return t("{n} h ago", { n: Math.floor(n / 3600) });
    return tn(Math.floor(n / 86400), "{n} days ago", "{n} days ago");
}

// One line for the last look at the maker's list (device.ota.get `check`: {state, reason?, age_s?}).
export function otaCheckText(c) {
    if (!c || c.state === "idle" || !c.state) return "";
    if (c.state === "checking") return t("Checking the maker's list…");
    if (c.state === "failed") {
        if (ERRORS[c.reason]) return t(ERRORS[c.reason]);
        return c.reason ? t("The check failed ({reason}).", { reason: c.reason }) : t("The check failed (no reason given).");
    }
    return c.age_s != null ? t("Checked {ago}.", { ago: otaAgo(c.age_s) }) : t("Checked.");
}

// One line for why the last "Update to" did not begin (device.ota.get `update_start`: {queued, reason}): the update worker
// refused it after the hub had said ok, or the download failed. Empty while it is queued or when there is nothing to say.
export function otaStartText(u) {
    const code = u && !u.queued && u.reason;
    if (!code) return "";
    const why = FAILED[code] || ERRORS[code];
    return t("The update did not start. {why}", { why: why ? t(why) : code });
}

// The policy form as the hub holds it (what Save sends while nothing is edited). A window that ends at the end of the day
// stays "24:00" here: a time input cannot show it (otaInputTime), and a re-save must not turn it into 00:00.
export const OTA_WINDOW = { start: "02:00", end: "05:00" };   // what Automatic starts from: a night window
export const otaForm = (o) => ({ policy: o.policy, start: o.start || OTA_WINDOW.start, end: o.end || OTA_WINDOW.end });
export const otaInputTime = (time) => (time === "24:00" ? "00:00" : time);

// A 32-bit OTA file version as the card shows it.
export const otaHex = (n) => hex(n, 8);
