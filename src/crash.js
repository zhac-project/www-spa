// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Info › Last crash: the card's rows from the hub's `system.crash.get` reply. No imports, so `npm test` can load it.
// The hub decides what a crash is; this only words it.

/** Rows [label, value] of a stored crash `c` ({present:true, task, pc, cause, elf, fresh}); a field the hub left out shows "—". */
export function crashRows(c) {
    return [
        ["Cause", c.cause || "—"],
        ["Task", c.task || "—"],
        ["PC", c.pc || "—"],
        ["Firmware (ELF id)", c.elf || "—"],
        ["When", c.fresh ? "From this boot" : "Older"],
    ];
}
