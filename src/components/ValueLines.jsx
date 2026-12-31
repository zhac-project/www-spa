// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Device page › States: ready lines for a value of this device, each with a copy button.
import { useState } from "preact/hooks";
import { devices } from "../stores/devices.js";
import { status } from "../stores/status.js";
import { showToast } from "../stores/ui.js";
import { copyText } from "../utils/clipboard.js";
import { lineKeys, valueLines } from "../value_lines.js";
import { t, tx } from "../i18n.js";

export function ValueLines({ d }) {
    const keys = lineKeys(d);
    const [picked, setPicked] = useState(null);
    if (!keys.length) return null;
    const key = keys.includes(picked) ? picked : keys[0];
    const hub = status.value || {};
    const lines = valueLines(d, key, {
        root: hub.mqtt_enabled ? hub.mqtt_root_topic || "zhac" : null, perKey: !!hub.ha_discovery,
        names: devices.value.map((x) => x.name),
    });
    async function copy(text) {
        const ok = await copyText(text);
        showToast(ok ? t("Copied") : t("Copy failed"), ok ? "ok" : "err");
    }
    return (
        <details class="value-lines">
            <summary>{t("Ready lines for a rule, a script, MQTT")}</summary>
            <label>{t("Value")}{" "}
                <select value={key} onChange={(e) => setPicked(e.currentTarget.value)}>
                    {keys.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
            </label>
            <dl>
                {lines.map((l) => (
                    <div key={l.id}>
                        <dt>{t(l.label)}</dt>
                        <dd>
                            <pre translate="no">{l.text}</pre>
                            <button type="button" class="small" aria-label={`${t("Copy")}: ${t(l.label)}`} onClick={() => copy(l.text)}>{t("Copy")}</button>
                        </dd>
                    </div>
                ))}
            </dl>
            <p class="field-hint">{tx("The lines hold the value of this moment: change it to yours. In a script, and in {value}, a decimal reading such as 21.5 arrives as 2150.",
                { value: <code>%value%</code> })}</p>
        </details>
    );
}
