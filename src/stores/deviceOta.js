// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Zigbee device firmware update, on hubs that report device_ota (research 2026-11-18 C2): the hub's REST calls for the file
// upload and Cancel, and its WebSocket commands (R10) for what it knows of the device's firmware, the update check, "Update to"
// and the policy. Words for its states and errors: ../device_ota.js.
import { otaError } from "../device_ota.js";
import { call } from "../ws/client.js";

function headers(type) {
    const h = { "Cache-Control": "no-store" };
    if (type) h["Content-Type"] = type;
    try { const t = localStorage.getItem("zhac_token"); if (t) h["X-Api-Key"] = t; } catch (_) {}
    return h;
}

async function hub(path, init) {
    const r = await fetch(path, { cache: "no-store", ...init });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(otaError(j, r.status));
    return j;
}

// The hub checks the file, holds it and tells the device; resolves with {manuf, image_type, file_version, size}.
export const otaUpload = (ieee, file) =>
    hub(`/api/device/ota?ieee=${encodeURIComponent(ieee)}`,
        { method: "POST", headers: headers("application/octet-stream"), body: file });

// Resolves with the state after the cancel.
export const otaCancel = () => hub("/api/device/ota/cancel", { method: "POST", headers: headers() });

// A WebSocket command: rejects with the hub's code in words.
async function ws(cmd, args) {
    try { return await call(cmd, args); }
    catch (e) { throw new Error(otaError({ error: e.message })); }
}

// What the hub knows of the device's firmware (current, available, check, policy) and the update it runs (session, or null).
export const otaGet = (ieee) => ws("device.ota.get", { ieee });

// Resolve when queued: the answer shows in otaGet's `check` (and `session` after otaStart).
export const otaCheck = (ieee) => ws("device.ota.check", { ieee });
export const otaStart = (ieee) => ws("device.ota.start", { ieee });

// policy "manual", or "auto" with the window as "HH:MM" strings (the hub converts and judges them).
export const otaPolicySet = (ieee, policy, start, end) =>
    ws("device.ota.policy.set", policy === "auto" ? { ieee, policy, start, end } : { ieee, policy });
