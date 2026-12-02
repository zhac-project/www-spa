// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Device › Options › Transition in a real browser: headless Chrome over the DevTools protocol, the page from a Vite dev
// server, the hub from tools/demo-server.mjs (the harness is the one of safety-ui.test.mjs, cut down). Skipped when there is no Chrome
// (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CHROME = process.env.CHROME_BIN ||
    ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].find((n) => spawnSync("which", [n]).status === 0);
const skip = CHROME ? false : "no Chrome (google-chrome, chromium) on PATH: set CHROME_BIN to run the browser tests";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
});
const lines = (child, stream, match) => new Promise((resolve, reject) => {   // the first line of `stream` that `match` finds
    let buf = "";
    child[stream].on("data", (d) => {
        buf += d;
        const m = buf.match(match);
        if (m) resolve(m);
    });
    child.on("exit", (code) => reject(new Error(`exited with ${code} before: ${buf.slice(-300)}`)));
});

// The demo hub's devices (tools/demo-server.mjs): a lamp with brightness and no transition set, a colour strip with 2 s, a plug without brightness.
const LAMP = "0x000B57FFFE8C4D21", STRIP = "0xa4c13853daa18635", PLUG = "0xA4C138F3E2D10B77";

// Runs in the page before its own scripts: keeps every device.options.set the page sends, as the hub gets it.
const HOOK = `(() => {
    const sent = window.__sent = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if (m.cmd === "device.options.set") sent.push(m.args); } catch (_) {}
        return send.call(this, data);
    };
})();`;

let demo, vite, chrome, profileDir, cdp, session, base, seq = 0, loads = 0;
const waits = new Map();
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++seq;
    waits.set(id, [resolve, reject]);
    cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});

before(async () => {
    if (skip) return;
    const demoPort = await freePort();
    demo = spawn(process.execPath, ["tools/demo-server.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(demoPort) } });
    await lines(demo, "stdout", /demo hub/);
    vite = await createServer({
        root: ROOT, logLevel: "silent", clearScreen: false,
        server: { host: "127.0.0.1", port: 0, strictPort: false, proxy: {
            "/ws": { target: `ws://127.0.0.1:${demoPort}`, ws: true }, "/api": { target: `http://127.0.0.1:${demoPort}` } } },
    });
    await vite.listen();
    base = `http://127.0.0.1:${vite.httpServer.address().port}`;

    profileDir = mkdtempSync(join(tmpdir(), "zhac-chrome-"));
    chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0",
                            `--user-data-dir=${profileDir}`, "--window-size=1280,900", "about:blank"]);
    const [, wsUrl] = await lines(chrome, "stderr", /DevTools listening on (ws:\/\/\S+)/);
    cdp = new WebSocket(wsUrl);
    cdp.addEventListener("message", (ev) => {
        const m = JSON.parse(ev.data);
        const w = m.id && waits.get(m.id);
        if (!w) return;
        waits.delete(m.id);
        if (m.error) w[1](new Error(m.error.message)); else w[0](m.result);
    });
    await new Promise((r) => cdp.addEventListener("open", r, { once: true }));
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    ({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }));
    await send("Page.enable", {}, session);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK }, session);
});

after(async () => {
    try { cdp?.close(); } catch { /* gone already */ }
    const gone = (child) => child && child.exitCode === null && new Promise((r) => { child.once("exit", r); child.kill(); });
    await Promise.all([gone(chrome), gone(demo), vite?.close()]);   // Chrome writes to its profile until it is gone
    // Its helper processes can write there a little longer: a removal that meets a new file (ENOTEMPTY) retries.
    if (profileDir) rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

// ── what a test does in the page ───────────────────────────────────────────
async function ev(expression) {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
}
async function until(expression, what, ms = 8000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await ev(expression)) return;
    throw new Error(`timed out waiting for ${what}`);
}
// The Transition row of the Options tab: its input and its Save button, or null when the tab has none.
const ROW = `[...document.querySelectorAll(".opt-throttle")].find((r) => r.querySelector("label span")?.textContent.startsWith("Transition"))`;
const INPUT = `${ROW}?.querySelector("input")`;
async function openOptions(ieee) {
    await send("Page.navigate", { url: `${base}/?load=${++loads}#/device/${encodeURIComponent(ieee)}` }, session);   // a new document each time: the hook starts clean
    await until(`document.querySelector(".dev-tabs")`, "the device page");
    await ev(`[...document.querySelectorAll(".dev-tabs a")].find((a) => a.textContent.trim() === "Options").click()`);
    await until(`document.querySelector(".tab-panel .tab-hint")`, "the Options tab");
}
const type = (value) => ev(`(() => { const e = ${INPUT}; e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const save = () => ev(`${ROW}.querySelector("button").click()`);
const sent = () => ev(`window.__sent`);
const toast = () => ev(`document.querySelector(".toast")?.textContent ?? null`);

// ── Task 11: the field, the number it sends, the empty input ───────────────
test("shows transition only for brightness devices", { skip, timeout: 40000 }, async () => {
    await openOptions(LAMP);
    assert.equal(await ev(`!!${ROW}`), true, "a lamp with brightness has the field");
    assert.equal(await ev(`${INPUT}.value`), "", "unset: empty");
    await openOptions(STRIP);
    assert.equal(await ev(`${INPUT}.value`), "2", "the strip's 2 s from device.get");
    await openOptions(PLUG);
    assert.equal(await ev(`!!${ROW}`), false, "a plug has no brightness, so no field");
});

test("sends device.options.set {ieee, transition: 1.5}", { skip, timeout: 40000 }, async () => {
    await openOptions(LAMP);
    await type("1.5");
    await save();
    await until(`window.__sent.length === 1`, "the options call");
    assert.deepEqual(await sent(), [{ ieee: LAMP, transition: 1.5 }], "a JSON number, not a string");
    await until(`document.querySelector(".toast-ok")`, "the success toast");
});

test("empty input sends transition: null", { skip, timeout: 40000 }, async () => {
    await openOptions(STRIP);
    await type("");
    await save();
    await until(`window.__sent.length === 1`, "the options call");
    assert.deepEqual(await sent(), [{ ieee: STRIP, transition: null }]);
    await until(`document.querySelector(".toast-ok")`, "the success toast");
});

test("the hub's refusal is shown in the toast", { skip, timeout: 40000 }, async () => {
    await openOptions(LAMP);
    await type("-1");   // the input's min is only a hint: the hub decides
    await save();
    await until(`document.querySelector(".toast-err")`, "the error toast");
    assert.match(await toast(), /transition: seconds 0 to 6553\.4, or null/, "the hub's own words");
    assert.deepEqual(await sent(), [{ ieee: LAMP, transition: -1 }], "the page sent it as typed");
});
