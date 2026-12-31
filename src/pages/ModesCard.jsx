// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Home modes: GET /api/modes returns the modes with their values, PUT replaces the whole list. The firmware
// validates everything and its 400 {"error"} text is shown as-is. A value is changed on the Home device's own page.
import { useEffect, useState } from "preact/hooks";
import { showToast } from "../stores/ui.js";
import { Card } from "../components/Card.jsx";
import { rest } from "../rest.js";
import { msg, t, tx } from "../i18n.js";

const TYPES = { list: msg("choice"), switch: msg("on/off"), number: msg("number") };

const toRow = (m) => ({ ...m, options: (m.options || []).join(", ") });
const toMode = ({ name, type, options, min, max }) => ({
    name: name.trim(), type,
    ...(type === "list" ? { options: options.split(/[\s,]+/).filter(Boolean) } : type === "number" ? { min, max } : {}),
});

export function ModesCard() {
    const [max, setMax]   = useState(0);      // 0: not loaded
    const [rows, setRows] = useState([]);
    const [gone, setGone] = useState(false);  // 404: older firmware
    const [err, setErr]   = useState("");
    const [busy, setBusy] = useState(false);

    function adopt(d) { setMax(d.max); setRows(d.modes.map(toRow)); }
    useEffect(() => {
        rest("GET", "/api/modes").then(adopt).catch(e => { if (e.status === 404) setGone(true); else setErr(e.message); });
    }, []);
    if (gone) return null;

    const upd = (i, patch) => setRows(rows.map((r, j) => j === i ? { ...r, ...patch } : r));
    const num = (i, k) => (e) => upd(i, { [k]: e.currentTarget.value === "" ? null : Number(e.currentTarget.value) });
    const add = () => setRows([...rows, rows.length ? { name: "", type: "switch", options: "", min: 0, max: 100 }
                                                    : { name: "mode", type: "list", options: "home, away, night", min: 0, max: 100 }]);

    async function save() {
        setBusy(true); setErr("");
        try {
            adopt(await rest("PUT", "/api/modes", { modes: rows.map(toMode) }));
            showToast(t("Home modes saved"), "ok");
        } catch (e) { setErr(e.message); }
        setBusy(false);
    }

    return (
        <Card title={t("Home modes")}>
            {!max ? (err ? <p class="error-text">{err}</p> : "…") : <>
                <p class="muted" style="margin-bottom:8px;font-size:var(--text-sm)">
                    {tx("What the whole house is set to, such as {values}. Rules and scripts can ask about it ({cond}) and change it ({act}). The modes are on the device {device} and keep their values over a restart.",
                        { values: <code>home, away, night</code>, cond: <code>IF Home#mode="away"</code>, act: <code>zigbee.set Home mode away</code>, device: <code>Home</code> })}
                </p>
                {rows.map((r, i) => (
                    <div key={i} data-mode={r.name} style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-bottom:10px">
                        <label>{t("Name")}
                            <input type="text" value={r.name} maxLength={23} size={12} onInput={(e) => upd(i, { name: e.currentTarget.value })} />
                        </label>
                        <label>{t("Type")}
                            <select value={r.type} onChange={(e) => upd(i, { type: e.currentTarget.value })}>
                                {Object.entries(TYPES).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
                            </select>
                        </label>
                        {r.type === "list" && (
                            <label>{t("Choices")}
                                <input type="text" value={r.options} size={28} onInput={(e) => upd(i, { options: e.currentTarget.value })} />
                            </label>
                        )}
                        {r.type === "number" && <>
                            <label>{t("From")}
                                <input type="number" step="1" style="width:100px" value={r.min ?? ""} onInput={num(i, "min")} />
                            </label>
                            <label>{t("To")}
                                <input type="number" step="1" style="width:100px" value={r.max ?? ""} onInput={num(i, "max")} />
                            </label>
                        </>}
                        {r.value != null && <span class="muted" style="font-size:var(--text-sm)">
                            {tx("now {value}", { value: <code>{r.value === true ? "on" : r.value === false ? "off" : String(r.value)}</code> })}
                        </span>}
                        <button class="danger small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>{t("Remove")}</button>
                    </div>
                ))}
                {rows.length === 0 && <p class="empty-text">{t("No modes yet.")}</p>}
                {err && <p class="error-text">{err}</p>}
                <div class="btn-strip" style="margin-top:8px">
                    <button class="small" onClick={add} disabled={rows.length >= max}>{t("Add mode")}</button>
                    <button class="primary small" onClick={save} disabled={busy}>{t("Save")}</button>
                </div>
                <p class="field-hint">{t("Names and choices are single words in Latin letters. A new choice list starts with its first choice.")}</p>
            </>}
        </Card>
    );
}
