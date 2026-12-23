// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Pure merge behind the attr.bulk push (stores/devices.js). attr.bulk carries
// an ARRAY of per-device entries `{ieee, lqi, last_seen, offline, weak, attrs}`
// (offline: the device was silent too long, see the hub's availability); several
// entries for one IEEE may come in one batch and fold in order. Returns the
// list unchanged when there is nothing to apply, else a new list in which only
// the touched rows are new objects (refs to the others stay stable).
export function mergeAttrBulk(list, entries) {
    if (!Array.isArray(entries) || entries.length === 0) return list;

    // First pass: one merged delta per device, keyed by lowercased IEEE.
    const updates = new Map();
    for (const a of entries) {
        if (!a || !a.ieee || !a.attrs) continue;
        const key = String(a.ieee).toLowerCase();
        const prev = updates.get(key);
        updates.set(key, {
            attrs:     { ...(prev?.attrs || {}), ...a.attrs },
            lqi:       a.lqi       != null ? a.lqi       : prev?.lqi,
            last_seen: a.last_seen != null ? a.last_seen : prev?.last_seen,
            offline:   a.offline   != null ? a.offline   : prev?.offline,
            weak:      a.weak      != null ? a.weak      : prev?.weak,   // R8: weak-link flag names
        });
    }
    if (updates.size === 0) return list;

    // Second pass: apply each merged delta to the matching row.
    return list.map(x => {
        const u = updates.get(String(x.ieee).toLowerCase());
        if (!u) return x;
        const row = {
            ...x,
            attrs:     { ...(x.attrs || {}), ...u.attrs },
            lqi:       u.lqi       != null ? u.lqi       : x.lqi,
            last_seen: u.last_seen != null ? u.last_seen : x.last_seen,
        };
        if (u.offline != null) row.offline = u.offline;
        if (u.weak != null) row.weak = u.weak;
        return row;
    });
}

// A device (a list row or a detail) without one of its values: the hub dropped it (the attr.removed push).
export function withoutAttr(d, key) {
    if (!d?.attrs || !Object.hasOwn(d.attrs, key)) return d;
    const { [key]: _, ...attrs } = d.attrs;
    return { ...d, attrs };
}

// A fresh device.list has rows with no `attrs` (the hub sends them only with device.get and the attr.bulk push): keep what the old
// rows had been told, IEEE case-insensitive, so a refresh (the Refresh button, a reconnect, the Add a device panel's poll) does
// not take the values away. Attrs the list itself carries win.
export function carryAttrs(old, fresh) {
    const had = new Map((old || []).filter((d) => d && d.attrs).map((d) => [String(d.ieee).toLowerCase(), d.attrs]));
    if (had.size === 0) return fresh;
    return fresh.map((d) => {
        const a = had.get(String(d?.ieee).toLowerCase());
        return a ? { ...d, attrs: { ...a, ...d.attrs } } : d;
    });
}
