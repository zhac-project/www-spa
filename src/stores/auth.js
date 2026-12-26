// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Auth-gate state.
//
// The controller's REST + WebSocket API is auth-gated when "Auth (bearer
// token)" is enabled on the device — which is the secure-by-default state on a
// fresh unit. Without a valid token the WS handshake is rejected and every
// gated REST call returns 401, which used to leave the SPA a blank shell with
// no explanation (the only token field lived in Settings, itself unreachable
// while unauthenticated).
//
// This store probes the PUBLIC `/api/status` for `auth_enabled`, validates any
// token already saved in this browser, and drives <App> to show the <Login>
// gate instead of an empty page.
import { signal } from "@preact/signals";
import { start as startSocket, onAuthRefused, reconnectIn } from "../ws/client.js";
import { t, msg } from "../i18n.js";

// "checking"  — probe in flight
// "ok"        — auth off, or auth on and we hold a working token → render app
// "needsAuth" — auth on and we have no valid token → show <Login> (password)
// "needsSetup"— auth on but the device has NO admin password yet → show the
//               one-time "set admin password" card (first boot / pre-password
//               firmware upgrade). Setting it logs this browser in.
// "setupClosed" — auth on, no password, but the hub was powered on more than
//               ten minutes ago: the setup endpoint refuses until someone
//               power-cycles it (bounded first claim). Card explains that.
// "offline"   — /api/status unreachable (device down / booting) → retry pane
export const authState = signal("checking");
export const authError = signal("");
// Seconds the first-claim window has left, from /api/status; the setup card
// shows a countdown so the owner knows why it may close on them.
export const setupSecsLeft = signal(0);

function storedToken() {
    try { return localStorage.getItem("zhac_token") || ""; } catch (_) { return ""; }
}

// Check a token against a GATED endpoint. `/api/status` is public so it
// can't test a token; `/api/devices` is a stable gated GET: 200 with a good
// token, 401 with a wrong one, 429 while the hub has locked this IP out (a good
// token is refused then too). Returns the HTTP status, 0 when the hub is
// unreachable.
async function tokenStatus(token) {
    try {
        const r = await fetch("/api/devices", {
            headers: { "X-Api-Key": token },
            cache: "no-store",
        });
        return r.status;
    } catch (_) {
        return 0;
    }
}

// Success is an explicit 2xx so a wrong URL (404) or a network error fails
// closed rather than accepting a bad token.
async function tokenAccepted(token) {
    const st = await tokenStatus(token);
    return st >= 200 && st < 300;
}

// The sign-in gate is passed: open the WebSocket (it opens no sooner, so a browser that must sign in does not knock on the hub), and
// before the app mounts, so that what mounts finds the socket connecting.
function passGate() { startSocket(); authState.value = "ok"; }

const STALE_TOKEN = msg("This browser's sign-in is no longer valid. Sign in again.");
function dropStaleToken() { try { localStorage.removeItem("zhac_token"); } catch (_) {} }

// The hub refused this page's token on the WebSocket (ws/client.js stops there).
// Its "auth failed" is the same for a wrong token and for a locked-out IP, and
// every refused token counts against that lockout (5 in 60 s, auth.cpp), so
// ask REST which it is and never send the token again at once:
//   401 -> the token is gone: forget it, back to the sign-in card
//   429 -> locked out, the token may be fine: try once, after the window
//   200 -> works now (the lockout ended, or a race): try again in 5 s
//   0   -> the hub is away: the usual 1 s
onAuthRefused(async () => {
    const st = await tokenStatus(storedToken());
    if (st === 401) {
        dropStaleToken();
        authError.value = t(STALE_TOKEN);
        authState.value = "needsAuth";
    } else {
        reconnectIn(st === 429 ? 65000 : st === 0 ? 1000 : 5000);
    }
});

// The hub refused a request as not coming from its own page (firmware
// review 2026-10-24 HS-01): with sign-in off, and for the first password
// set-up, it answers only at its IP address or <name>.local, and only to a
// page that is not behind a proxy rewriting Host.
const CROSS_SITE_HELP =
    msg("The hub did not accept this address. Open it at its IP address or at its .local name (a reverse proxy in front of it must pass the Host header through).");

async function isCrossSite(r) {
    if (r.status !== 403) return false;
    return (await r.clone().json().then(d => d && d.error).catch(() => "")) === "cross_site";
}

// Probe auth state once on boot (and on manual retry).
export async function probeAuth() {
    authState.value = "checking";
    authError.value = "";
    let status;
    try {
        const r = await fetch("/api/status", { cache: "no-store" });
        if (await isCrossSite(r)) {
            authError.value = t(CROSS_SITE_HELP);
            authState.value = "offline";
            return;
        }
        if (!r.ok) throw new Error("status " + r.status);
        status = await r.json();
    } catch (_) {
        authState.value = "offline";
        return;
    }
    if (!status || status.auth_enabled !== true) {
        passGate();                    // auth disabled on the device — no gate
        return;
    }
    const token = storedToken();
    const st = token ? await tokenStatus(token) : 0;
    if (st >= 200 && st < 300) {
        passGate();                    // valid token beats setup — don't re-gate
        return;
    }
    if (st === 429) {                  // this IP is locked out for a minute: the token may be fine, and a login would be refused too
        authError.value = t("Too many sign-in attempts from this address. Wait a minute, then press Retry.");
        authState.value = "offline";
        return;
    }
    if (st === 401) dropStaleToken();  // the hub does not know it any more
    // No admin password on the device yet (fresh unit, or upgraded from
    // token-only firmware) → force the one-time setup card before login.
    if (status.auth_storage_error === true) {
        // The hub could not open its sign-in storage and locked itself with a
        // token that only the serial console shows (auth.cpp, fail closed).
        authError.value = t("The hub's sign-in storage is not readable. Sign in with the token printed on its serial console (Use API token), then reset storage from Settings.");
        authState.value = "needsAuth";
        return;
    }
    if (status.auth_setup_required !== true) {
        if (st === 401) authError.value = t(STALE_TOKEN);
        authState.value = "needsAuth";
        return;
    }
    // Older firmware has no window: treat a missing field as open.
    const left = typeof status.auth_setup_secs_left === "number" ? status.auth_setup_secs_left : -1;
    setupSecsLeft.value = left;
    authState.value = left === 0 ? "setupClosed" : "needsSetup";
}

// Password login: exchange the password for the API token via
// POST /api/auth/login, persist the token, and let the caller reload.
export async function submitPassword(password) {
    authError.value = "";
    const pw = password || "";
    if (!pw) { authError.value = t("Enter the admin password."); return false; }
    let r;
    try {
        r = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: pw }),
        });
    } catch (_) {
        authError.value = t("Device unreachable — try again.");
        return false;
    }
    if (r.status === 401) {
        authError.value = t("Wrong password.");
        return false;
    }
    if (r.status === 429) {           // locked out for a minute (firmware review 2026-10-24 HS-06)
        authError.value = t("Too many wrong passwords — wait a minute, then try again.");
        return false;
    }
    if (await isCrossSite(r)) {
        authError.value = t(CROSS_SITE_HELP);
        return false;
    }
    if (r.status === 409) {           // no password set — flip to setup card
        authState.value = "needsSetup";
        return false;
    }
    if (!r.ok) {
        authError.value = t("Login failed ({status}).", { status: r.status });
        return false;
    }
    const data = await r.json().catch(() => null);
    if (!data || !data.token) {
        authError.value = t("Unexpected response from the device.");
        return false;
    }
    try { localStorage.setItem("zhac_token", data.token); } catch (_) {}
    return true;
}

// One-time first-boot setup: set the admin password and log this browser in.
export async function submitSetup(password, confirm) {
    authError.value = "";
    const pw = password || "";
    if (pw.length < 8 || pw.length > 63) {
        authError.value = t("Password must be 8-63 characters.");
        return false;
    }
    if (pw !== (confirm || "")) {
        authError.value = t("Passwords don't match.");
        return false;
    }
    let r;
    try {
        r = await fetch("/api/auth/setup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: pw }),
        });
    } catch (_) {
        authError.value = t("Device unreachable — try again.");
        return false;
    }
    if (r.status === 403) {
        const why = await r.json().then(d => d && d.error).catch(() => "");
        if (why === "cross_site") {     // not the hub's own address: say how to reach it
            authError.value = t(CROSS_SITE_HELP);
            return false;
        }
        if (why === "setup_closed") {   // the ten-minute window ran out
            setupSecsLeft.value = 0;
            authState.value = "setupClosed";
            return false;
        }
        authState.value = "needsAuth";  // someone else just claimed it — log in
        authError.value = t("A password was already set — sign in with it.");
        return false;
    }
    if (!r.ok) {
        authError.value = t("Setup failed ({status}).", { status: r.status });
        return false;
    }
    const data = await r.json().catch(() => null);
    if (!data || !data.token) {
        authError.value = t("Unexpected response from the device.");
        return false;
    }
    try { localStorage.setItem("zhac_token", data.token); } catch (_) {}
    return true;
}

// Called from the <Login> form. Validates, then persists the token; the caller
// reloads so ws/client.js re-handshakes with it (the same flow Settings uses).
export async function submitToken(token) {
    authError.value = "";
    const tok = (token || "").trim();
    if (tok.length !== 32) {
        authError.value = t("Token must be exactly 32 characters.");
        return false;
    }
    if (!(await tokenAccepted(tok))) {
        authError.value = t("Token rejected — check the value on the device serial log.");
        return false;
    }
    try { localStorage.setItem("zhac_token", tok); } catch (_) {}
    return true;
}
