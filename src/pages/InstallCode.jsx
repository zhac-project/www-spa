// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Devices › Install code: give the hub the install code of a device that is about to join (WS `zigbee.install_code.add`).
// The code is printed on the device or in its QR code; paste either. The hub parses and judges it, and its error text
// shows inline. The code is not kept: the fields (IEEE and fix_crc too) empty once the hub took it, and nothing here logs it.
import { useState } from "preact/hooks";
import { call } from "../ws/client.js";
import { showToast } from "../stores/ui.js";
import { installCodeArgs } from "../install_code.js";
import { t } from "../i18n.js";

// onOpenJoin: the Devices page's "Add a device" panel, which opens pairing for two minutes.
export function InstallCodePanel({ onClose, onOpenJoin }) {
    const [code, setCode]     = useState("");
    const [ieee, setIeee]     = useState("");
    const [fixCrc, setFixCrc] = useState(false);
    const [busy, setBusy]     = useState(false);
    const [error, setError]   = useState("");

    // True once the hub has the code.
    async function add() {
        const r = installCodeArgs({ code, ieee, fixCrc });
        if (r.error) { setError(r.error); return false; }
        setBusy(true);
        setError("");
        try {
            const d = await call("zigbee.install_code.add", r.args);
            showToast(d?.ieee != null ? t("Install code added for {ieee}", { ieee: d.ieee }) : t("Install code added for the device"), "ok");
            // Nothing stays for the next device: a bare key must not go to this one's IEEE, and a ticked fix_crc must
            // not repair the next typo.
            setCode(""); setIeee(""); setFixCrc(false);
            return true;
        } catch (e) {
            setError(e.message);
            return false;
        } finally {
            setBusy(false);
        }
    }
    async function addAndJoin() {
        if (await add()) { onClose(); onOpenJoin(); }
    }

    return (
        <div class="card onboarding add-device" role="region" aria-label={t("Install code")}>
            <h3>{t("Install code")}</h3>
            <p>{t("Some devices join only with the install code printed on them (or in their QR code). Give the hub the code shortly before you pair the device: the hub may not keep it across a restart. Adding a code does not open pairing.")}</p>
            <div>
                <label class="field-label" for="ic-code">{t("Install code or the text of its QR code")}</label>
                <input id="ic-code" class="field-input" type="text" value={code} autocomplete="off" spellcheck={false}
                       translate="no" placeholder="83FED3407A939723A5C639B26916D505C3B5"
                       onInput={(e) => { setCode(e.currentTarget.value); setError(""); }} />
            </div>
            <div>
                <label class="field-label" for="ic-ieee">{t("IEEE address (only if the text has none)")}</label>
                <input id="ic-ieee" class="field-input" type="text" value={ieee} autocomplete="off" spellcheck={false}
                       translate="no" placeholder="0x00124B0001020304"
                       onInput={(e) => { setIeee(e.currentTarget.value); setError(""); }} />
            </div>
            <label>
                <input type="checkbox" checked={fixCrc} onChange={(e) => setFixCrc(e.currentTarget.checked)} />{" "}
                {t("The label's CRC is wrong: let the hub recompute it")}
            </label>
            {error && <p class="error-text" role="alert">{error}</p>}
            <div class="btn-strip">
                <button class="primary" onClick={add} disabled={busy}>{t("Add code")}</button>
                <button onClick={addAndJoin} disabled={busy}>{t("Add and open join")}</button>
                <button onClick={onClose}>{t("Close")}</button>
            </div>
        </div>
    );
}
