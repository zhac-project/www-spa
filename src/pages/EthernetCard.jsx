// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Ethernet: the link, and where the hub's address comes from (GET/PUT /api/net/address). A new address is on
// trial in the hub: a sign-in on it keeps it, else the hub goes back by itself. This page only says so and looks again.
import { useEffect, useState } from "preact/hooks";
import { Card } from "../components/Card.jsx";
import { rest } from "../rest.js";
import { call } from "../ws/client.js";
import { msg, t, tx } from "../i18n.js";

const NOTES = {
    not_opened: msg("The last change was undone: nobody signed in at the new address in time."),
    no_gateway: msg("The last change was undone: the gateway did not answer."),
    no_lease:   msg("The last change was undone: the router gave no address."),
    moved:      msg("The fixed address does not fit this network: its gateway does not answer. The hub uses an address from the router until you change the setting or it is back in its own network."),
    not_stored: msg("The hub could not store the address: it lasts until the next restart."),
};
const FIELDS = [["ip", msg("Address")], ["netmask", msg("Netmask")], ["gateway", msg("Gateway")], ["dns", msg("DNS server")]];

export function EthernetCard() {
    const [net, setNet]     = useState(null);
    const [addr, setAddr]   = useState(null);    // null: not loaded, or a firmware without the setting
    const [form, setForm]   = useState(null);    // null until something is changed
    const [err, setErr]     = useState("");
    const [busy, setBusy]   = useState(false);
    const [trial, setTrial] = useState(null);    // the address the hub was just told to try

    const loadNet = () => call("net.status").then(setNet).catch(() => setNet({}));
    const look = () => rest("GET", "/api/net/address").then((a) => { setAddr(a); setTrial(a.trial || null); loadNet(); });
    useEffect(() => { loadNet(); look().catch(() => {}); }, []);
    useEffect(() => {
        if (!trial) return;
        const id = setInterval(() => look().catch(() => {}), 3000);   // no answer: the hub is elsewhere for now
        return () => clearInterval(id);
    }, [!trial]);

    const n = net || {};
    const rows = [
        [t("Link##ethernet"), n.link_up ? t("{speed} Mbit/s, {duplex} duplex", { speed: n.speed_mbps || "?", duplex: n.duplex || "?" }) : t("down##link")],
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
            if (trial_s) { setAddr({ ...addr, note: "" }); setTrial({ ...next, left: trial_s }); } else await look();
        } catch (e) { setErr(e.message); }
        setBusy(false);
    }

    return (
        <Card title={t("Ethernet")}>
            {net == null ? "…" : (
                <table class="kv-table"><tbody>
                    {rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
                </tbody></table>
            )}
            {!addr ? <p class="field-hint">{t("The address comes from your router (DHCP).")}</p>
             : trial ? <Trial trial={trial} now={addr.now} hostname={n.hostname} />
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
                <p class="field-hint">{f.mode === "fixed"
                    ? t("Choose an address your router does not give to another device. The hub keeps a new address only after you have signed in on it; otherwise it goes back after 5 minutes.")
                    : t("The address comes from your router (DHCP).")}</p>
            </>}
        </Card>
    );
}

function Trial({ trial, now, hostname }) {
    const name = hostname + ".local", url = (host) => "http://" + host + "/";
    const minutes = Math.ceil(trial.left / 60);
    const text = trial.mode === "dhcp"
        ? tx("The hub is asking the router for an address. Look for it at {name} or in the router's list of devices. If the router gives none within {minutes} min, the hub goes back to {old}.",
            { name: hostname ? <a href={url(name)}>{name}</a> : "…", minutes, old: <code>{now.ip || "…"}</code> })
        : trial.ip === now.ip || trial.ip === location.hostname
            ? t("The hub keeps this address, now as a fixed one. This page connects again by itself in a moment.")
            : tx("The hub is trying {ip}. Open {link} and sign in there within {minutes} min: that keeps the address. Otherwise the hub goes back by itself.",
                { ip: <code>{trial.ip}</code>, link: <a href={url(trial.ip)} target="_blank" rel="noopener">{url(trial.ip)}</a>, minutes });
    return <p class="net-trial" role="status">{text}</p>;
}
