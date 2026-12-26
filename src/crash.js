// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Info › Last crash: the card's rows from the hub's `system.crash.get` reply. Only i18n is imported, so `npm test` can load it.
// The hub decides what a crash is; this only words it.

import { t } from "./i18n.js";

/** Rows [label, value] of a stored crash `c` ({present:true, task, pc, cause, elf, fresh}); a field the hub left out shows "—". */
export function crashRows(c) {
    return [
        [t("Cause"), c.cause || "—"],
        [t("Task"), c.task || "—"],
        ["PC", c.pc || "—"],
        [t("Firmware (ELF id)"), c.elf || "—"],
        [t("When##crash"), c.fresh ? t("From this boot") : t("Older##crash")],
    ];
}
