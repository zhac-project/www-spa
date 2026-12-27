// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The restore preview: what a backup file holds and what it never does, in
// the words the confirm dialog shows. Only i18n.js is imported, so `npm test` can load it.
import { t, tn, msg } from "./i18n.js";

export const BACKUP_FORMAT = 1;
const lc = (s) => String(s || "").toLowerCase();

// What a backup holds and what it does not, in the words the confirm
// dialog shows before a restore. `paired` = IEEEs on this hub, to say which
// saved names would be skipped. Pure: unit-tested in test/backup.test.mjs.
export const NOT_IN_BACKUP =
    msg("Not in a backup: the Zigbee network itself (keys, PAN id, paired devices), the admin password and API token, the MQTT password and, on a Wi-Fi hub, the Wi-Fi password.");

export function describeBackup(b, paired = []) {
    if (!b || b.zhac_backup !== BACKUP_FORMAT) throw new Error(t("This is not a ZHAC backup file."));
    const have = new Set((paired || []).map(lc));
    const names = (b.devices || []).filter((d) => d.name);
    const missing = names.filter((d) => !have.has(lc(d.ieee))).map((d) => d.name);
    const rules = b.rules || [];
    const made = { date: (b.created || "").slice(0, 10) || t("on an unknown date"), hub: b.hub || "?", firmware: b.firmware };
    const lines = [
        b.firmware ? t('Made {date} on "{hub}" (firmware {firmware}).', made) : t('Made {date} on "{hub}".', made),
        t("Contains {names}, {rules} ({enabled} enabled), {scripts}, {collections}.", {
            names: tn(names.length, "{n} device name", "{n} device names"),
            rules: tn(rules.length, "{n} rule", "{n} rules"),
            enabled: rules.filter((r) => r.enabled !== false).length,
            scripts: tn((b.scripts || []).length, "{n} script", "{n} scripts"),
            collections: tn((b.collections || []).length, "{n} collection", "{n} collections"),
        }),
    ];
    if (missing.length) {
        const list = missing.slice(0, 5).join(", ") + (missing.length > 5 ? ", …" : "");
        lines.push(tn(missing.length, "{n} named device is not paired on this hub and will be skipped: {list}. Pair them, then restore again.",
                      "{n} named devices are not paired on this hub and will be skipped: {list}. Pair them, then restore again.", { list }));
    }
    lines.push(t("Names, rules, scripts and collections are added or updated by name. Nothing is deleted."));
    lines.push(t(NOT_IN_BACKUP));
    return lines;
}

