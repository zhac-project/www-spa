// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The full backup (wired hubs that report `full_backup`): the whole hub as one file the hub encrypts with a
// password, and restores from. The page only carries bytes; these are its pure helpers (fetches: stores/backup.js).

import { t, msg } from "./i18n.js";

// POST /api/backup/restore's body: u16 LE password length, the password as UTF-8, the file.
export function restoreBody(password, file) {
    const pw = new TextEncoder().encode(password);
    return new Blob([new Uint8Array([pw.length & 0xFF, pw.length >> 8]), pw, file]);
}

// The hub counts bytes (8 to 63), not characters.
export const passwordBytes = (password) => new TextEncoder().encode(password).length;

const ERRORS = {
    password_length:   msg("The password must be 8 to 63 bytes"),
    busy:              msg("The hub's storage kept changing; try again in a moment"),
    no_memory:         msg("The hub has not enough free memory right now: restart the hub, then try again"),
    partition_missing: msg("This hub's partition table lacks a storage partition"),
    not_a_backup:      msg("That file is not a ZHAC full backup"),
    wrong_password:    msg("Wrong password for this backup"),
    incomplete:        msg("The file is incomplete"),
    damaged:           msg("The file is damaged"),
    partitions_differ: msg("This hub's storage layout differs from the backup's"),
    other_kind:        msg("A board and a hub on Linux cannot take each other's full backup: the Zigbee network does not move between them. Restore a regular backup (above) for the names, rules and scripts, and pair the devices again"),
    newer_firmware:    msg("The backup comes from newer firmware: update this hub first"),
    on_trial:          msg("The hub is still checking its last firmware update: wait a few minutes"),
    update_running:    msg("A firmware update is running: wait for it to finish"),
    no_space:          msg("The backup does not fit the hub's spare firmware slot"),
    flash:             msg("Writing to the hub's flash failed"),
    crypto:            msg("The hub could not run the encryption"),
    // the network import and export (zb_import.cpp)
    restarting:          msg("The hub is restarting onto an imported network: wait a minute, then reload this page"),
    zigbee_not_running:  msg("Zigbee is not running on the hub right now: restart the hub, then try again"),
    confirm_required:    msg("The hub asked to confirm the download: reload this page and try again"),
    key_seq_unsupported: msg("This network's key was changed after it was made (key sequence above 0), and the hub cannot take over such a network yet: pair the devices to this hub instead"),
};

// The hub's JSON error reply in words.
export function fullBackupError(j, status) {
    const code = j && j.error;
    if (!code) return `HTTP ${status}`;
    const named = j.partition || j.fw;
    return (ERRORS[code] ? t(ERRORS[code]) : code) + (named ? ` (${named})` : "");
}

// The download's file name from its Content-Disposition, never one with a path in it.
export function fullBackupName(disposition) {
    const m = /filename="([^"/\\]+)"/.exec(disposition || "");
    return m && !m[1].startsWith(".") ? m[1] : "zhac-full.zhacbak";
}

// POST /api/backup/restore with the upload's progress (0..1): the hub decrypts and writes the file as it arrives, so
// that is the restore's progress (fetch() reports none for uploads).
export function uploadRestore(body, headers, onProgress, Xhr = globalThis.XMLHttpRequest) {
    return new Promise((resolve, reject) => {
        const x = new Xhr();
        x.open("POST", "/api/backup/restore");
        for (const k in headers) x.setRequestHeader(k, headers[k]);
        x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = () => {
            let j = null;
            try { j = JSON.parse(x.responseText); } catch (_) {}
            if (x.status >= 200 && x.status < 300) return resolve(j || {});
            reject(new Error(fullBackupError(j, x.status)));
        };
        x.onerror = () => reject(new Error(t("The connection to the hub broke")));
        x.send(body);
    });
}

// What the owner must know about an accepted restore, or null. The two flash layouts have scripts partitions of
// different sizes (2 MB with 6 MB firmware slots, 704 KB with 7 MB ones): across them the hub keeps its own scripts.
export function restoreNote(reply) {
    if (!reply || !reply.scripts_skipped) return null;
    return t("The Lua scripts are not restored: the backup comes from a hub with another flash layout, whose scripts partition has another size, so this hub keeps its own scripts. A regular backup (above) carries the scripts: restore one to bring them over.");
}

// The hub's uptime in seconds; null while it does not answer. It names it only to a caller with a good token, and a
// token that was good until now is refused once the hub runs on the backup's storage: up again, 0.
export async function askUptime(headers, get = fetch) {
    try {
        const r = await get("/api/status", { headers, cache: "no-store", signal: AbortSignal.timeout(3000) });
        return (await r.json()).uptime_s ?? 0;
    } catch (_) { return null; }
}

// After the hub accepted a restore: asks `probe` (the hub's uptime in seconds, null while it does not answer) every
// `everyMs` until the hub has booted since (an uptime shorter than the wait so far). False after `timeoutMs`.
export async function waitForRestart(probe, { sleep, now, everyMs = 2000, timeoutMs = 180000 }) {
    const t0 = now();
    for (;;) {
        const up = await probe();
        if (up != null && up * 1000 < now() - t0) return true;
        if (now() - t0 >= timeoutMs) return false;
        await sleep(everyMs);
    }
}
