// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Move a Zigbee network to this hub (R2): turns the files of a Zigbee2MQTT or ZHA install into the hub's
// "zhac-network-import" v1 JSON. Parsing and shaping only; the hub validates every field again. The files hold the
// network key: nothing here logs it, and it must never reach the UI (the REST calls: stores/backup.js).

import { t, tn, msg } from "./i18n.js";

const int = (v) => (Number.isInteger(v) ? v : null);
const str = (v) => (typeof v === "string" && v ? v : undefined);
// Drops the keys that have no value (the hub reads an absent key as "unknown").
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

// `n` lower-case hex digits, most significant first, from "0x…", "AB:CD…" or plain hex; with `pad`, 1 to `n` digits
// left-padded to `n` (herdsman writes the PAN id and NWK addresses unpadded: "a62"). null if it is not that.
function hex(s, n, pad = false) {
    const h = typeof s === "string" ? s.trim().toLowerCase().replace(/^0x/, "").replace(/:/g, "") : "";
    return /^[0-9a-f]+$/.test(h) && (pad ? h.length <= n : h.length === n) ? h.padStart(n, "0") : null;
}
const ieeeOf = (s) => hex(s, 16);
// The same 8 bytes the other way round.
const flip = (h) => h.match(/../g).reverse().join("");
// What is not a device: the coordinator itself, and IEEE 0 / all F (the hub refuses both).
const notADevice = (ieee, coordinator) => ieee === coordinator || /^(0+|f+)$/.test(ieee);
// A device's NWK address (hex text, or a number in database.db); null when unknown or outside the hub's 0001..fff7.
function nwkOf(v) {
    const h = hex(Number.isInteger(v) && v >= 0 ? v.toString(16) : v, 4, true);
    return h && h >= "0001" && h <= "fff7" ? h : null;
}

// The open coordinator backup (zigpy's format): z2m's coordinator_backup.json, and what ZHA's "Download backup" saves.
// -> {network, devices: [{ieee, nwk, is_child}] (one per IEEE, nwk null when not known), ezsp, created?}; throws
// Error(readable text) when it is not one. Addresses in the file's byte order: buildImport puts them right. `ezsp`:
// herdsman wrote it for an EZSP radio (ember or the old ezsp adapter), whose byte order needs database.db.
export function parseOpenBackup(text) {
    let j;
    try { j = JSON.parse(text); }
    catch (_) { throw new Error(t("The backup file is not valid JSON")); }
    const nk = j?.network_key;
    const network = {
        coordinator_ieee: ieeeOf(j?.coordinator_ieee),
        pan_id: hex(j?.pan_id, 4, true),
        extended_pan_id: hex(j?.extended_pan_id, 16),
        channel: int(j?.channel),
        nwk_update_id: j?.nwk_update_id === undefined ? 0 : int(j.nwk_update_id),
        network_key: hex(nk?.key, 32),
        network_key_seq: nk?.sequence_number === undefined ? 0 : int(nk.sequence_number),
        nwk_frame_counter: int(nk?.frame_counter),
    };
    for (const k in network)
        if (network[k] === null) throw new Error(t('This is not a coordinator backup: "{field}" is missing or not valid', { field: k }));

    // Each IEEE once; a row with a known NWK address wins over one without.
    const rows = new Map();
    for (const d of Array.isArray(j.devices) ? j.devices : []) {
        const ieee = ieeeOf(d?.ieee_address);
        const nwk = nwkOf(d?.nwk_address);
        if (ieee && (!rows.has(ieee) || (nwk && !rows.get(ieee).nwk))) rows.set(ieee, { ieee, nwk, is_child: d.is_child === true });
    }

    // herdsman writes internal.date, zigpy internal.creation_time; ISO 8601, UTC when it names no zone.
    const internal = j.metadata?.internal;
    const iso = internal?.date ?? internal?.creation_time;
    const ms = typeof iso === "string" ? Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : iso + "Z") : NaN;
    // zigpy writes stack_specific.ezsp too, but in its usual order: only herdsman's ezspVersion counts.
    const ezsp = /^zigbee-herdsman/.test(j.metadata?.source) && internal?.ezspVersion != null;
    return { network, devices: [...rows.values()], ezsp, ...(ms > 0 ? { created: Math.floor(ms / 1000) } : {}) };
}

// z2m's powerSource text -> the import's word.
const powerSource = (s) => (/^battery$/i.test(s) ? "battery" : /^mains/i.test(s) ? "mains" : "unknown");

const clusterList = (a) => (Array.isArray(a) ? a.filter((c) => Number.isInteger(c) && c >= 0 && c <= 0xFFFF) : []);

// z2m's endpoints {"<ep>": {epId, profId, devId, inClusterList, outClusterList}} -> the import's list. The hub takes
// endpoints 1..240 (the GreenPower proxy endpoint 242 that Hue bulbs list would make it refuse the whole file), and
// at most 8 of them per device.
function endpoints(eps) {
    if (!eps || typeof eps !== "object") return [];
    return Object.entries(eps)
        .map(([k, e]) => tidy({ ep: int(e?.epId ?? Number(k)), profile: int(e?.profId), device_id: int(e?.devId),
                                in: clusterList(e?.inClusterList), out: clusterList(e?.outClusterList) }))
        .filter((e) => e.ep >= 1 && e.ep <= 240)
        .sort((a, b) => a.ep - b.ep)
        .slice(0, 8);   // the hub refuses the whole file for a device with more
}

// z2m's database.db: one JSON object per line. -> {coordinator: its IEEE (undefined if it has none), devices: Map
// ieee -> {type, nwk?, manufacturer?, manufacturer_code?, model?, power_source, endpoints}} (routers and end devices;
// groups, other types and lines that do not parse are skipped). IEEEs are most significant byte first ("0x…").
export function parseZ2mDatabase(text) {
    const devices = new Map();
    let coordinator, lines = 0, parsed = 0;
    for (const line of String(text).split(/\r?\n/)) {
        if (!line.trim()) continue;
        lines++;
        let o;
        try { o = JSON.parse(line); } catch (_) { continue; }
        parsed++;
        const type = o?.type === "Router" ? "router" : o?.type === "EndDevice" ? "end_device" : null;
        const ieee = ieeeOf(o?.ieeeAddr);
        if (o?.type === "Coordinator" && ieee) coordinator ??= ieee;
        if (!type || !ieee) continue;
        devices.set(ieee, tidy({ type, nwk: nwkOf(o.nwkAddr), manufacturer: str(o.manufName), manufacturer_code: int(o.manufId),
                                 model: str(o.modelId), power_source: powerSource(o.powerSource), endpoints: endpoints(o.endpoints) }));
    }
    if (lines && !parsed) throw new Error(t("This is not a Zigbee2MQTT database.db (it holds one JSON object per line)"));
    return { coordinator, devices };
}

// A YAML scalar (the rest of a `friendly_name:` line): quoted, or plain with a trailing comment.
function scalar(s) {
    if (s[0] === "'") { const m = /^'((?:[^']|'')*)'/.exec(s); return m && m[1].replace(/''/g, "'"); }
    if (s[0] === '"') {
        const m = /^"(?:[^"\\]|\\.)*"/.exec(s);
        try { return m && JSON.parse(m[0]); } catch (_) { return m && m[0].slice(1, -1); }
    }
    return /^[>|&*]/.test(s) ? null : s.replace(/\s+#.*$/, "");   // folded text and anchors: not read
}

// configuration.yaml's (or devices.yaml's) device entries: `'0x…':` keys, quoted either way or bare, each with a
// `friendly_name:` below it. -> Map ieee -> name; empty when the file has none (e.g. `devices: devices.yaml`).
// No YAML parser: z2m writes this block in one plain shape, and group members are `- 0x…` list items, not keys.
export function parseZ2mNames(yamlText) {
    const names = new Map();
    const lines = String(yamlText).split(/\r?\n/);
    lines.forEach((line, i) => {
        const k = /^(\s*)(?:'(0x[0-9a-f]+)'|"(0x[0-9a-f]+)"|(0x[0-9a-f]+))\s*:\s*(?:#.*)?$/i.exec(line);
        const ieee = k && ieeeOf(k[2] || k[3] || k[4]);
        if (!ieee) return;
        for (const l of lines.slice(i + 1)) {
            if (!l.trim() || /^\s*#/.test(l)) continue;
            if (l.search(/\S/) <= k[1].length) return;   // the entry ended without a name
            const m = /^\s*friendly_name\s*:\s*(.*?)\s*$/.exec(l);
            if (m) { const name = scalar(m[1]); if (name) names.set(ieee, name); return; }
        }
    });
    return names;
}

// The import JSON v1 and how many devices it leaves out: {imp, noNwk, nwkTaken}. `backup`: parseOpenBackup's result;
// `db` / `names`: parseZ2mDatabase's and parseZ2mNames' (absent for ZHA, which only has the backup: a child of the
// coordinator is then taken for an end device, the rest for routers, and the hub identifies each device when it next
// sends something). Throws Error(readable text) when the files do not go together.
//
// Byte order, as herdsman writes it: Z-Stack and deCONZ most significant byte first, as the import wants; ember the
// coordinator's and the devices' IEEEs reversed; ember and the old ezsp adapter the extended PAN in raw EZSP order,
// reversed too. database.db's coordinator (most significant first) decides: the backup's as it is, or reversed (then
// every IEEE is); anything else is another network. An EZSP backup without it is refused. zigpy (ZHA) writes most
// significant first throughout, with stack_specific.ezsp too.
//
// Devices: the backup's rows, then the routers and end devices only database.db knows (an ember or deCONZ backup lists
// none, or none with an address), one per IEEE; never the coordinator, IEEE 0 or all F (the hub refuses them). The
// NWK is the backup row's, else database.db's. Left out: a device with neither (noNwk), and one whose NWK a device
// before it took (nwkTaken); the backup rows' own addresses go first.
export function buildImport({ source, backup, db, names }) {
    const network = { ...backup.network };
    let rows = backup.devices;
    const coordinator = db?.coordinator;
    if (coordinator && coordinator !== network.coordinator_ieee) {
        if (coordinator !== flip(network.coordinator_ieee))
            throw new Error(t("These files are from different networks: the coordinator in database.db is not the backup's. Pick both from the same Zigbee2MQTT data folder."));
        network.coordinator_ieee = coordinator;
        rows = rows.map((r) => ({ ...r, ieee: flip(r.ieee) }));
    }
    if (backup.ezsp) {
        if (!coordinator) throw new Error(t("This backup comes from an ember or ezsp adapter: pick database.db from the same Zigbee2MQTT data folder too. The hub needs it to read the backup's addresses the right way round and to find each device's network address."));
        network.extended_pan_id = flip(network.extended_pan_id);
    }

    const details = db?.devices || new Map();
    const row = new Map(rows.map((r) => [r.ieee, r]));
    const all = [...new Set([...row.keys(), ...details.keys()])].filter((i) => !notADevice(i, network.coordinator_ieee));
    const taken = new Set();
    let noNwk = 0, nwkTaken = 0;
    const devices = [];
    for (const ieee of [...all.filter((i) => row.get(i)?.nwk), ...all.filter((i) => !row.get(i)?.nwk)]) {
        const nwk = row.get(ieee)?.nwk || details.get(ieee)?.nwk;
        if (!nwk) { noNwk++; continue; }
        if (taken.has(nwk)) { nwkTaken++; continue; }
        taken.add(nwk);
        const d = details.get(ieee) || {};
        devices.push(tidy({ ieee, nwk, name: names?.get(ieee), type: d.type || (row.get(ieee)?.is_child ? "end_device" : "router"),
                            manufacturer: d.manufacturer, manufacturer_code: d.manufacturer_code, model: d.model,
                            power_source: d.power_source || "unknown", endpoints: d.endpoints || [] }));
    }
    return { imp: tidy({ format: "zhac-network-import", version: 1, source, created: backup.created, network, devices }), noNwk, nwkTaken };
}

// Said after Check: the devices that will have to be paired again. Counts only.
export function leftOutHints(noNwk, nwkTaken) {
    const hints = [];
    if (noNwk) hints.push(tn(noNwk, "1 device has no known network address and is left out; pair it again after the import.",
        "{n} devices have no known network address and are left out; pair them again after the import."));
    if (nwkTaken) hints.push(tn(nwkTaken, "1 device has the same network address as another device and is left out; pair it again after the import if it is still in use.",
        "{n} devices have the same network address as another device and are left out; pair them again after the import if they are still in use."));
    return hints;
}

// The import as the request body, refused here (with the way out) when it is over the hub's cap: zb_import_core.h
// kMaxJson, bytes. Only a Z-Stack backup can do without database.db (see buildImport).
const IMPORT_MAX_BYTES = 256 * 1024;
export function importJson(imp) {
    const body = JSON.stringify(imp);
    if (new Blob([body]).size > IMPORT_MAX_BYTES)
        throw new Error(t("This network is too big for the hub's import (over 256 KiB). For a Zigbee2MQTT backup from a Z-Stack adapter, check it again without database.db: the devices then come without their details, and the hub identifies each when it next sends something."));
    return body;
}

// The hub's preview warnings are codes (zb_import_core.cpp, preview_json); these are what they mean.
const WARNINGS = {
    clusters_cut: msg("Some endpoints list more clusters than the hub can store; the extra clusters are left out."),
    names_cut: msg("Some device names are longer than the hub keeps (29 bytes) and are cut."),
    no_endpoints: msg("Some devices come without endpoints; the hub identifies them when they next send something. If one stays unidentified, wake it and press Re-interview on its page."),
};
export const warningText = (code) => (Object.hasOwn(WARNINGS, code) ? t(WARNINGS[code]) : String(code));
