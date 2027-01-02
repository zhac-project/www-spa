// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › VPN: this hub as a client of the owner's WireGuard server. Shown by firmware built with it (status.vpn).
import { useEffect, useRef, useState } from "preact/hooks";
import { showToast } from "../stores/ui.js";
import { Card } from "../components/Card.jsx";
import { Badge } from "../components/Badge.jsx";
import { loadVpn, saveVpn, removeVpn, vpnError, SAMPLE } from "../vpn.js";
import { t, tx } from "../i18n.js";

export function VpnCard({ signIn }) {
    const [view, setView] = useState({});    // {s: the hub's answer, err}: a new object with every answer, which plans the next question
    const [form, setForm] = useState(false); // the form for another file
    const [file, setFile] = useState("");
    const [busy, setBusy] = useState(false);
    const asked = useRef(0);                 // the newest question: an older one's late answer is dropped
    const { s, err } = view;

    async function look() {
        const me = ++asked.current;
        let next;
        try { next = { s: await loadVpn() }; } catch (e) { next = { s, err: e.message }; }
        if (me === asked.current) setView(next);
    }
    useEffect(() => { look(); }, []);
    useEffect(() => {
        if (!s && !err) return;
        const id = setTimeout(look, s?.state === "connecting" ? 2000 : 10000);
        return () => clearTimeout(id);
    }, [view]);

    async function run(ask) {
        const me = ++asked.current;
        setBusy(true);
        let next = { ...view };
        try {
            next = { s: await ask() };
            close();
        } catch (e) { showToast(vpnError(e.message), "err"); }   // what was pasted stays, to be corrected
        setBusy(false);
        if (me === asked.current) setView(next);
    }
    function close() { setForm(false); setFile(""); }

    const title = t("VPN (WireGuard)");
    if (!s) return <Card title={title}>{err ? <p class="error-text">{vpnError(err)}</p> : "…"}</Card>;
    const set = s.state !== "none";
    const button = (label, act, cls = "small") => <button type="button" class={cls} disabled={busy} onClick={act}>{label}</button>;
    const badge = {
        up:         <Badge kind="ok">{t("connected##vpn")}</Badge>,
        connecting: <Badge kind="warn">{t("connecting…##vpn")}</Badge>,
        no_address: <Badge kind="err">{t("server not found##vpn")}</Badge>,
        failed:     <Badge kind="err">{t("did not start##vpn")}</Badge>,
    }[s.state];

    return (
        <Card title={title}>
            {!set && <p class="field-hint" style="margin:0 0 8px">
                {t("Open the hub from outside through your own WireGuard server (a router, a home server, a rented one). The hub connects to it by itself, so your router needs no open port. On the server add a client for the hub and paste that client's file here.")}
            </p>}
            {!signIn && <p class="error-text" style="padding:0 0 8px">
                {tx("Sign-in is off: anyone in this VPN can control the hub. Turn on {auth} above first.", { auth: <b>{t("Auth (bearer token)")}</b> })}
            </p>}
            {set && <>
                <div class="btn-strip">{badge} <span>{s.server}:{s.port}</span></div>
                <p style="margin-top:10px">{tx("In the VPN this hub is at {address}", { address: <a href={`http://${s.address}/`}>{s.address}</a> })}</p>
                {s.state === "connecting" && <p class="field-hint">{t("If this lasts longer than a minute, check the file and that the server can be reached. The hub keeps trying.")}</p>}
            </>}
            {err && <p class="error-text">{vpnError(err)}</p>}
            {!set || form ? <>
                <label>{t("Client file")}
                    <textarea rows="9" class="mono" value={file} autocomplete="off" autocapitalize="none" spellcheck={false}
                              placeholder={SAMPLE}
                              onInput={(e) => setFile(e.currentTarget.value)} />
                </label>
                <p class="field-hint" style="margin:0 0 8px">{t("The hub keeps the file's keys and never shows them again.")}</p>
                <div class="btn-strip">
                    {button(t("Connect"), () => run(() => saveVpn(file)), "primary small")}
                    {form && button(t("Cancel"), close)}
                </div>
            </> : <div class="btn-strip" style="margin-top:10px">
                {button(t("Replace the file"), () => setForm(true))}
                {button(t("Remove"), () => confirm(t("Remove the VPN? The hub forgets the file and can no longer be opened through it.")) && run(removeVpn))}
            </div>}
        </Card>
    );
}
