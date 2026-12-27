// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Settings → Remote → "Log to cloud" (spec 2026-10-06 cloud logs §3.1): the level names and the copy. Only
// i18n.js is imported, so `npm test` can load it.

import { t, tn, msg, language } from "./i18n.js";

export const LOG_LEVELS = [
    { id: "errors", name: msg("Errors"), meaning: msg("Errors only.") },
    { id: "warnings", name: msg("Warnings"), meaning: msg("Warnings and errors.") },
    { id: "everything", name: msg("Everything"), meaning: msg("All lines, about 1–20 MB a day.") },
];

function levelName(id) {
    const name = LOG_LEVELS.find((l) => l.id === id)?.name;
    return name ? t(name) : t("Off##level");
}

/** The toast after a change: `toggled` = the switch itself moved (on or off), else a level was picked. */
export function levelToast(id, toggled) {
    if (id === "off") return t("Log to cloud off");
    const level = levelName(id);
    return toggled ? t("Log to cloud on · {level}", { level }) : t("Log to cloud: {level}", { level });
}

/** "Sent 12,345 lines · 0 dropped (since the hub started)", from remote.status log_sent / log_dropped. */
export function countersText(sent, dropped) {
    const s = Number(sent) || 0;
    const d = Number(dropped) || 0;
    const f = (n) => n.toLocaleString(language() === "en" ? "en-US" : language());
    return tn(s, "Sent {sent} line · {dropped} dropped (since the hub started)",
              "Sent {sent} lines · {dropped} dropped (since the hub started)", { sent: f(s), dropped: f(d) });
}
