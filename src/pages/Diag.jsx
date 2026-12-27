// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Unhandled ZCL frames table. Simple read-only view; refresh pulls fresh data.
import { useEffect, useState } from "preact/hooks";
import { diag, bootstrapDiag } from "../stores/diag.js";
import { fmtAgo, hex16 } from "../utils.js";
import { showToast } from "../stores/ui.js";
import { call } from "../ws/client.js";
import { t, tn } from "../i18n.js";

// Every task with its CPU share, core, priority and stack headroom. The share
// is measured between two calls, so the first read after boot shows zeros and
// the page polls every 5 s while open. Firmware without the command leaves
// the card out.
function TasksCard() {
    const [tasks, setTasks] = useState(null);
    const [cores, setCores] = useState(1);
    useEffect(() => {
        let alive = true;
        const tick = () => call("diag.tasks")
            .then((d) => { if (alive && d) { setTasks(d.tasks || []); setCores(d.cores || 1); } })
            .catch(() => { if (alive) setTasks(false); });
        tick();
        const timer = setInterval(tick, 5000);
        return () => { alive = false; clearInterval(timer); };
    }, []);
    if (tasks === false || tasks === null) return null;
    const busy = tasks.reduce((a, k) => a + (k.cpu || 0), 0);
    return (
        <details class="card" open>
            <summary>{tn(cores, "Tasks — {count}, {busy} % busy of {total} % across {n} core", "Tasks — {count}, {busy} % busy of {total} % across {n} cores", { count: tasks.length, busy, total: cores * 100 })}</summary>
            <p class="muted">{t("CPU share over the last 5 s. Core \"any\" means the task may run on either core.")}</p>
            <table class="data-table">
                <thead><tr><th>{t("Task")}</th><th>{t("Core")}</th><th>{t("CPU %")}</th><th>{t("Prio")}</th><th>{t("Stack free")}</th></tr></thead>
                <tbody>
                    {tasks.map((k) => (
                        <tr key={k.name}>
                            <td><code class="mono">{k.name}</code></td>
                            <td>{k.core < 0 ? t("any##core") : k.core}</td>
                            <td>{k.cpu}</td>
                            <td>{k.prio}</td>
                            <td>{k.stack_free != null ? t("{n} B", { n: k.stack_free }) : "—"}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </details>
    );
}

export function DiagPage() {
    const entries = diag.value || [];
    return (
        <div class="page">
            <TasksCard />
            <div class="toolbar">
                <button onClick={() => bootstrapDiag().catch(e => showToast(e.message, "err"))}>{t("Refresh")}</button>
                <span class="muted">
                    {t("Unhandled ZCL frames — (cluster, attr_or_cmd) tuples that currently have no decoder.")}
                </span>
            </div>
            {entries.length === 0 ? (
                <p class="empty-text">{t("No unhandled frames — all traffic decoded cleanly.")}</p>
            ) : (
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>{t("Cluster")}</th><th>{t("Attr/Cmd")}</th><th>{t("Kind")}</th>
                            <th>{t("Count")}</th><th>{t("Last seen##frame")}</th><th translate="no">IEEE</th>
                        </tr>
                    </thead>
                    <tbody>
                        {entries.map((e, i) => (
                            <tr key={i}>
                                <td>{hex16(e.cluster)}</td>
                                <td>{hex16(e.id)}</td>
                                <td translate="no">{e.cs ? "cmd" : "attr"}</td>
                                <td>{e.count}</td>
                                <td>{fmtAgo(e.age_s)}</td>
                                <td><code class="mono">{e.ieee || "—"}</code></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}
