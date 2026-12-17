// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Move a Zigbee network to this hub (R2): turns the files of a Zigbee2MQTT or ZHA install into the hub's
// "zhac-network-import" v1 JSON. Parsing and shaping only; the hub validates every field again. The files hold the
// network key: nothing here logs it, and it must never reach the UI (the REST calls: stores/backup.js).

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
// What is not a device: the coordinator itself, and IEEE 0 / all F (the hub refuses both).
const notADevice = (ieee, coordinator) => ieee === coordinator || /^(0+|f+)$/.test(ieee);
const nwkOf = (v) => hex(Number.isInteger(v) && v >= 0 ? v.toString(16) : v, 4, true);

// The open coordinator backup (zigpy's format): z2m's coordinator_backup.json, and what ZHA's "Download backup" saves.
// -> {network, devices: [{ieee, nwk, is_child}], skipped, created?}; throws Error(readable text) when it is not one.
// `skipped` counts the real devices left out for want of a known NWK address (they must be paired again).
export function parseOpenBackup(text) {
    let j;
    try { j = JSON.parse(text); }
    catch (_) { throw new Error("The backup file is not valid JSON"); }
    const nk = j?.network_key;
    const network = {
        coordinator_ieee: ieeeOf(j?.coordinator_ieee),
        pan_id: hex(j?.pan_id, 4, true),
        extended_pan_id: hex(j?.extended_pan_id, 16),
        channel: int(j?.channel),
        network_key: hex(nk?.key, 32),
        network_key_seq: nk?.sequence_number === undefined ? 0 : int(nk.sequence_number),
        nwk_frame_counter: int(nk?.frame_counter),
    };
    for (const k in network)
        if (network[k] === null) throw new Error(`This is not a coordinator backup: "${k}" is missing or not valid`);

    // A device without a known NWK address cannot be imported: left out and counted. Each IEEE once.
    const devices = [];
    const seen = new Set();
    const noNwk = new Set();
    for (const d of Array.isArray(j.devices) ? j.devices : []) {
        const ieee = ieeeOf(d?.ieee_address);
        const nwk = nwkOf(d?.nwk_address);
        if (!ieee) continue;
        if (!nwk) noNwk.add(ieee);
        else if (!seen.has(ieee)) { seen.add(ieee); devices.push({ ieee, nwk, is_child: d.is_child === true }); }
    }
    const skipped = [...noNwk].filter((i) => !seen.has(i) && !notADevice(i, network.coordinator_ieee)).length;

    // herdsman writes internal.date, zigpy internal.creation_time; ISO 8601, UTC when it names no zone.
    const iso = j.metadata?.internal?.date ?? j.metadata?.internal?.creation_time;
    const ms = typeof iso === "string" ? Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : iso + "Z") : NaN;
    return { network, devices, skipped, ...(ms > 0 ? { created: Math.floor(ms / 1000) } : {}) };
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

// z2m's database.db: one JSON object per line. -> Map ieee -> {type, manufacturer?, manufacturer_code?, model?,
// power_source, endpoints}. The coordinator, groups, other types and lines that do not parse are skipped.
export function parseZ2mDatabase(text) {
    const out = new Map();
    let lines = 0, parsed = 0;
    for (const line of String(text).split(/\r?\n/)) {
        if (!line.trim()) continue;
        lines++;
        let o;
        try { o = JSON.parse(line); } catch (_) { continue; }
        parsed++;
        const type = o?.type === "Router" ? "router" : o?.type === "EndDevice" ? "end_device" : null;
        const ieee = ieeeOf(o?.ieeeAddr);
        if (!type || !ieee) continue;
        out.set(ieee, tidy({ type, manufacturer: str(o.manufName), manufacturer_code: int(o.manufId), model: str(o.modelId),
                             power_source: powerSource(o.powerSource), endpoints: endpoints(o.endpoints) }));
    }
    if (lines && !parsed) throw new Error("This is not a Zigbee2MQTT database.db (it holds one JSON object per line)");
    return out;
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

// The import JSON v1. `backup`: parseOpenBackup's result; `details` / `names`: z2m's maps (absent for ZHA, which only has
// the backup: a child of the coordinator is then taken for an end device, the rest for routers, and the hub
// interviews them again). Rows the hub refuses outright (itself, IEEE 0 / all F, NWK outside 0001..fff7) are left out
// rather than failing the whole import. NWK strings are 4 lower-case hex digits, so they compare as numbers.
export function buildImport({ source, backup, details, names }) {
    const devices = backup.devices
        .filter((b) => !notADevice(b.ieee, backup.network.coordinator_ieee) && b.nwk >= "0001" && b.nwk <= "fff7")
        .map((b) => {
            const d = details?.get(b.ieee) || {};
            return tidy({ ieee: b.ieee, nwk: b.nwk, name: names?.get(b.ieee), type: d.type || (b.is_child ? "end_device" : "router"),
                          manufacturer: d.manufacturer, manufacturer_code: d.manufacturer_code, model: d.model,
                          power_source: d.power_source || "unknown", endpoints: d.endpoints || [] });
        });
    return tidy({ format: "zhac-network-import", version: 1, source, created: backup.created, network: { ...backup.network }, devices });
}

// How many devices z2m's database.db knows that the import does not carry (the backup does not list them).
export const notInBackup = (details, devices) => {
    const have = new Set(devices.map((d) => d.ieee));
    return details ? [...details.keys()].filter((i) => !have.has(i)).length : 0;
};

// Said after Check: the devices that will have to be paired again. Counts only.
export function leftOutHints(skipped, missing) {
    const hints = [];
    if (skipped) hints.push(skipped === 1
        ? "1 entry of the backup has no network address and is left out; that device must be paired again."
        : `${skipped} entries of the backup have no network address and are left out; those devices must be paired again.`);
    if (missing) hints.push(missing === 1
        ? "1 device in database.db is not in the backup; pair it again after the import."
        : `${missing} devices in database.db are not in the backup; pair them again after the import.`);
    return hints;
}

// The hub's preview warnings are codes (zb_import_core.cpp, preview_json); these are what they mean.
const WARNINGS = {
    key_seq: "The network key was rotated before; the hub keeps the key counter.",
    clusters_cut: "Some endpoints list more clusters than the hub can store; the extra clusters are left out.",
    names_cut: "Some device names are longer than the hub keeps (29 bytes) and are cut.",
    no_endpoints: "Some devices come without endpoints; the hub interviews them when they next talk to it (a battery device may need a button press).",
};
export const warningText = (code) => (Object.hasOwn(WARNINGS, code) ? WARNINGS[code] : String(code));
