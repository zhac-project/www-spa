// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// What the browser tests share (safety-ui, options-transition-ui): headless Chrome over the DevTools protocol, the page from a Vite dev
// server, the hub from tools/demo-server.mjs. Not a test itself (the runner takes only *.test.mjs). One harness per test file:
//     before(() => startHarness({ hook, env }));  after(stopHarness);
// then `navigate("/safety")`, `ev(js)` and `until(js, what)` in the tests, and `setViewport(w, h)` for a phone or tablet screen.
// The viewport guards measure with `ev(REACH)` and word a failure with `reachReport(m)`.
// Without Chrome (CHROME_BIN names one) `skip` says why; with CI set, importing the harness throws instead, so a runner that lost its
// Chrome fails the run and does not skip the browser tests unseen.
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
if (!CHROME && process.env.CI) throw new Error("CI is set and there is no Chrome (google-chrome, chromium) on PATH: the browser tests cannot run");
// Chrome's own start-up work (background networking, extensions, sync, metrics) runs in its first seconds, and a page that loads meanwhile
// now and then has its requests cancelled (ERR_ABORTED, module graph cut off, empty #app): 9-11 of 480 first loads, 0 of 840 with these.
// Which of them does it was not pinned down; the tests have no use for any of it.
const QUIET = ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--metrics-recording-only",
               "--no-service-autorun", "--disable-default-apps", "--disable-extensions"];
export const skip = CHROME ? false : "no Chrome (google-chrome, chromium) on PATH: set CHROME_BIN to run the browser tests";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

let demo, vite, chrome, profileDir, cdp, session, base, seq = 0, loads = 0;
const waits = new Map();
const raw = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++seq;
    waits.set(id, [resolve, reject]);
    cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
export const send = (method, params = {}) => raw(method, params, session);   // a DevTools command to the page

// `hook`: JavaScript that runs in the page before its own scripts (it holds back, or records, what a test needs).
// `env`: added to the demo hub's environment.
export async function startHarness({ hook, env = {} }) {
    if (skip) return;
    const demoPort = await freePort();
    demo = spawn(process.execPath, ["tools/demo-server.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(demoPort), ...env } });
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
                            ...QUIET, `--user-data-dir=${profileDir}`, "--window-size=1280,900", "about:blank"]);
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
    const { targetId } = await raw("Target.createTarget", { url: "about:blank" });
    ({ sessionId: session } = await raw("Target.attachToTarget", { targetId, flatten: true }));
    await raw("Page.enable", {}, session);
    // The tests look for the English texts, and a browser with nothing saved takes the computer's language.
    await raw("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.getItem("lang") ?? localStorage.setItem("lang", "en"); } catch {}\n${hook}` }, session);
}

export async function stopHarness() {
    try { cdp?.close(); } catch { /* gone already */ }
    const gone = (child) => child && child.exitCode === null && new Promise((r) => { child.once("exit", r); child.kill(); });
    await Promise.all([gone(chrome), gone(demo), vite?.close()]);   // Chrome writes to its profile until it is gone
    // Its helper processes can write there a little longer: a removal that meets a new file (ENOTEMPTY) retries.
    if (profileDir) rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// ── what a test does in the page ───────────────────────────────────────────
// The page at a route (`/safety`, `/device/<ieee>`): a new document each time, so the hook starts clean. Returns once `ev` reaches it.
// Page.navigate returns at the commit, while `ev` can still reach the last document, so the new one is awaited by its time origin.
// The dev server sends about 100 module requests per page, and Chrome counts them against the tab's renderer until the old document is
// collected. When that comes late (a busy machine, 8-12 Chromes at once: after 10-80 loads) every request fails with
// net::ERR_INSUFFICIENT_RESOURCES, the app never mounts (an empty #app) and the tab can hang on chrome-error://. So the garbage goes first.
export async function navigate(route) {
    await send("HeapProfiler.collectGarbage");
    const origin = await ev(`performance.timeOrigin`);
    const { errorText } = await send("Page.navigate", { url: `${base}/?load=${++loads}#${route}` });
    if (errorText) throw new Error(`could not open ${route}: ${errorText}`);
    await until(`performance.timeOrigin !== ${origin} && !!document.body`, `the document at ${route}`);   // no body yet while the head loads its script
}
export async function ev(expression) {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
}
// The screen of a phone or tablet (width < 1024: 2x pixels, touch) or a desktop (1x, mouse), for the pages that follow.
export async function setViewport(width, height) {
    const mobile = width < 1024;
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
}
export async function until(expression, what, ms = 8000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await ev(expression)) return;
    throw new Error(`timed out waiting for ${what}`);
}

// ── the viewport guards' measure ───────────────────────────────────────────
// In the page: how far the document scrolls sideways, and which controls the user cannot reach.
//   a control is reachable when it lies inside the window, or when some box around it scrolls sideways (the user can swipe to it);
//   a box that clips (hidden, clip) and does not scroll cuts off what sticks out of it.
// A box with overflow-y: auto computes overflow-x: auto too, so the New Rule dialog's .modal-box counts as swipeable here; its own test
// is a separate one. Once the document scrolls sideways, a mobile window's innerWidth grows with the content: the verdict is red anyway.
export const REACH = `(() => {
    const de = document.documentElement;
    const overflow = de.scrollWidth - de.clientWidth;
    const unreachable = [];
    for (const el of document.querySelectorAll("button, input, select, textarea, [role=tab]")) {
        if (el.getClientRects().length === 0) continue;
        const r = el.getBoundingClientRect();
        let reachable = r.left >= -1 && r.right <= innerWidth + 1;
        for (let a = el.parentElement; a; a = a.parentElement) {
            const ox = getComputedStyle(a).overflowX;
            if (ox === "auto" || ox === "scroll") { reachable = true; break; }
            if (ox === "hidden" || ox === "clip") {
                const ar = a.getBoundingClientRect();
                if (r.left < ar.left - 1 || r.right > ar.right + 1) { reachable = false; break; }
            }
        }
        if (!reachable) {
            const text = el.getAttribute("aria-label") || el.textContent.trim() || el.value || el.placeholder || el.name || "";
            unreachable.push(el.tagName.toLowerCase() + " " + JSON.stringify(text.replace(/\\s+/g, " ").slice(0, 30)));
        }
    }
    return { overflow, unreachable };
})()`;
// A failure names up to 5 controls and counts the rest.
export const reachReport = ({ overflow, unreachable }) =>
    `scrolls sideways by ${overflow} px` + (unreachable.length ? `; ${unreachable.length} control(s) out of reach: ${unreachable.slice(0, 5).join(", ")}` +
        (unreachable.length > 5 ? `, +${unreachable.length - 5} more` : "") : "");
