// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Full-screen auth gate. Two modes driven by the auth store:
//  - "needsSetup": first-boot (or pre-password firmware upgrade) — the device
//    has no admin password yet; this one-time card sets it and logs in.
//  - "needsAuth": normal sign-in with the admin password, exchanged for the
//    API token via POST /api/auth/login. An "advanced" toggle still accepts a
//    raw 32-char API token (serial-log workflow / older firmware).
// On success the token is stored and the page reloads so the WebSocket
// re-handshakes with it (the same flow Settings uses).
import { useEffect, useState } from "preact/hooks";
import { authError, setupSecsLeft, probeAuth,
         submitToken, submitPassword, submitSetup } from "../stores/auth.js";
import { BrandHero } from "../components/BrandHero.jsx";
import { t, tx } from "../i18n.js";

// The first-claim window closed (hub powered on > 10 min ago, no password).
// Nothing to type: the only way forward is a power cycle, then a reload.
function SetupClosed() {
    const [busy, setBusy] = useState(false);
    async function retry() { setBusy(true); await probeAuth(); setBusy(false); }
    return (
        <div class="login-gate">
            <div class="login-card">
                <BrandHero darkLogo />
                <h2 class="login-title">{t("Set-up window closed")}</h2>
                <p class="login-lead">
                    {t("This hub has no admin password yet, but it only lets one be set in the first 10 minutes after it is powered on. That time has passed.")}
                </p>
                <ol class="login-steps">
                    <li>{t("Unplug the hub's power, wait a few seconds, plug it back in.")}</li>
                    <li>{t("Wait for it to come back (about half a minute).")}</li>
                    <li>{tx("Press {button} and set the password within 10 minutes.", { button: <strong>{t("Try again")}</strong> })}</li>
                </ol>
                <button class="primary" onClick={retry} disabled={busy}>
                    {busy ? t("Checking…") : t("Try again")}
                </button>
                <p class="login-hint">
                    {t("This keeps a hub that was never set up from being claimed by whoever finds it on the network later. Only someone who can reach its power can open it.")}
                </p>
            </div>
        </div>
    );
}

export function Login({ setup = false, closed = false }) {
    const [pw, setPw]           = useState("");
    const [confirm, setConfirm] = useState("");
    const [useToken, setUseToken] = useState(false);
    const [busy, setBusy]       = useState(false);
    const err = authError.value;
    const left = setupSecsLeft.value;

    // Countdown while the set-up card is open; at zero the store flips to
    // "setupClosed" on the next probe, so re-probe then.
    useEffect(() => {
        if (!setup || closed || left < 0) return;
        const timer = setInterval(() => {
            if (setupSecsLeft.value > 0) setupSecsLeft.value -= 1;
            else { clearInterval(timer); probeAuth(); }
        }, 1000);
        return () => clearInterval(timer);
    }, [setup, closed, left < 0]);

    if (closed) return <SetupClosed />;

    async function onSubmit(e) {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        const ok = setup ? await submitSetup(pw, confirm)
                 : useToken ? await submitToken(pw)
                 : await submitPassword(pw);
        setBusy(false);
        if (ok) location.reload();   // re-handshake WS + REST with the token
    }

    return (
        <div class="login-gate">
            <form class="login-card" onSubmit={onSubmit}>
                <BrandHero darkLogo />
                <h2 class="login-title">{setup ? t("Set admin password") : t("Sign in")}</h2>
                <p class="login-lead">
                    {setup
                        ? t("First boot: choose the admin password for this hub.") +
                          (left > 0 ? " " + t("You have {time} left before the hub closes set-up; a power cycle reopens it.",
                                              { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` }) : "")
                        : useToken
                            ? t("Paste the 32-character API token.")
                            : t("Enter the admin password.")}
                </p>
                <label class="login-field">
                    <span>{setup ? t("New password") : useToken ? t("API token") : t("Password")}</span>
                    <input type="password" value={pw} autoFocus
                           autocomplete={setup ? "new-password" : "current-password"}
                           spellcheck={false}
                           placeholder={setup ? t("8-63 characters")
                                       : useToken ? t("32-character token") : ""}
                           onInput={(e) => setPw(e.currentTarget.value)} />
                </label>
                {setup && (
                    <label class="login-field">
                        <span>{t("Confirm password")}</span>
                        <input type="password" value={confirm}
                               autocomplete="new-password" spellcheck={false}
                               onInput={(e) => setConfirm(e.currentTarget.value)} />
                    </label>
                )}
                {err && <p class="error-text">{err}</p>}
                <button type="submit" class="primary"
                        disabled={busy || !pw.trim() || (setup && !confirm.trim())}>
                    {busy ? t("Checking…") : setup ? t("Set password & sign in") : t("Sign in")}
                </button>
                {!setup && (
                    <p class="login-hint">
                        <a href="#" onClick={(e) => { e.preventDefault();
                                                      setUseToken(!useToken); setPw(""); }}>
                            {useToken ? t("Use password instead") : t("Use API token instead")}
                        </a>
                    </p>
                )}
                <p class="login-hint">
                    {setup
                        ? t("The password is stored on the device as a salted hash and can be changed later under Settings → Admin password.")
                        : t("Lost the password? Enter a wrong one five times, then switch the hub off and on. As it starts, it prints the API token on its console (a board: the USB serial port), and the token signs in here.")}
                </p>
            </form>
        </div>
    );
}
