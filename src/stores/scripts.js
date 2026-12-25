// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { call } from "../ws/client.js";
import { createCrudStore } from "./crud.js";

// ScriptMeta: { name, size, status? }
const store = createCrudStore({
    name: "script", listCmd: "script.list", listKey: "scripts", idKey: "name",
});
export const scripts          = store.sig;
export const bootstrapScripts = store.bootstrap;

export function readScript(name)           { return call("script.read",  { name }); }
export function deleteScript(name)         { return call("script.delete",{ name }); }
export function runScript(name, args = {}) { return call("script.run",   { name, args }); }
// Apply: restart the Lua engine so handlers use the saved text (firmware that reports remote_scripts).
export function reloadScripts()            { return call("script.reload"); }

// A script source as the raw body of a POST to the hub's REST routes.
async function postScript(path, src) {
    let token = null;
    try { token = localStorage.getItem("zhac_token"); } catch (_) {}
    // Cache-Control: no-store guards against a future service-worker
    // intercept caching a state-mutating POST. Browsers don't cache POST
    // by default; this is a belt-and-braces declaration for the day a SW
    // appears. `cache: "no-store"` on the request init covers the fetch
    // cache layer too.
    const headers = {
        "Content-Type":  "text/plain;charset=utf-8",
        "Cache-Control": "no-store",
    };
    if (token) headers["X-Api-Key"] = token;
    const r = await fetch(path, { method: "POST", headers, body: src ?? "", cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${await r.text()}`);
    return r;
}

// For restoring a backup and for texts too long for one WebSocket frame: takes up to 16 KB
// (LUA_SCRIPT_SRC_MAX) of raw body and stores it as it is.
export async function writeScript(name, src) {
    const r = await postScript(`/api/scripts/${encodeURIComponent(name)}`, src);
    try { return await r.json(); } catch (_) { return { ok: true }; }
}

// The editor's Save: the WebSocket command refuses a text that does not compile, or one script too many, and names
// why; the REST route stores anything that fits (which is what restoring a backup wants). A text too long for one
// frame can only go over REST, so it is checked first.
export async function saveScript(name, src) {
    try { return await call("script.write", { name, src }); }
    catch (e) {
        if (e.message !== "too_large") throw e;
        const c = await checkScript(src);
        if (!c.ok) throw new Error(`check:${c.line}:${c.err}`);
        return writeScript(name, src);
    }
}

// The editor's syntax check: {ok, err, line}. A source too long for one
// WebSocket frame goes over REST.
export async function checkScript(src) {
    try { return await call("script.check", { name: "check", src }); }
    catch (e) {
        if (e.message !== "too_large") throw e;
        const r = await (await postScript("/api/scripts/check/check", src)).json();
        // This route answers with Lua's own text, which names the line a second time.
        if (r.err) r.err = r.err.replace(/^\[string "[^"]*"\]:\d+: /, "");
        return r;
    }
}
