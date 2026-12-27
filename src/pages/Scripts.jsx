// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Lua script list + editor.
// Scripts are named (lowercase, [-_a-z0-9], max 24 chars); file size reported
// by the server. Editor uses the plain CodeEditor component (textarea + gutter).
import { SCRIPT_TEMPLATES } from "../templates.js";
import { useEffect, useState } from "preact/hooks";
import { scripts, bootstrapScripts, readScript, saveScript,
         deleteScript as delScript, runScript, reloadScripts } from "../stores/scripts.js";
import { showToast } from "../stores/ui.js";
import { t, tx } from "../i18n.js";
import { fmtBytes, reloadText, reloadKind, heldText } from "../utils.js";
import { status, bootstrapStatus } from "../stores/status.js";
import { Modal } from "../components/Modal.jsx";
import { LuaEditor } from "../components/LuaEditor.jsx";
import { ScriptHelp } from "../components/ScriptHelp.jsx";

const NAME_RE = /^[a-z][a-z0-9_-]{0,23}$/;

// The hub's codes in words; a compile error arrives as "check:<line>:<message>".
const saveError = (code) => {
    if (code === "too_many") return t("the hub already holds as many scripts as it can. Delete one first.");
    const m = /^check:(\d+):([\s\S]*)$/.exec(code);
    return m ? t("line {line}: {error}", { line: m[1], error: m[2] }) : code;
};

export function ScriptsPage() {
    const [editing, setEditing] = useState(null); // { name, src, isNew, was }
    const [loading, setLoading] = useState(false);
    const [tab, setTab] = useState("src");         // "src" | "help"
    const [applying, setApplying] = useState(false);
    // Apply shows only on firmware that reports remote_scripts (spec 2026-10-05 §3.10).
    useEffect(() => { bootstrapStatus().catch(() => {}); }, []);

    // Green only when every script started; a script that failed is an error; "still restarting" is neutral.
    async function apply() {
        setApplying(true);
        try {
            const r = await reloadScripts();
            showToast(reloadText(r), reloadKind(r));
            if (r && !r.queued) bootstrapStatus().catch(() => {});   // a completed pass ends a hold (scripts_held)
        }
        catch (e) { showToast(t("Apply failed: {error}", { error: e.message }), "err"); }
        finally { setApplying(false); }
    }

    async function openEdit(name) {
        setLoading(true);
        setTab("src");
        try {
            const rsp = await readScript(name);
            const src = (rsp && typeof rsp.src === "string") ? rsp.src : "";
            setEditing({ name, src, isNew: false, was: { name, src } });
        } catch (e) { showToast(t("Load failed: {error}", { error: e.message }), "err"); }
        finally { setLoading(false); }
    }

    function openNew() {
        setTab("src");
        setEditing({ name: "", src: "", isNew: true, was: { name: "", src: "" } });
    }

    // Escape, the backdrop and Cancel; `was` is what the dialog opened with, or the template chosen since.
    function dismiss() {
        const changed = editing.name !== editing.was.name || editing.src !== editing.was.src;
        if (!changed || confirm(t("Discard your changes?"))) setEditing(null);
    }

    async function save() {
        if (!editing) return;
        const rawName = editing.isNew
            ? (editing.name || "").trim().toLowerCase()
            : editing.name;
        if (!NAME_RE.test(rawName)) {
            showToast(t("Invalid name: lowercase letters, digits, _ or -, max 24, starts with a letter"), "err");
            return;
        }
        // The hub writes over a script of the same name without a word, and a template brings its own name.
        if (editing.isNew) {
            // Read now: the list on the page may never have loaded.
            try { await bootstrapScripts(); }
            catch (e) { showToast(t("Not saved, could not read the script list: {error}", { error: e.message }), "err"); return; }
            if (scripts.value.some(s => s.name === rawName) && !confirm(t('Replace the script "{name}"?', { name: rawName }))) return;
        }
        try {
            await saveScript(rawName, editing.src || "");
            showToast(t("Script saved"), "ok");
            setEditing(null);
        } catch (e) { showToast(t("Save failed: {error}", { error: saveError(e.message) }), "err"); }
    }

    async function remove(name) {
        if (!confirm(t('Delete script "{name}"?', { name }))) return;
        try { await delScript(name); showToast(t("Deleted"), "ok"); }
        catch (e) { showToast(t("Delete failed: {error}", { error: e.message }), "err"); }
    }

    async function run(name) {
        try { await runScript(name); showToast(t("Ran {name}", { name }), "ok"); }
        catch (e) { showToast(t("Run failed: {error}", { error: e.message }), "err"); }
    }

    return (
        <div class="page">
            <div class="toolbar">
                <button style="min-height:44px"
                        onClick={() => bootstrapScripts().catch(e => showToast(e.message, "err"))}>{t("Refresh")}</button>
                {status.value.remote_scripts !== undefined && (
                    <button style="min-height:44px" onClick={apply} disabled={applying}
                            title={t("Restart the scripts, so handlers use the saved text")}>
                        {applying ? t("Applying…") : t("Apply")}
                    </button>
                )}
                <button class="primary" style="min-height:44px" onClick={openNew}>{t("+ New Script")}</button>
            </div>

            {status.value.scripts_held !== undefined && (
                <div class="card scripts-held" role="alert">{heldText(status.value.scripts_held)}</div>
            )}

            {scripts.value.length === 0 ? (
                <p class="empty-text">{t("No scripts.")}</p>
            ) : (
                <table class="data-table">
                    <thead><tr><th>{t("Name")}</th><th>{t("Size")}</th><th></th></tr></thead>
                    <tbody>
                        {scripts.value.map(s => (
                            <tr key={s.name}>
                                <td><code class="mono">{s.name}</code></td>
                                <td>{s.size != null ? fmtBytes(s.size) : "—"}</td>
                                <td>
                                    <button class="small" onClick={() => run(s.name)}>{t("Run")}</button>{" "}
                                    <button class="small" onClick={() => openEdit(s.name)} disabled={loading}>{t("Edit")}</button>{" "}
                                    <button class="small danger" onClick={() => remove(s.name)}>{t("Del")}</button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}

            <Modal open={!!editing}
                   title={editing?.isNew ? t("New Script") : t("Edit — {name}", { name: editing?.name || "" })}
                   onClose={dismiss}
                   footer={<>
                       <button onClick={dismiss}>{t("Cancel")}</button>
                       <button class="primary" onClick={save}>{t("Save")}</button>
                   </>}>
                {editing && (
                    <>
                        {editing.isNew && (
                            <>
                                <label class="field-label">{t("Start from a template")}</label>
                                <select class="field-input" value=""
                                        onChange={(e) => {
                                            const tpl = SCRIPT_TEMPLATES[Number(e.currentTarget.value)];
                                            if (tpl) setEditing({ ...editing, name: tpl.name, src: tpl.src, was: { name: tpl.name, src: tpl.src } });
                                        }}>
                                    <option value="">{t("— blank script —")}</option>
                                    {SCRIPT_TEMPLATES.map((tpl, i) => <option key={i} value={i}>{t(tpl.title)}</option>)}
                                </select>
                                <p class="field-hint">{t("Replace the CAPITALISED IEEE placeholders with your devices' addresses (device page → Info).")}</p>
                            </>
                        )}
                        <label class="field-label">{t("Name")}</label>
                        <input class="field-input"
                               value={editing.name}
                               readonly={!editing.isNew}
                               onInput={(e) => setEditing({ ...editing, name: e.currentTarget.value })} />

                        <div class="tabs">
                            <button class={"tab" + (tab === "src" ? " active" : "")}
                                    onClick={() => setTab("src")}>{t("Source##code")}</button>
                            <button class={"tab" + (tab === "help" ? " active" : "")}
                                    onClick={() => setTab("help")}>{t("Help")}</button>
                        </div>

                        {tab === "src" ? (
                            <>
                                <label class="field-label">{t("Lua source")}</label>
                                <LuaEditor value={editing.src || ""} rows={16}
                                           onInput={(v) => setEditing({ ...editing, src: v })}
                                           onSave={save}
                                           onRun={editing.isNew ? null : () => run(editing.name)} />
                                <p class="field-hint">
                                    {tx("{save} save · {run} run · switch to {help} tab for API reference.",
                                        { save: <code>Ctrl-S</code>, run: <code>Ctrl-Enter</code>, help: <b>{t("Help")}</b> })}
                                </p>
                            </>
                        ) : (
                            <ScriptHelp />
                        )}
                    </>
                )}
            </Modal>
        </div>
    );
}
