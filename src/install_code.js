// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Devices › Install code: the arguments of WS `zigbee.install_code.add`. The page sends what was typed, trimmed; the
// hub parses the code (hex with its CRC, or a QR text), checks it and says what is wrong. Nothing is judged here.

import { t } from "./i18n.js";

// {code, ieee, fixCrc} -> {args} to send, or {error} when nothing was typed. `ieee` and `fix_crc` go only when set.
export function installCodeArgs({ code, ieee, fixCrc } = {}) {
    const text = String(code ?? "").trim();
    if (!text) return { error: t("Enter the install code") };
    const args = { code: text };
    const addr = String(ieee ?? "").trim();
    if (addr) args.ieee = addr;
    if (fixCrc) args.fix_crc = true;
    return { args };
}
