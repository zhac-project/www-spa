// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// WebSocket transport: single long-lived connection, req/rsp correlation by id,
// and a plain event dispatcher for server-initiated messages. Auto-reconnects.
// Nothing connects until start() (stores/auth.js, once the sign-in gate has passed). A socket the hub refuses a token on is closed and not
// retried here: the refusal goes to onAuthRefused(fn), which decides when to try again (stores/auth.js).
import { ui } from "../stores/ui.js";
import { frameTooLarge } from "./frame.js";
import { t } from "../i18n.js";

let ws = null;
let seq = 1;
let reconnectTimer = null;
let authRefusedFn = null;
let firstSocket = null;                   // until the first socket has opened or closed: a promise (see call)
const pending = new Map();                // id -> { resolve, reject, cmd, sentAt }
const eventHandlers = new Map();          // event name -> [fn, ...]
const openHandlers = [];                  // fired every time the socket opens
const REQUEST_TIMEOUT_MS = 15000;         // belt-and-braces — reject stale requests

function wsUrl() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    // F18 (FINDINGS.md): the token no longer rides the URL query string (it
    // leaked into proxy / httpd access logs). The socket opens unauthenticated
    // and we authenticate with a first `auth` message — see the 'open' handler.
    return `${proto}://${location.host}/ws`;
}

function rejectAll(err) {
    for (const { reject } of pending.values()) reject(err);
    pending.clear();
}

function connect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    let refused = false;                      // the hub refused this socket's token: its close must not reconnect
    try { ws = new WebSocket(wsUrl()); }
    catch (e) {
        ui.value = { ...ui.value, connected: false };
        reconnectTimer = setTimeout(connect, 1000);
        return;
    }

    ws.addEventListener("open", () => {
        ui.value = { ...ui.value, connected: true };
        // F18: authenticate first (token in a frame, not the URL). Sent before
        // any openHandler command so the server marks this socket authed before
        // it processes them (WS messages are delivered in order).
        let token = null;
        try { token = localStorage.getItem("zhac_token"); } catch (_) {}
        if (token) {
            // The auth frame MUST carry an `id`: the firmware's on_ws_rx routes
            // only id-bearing frames to the envelope dispatcher (where the auth
            // handler lives); an id-less frame falls to the deprecated legacy
            // path and never authenticates, so the socket stays unauthed and
            // every real command is rejected. The reply has no pending entry:
            // the message handler reads it apart (a refusal ends this socket).
            try { ws.send(JSON.stringify({ id: "auth", cmd: "auth", args: { token } })); } catch (_) {}
        }
        for (const fn of openHandlers) { try { fn(); } catch (_) {} }
    });

    ws.addEventListener("close", () => {
        ui.value = { ...ui.value, connected: false };
        rejectAll(offline(t("websocket closed")));
        if (!refused) reconnectTimer = setTimeout(connect, 1000);
    });

    ws.addEventListener("error", () => {
        // No-op — 'close' will fire next and drive reconnect.
    });

    ws.addEventListener("message", (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }

        // Server event: broadcast to handlers.
        if (msg.event) {
            const list = eventHandlers.get(msg.event);
            if (list) for (const fn of list) { try { fn(msg.data); } catch (_) {} }
            return;
        }

        // The hub's answer to our token. A refusal says "auth failed" for a wrong token and for a locked-out IP alike, and every
        // refused token counts against the IP: so no blind retry here, whoever listens to onAuthRefused decides.
        if (msg.id === "auth") {
            if (!msg.ok && !refused) {
                refused = true;
                try { ws.close(); } catch (_) {}
                if (authRefusedFn) authRefusedFn();
            }
            return;
        }

        // Response to a request.
        if (msg.id != null && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.ok) resolve(msg.data);
            else reject(new Error(msg.err || t("request failed")));
        }
    });

    // The page mounts the moment start() runs, a handshake before the socket is open: its first calls wait for it. Added last, so the
    // auth frame above is sent before they are.
    if (firstSocket === null) {
        const sock = ws;
        firstSocket = new Promise((done) => {
            const settle = () => { firstSocket = false; done(); };
            sock.addEventListener("open", settle, { once: true });
            sock.addEventListener("close", settle, { once: true });
        });
    }
}

// Open the socket, once. Every caller before it gets "not connected".
let started = false;
export function start() {
    if (started) return;
    started = true;
    connect();
}

// The one listener for "the hub refused the token". Try again later with reconnectIn().
export function onAuthRefused(fn) { authRefusedFn = fn; }
export function reconnectIn(ms) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, ms);
}

// No answer from the hub, as opposed to an answer that is an error.
const offline = (text) => Object.assign(new Error(text), { offline: true });

// Fire a command; resolve with `data`, reject with Error(err). A command too
// long for one frame is refused here with "too_large": the hub would close
// the socket on it.
export function call(cmd, args = {}) {
    if (firstSocket && ws.readyState === WebSocket.CONNECTING) return firstSocket.then(() => call(cmd, args));
    return new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
            reject(offline(t("not connected")));
            return;
        }
        const id = seq++;
        const text = JSON.stringify({ id, cmd, args });
        if (frameTooLarge(text)) { reject(new Error("too_large")); return; }
        const entry = { resolve, reject, cmd, sentAt: Date.now() };
        pending.set(id, entry);
        try { ws.send(text); }
        catch (e) { pending.delete(id); reject(e); return; }
        setTimeout(() => {
            if (pending.get(id) === entry) {
                pending.delete(id);
                reject(new Error(t("request timed out: {cmd}", { cmd })));
            }
        }, REQUEST_TIMEOUT_MS);
    });
}

// Subscribe to a server event. Returns an unsubscribe fn.
export function on(event, fn) {
    if (!eventHandlers.has(event)) eventHandlers.set(event, []);
    eventHandlers.get(event).push(fn);
    return () => {
        const arr = eventHandlers.get(event);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
    };
}

// Run fn every time the socket opens (first connect + every reconnect).
// Returns an unsubscribe fn — symmetric with `on()` so page-level effects
// can register/teardown cleanly without leaking into `openHandlers`.
export function onOpen(fn) {
    openHandlers.push(fn);
    if (ws && ws.readyState === WebSocket.OPEN) { try { fn(); } catch (_) {} }
    return () => {
        const i = openHandlers.indexOf(fn);
        if (i >= 0) openHandlers.splice(i, 1);
    };
}
