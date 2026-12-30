// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Rules list + recipe builder + DSL editor. Save failures (e.g. parse errors)
// surface as toasts.
import { RULE_TEMPLATES } from "../templates.js";
import { useEffect, useRef, useState } from "preact/hooks";
import { status, bootstrapStatus, lendBrowserClock } from "../stores/status.js";
import { rules, bootstrapRules, createRule, updateRule, enableRule,
         deleteRule as delRuleCall, runRule, ruleStatus, refreshRuleStatus } from "../stores/rules.js";
import { fmtAgo, fmtSkip } from "../utils.js";
import { devices, bootstrapDevices, setDeviceAttr, deviceDetails, loadDetails } from "../stores/devices.js";
import { navigate, showToast, withToast, SUCCESS } from "../stores/ui.js";
import { t, tn, tx } from "../i18n.js";
import { Modal } from "../components/Modal.jsx";
import { CodeEditor } from "../components/CodeEditor.jsx";
import { RuleHelp } from "../components/RuleHelp.jsx";
import { RECIPES, buildRules, choiceValue, describe, fieldKeys, humanize,
         missingField, unknownRefs } from "../recipes.js";

function nameOf(ref) {
    const d = devices.value.find(x => x.ieee === ref);
    return d ? (d.name || d.friendly || d.ieee) : ref;
}

// One field of a recipe: a device picker limited to devices that fit (a
// device with channels once per channel: "Leak · water_leak_alarm_2"), or a
// number / time input.
function RecipeField({ field, value, onChange }) {
    if (field.kind === "device") {
        const fitting = devices.value.flatMap(d => fieldKeys(field, deviceDetails.value[d.ieee]).map(k => {
            const name = d.name || d.friendly || d.ieee;
            return { value: choiceValue(field, d.ieee, k), label: k === field.expose ? name : `${name} · ${k}` };
        }));
        return (
            <label class="field-label">
                {t(field.label)}
                <select class="field-input" value={value || ""} onChange={e => onChange(e.currentTarget.value)}>
                    <option value="">{t("— choose —")}</option>
                    {fitting.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                {fitting.length === 0 && (
                    <span class="field-hint">{field.timer
                        ? t("No paired device takes the hub's timers: it takes a mains plug, relay or light.")
                        : field.writable ? tx("No paired device reports {property} that the hub can set.", { property: <code>{field.expose}</code> })
                        : tx("No paired device reports {property}.", { property: <code>{field.expose}</code> })}
                        {" "}{t("Pair one first (Devices → Add a device).")}</span>
                )}
            </label>
        );
    }
    if (field.kind === "time") {
        return (
            <label class="field-label">{t(field.label)}
                <input class="field-input" type="time" value={value || ""} onInput={e => onChange(e.currentTarget.value)} />
            </label>
        );
    }
    return (
        <label class="field-label">{t(field.label)}
            <input class="field-input" type="number" min={field.min || 1} max={field.max || 9999} value={value ?? ""}
                   onInput={e => onChange(e.currentTarget.value)} />
        </label>
    );
}

// The Recipe tab of the New Rule modal.
function RecipeBuilder({ name, setName, dirtyRef, onSaved, onEditAsDsl }) {
    const [recipeId, setRecipeId] = useState("");
    const [values, setValues] = useState({});
    const [loading, setLoading] = useState(true);
    const [testing, setTesting] = useState(false);
    useEffect(() => { loadDetails().finally(() => setLoading(false)); }, []);

    const recipe = RECIPES.find(r => r.id === recipeId);
    function pick(id) {
        const r = RECIPES.find(x => x.id === id);
        setRecipeId(id);
        const v = {};
        for (const f of (r ? r.fields : [])) if (f.def !== undefined) v[f.key] = f.def;
        setValues(v);
        if (r && !name) setName(r.title);
    }

    // What was picked or typed beyond the recipe's defaults; gone with the tab, so the flag goes too.
    dirtyRef.current = !!recipe && recipe.fields.some(f => String(values[f.key] ?? "") !== String(f.def ?? ""));
    useEffect(() => () => { dirtyRef.current = false; }, []);

    const missing = recipe ? missingField(recipe, values) : "";
    const built = recipe && !missing ? buildRules(recipe, values, { name: name || recipe.title }) : [];

    async function testAction() {
        const a = recipe.test(values);
        setTesting(true);
        await withToast(() => setDeviceAttr(a.ieee, a.key, a.value),
                        t("Sent: {name} {key} → {value}. Did it react?", { name: nameOf(a.ieee), key: a.key, value: a.value ? "on" : "off" }),
                        t("The hub refused"));
        setTesting(false);
    }

    async function save() {
        for (const r of built) {
            const ok = await withToast(() => createRule({ name: r.name, dsl: r.dsl }), t("Saved: {name}", { name: r.name }), t("Save failed"));
            if (ok !== SUCCESS) return;
        }
        onSaved();
    }

    return (
        <>
            <label class="field-label">{t("What should happen?")}
                <select class="field-input" value={recipeId} onChange={e => pick(e.currentTarget.value)}>
                    <option value="">{t("— choose a recipe —")}</option>
                    {RECIPES.map(r => <option key={r.id} value={r.id}>{t(r.title)}</option>)}
                </select>
            </label>
            {recipe && loading && <p class="field-hint">{t("Reading what your devices can do…")}</p>}
            {recipe && !loading && recipe.fields.map(f => (
                <RecipeField key={f.key} field={f} value={values[f.key]}
                             onChange={v => setValues({ ...values, [f.key]: v })} />
            ))}
            {recipe && !loading && (
                <div class="recipe-preview">
                    {missing
                        ? <p class="field-hint">{tx("Choose: {field}.", { field: <strong>{t(missing)}</strong> })}</p>
                        : <>
                            <p><strong>{describe(recipe, values, nameOf)}</strong></p>
                            <pre class="dsl-preview">{built.map(r => humanize(r.dsl, devices.value)).join("\n")}</pre>
                            <div class="btn-strip">
                                <button onClick={testAction} disabled={testing}>{t("Test the action now")}</button>
                                <button onClick={() => onEditAsDsl(built)} disabled={built.length !== 1}
                                        title={built.length !== 1 ? t("This recipe makes two rules; edit them from the list") : ""}>
                                    {t("Edit as DSL")}
                                </button>
                            </div>
                          </>}
                </div>
            )}
            <div class="btn-strip">
                <button class="primary" onClick={save} disabled={!recipe || !!missing}>
                    {built.length > 1 ? tn(built.length, "Save {n} rule", "Save {n} rules") : t("Save rule")}
                </button>
            </div>
        </>
    );
}

export function RulesPage() {
    const [editing, setEditing] = useState(null); // null | {}: new | existing rule
    const [tab, setTab] = useState("dsl");         // "recipe" | "dsl" | "help"
    const recipeDirty = useRef(false);

    // Fresh status on open: clock_set flips once the hub syncs its time, and
    // not every firmware pushes status ticks. Devices: for names and the
    // missing-device badge in the list.
    useEffect(() => {
        bootstrapStatus().catch(() => {});
        if (devices.value.length === 0) bootstrapDevices().catch(() => {});
    }, []);

    // Run status: polled while the page is visible (the hub pushes no "fired" event).
    useEffect(() => {
        const tick = () => { if (document.visibilityState === "visible") refreshRuleStatus(); };
        tick();
        const timer = setInterval(tick, 5000);
        document.addEventListener("visibilitychange", tick);
        return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
    }, []);

    async function useThisClock() {
        const ok = await lendBrowserClock();
        showToast(ok ? t("Hub clock set from this device") : t("The hub did not take the time"),
                  ok ? "ok" : "err");
    }

    function openNew() {
        setTab("recipe");
        setEditing({ name: "", dsl: "", was: { name: "", dsl: "" } });
    }
    function openEdit(r) {
        // Server returns the source as `src`; normalise to `dsl` for the
        // CodeEditor binding (display column also falls back via `r.dsl ||
        // r.src`). Without this the textarea opened empty even though the
        // list view showed the script body.
        const dsl = r.dsl || r.src || "";
        setTab("dsl");
        setEditing({ ...r, dsl, was: { name: r.name || "", dsl } });
    }
    function close() { setEditing(null); }
    // Escape, the backdrop and Cancel; `was` is what the dialog opened with, or the template chosen since.
    function dismiss() {
        const changed = recipeDirty.current ||
            (editing.name || "") !== editing.was.name || (editing.dsl || "") !== editing.was.dsl;
        if (!changed || confirm(t("Discard your changes?"))) close();
    }

    async function toggle(r) {
        await withToast(() => enableRule(r.id, !r.enabled),
                         r.enabled ? t("Disabled") : t("Enabled"), t("Failed"));
    }

    async function remove(r) {
        if (!confirm(t("Delete rule {id}?", { id: r.id }))) return;
        await withToast(() => delRuleCall(r.id), t("Deleted"), t("Delete failed"));
    }

    async function runNow(r) {
        await withToast(() => runRule(r.id), r.name ? t("Ran {name}", { name: r.name }) : t("Ran rule {id}", { id: r.id }), t("Run failed"));
        refreshRuleStatus();
    }

    async function save() {
        if (!editing) return;
        const body = { name: (editing.name || "").trim(), dsl: editing.dsl || "" };
        // Parse errors come back with the DSL detail in `err.message`.
        const ok = await withToast(
            () => editing.id == null ? createRule(body)
                                      : updateRule({ id: editing.id, ...body }),
            t("Rule saved"), t("Save failed"));
        if (ok === SUCCESS) close();
    }

    const devs = devices.value;
    const isNew = editing && editing.id == null;
    const stat = ruleStatus.value;   // null: this firmware has no rules.status

    return (
        <div class="page">
            <div class="toolbar">
                <button onClick={() => bootstrapRules().catch(e => showToast(e.message, "err"))}>{t("Refresh")}</button>
                <button class="primary" onClick={openNew}>{t("+ New Rule")}</button>
            </div>
            {status.value.clock_set === false && (
                <div class="card clock-unset" role="status">
                    <p>{tx("{clock}, so scheduled rules ({cron}) and Lua cron handlers are waiting. Other rules work as usual. The hub gets the time from the internet, or from a browser that opens its web UI; after a power cut without internet it needs it again.",
                        { clock: <strong>{t("The hub's clock is not set yet")}</strong>, cron: <code>Time#Cron</code> })}</p>
                    <button onClick={useThisClock}>{t("Use this device's time")}</button>
                </div>
            )}
            {status.value.location === "" && rules.value.some((r) => /^\s*ON\s+Time#Sun/.test(r.dsl)) && (
                <div class="card clock-unset" role="status">
                    <p>{tx("{place}, so rules at sunrise and sunset are waiting: Settings › Time.",
                        { place: <strong>{t("The hub's location is not set yet")}</strong> })}</p>
                    <button onClick={() => navigate("settings")}>{t("Open Settings")}</button>
                </div>
            )}
            {rules.value.length === 0 ? (
                <p class="empty-text">{tx("No rules yet. {button} offers recipes: pick a sensor and a light, no typing.", { button: <strong>{t("+ New Rule")}</strong> })}</p>
            ) : (
                <table class="data-table">
                    <thead><tr><th translate="no">ID</th><th>{t("Name")}</th><th>{t("Rule")}</th><th>{t("Active##rule")}</th><th></th></tr></thead>
                    <tbody>
                        {rules.value.map(r => {
                            const dsl = r.dsl || r.src || "";
                            const unknown = devs.length ? unknownRefs(dsl, devs) : [];
                            const s = stat && stat[r.id];
                            return (
                                <tr key={r.id}>
                                    <td>{r.id}</td>
                                    <td>{r.name || "—"}</td>
                                    <td>
                                        <span class="dsl">{humanize(dsl, devs)}</span>
                                        {unknown.length > 0 && (
                                            <span class="rule-warn" title={t("No paired device is called {names}", { names: unknown.join(", ") })}>
                                                {" "}{t("⚠ unknown device: {names}", { names: unknown.join(", ") })}
                                            </span>
                                        )}
                                        {s && <div class="muted" title={s.last_skip || ""}>
                                            {s.runs ? tn(s.runs, "Last ran {ago} · {n} run", "Last ran {ago} · {n} runs", { ago: fmtAgo(s.ago) }) : t("Never ran")}
                                            {s.last_skip ? " · " + fmtSkip(s.last_skip) : ""}
                                        </div>}
                                    </td>
                                    <td>
                                        <label class="toggle">
                                            <input type="checkbox" checked={!!r.enabled} aria-label={t("Rule {name} active", { name: r.name || r.id })}
                                                   onChange={() => toggle(r)} />
                                            <span class="toggle-slider" />
                                        </label>
                                    </td>
                                    <td>
                                        {stat && <><button class="small" onClick={() => runNow(r)}
                                            title={t("Run the actions now, as if the trigger had fired")}>{t("Run now")}</button>{" "}</>}
                                        <button class="small" onClick={() => openEdit(r)}>{t("Edit")}</button>{" "}
                                        <button class="small danger" onClick={() => remove(r)}>{t("Del")}</button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}

            <Modal open={!!editing}
                   title={editing && editing.id != null ? t("Edit Rule #{id}", { id: editing.id }) : t("New Rule")}
                   onClose={dismiss}
                   footer={tab === "recipe" ? <button onClick={dismiss}>{t("Cancel")}</button> : <>
                       <button onClick={dismiss}>{t("Cancel")}</button>
                       <button class="primary" onClick={save}>{t("Save")}</button>
                   </>}>
                {editing && (
                    <>
                        <label class="field-label" for="rule-name">{t("Name")}</label>
                        <input id="rule-name" value={editing.name || ""} class="field-input"
                               onInput={(e) => setEditing({ ...editing, name: e.currentTarget.value })} />

                        <div class="tabs">
                            {isNew && (
                                <button class={"tab" + (tab === "recipe" ? " active" : "")}
                                        onClick={() => setTab("recipe")}>{t("Recipe")}</button>
                            )}
                            <button translate="no" class={"tab" + (tab === "dsl" ? " active" : "")}
                                    onClick={() => setTab("dsl")}>DSL</button>
                            <button class={"tab" + (tab === "help" ? " active" : "")}
                                    onClick={() => setTab("help")}>{t("Help")}</button>
                        </div>

                        {tab === "recipe" && isNew ? (
                            <RecipeBuilder name={editing.name || ""}
                                           // The recipe's own title, filled into an empty name: not a change.
                                           setName={n => setEditing({ ...editing, name: n, was: { ...editing.was, name: n } })}
                                           dirtyRef={recipeDirty}
                                           onSaved={close}
                                           onEditAsDsl={built => { setEditing({ ...editing, name: built[0].name, dsl: built[0].dsl }); setTab("dsl"); }} />
                        ) : tab === "dsl" ? (
                            <>
                                {isNew && (
                                    <>
                                        <label class="field-label" for="rule-template">{t("Start from a template")}</label>
                                        <select id="rule-template" class="field-input" value=""
                                                onChange={(e) => {
                                                    const tpl = RULE_TEMPLATES[Number(e.currentTarget.value)];
                                                    if (tpl) setEditing({ ...editing, name: tpl.name, dsl: tpl.dsl, was: { name: tpl.name, dsl: tpl.dsl } });
                                                }}>
                                            <option value="">{t("— blank rule —")}</option>
                                            {RULE_TEMPLATES.map((tpl, i) => <option key={i} value={i}>{t(tpl.name)}</option>)}
                                        </select>
                                        <p class="field-hint">{tx("Replace the CAPITALISED words with your devices' names, or use the {recipe} tab to pick them from a list.",
                                            { recipe: <b>{t("Recipe")}</b> })}</p>
                                    </>
                                )}
                                <label class="field-label" translate="no">DSL</label>
                                <CodeEditor value={editing.dsl || ""} rows={8}
                                            onInput={(v) => setEditing({ ...editing, dsl: v })} />
                                <p class="field-hint">
                                    {tx("Switch to {help} tab for a quick reference. See Log page for parse errors.", { help: <b>{t("Help")}</b> })}
                                </p>
                            </>
                        ) : (
                            <RuleHelp />
                        )}
                    </>
                )}
            </Modal>
        </div>
    );
}
