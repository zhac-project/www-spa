// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Zigbee device firmware update, on hubs that report device_ota (research 2026-11-18 C2): words for the hub's
// update state and error codes. The hub decides everything (device_ota_core.h); the page only words it.
const hex = (n, w) => "0x" + (Number(n) >>> 0).toString(16).toUpperCase().padStart(w, "0");

const ERRORS = {
    no_device: "No device was named.",
    octet_stream_required: "The page sent the file in a form the hub does not take.",
    not_an_ota_file: "This is not a Zigbee OTA file: there is no OTA header in it.",
    incomplete: "The file did not arrive whole. Try again.",
    too_large: "The file is larger than 4 MB.",
    unknown_device: "The hub does not know this device.",
    radio_down: "The Zigbee radio is not running.",
    radio_busy: "The Zigbee radio is busy. Try again in a moment.",
    busy: "The hub is busy with another update or check. Wait for it to end, then try again.",
    no_memory: "The hub has no memory to spare for this right now. Try again in a moment.",
    // the update check and policy (WebSocket commands, R10), and why a check ends failed
    no_source: "The hub has no update list for this device: none for its maker, or it is one of the two that Settings keeps off (IKEA, LEDVANCE).",
    no_update: "No newer version is known for this device. Check for updates first.",
    too_many: "The hub runs one update at a time. Wait for the other to end, or cancel it on its page.",
    clock_not_set: "The hub's clock is not set yet, so it cannot ask the maker's server. Try again in a moment.",
    hub_busy: "The hub is updating itself or restoring a backup. Try again when it is done.",
    no_identity: "The hub does not know yet which firmware this device runs: the device tells it when it asks for an update. " +
                 "A device that sleeps asks when it wakes: press one of its buttons, then check again.",
    index_too_large: "The maker's update list is too large for the hub.",
    index_bad: "The maker's update list could not be read.",
    unreachable: "The hub could not reach the maker's server.",
    bad_policy: "The policy must be Manual or Automatic.",
    bad_window: "The window needs a start and an end, as hours and minutes, and they must differ.",
    local_only: "This can only be changed from the hub's own page.",
    // the other words of a WebSocket answer
    "bad ieee": "The hub could not read this device's address.",
    oom: "The hub ran out of memory for this answer. Try again in a moment.",
    "options apply failed": "The hub could not save the setting: it does not know the device, or its storage refused the write.",
    "a device on the hub itself: not a Zigbee device": "This device is part of the hub itself, not a Zigbee device: it has no firmware to update.",
};

export function otaError(j, status) {
    const code = j && j.error;
    return code ? ERRORS[code] || code : `HTTP ${status}`;
}

export function otaPct(s) {
    const p = Math.round(Number(s && s.pct) || 0);
    return Math.max(0, Math.min(100, p));
}

// The device's Upgrade End statuses (ZCL): why it refused the image.
const DEVICE_STATUS = {
    0x95: "it stopped the update",
    0x96: "the image failed the device's own check",
    0x99: "it needs another image first",
};

const FAILED = {
    device_left: "The device left the hub. It keeps its firmware.",
    device_aborted: "The download stopped before the end. The device keeps its firmware; try again.",
    device_silent: "The device stopped asking for the image for 10 minutes. It keeps its firmware; try again.",
    // an update from the maker's list (R10)
    window_closed: "The update window closed before the device took the image. It keeps its firmware.",
    not_asked: "The device did not ask for the image within 30 minutes (a sleeping device asks when it wakes). It keeps its firmware.",
    mismatch: "The file the hub downloaded is not the one the maker's list named, so it was not sent. The device keeps its firmware.",
    bad_sum: "The file the hub downloaded does not match its checksum, so it was not sent. The device keeps its firmware.",
    download_failed: "The download from the maker's server failed. The device keeps its firmware; try again later.",
    image_too_large: "The maker's file is larger than the hub takes (1 MB). The device keeps its firmware.",
    cancelled: "It was cancelled while it downloaded. The device keeps its firmware.",
};

// One line for the hub's update state (GET /api/device/ota).
export function otaStateText(s) {
    switch (s && s.state) {
    case "waiting":
        if (s.fits === false) {
            return `The device asks for manufacturer ${hex(s.device_manuf, 4)}, image type ${hex(s.device_image_type, 4)}; ` +
                   `this file is for ${hex(s.manuf, 4)}, image type ${hex(s.image_type, 4)}. It will not take it: ` +
                   "cancel, and pick the file made for this device.";
        }
        if (s.device_version != null) return `Waiting for the device. It runs ${hex(s.device_version, 8)}.`;
        return "Waiting for the device to ask for the image. A device that sleeps asks when it wakes: " +
               "press one of its buttons.";
    case "fetching":
        return "Downloading the image from the maker's server. Keep the hub powered.";
    case "sending":
        return `Sending the image: ${otaPct(s)} %. Keep the device powered.`;
    case "done":
        if (s.reason === "same_version") return `The device already runs this version (${hex(s.file_version, 8)}).`;
        if (s.device_version === s.file_version) return `Updated: the device runs ${hex(s.file_version, 8)} now.`;
        return `The device has the whole image (${hex(s.file_version, 8)}) and restarts with it.`;
    case "failed":
        if (s.reason === "device_status") {
            return "The device refused the image: " +
                   (DEVICE_STATUS[s.device_status] || `status ${hex(s.device_status, 2)}`) + ". It keeps its firmware.";
        }
        if (s.reason === "device_newer") {
            return `The device runs ${hex(s.device_version, 8)}, newer than this file (${hex(s.file_version, 8)}). ` +
                   "It keeps its firmware: the hub does not install older versions.";
        }
        if (FAILED[s.reason]) return FAILED[s.reason];
        return ERRORS[s.reason] ? `${ERRORS[s.reason]} The device keeps its firmware.` : `The update failed (${s.reason || "no reason given"}).`;
    case "cancelled":
        return "Cancelled. The device keeps its firmware.";
    default:
        return "";
    }
}

// How long ago, from seconds.
export function otaAgo(s) {
    const n = Math.max(0, Math.floor(Number(s) || 0));
    if (n < 60) return "just now";
    if (n < 3600) return `${Math.floor(n / 60)} min ago`;
    if (n < 86400) return `${Math.floor(n / 3600)} h ago`;
    return `${Math.floor(n / 86400)} days ago`;
}

// One line for the last look at the maker's list (device.ota.get `check`: {state, reason?, age_s?}).
export function otaCheckText(c) {
    if (!c || c.state === "idle" || !c.state) return "";
    if (c.state === "checking") return "Checking the maker's list…";
    if (c.state === "failed") return ERRORS[c.reason] || `The check failed (${c.reason || "no reason given"}).`;
    return c.age_s != null ? `Checked ${otaAgo(c.age_s)}.` : "Checked.";
}

// One line for why the last "Update to" did not begin (device.ota.get `update_start`: {queued, reason}): the update worker
// refused it after the hub had said ok, or the download failed. Empty while it is queued or when there is nothing to say.
export function otaStartText(u) {
    const code = u && !u.queued && u.reason;
    if (!code) return "";
    return `The update did not start. ${FAILED[code] || ERRORS[code] || code}`;
}

// The policy form as the hub holds it (what Save sends while nothing is edited). A window that ends at the end of the day
// stays "24:00" here: a time input cannot show it (otaInputTime), and a re-save must not turn it into 00:00.
export const OTA_WINDOW = { start: "02:00", end: "05:00" };   // what Automatic starts from: a night window
export const otaForm = (o) => ({ policy: o.policy, start: o.start || OTA_WINDOW.start, end: o.end || OTA_WINDOW.end });
export const otaInputTime = (t) => (t === "24:00" ? "00:00" : t);

// A 32-bit OTA file version as the card shows it.
export const otaHex = (n) => hex(n, 8);
