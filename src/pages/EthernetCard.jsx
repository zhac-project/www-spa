// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Ethernet: the link, and where the hub's address comes from (GET/PUT /api/net/address). A new address is on
// trial in the hub: a sign-in on it keeps it, else the hub goes back by itself. This page only says so and looks again.
import { useEffect, useState } from "preact/hooks";
import { Card } from "../components/Card.jsx";
import { rest } from "../rest.js";
import { call } from "../ws/client.js";
import { msg, t, tx } from "../i18n.js";
import { onLinux } from "../stores/status.js";

const NOTES = {
    not_opened: msg("The last change was undone: nobody signed in at the new address in time."),
    no_gateway: msg("The last change was undone: the gateway did not answer."),
    no_lease:   msg("The last change was undone: the router gave no address."),
    moved:      msg("The fixed address does not fit this network: its gateway does not answer. The hub uses an address from the router until you change the setting or it is back in its own network."),
    not_stored: msg("The hub could not store the address: it lasts until the next restart."),
};
const FIELDS = [["ip", msg("Address")], ["netmask", msg("Netmask")], ["gateway", msg("Gateway")], ["dns", msg("DNS server")]];

const onTrial = (x) => x ? { ...x, until: Date.now() + x.left * 1000 } : null;

export function EthernetCard() {
    const [net, setNet]     = useState(null);
    const [addr, setAddr]   = useState(null);    // null: not loaded, or a firmware without the setting
    const [form, setForm]   = useState(null);    // null until something is changed
    const [err, setErr]     = useState("");
    const [busy, setBusy]   = useState(false);
    const [trial, setTrial] = useState(null);    // the address the hub was just told to try

    const loadNet = () => call("net.status").then(setNet).catch(() => setNet({}));
    const look = () => rest("GET", "/api/net/address").then((a) => { setAddr(a); setTrial(onTrial(a.trial)); loadNet(); });
    useEffect(() => { loadNet(); look().catch(() => {}); }, []);
    const over = !!trial && Date.now() > trial.until + 60e3;   // back by then, or gone: this address may be another device's soon
    useEffect(() => {
        if (!trial || over) return;
        const id = setInterval(() => look().catch(() => setTrial((x) => x && { ...x })), 3000);   // no answer: elsewhere for now
        return () => clearInterval(id);
    }, [!trial, over]);

    const n = net || {};
    const rows = [
        [t("Link##ethernet"), n.link_up ? onLinux() && !n.speed_mbps ? t("Link up") : t("{speed} Mbit/s, {duplex} duplex", { speed: n.speed_mbps || "?", duplex: n.duplex || "?" }) : t("down##link")],
        [t("Address"),  n.ip || "—"],
        [t("Gateway"),  n.gateway || "—"],
        [t("Hostname"), n.hostname ? n.hostname + ".local" : "—"],
        [t("MAC"),      n.mac || "—"],
    ];

    // A fixed address starts from the one the hub has: that is the one most want to keep.
    const f = form || (addr && { mode: addr.mode, ...Object.fromEntries(FIELDS.map(([k]) => [k, (addr.mode === "fixed" ? addr : addr.now)[k] || ""])) });
    const set = (patch) => setForm({ ...f, ...patch });

    async function save() {
        setBusy(true); setErr("");
        try {
            const next = f.mode === "dhcp" ? { mode: "dhcp" } : Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]));
            const { trial_s } = await rest("PUT", "/api/net/address", next);
            setForm(null);
            if (trial_s) { setAddr({ ...addr, note: "" }); setTrial(onTrial({ ...next, left: trial_s })); } else await look();
        } catch (e) { setErr(e.message); }
        setBusy(false);
    }

    return (
        <Card title={onLinux() ? t("Network") : t("Ethernet")}>
            {net == null ? "…" : (
                <table class="kv-table"><tbody>
                    {rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
                </tbody></table>
            )}
            {onLinux() ? <p class="field-hint">{t("The address is set in the system the hub runs on.")}</p>
             : !addr ? <p class="field-hint">{t("The address comes from your router (DHCP).")}</p>
             : trial ? <Trial trial={trial} over={over} now={addr.now} hostname={n.hostname} />
             : <>
                {NOTES[addr.note] && <p class="net-trial" role="status">{t(NOTES[addr.note])}</p>}
                <div class="net-form">
                    <label>{t("Address of the hub")}
                        <select value={f.mode} onChange={(e) => set({ mode: e.currentTarget.value })}>
                            <option value="dhcp">{t("from the router (DHCP)")}</option>
                            <option value="fixed">{t("fixed")}</option>
                        </select>
                    </label>
                    {f.mode === "fixed" && FIELDS.map(([k, label]) => (
                        <label key={k}>{t(label)}
                            <input type="text" inputMode="decimal" autoComplete="off" value={f[k]} maxLength={15}
                                   onInput={(e) => set({ [k]: e.currentTarget.value })} />
                        </label>
                    ))}
                </div>
                {err && <p class="error-text" role="alert">{err}</p>}
                {form && <div class="btn-strip" style="margin-top:8px">
                    <button class="primary small" onClick={save} disabled={busy}>{t("Save")}</button>
                    <button class="small" onClick={() => { setForm(null); setErr(""); }}>{t("Cancel")}</button>
                </div>}
                {f.mode === "fixed" && !f.gateway.trim() && <p class="net-trial">{t("Without a gateway the hub cannot notice that it is in another network. There it can only be reached from a computer with an address of this one.")}</p>}
                <p class="field-hint">{f.mode === "fixed"
                    ? t("Choose an address your router does not give to another device. The hub keeps a new address only after you have signed in on it; otherwise it goes back after 5 minutes.")
                    : t("The address comes from your router (DHCP).")}</p>
            </>}
        </Card>
    );
}

function Trial({ trial, over, now, hostname }) {
    const to = (host) => <a href={"http://" + host + "/"} target="_blank" rel="noopener">{host}</a>;
    const minutes = Math.max(1, Math.ceil((trial.until - Date.now()) / 60e3));
    const link = trial.mode === "fixed" ? to(trial.ip) : hostname ? to(hostname + ".local") : "…";
    const text = over ? tx("The hub no longer answers here: it has probably kept its new address. Open {link}.", { link })
        : trial.mode === "dhcp"
        ? tx("The hub is asking the router for an address. Look for it at {link} or in the router's list of devices. If the router gives none within {minutes} min, the hub goes back to {old}.",
            { link, minutes, old: <code>{now.ip || "…"}</code> })
        : trial.ip === location.hostname
            ? t("The hub keeps this address, now as a fixed one. This page connects again by itself in a moment.")
            : tx("The hub is trying a new address. Open {link} and sign in there within {minutes} min: that keeps it. Otherwise the hub goes back by itself.",
                { link, minutes });
    return <p class="net-trial" role="status">{text}</p>;
}
