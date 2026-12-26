// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Backup and restore of what you build on a hub: device names, rules, Lua
// scripts and collections. It runs over the ordinary API calls, so it works
// the same on every ZHAC firmware. Not included: the Zigbee network itself
// (keys, PAN id — devices re-pair on a new radio) and settings that hold
// credentials (MQTT broker URL, passwords).
import { call } from "../ws/client.js";
import { writeScript } from "./scripts.js";
import { restoreBody, fullBackupError, fullBackupName, uploadRestore } from "../full_backup.js";
import { renameDevice } from "./devices.js";
import { importJson } from "../network_import.js";
import { t } from "../i18n.js";

export { describeBackup, NOT_IN_BACKUP } from "../backup_preview.js";

import { BACKUP_FORMAT } from "../backup_preview.js";
export { BACKUP_FORMAT };
const rows = (d, key) => (Array.isArray(d) ? d : (d?.[key] || []));
const lc = (s) => String(s || "").toLowerCase();

export async function createBackup(status = {}) {
    const [devices, rules, scripts, groups] = await Promise.all([
        call("device.list"), call("rule.list"), call("script.list"), call("group.list"),
    ]);
    const bodies = [];
    for (const s of rows(scripts, "scripts")) {
        const r = await call("script.read", { name: s.name });
        bodies.push({ name: s.name, src: typeof r?.src === "string" ? r.src : "" });
    }
    return {
        zhac_backup: BACKUP_FORMAT,
        created: new Date().toISOString(),
        firmware: status.fw_version || status.fw || "",
        hub: status.hostname || "",
        devices: rows(devices, "devices").map((d) => ({ ieee: d.ieee, name: d.name || d.friendly || "" })),
        rules: rows(rules, "rules").map((r) => ({ name: r.name || "", dsl: r.dsl || "", enabled: r.enabled !== false })),
        scripts: bodies,
        collections: rows(groups, "groups").map((g) => ({
            name: g.name,
            members: (g.members || []).map((m) => ({ ieee: m.ieee, ep: m.ep || 1 })),
        })),
    };
}

export function downloadJson(obj, filename) {
    saveBlob(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }), filename);
}

function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Merge a backup into this hub: renames devices that are paired here, adds
// or updates rules and collections by name, writes scripts. Never deletes.
// Returns counts plus a list of what was skipped and why.
export async function restoreBackup(b) {
    if (!b || b.zhac_backup !== BACKUP_FORMAT) throw new Error(t("This is not a ZHAC backup file."));
    const out = { names: 0, rules: 0, scripts: 0, collections: 0, skipped: [] };
    const paired = new Set(rows(await call("device.list"), "devices").map((d) => lc(d.ieee)));

    for (const d of b.devices || []) {
        if (!d.name) continue;
        if (!paired.has(lc(d.ieee))) { out.skipped.push(t("{name}: not paired on this hub", { name: d.name })); continue; }
        try { await renameDevice(d.ieee, d.name); out.names++; }
        catch (e) { out.skipped.push(`${d.name}: ${e.message}`); }
    }

    // Recipes give several rules one name and the hub allows it, so each hub rule is used for one saved rule only:
    // exact copies first, then by name. An unnamed rule has no name to go by and only matches its own text.
    let here = rows(await call("rule.list"), "rules");
    const used = new Set();
    const claim = (list, fits) => {
        const hit = list.find((x) => !used.has(x.id) && fits(x));
        if (hit) used.add(hit.id);
        return hit?.id;
    };
    const todo = (b.rules || []).map((r) => ({ r, id: claim(here, (x) => x.name === r.name && x.dsl === r.dsl) }));
    for (const it of todo) if (it.id == null && it.r.name) it.id = claim(here, (x) => x.name === it.r.name);
    const before = new Set(here.map((x) => x.id));
    const done = [];
    for (const it of todo) {
        const r = it.r;
        try {
            if (it.id != null) await call("rule.update", { id: it.id, name: r.name, dsl: r.dsl });
            // A hub that takes `enabled` creates an Off rule Off, never live; an older
            // one ignores it and the pass below switches it off (review 2026-10-28 R-08).
            else {
                it.id = (await call("rule.create", { name: r.name, dsl: r.dsl, enabled: r.enabled !== false }))?.id;
                if (it.id != null) used.add(it.id);
            }
            done.push(it);
            out.rules++;
        } catch (e) { out.skipped.push(t('rule "{name}": {error}', { name: r.name, error: e.message })); }
    }
    here = rows(await call("rule.list"), "rules");      // updated rules, and older hubs' new ones: apply the saved state
    for (const it of done) {                            // an older hub does not say which id it created
        it.id ??= claim(here, (x) => !before.has(x.id) && x.name === it.r.name && x.dsl === it.r.dsl);
        const now = here.find((x) => x.id === it.id);
        const want = it.r.enabled !== false;
        if (now && (now.enabled !== false) !== want) {
            try { await call("rule.enable", { id: now.id, enabled: want }); } catch (_) { /* reported above */ }
        }
    }

    for (const s of b.scripts || []) {
        try { await writeScript(s.name, s.src); out.scripts++; }
        catch (e) { out.skipped.push(t('script "{name}": {error}', { name: s.name, error: e.message })); }
    }

    let groups = rows(await call("group.list"), "groups");
    for (const g of b.collections || []) {
        try {
            let id = groups.find((x) => x.name === g.name)?.id;
            if (id == null) {
                const r = await call("group.create", { name: g.name });
                id = r?.id ?? r?.group?.id;
                if (id == null) {
                    groups = rows(await call("group.list"), "groups");
                    id = groups.find((x) => x.name === g.name)?.id;
                }
            }
            if (id == null) throw new Error(t("the hub did not return its id"));
            const members = (g.members || []).filter((m) => paired.has(lc(m.ieee)));
            await call("group.update", { id, members });
            out.collections++;
        } catch (e) { out.skipped.push(t('collection "{name}": {error}', { name: g.name, error: e.message })); }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Full backup (wired hubs that report full_backup): the hub encrypts and
// decrypts; the page carries the bytes. Helpers and error words: full_backup.js.
// ---------------------------------------------------------------------------
function hubHeaders(type) {
    const headers = { "Content-Type": type, "Cache-Control": "no-store" };
    try { const tok = localStorage.getItem("zhac_token"); if (tok) headers["X-Api-Key"] = tok; } catch (_) {}
    return headers;
}

async function postHub(path, type, body) {
    const r = await fetch(path, { method: "POST", headers: hubHeaders(type), body, cache: "no-store" });
    if (!r.ok) throw new Error(fullBackupError(await r.json().catch(() => null), r.status));
    return r;
}

// Saves the file; resolves once all of it arrived (a cut-off download rejects).
export async function downloadFullBackup(password) {
    const r = await postHub("/api/backup/full", "application/json", JSON.stringify({ password }));
    const blob = await r.blob();
    saveBlob(blob, fullBackupName(r.headers.get("Content-Disposition")));
    return blob.size;
}

// The hub checks and stages the file as it arrives (onProgress: 0..1), then restarts to put it in place.
export function restoreFullBackup(file, password, onProgress) {
    return uploadRestore(restoreBody(password, file), hubHeaders("application/octet-stream"), onProgress);
}

// ---------------------------------------------------------------------------
// Move a network here (network_import.js builds the file and checks its size):
// the hub checks it (preview), then stores it and restarts (apply). Its 400/409
// {"error"} codes in words: full_backup.js. The file holds the network key:
// never logged, never displayed.
// ---------------------------------------------------------------------------
export async function previewNetworkImport(imp) {
    return (await postHub("/api/network/import/preview", "application/json", importJson(imp))).json();
}

// Resolves once the hub accepted the import (202); it restarts right after.
export async function applyNetworkImport(imp) {
    await postHub("/api/network/import/apply", "application/json", `{"confirm":"IMPORT","import":${importJson(imp)}}`);
}

// This hub's own network as the open coordinator backup (zigpy format; z2m and ZHA read it). It holds the network key.
export async function downloadNetworkBackup(hostname) {
    const r = await fetch("/api/network/backup?confirm=1", { headers: hubHeaders("application/json"), cache: "no-store" });
    if (!r.ok) throw new Error(fullBackupError(await r.json().catch(() => null), r.status));
    saveBlob(await r.blob(), `zhac-network-backup-${hostname || "hub"}-${new Date().toISOString().slice(0, 10)}.json`);
}

// The hub's last core dump (Info › Last crash) as a file named for the crash `id`; the hub answers 404 {"error":"no_dump"} when none is stored.
export async function downloadCoredump(id) {
    const r = await fetch("/api/system/coredump", { headers: hubHeaders("application/octet-stream"), cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 404 ? t("no crash dump is stored on the hub") : fullBackupError(await r.json().catch(() => null), r.status));
    saveBlob(await r.blob(), `zhac-coredump-${id}.bin`);
}

// The hub's uptime in seconds from the public /api/status; null while it does not answer.
export async function hubUptime() {
    try {
        const r = await fetch("/api/status", { cache: "no-store", signal: AbortSignal.timeout(3000) });
        return (await r.json()).uptime_s ?? null;
    } catch (_) { return null; }
}
