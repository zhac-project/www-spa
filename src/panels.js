// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Wall panels: the hub's /api/panels calls. The hub checks what it gets and refuses with an error word; its text
// is here. "add" and "token" answer with the panel's token, every other operation with the new state, as the GET does.
import { rest } from "./rest.js";
import { t, msg } from "./i18n.js";

export const loadPanels = () => rest("GET", "/api/panels");
// enable {on}, add {name, devices}, update {id, name, devices}, remove {id}, token {id}
export const panelsDo = (op, args) => rest("POST", "/api/panels", { op, ...args });

export const panelUrl = (s) => `ws://${s.ip}:${s.port}`;

export const has = (list, ieee) => list.some((x) => x.toLowerCase() === ieee.toLowerCase());

// The rows of a panel's device list: what is chosen first, then by name.
export function panelRows(devices, chosen) {
    const rows = devices.map((d) => ({ ieee: d.ieee, label: d.name || d.ieee, on: has(chosen, d.ieee) }));
    for (const c of chosen) if (!has(devices.map((d) => d.ieee), c)) rows.push({ ieee: c, label: c, on: true, gone: true });
    return rows.sort((a, b) => b.on - a.on || a.label.localeCompare(b.label));
}

const ERRORS = new Map(Object.entries({
    bad_name: msg("A panel's name is 1 to 32 characters"),
    too_many_devices: msg("Too many devices for one panel"),
    full: msg("The hub takes no more panels"),
    not_found: msg("This panel is not in the list any more"),
    not_saved: msg("The hub could not save it"),
    failed: msg("The hub could not do it. Try again."),
    safe_mode: msg("Not available: the hub is in safe mode"),
}));
export const panelError = (word) => (ERRORS.has(word) ? t(ERRORS.get(word)) : word);
