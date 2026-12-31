// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Neighbour hubs: the ZHAC hubs in the same network that this hub's rules can send events to (hub.event). They
// share a group code. The calls and the hub's error words: src/hubs.js. A firmware without /api/hubs answers 404: no card.
import { useEffect, useRef, useState } from "preact/hooks";
import { showToast } from "../stores/ui.js";
import { Card } from "../components/Card.jsx";
import { Badge } from "../components/Badge.jsx";
import { loadHubs, hubsDo, hubError } from "../hubs.js";
import { copyText } from "../utils/clipboard.js";
import { t, tn, tx } from "../i18n.js";

export function HubsCard() {
    const [view, setView] = useState({});     // {s: the hub's answer, err, stop}: a new object with every answer, which plans the next question
    const [form, setForm] = useState("");     // the open form: "join", "rename", "add"
    const [name, setName] = useState("");
    const [text, setText] = useState("");     // the code or the address
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const asked = useRef(0);                  // the newest question: an older one's late answer is dropped
    const { s, err } = view;

    async function look(first) {
        const me = ++asked.current;
        let next;
        try {
            next = { s: await loadHubs() };
            if (first && next.s.group) next = { s: await hubsDo("search") };   // who is there now
        } catch (e) { next = { s, err: e.message, stop: e.status < 500, gone: e.status === 404 }; }
        if (me === asked.current) setView(next);
    }
    useEffect(() => { look(true); }, []);
    useEffect(() => {
        if (!asked.current || view.stop || (!s && !err)) return;
        const id = setTimeout(look, s?.searching ? 1000 : 5000);
        return () => clearTimeout(id);
    }, [view]);
    if (view.gone) return null;

    async function run(op, args) {
        const me = ++asked.current;
        setBusy(true);
        let next = { ...view };
        try {
            next = { s: await hubsDo(op, args) };
            open("");
        } catch (e) { showToast(hubError(e.message), "err"); }   // what was typed stays, to be corrected
        setBusy(false);
        if (me === asked.current) setView(next);
    }
    function open(which) { setForm(which); setText(""); setCode(""); setName(which === "rename" ? s.name : ""); }
    async function showCode() {
        try { setCode((await hubsDo("code")).code); } catch (e) { showToast(hubError(e.message), "err"); }
    }
    async function copy() {
        const ok = await copyText(code);
        showToast(ok ? t("Code copied") : t("Clipboard unavailable: select the code and copy it"), ok ? "ok" : "err");
    }

    const field = (label, value, set, hint) => (
        <label>{label}
            <input type="text" value={value} autocomplete="off" autocapitalize="none" spellcheck={false} placeholder={hint}
                   onInput={(e) => set(e.currentTarget.value)} />
        </label>
    );
    const button = (label, act, cls = "small") => <button type="button" class={cls} disabled={busy} onClick={act}>{label}</button>;
    const cancel = button(t("Cancel"), () => open(""));

    if (!s) return <Card title={t("Neighbour hubs")}>{err ? <p class="error-text">{hubError(err)}</p> : "…"}</Card>;
    if (!s.group) return (
        <Card title={t("Neighbour hubs")}>
            <p class="field-hint" style="margin:0 0 8px">
                {t("Several ZHAC hubs in one network, a hub in each building: a rule on one hub can send an event to a rule on another. No internet is needed. The hubs trust each other by the code of their group.")}
            </p>
            {field(t("Name of this hub"), name, setName, "house_a")}
            {form === "join" ? <>
                {field(t("Group code"), text, setText, "zhac-group-…")}
                <p class="field-hint" style="margin:0 0 8px">{tx("The code is on a hub that is in the group: Settings › Neighbour hubs › {button}.", { button: <b>{t("Show the code")}</b> })}</p>
                <div class="btn-strip">
                    {button(t("Join##group"), () => run("join", { code: text, name }), "primary small")}{cancel}
                </div>
            </> : <div class="btn-strip">
                {button(t("Create a group"), () => run("create", { name }), "primary small")}
                {button(t("Join a group"), () => setForm("join"))}
            </div>}
        </Card>
    );

    return (
        <Card title={t("Neighbour hubs")}>
            {form === "rename" ? <>
                {field(t("Name of this hub"), name, setName)}
                <p class="field-hint" style="margin:0 0 8px">{t("Rules on the other hubs that name this hub need the new name.")}</p>
                <div class="btn-strip">{button(t("Save"), () => run("rename", { name }), "primary small")}{cancel}</div>
            </> : <div class="btn-strip">
                <span>{tx("This hub: {name}", { name: <b>{s.name}</b> })}</span>
                {button(t("Rename"), () => open("rename"))}
            </div>}
            {s.hubs.map((h) => (
                <div key={h.name} data-hub={h.name} style="margin-top:10px">
                    <div class="btn-strip">
                        <b>{h.name}</b> <code>{h.ip}</code>
                        {h.up == null ? <Badge kind="off">{t("asking…##hub")}</Badge> :
                         h.up ? <Badge kind={h.error ? "warn" : "ok"}>{t("answers##hub")}</Badge> : <Badge kind="err">{t("no answer##hub")}</Badge>}
                        <button type="button" class="small" style="margin-left:auto" disabled={busy} aria-label={t("Remove {name}", { name: h.name })}
                                onClick={() => confirm(t("Remove {name} from the list? This is for a hub that is gone: one that is still in the group comes back by itself.", { name: h.name }))
                                               && run("remove", { name: h.name })}>✕</button>
                    </div>
                    {h.error && h.error !== "no_answer" && <p class="field-hint">{hubError(h.error)}</p>}
                    {h.lost > 0 && <p class="field-hint">{tn(h.lost, "{n} event did not reach it since this hub started", "{n} events did not reach it since this hub started")}</p>}
                </div>
            ))}
            {!s.hubs.length && <p class="empty-text">{s.searching ? t("Looking for the other hubs…") :
                t("No other hub yet. On the other hub open Settings › Neighbour hubs, press \"Join a group\" and paste this group's code.")}</p>}
            {s.note && <p class="error-text">{s.note.ip}: {hubError(s.note.error)}</p>}
            {err && <p class="error-text">{hubError(err)}</p>}

            {code && <>
                <p style="margin-top:10px"><code class="mono" style="overflow-wrap:anywhere">{code}</code></p>
                <p class="field-hint" style="margin:0 0 8px">{t("Whoever has this code can send events to your hubs. Copy it only inside your own network.")}</p>
                <div class="btn-strip">{button(t("Copy"), copy)}{button(t("Hide"), () => setCode(""))}</div>
            </>}
            {form === "add" ? <>
                {field(t("Address of the other hub"), text, setText, "192.168.1.20")}
                <p class="field-hint" style="margin:0 0 8px">{t("Hubs find each other by themselves. An address is needed only when the network does not let that through.")}</p>
                <div class="btn-strip">{button(t("Add"), () => run("add", { ip: text.trim() }), "primary small")}{cancel}</div>
            </> : <div class="btn-strip" style="margin-top:10px">
                {!code && button(t("Show the code"), showCode)}
                {button(t("Add by address"), () => open("add"))}
                {button(t("Leave the group"), () => confirm(t("Leave the group? This hub forgets the code and its neighbours, and its hub.event rules stop working.")) && run("leave"))}
            </div>}
            <p class="field-hint" style="margin-top:10px">
                {tx("In a rule: {send} sends the event, and on {hub} it fires {on}. {all} sends it to every hub of the group.",
                    { send: <code>hub.event {s.hubs[0]?.name || "house_b"} door_open</code>, hub: s.hubs[0]?.name || "house_b",
                      on: <code>ON Event#{s.name}/door_open</code>, all: <code>hub.event * door_open</code> })}
            </p>
        </Card>
    );
}
