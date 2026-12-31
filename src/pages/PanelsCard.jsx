// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Wall panels: HomeTiles panels that connect straight to this hub, each with its own token and devices. The calls
// and the hub's error words: src/panels.js. A firmware without /api/panels answers 404: no card.
import { useEffect, useRef, useState } from "preact/hooks";
import { showToast } from "../stores/ui.js";
import { devices, bootstrapDevices } from "../stores/devices.js";
import { Card } from "../components/Card.jsx";
import { Badge } from "../components/Badge.jsx";
import { ToggleRow } from "../components/ToggleRow.jsx";
import { has, loadPanels, panelsDo, panelError, panelRows, panelUrl } from "../panels.js";
import { copyText } from "../utils/clipboard.js";
import { t, tn, tx } from "../i18n.js";

export function PanelsCard() {
    const [view, setView] = useState({});       // {s: the hub's answer, err, stop}: a new object with every answer, which plans the next question
    const [edit, setEdit] = useState(null);     // {id, name, chosen, rows}: the open form; no id: a new panel
    const [secret, setSecret] = useState(null); // {id, token}, until it is hidden
    const [busy, setBusy] = useState(false);
    const asked = useRef(0);                    // the newest question: an older one's late answer is dropped
    const { s, err } = view;

    async function look() {
        const me = ++asked.current;
        let next;
        try { next = { s: await loadPanels() }; }
        catch (e) { next = { s, err: e.message, stop: e.status < 500, gone: e.status === 404 }; }
        if (me === asked.current) setView(next);
    }
    useEffect(() => { look(); }, []);
    useEffect(() => {
        if (!asked.current || view.stop || !(err || s?.enabled)) return;
        const id = setTimeout(look, 5000);
        return () => clearTimeout(id);
    }, [view]);
    if (view.gone) return null;

    async function run(op, args) {
        ++asked.current;
        setBusy(true);
        try {
            const r = await panelsDo(op, args);
            if (r.token) setSecret(r);
            else if (op === "remove" && secret?.id === args.id) setSecret(null);   // its number goes to the next panel
            setEdit(null);
            if (r.token) await look(); else setView({ s: r });
        } catch (e) {
            showToast(panelError(e.message), "err");   // what was typed stays, to be corrected
            await look();
        }
        setBusy(false);
    }
    // The order of the rows is kept while the form is open: a row does not jump away from under the finger.
    async function open(p) {
        if (!devices.value.length) {   // not here yet, or the page's own question failed
            setBusy(true);
            try { await bootstrapDevices(); } catch (e) { showToast(e.message, "err"); return; } finally { setBusy(false); }
        }
        setEdit({ id: p?.id, name: p?.name || "", chosen: p?.devices || [], rows: panelRows(devices.value, p?.devices || []) });
    }
    const pick = (ieee, on) => setEdit({ ...edit, chosen: on ? [...edit.chosen, ieee] : edit.chosen.filter((c) => !has([c], ieee)) });
    async function copy(text) {
        const ok = await copyText(text);
        showToast(ok ? t("Copied") : t("Clipboard unavailable: select the text and copy it"), ok ? "ok" : "err");
    }
    const button = (label, act, cls = "small", more) => <button type="button" class={cls} disabled={busy} onClick={act} {...more}>{label}</button>;

    if (!s) return <Card title={t("Wall panels")}>{err ? <p class="error-text">{panelError(err)}</p> : "…"}</Card>;

    return (
        <Card title={t("Wall panels")}>
            <p class="field-hint" style="margin:0 0 8px">
                {t("HomeTiles panels on the wall connect to this hub over your own network and show the devices you choose for them. No internet is needed.")}
            </p>
            <ToggleRow label={t("Let panels connect")} checked={s.enabled} disabled={busy} onChange={(on) => run("enable", { on })} />
            {err && <p class="error-text">{panelError(err)}</p>}
            {s.enabled && !s.running && <p class="error-text">{t("The hub could not start the service for panels. Switch it off and on again, or restart the hub.")}</p>}

            {s.enabled && <>
                <p style="margin:0 0 4px">{tx("Address for the panel: {url}", { url: <code style="overflow-wrap:anywhere">{panelUrl(s)}</code> })}</p>
                <p class="field-hint" style="margin:0 0 8px">
                    {t("Add the panel here. Then open the panel's own web page, set its connection from MQTT to the cloud one, and enter this address as \"Cloud URL\" and the token as \"Panel token\". This hub then takes the cloud's place.")}
                </p>
                {s.panels.map((p) => (
                    <div key={p.id} data-panel={p.id} style="margin-top:10px">
                        <div class="btn-strip">
                            <b>{p.name}</b>
                            {p.connected ? <Badge kind="ok">{t("connected##panel")}</Badge> : <Badge kind="off">{t("not connected##panel")}</Badge>}
                            <span style="margin-left:auto" />
                            {!edit && <>
                                {button(t("Edit"), () => open(p), "small", { "aria-label": t("Edit {name}", { name: p.name }) })}
                                {button(t("New token"), () => confirm(t("Make a new token for {name}? The panel is cut off until you enter the new one in it.", { name: p.name })) && run("token", { id: p.id }),
                                        "small", { "aria-label": t("New token for {name}", { name: p.name }) })}
                                {button("✕", () => confirm(t("Remove {name}? The panel is cut off at once.", { name: p.name })) && run("remove", { id: p.id }),
                                        "small", { "aria-label": t("Remove {name}", { name: p.name }) })}
                            </>}
                        </div>
                        <p class="field-hint" style="margin:2px 0 0">
                            {tn(p.devices.length, "{n} device", "{n} devices")}
                            {p.connected && <> · {tn(p.entities, "{n} value on the panel", "{n} values on the panel")}</>}
                            {p.connected && p.model && ` · ${p.model}`}{p.connected && p.firmware && ` · ${p.firmware}`}
                        </p>
                        {p.connected && p.left_out > 0 && <p class="error-text">
                            {tn(p.left_out, "{n} device did not fit into the panel's list. Choose fewer.", "{n} devices did not fit into the panel's list. Choose fewer.")}
                        </p>}
                        {secret?.id === p.id && <>
                            <p style="margin:6px 0 0"><code class="mono" style="overflow-wrap:anywhere">{secret.token}</code></p>
                            <p class="field-hint" style="margin:0 0 8px">{t("The panel's token. It is shown only now: enter it in the panel before you hide it.")}</p>
                            <div class="btn-strip">{button(t("Copy"), () => copy(secret.token))}{button(t("Hide"), () => setSecret(null))}</div>
                        </>}
                    </div>
                ))}
                {!s.panels.length && !edit && <p class="empty-text">{t("No panel yet.")}</p>}

                {edit ? <div style="margin-top:12px">
                    <label>{t("Name of the panel")}
                        <input type="text" value={edit.name} maxlength={32} autocomplete="off" onInput={(e) => setEdit({ ...edit, name: e.currentTarget.value })} />
                    </label>
                    <p style="margin:8px 0 4px">{tx("Devices: {n} of {max}", { n: edit.chosen.length, max: s.max_devices })}</p>
                    <div data-devices role="group" aria-label={t("Devices of the panel")} style="max-height:280px;overflow-y:auto;display:grid;gap:2px">
                        {edit.rows.map((r) => (
                            <label key={r.ieee} class="check-label" style="padding:4px 0">
                                <input type="checkbox" checked={has(edit.chosen, r.ieee)} disabled={!has(edit.chosen, r.ieee) && edit.chosen.length >= s.max_devices}
                                       onChange={(e) => pick(r.ieee, e.currentTarget.checked)} />
                                <span style="overflow-wrap:anywhere">{r.label}{r.gone && <> · {t("not on this hub any more")}</>}</span>
                            </label>
                        ))}
                    </div>
                    <p class="field-hint" style="margin:8px 0">{t("A panel asks for no password: whoever stands in front of it can switch what you choose. It cannot open a lock or change the alarm.")}</p>
                    <div class="btn-strip">
                        {button(t("Save"), () => run(edit.id ? "update" : "add", { id: edit.id, name: edit.name.trim(), devices: edit.chosen }), "primary small")}
                        {button(t("Cancel"), () => setEdit(null))}
                    </div>
                </div> : s.panels.length < s.max && <div class="btn-strip" style="margin-top:10px">{button(t("Add a panel"), () => open())}</div>}
            </>}
        </Card>
    );
}
