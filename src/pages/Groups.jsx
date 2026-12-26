// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Group CRUD + "send command to group" one-shot.
// Legacy UI rendered each group as a card with a members chip list and
// a cluster/cmd picker. We keep the same layout.
import { useState } from "preact/hooks";
import { groups, bootstrapGroups, createGroup, updateGroup,
         deleteGroup as delGroupCall, groupCmd } from "../stores/groups.js";
import { devices } from "../stores/devices.js";
import { showToast, withToast, SUCCESS } from "../stores/ui.js";
import { Modal } from "../components/Modal.jsx";
import { t, msg } from "../i18n.js";

// Minimal cluster/cmd picker parity with the legacy UI.
const GROUP_CMDS = [
    { label: msg("On##cmd"),  cluster: 0x0006, cmd: 0x01 },
    { label: msg("Off##cmd"), cluster: 0x0006, cmd: 0x00 },
    { label: msg("Toggle"),   cluster: 0x0006, cmd: 0x02 },
    { label: msg("Identify"), cluster: 0x0003, cmd: 0x00 },
];

export function GroupsPage() {
    const [creating, setCreating] = useState(false);
    const [newName, setNewName] = useState("");

    const devMap = Object.fromEntries((devices.value || []).map(d => [d.ieee, d]));

    // Groups have no push-event wiring (list refreshes only on WS bootstrap or
    // the Refresh button), so re-pull after every successful mutation.
    const refresh = () => bootstrapGroups().catch(() => {});

    async function doCreate() {
        const name = (newName || "").trim();
        if (!name) return;
        const ok = await withToast(() => createGroup({ name }), t("Collection created"), t("Create failed"));
        if (ok === SUCCESS) { setCreating(false); setNewName(""); refresh(); }
    }

    async function removeGroup(g) {
        if (!confirm(t("Delete collection \"{name}\" (id {id})?", { name: g.name, id: g.id }))) return;
        const ok = await withToast(() => delGroupCall(g.id), t("Deleted"), t("Delete failed"));
        if (ok === SUCCESS) refresh();
    }

    async function send(g, spec) {
        await withToast(
            () => groupCmd({ id: g.id, ep: 1, cluster: spec.cluster, cmd: spec.cmd }),
            t("Sent {command} to {name}", { command: t(spec.label), name: g.name }), t("Send failed"));
    }

    async function removeMember(g, ieee) {
        const members = (g.members || []).filter(m => m.ieee !== ieee);
        const ok = await withToast(() => updateGroup({ id: g.id, members }), t("Member removed"), t("Failed"));
        if (ok === SUCCESS) refresh();
    }

    const MAX_MEMBERS = 16;   // GRP_MAX_MEMBERS on the firmware side

    async function addMember(g, ieee) {
        if (!ieee) return;
        const members = g.members || [];
        if (members.length >= MAX_MEMBERS) {
            showToast(t("Collection is full ({max} members max)", { max: MAX_MEMBERS }), "err");
            return;
        }
        const ok = await withToast(
            () => updateGroup({ id: g.id, members: [...members, { ieee, ep: 1 }] }),
            t("Member added"), t("Failed"));
        if (ok === SUCCESS) refresh();
    }

    return (
        <div class="page">
            <div class="toolbar">
                <button onClick={() => bootstrapGroups().catch(e => showToast(e.message, "err"))}>{t("Refresh")}</button>
                <button class="primary" onClick={() => setCreating(true)}>{t("+ New Collection")}</button>
            </div>

            {groups.value.length === 0 ? (
                <p class="empty-text">{t("No collections yet.")}</p>
            ) : (
                <div id="groups-container">
                    {groups.value.map(g => (
                        <div key={g.id} class="card group-card">
                            <div class="group-header">
                                <strong>{g.name}</strong>{" "}
                                <span class="muted">#{g.id}</span>
                                <span class="toolbar-spacer" />
                                <button class="small danger" onClick={() => removeGroup(g)}>{t("Delete")}</button>
                            </div>
                            <div class="group-chips">
                                {(g.members || []).length === 0
                                    ? <span class="muted">{t("No members.")}</span>
                                    : (g.members || []).map(m => {
                                        const dev = devMap[m.ieee];
                                        return (
                                            <span key={m.ieee} class="chip">
                                                {dev ? dev.name || m.ieee : m.ieee}
                                                <button title={t("Remove")}
                                                        onClick={() => removeMember(g, m.ieee)}>×</button>
                                            </span>
                                        );
                                    })}
                            </div>
                            <AddMemberRow g={g} devices={devices.value || []}
                                          onAdd={(ieee) => addMember(g, ieee)} />
                            <div class="group-cmd-row">
                                <span class="muted">{t("Send:")}</span>
                                {GROUP_CMDS.map(c => (
                                    <button key={c.label} class="small"
                                            onClick={() => send(g, c)}>{t(c.label)}</button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <Modal open={creating}
                   title={t("New Collection")}
                   onClose={() => setCreating(false)}
                   footer={<>
                       <button onClick={() => setCreating(false)}>{t("Cancel")}</button>
                       <button class="primary" onClick={doCreate}>{t("Create")}</button>
                   </>}>
                <label class="field-label">{t("Name")}</label>
                <input class="field-input" value={newName}
                       onInput={(e) => setNewName(e.currentTarget.value)} />
                <p class="field-hint">{t("A collection re-sends one command to every member (gateway fan-out). For hardware zone-remotes, use a device's Groups tab instead. Add devices from the collection card after creating.")}</p>
            </Modal>
        </div>
    );
}

// Device picker + Add button on each group card. Lists only devices that are
// not already members; ep defaults to 1 (same default the command fan-out and
// the firmware member parser use).
function AddMemberRow({ g, devices, onAdd }) {
    const [sel, setSel] = useState("");
    const memberSet = new Set((g.members || []).map(m => m.ieee));
    const candidates = devices.filter(d => !memberSet.has(d.ieee));
    if (candidates.length === 0) return null;
    return (
        <div class="group-add-row">
            <select class="field-input small" value={sel}
                    onChange={(e) => setSel(e.currentTarget.value)}>
                <option value="">{t("Add device…")}</option>
                {candidates.map(d => (
                    <option key={d.ieee} value={d.ieee}>{d.name || d.ieee}</option>
                ))}
            </select>
            <button class="small primary" disabled={!sel}
                    onClick={() => { onAdd(sel); setSel(""); }}>{t("Add")}</button>
        </div>
    );
}
