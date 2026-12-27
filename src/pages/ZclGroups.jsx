// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Global native-ZCL group membership: one card per group id, showing member
// devices, with add/remove + create. Data from the gateway mirror (groups.all);
// per-device live re-query stays in the device's own Groups tab. DISTINCT from
// the Collections page (gateway fan-out). Refresh-on-mutation (no push wiring).
import { useState, useEffect } from "preact/hooks";
import { devices, sameIeee, groupsAll, deviceGroupsAdd, deviceGroupsRemove } from "../stores/devices.js";
import { withToast, showToast, SUCCESS } from "../stores/ui.js";
import { t } from "../i18n.js";

export function ZclGroupsPage() {
    const [groups, setGroups]   = useState([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [newGid, setNewGid]   = useState("");
    const [newIeee, setNewIeee] = useState("");
    const [sel, setSel]         = useState({});   // per-gid add-picker selection

    async function refresh() {
        try {
            const r = await groupsAll();
            setGroups(r && r.groups ? r.groups : []);
        } catch (e) {
            showToast(t("Failed to load groups"), "err");
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { refresh(); }, []);

    // The hub writes a member's address in lower case and a device's in upper case.
    const nameOf = ieee => devices.value.find(d => sameIeee(d.ieee, ieee))?.name || ieee;

    async function addMember(gid, ieee) {
        if (!ieee) return;
        const ok = await withToast(() => deviceGroupsAdd(ieee, 1, gid), t("Added to group"), t("Add failed"));
        if (ok === SUCCESS) { setSel(s => ({ ...s, [gid]: "" })); refresh(); }
    }
    // Membership is per endpoint: remove it from the endpoint that holds it.
    async function removeMember(gid, ieee, ep) {
        const ok = await withToast(() => deviceGroupsRemove(ieee, ep, gid), t("Removed from group"), t("Remove failed"));
        if (ok === SUCCESS) refresh();
    }
    async function doCreate() {
        const gid = parseInt(newGid, 10);
        if (!(gid >= 1 && gid <= 65535)) { showToast(t("Group id must be 1–65535"), "err"); return; }
        if (!newIeee) { showToast(t("Pick a device"), "err"); return; }
        const ok = await withToast(() => deviceGroupsAdd(newIeee, 1, gid), t("Group created"), t("Create failed"));
        if (ok === SUCCESS) { setCreating(false); setNewGid(""); setNewIeee(""); refresh(); }
    }

    return (
        <div>
            <div class="group-header">
                <h2>{t("Groups")}</h2>
                <span class="toolbar-spacer" />
                <div>
                    <button onClick={refresh}>{t("Refresh")}</button>{" "}
                    <button class="primary" onClick={() => setCreating(c => !c)}>{t("+ New group")}</button>
                </div>
            </div>
            <p class="field-hint">{t("Native ZCL group membership on your devices (e.g. MiBoxer zones). This is ZHAC's mirror — it can lag if a device's groups changed outside ZHAC; use a device's own Groups tab to re-query it live. For gateway fan-out, see Collections.")}</p>

            {creating && (
                <div class="card">
                    <label>{t("Group ID")} <input type="number" min="1" max="65535" class="field-input"
                           value={newGid} onInput={e => setNewGid(e.currentTarget.value)} /></label>{" "}
                    <select value={newIeee} onChange={e => setNewIeee(e.currentTarget.value)}>
                        <option value="">{t("First device…")}</option>
                        {devices.value.map(d => <option key={d.ieee} value={d.ieee}>{d.name || d.ieee}</option>)}
                    </select>{" "}
                    <button class="primary" onClick={doCreate}>{t("Create")}</button>{" "}
                    <button onClick={() => setCreating(false)}>{t("Cancel")}</button>
                    <p class="field-hint">{t("A ZCL group exists once a device joins it.")}</p>
                </div>
            )}

            {loading
                ? <p class="muted">{t("Loading…")}</p>
                : groups.length === 0
                    ? <p class="muted">{t("No ZCL groups yet.")}</p>
                    : groups.map(g => (
                        <div class="card" key={g.gid}>
                            <div><strong>{t("Group {gid}", { gid: g.gid })}</strong>{" "}
                                <span class="muted">({(g.members || []).length})</span></div>
                            <div class="group-chips">
                                {(g.members || []).length === 0
                                    ? <span class="muted">{t("No members.")}</span>
                                    : (g.members || []).map(m => (
                                        <span key={`${m.ieee}/${m.ep || 1}`} class="chip">
                                            {nameOf(m.ieee)}{(m.ep || 1) !== 1 ? " " + t("(ep {ep})", { ep: m.ep }) : ""}
                                            <button title={t("Remove")} onClick={() => removeMember(g.gid, m.ieee, m.ep || 1)}>×</button>
                                        </span>
                                    ))}
                            </div>
                            <div>
                                <select value={sel[g.gid] || ""}
                                        onChange={e => setSel(s => ({ ...s, [g.gid]: e.currentTarget.value }))}>
                                    <option value="">{t("Add device…")}</option>
                                    {devices.value
                                        .filter(d => !(g.members || []).some(m => (m.ep || 1) === 1 && sameIeee(m.ieee, d.ieee)))   // Add takes endpoint 1
                                        .map(d => <option key={d.ieee} value={d.ieee}>{d.name || d.ieee}</option>)}
                                </select>{" "}
                                <button onClick={() => addMember(g.gid, sel[g.gid])}>{t("Add")}</button>
                            </div>
                        </div>
                    ))}
        </div>
    );
}
