// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the header navigation in a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev server, the
// hub from tools/demo-server.mjs): the hamburger up to 960 px, a 44 px toggle at the right edge, a menu that closes on a route change.
// Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, send } from "./browser-harness.mjs";

before(() => startHarness({ hook: "" }));
after(stopHarness);

// The app at `route` on a screen of w×h, once the header is there and has run its first effects. The wait is not for show: one of those
// effects folds the menu (on every page change, the first paint included), so a click that lands before it is undone by it (2 of 8
// early clicks were). Preact runs them within 100 ms of the first paint, by a timer set before ours, so 150 ms is enough.
async function open(route, w, h) {
    await setViewport(w, h);
    await navigate(route);
    await until(`document.querySelector(".nav-toggle")`, "the header");
    await ev(`new Promise((r) => setTimeout(r, 150))`);
}
const shown = (sel) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).display !== "none"`);
const toggle = () => ev(`document.querySelector(".nav-toggle").click()`);
const expanded = () => ev(`document.querySelector(".nav-toggle").getAttribute("aria-expanded")`);

test("hamburger at 960, full nav at 961", { skip, timeout: 40000 }, async () => {
    await open("/info", 960, 900);
    assert.equal(await shown(".nav-toggle"), true, "the hamburger at 960");
    assert.equal(await shown("header nav"), false, "the nav is folded at 960");
    await open("/info", 961, 900);
    assert.equal(await shown(".nav-toggle"), false, "no hamburger at 961");
    assert.equal(await shown("header nav"), true, "the nav is shown at 961");
});

test("toggle is 44×44 at the right edge @ 820", { skip, timeout: 40000 }, async () => {
    await open("/info", 820, 1180);
    const m = await ev(`(() => { const r = document.querySelector(".nav-toggle").getBoundingClientRect(); return { w: r.width, h: r.height, gap: innerWidth - r.right }; })()`);
    assert.ok(m.w >= 44 && m.h >= 44, `the toggle is ${m.w}×${m.h} px`);
    assert.ok(m.gap <= 16, `the toggle ends ${m.gap} px from the right edge`);
    assert.equal(await expanded(), "false");
});

test("menu opens, every link on screen, a link closes it @ 820", { skip, timeout: 40000 }, async () => {
    await open("/info", 820, 1180);
    await toggle();
    await until(`document.querySelector("header nav.open")`, "the open menu");
    assert.equal(await shown("header nav"), true);
    assert.equal(await expanded(), "true");
    const off = await ev(`[...document.querySelectorAll("header nav a")].filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width === 0 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
    }).map((a) => a.textContent.trim())`);
    assert.deepEqual(off, [], "links outside the screen");
    await ev(`[...document.querySelectorAll("header nav a")].find((a) => a.textContent.trim() === "Rules").click()`);
    await until(`location.hash === "#/rules"`, "the Rules route");
    assert.equal(await shown("header nav"), false, "the nav closes after a link");
    assert.equal(await expanded(), "false");
});

test("route change outside the menu closes it", { skip, timeout: 40000 }, async () => {
    await open("/info", 820, 1180);
    await toggle();
    await until(`document.querySelector("header nav.open")`, "the open menu");
    await ev(`location.hash = "#/devices"`);
    await until(`!document.querySelector("header nav.open")`, "the menu to close");
    assert.equal(await shown("header nav"), false);
});

test("icon stays visible after hover", { skip, timeout: 40000 }, async () => {
    await open("/info", 390, 844);
    const { x, y } = await ev(`(() => { const r = document.querySelector(".nav-toggle").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await until(`document.querySelector(".nav-toggle").matches(":hover")`, "the hover on the toggle");
    // Buttons ease their background over .12 s: measured early, any colour reads as the one it came from.
    await until(`(() => { const t = document.querySelector(".nav-toggle"); getComputedStyle(t).backgroundColor; return t.getAnimations().length === 0; })()`, "the hover transition to end");
    const m = await ev(`(() => {
        const cs = getComputedStyle(document.querySelector(".nav-toggle"));
        const probe = document.body.appendChild(document.createElement("i"));   // --nav-link-hover-bg as the browser resolves it
        probe.style.background = "var(--nav-link-hover-bg)";
        const hoverBg = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return { color: cs.color, bg: cs.backgroundColor, hoverBg };
    })()`);
    assert.notEqual(m.color, m.bg, `the icon (${m.color}) is the colour of its background`);
    assert.ok(m.bg === "rgba(0, 0, 0, 0)" || m.bg === m.hoverBg, `the hovered background is ${m.bg}, not transparent or ${m.hoverBg}`);
});

test("menu taller than the screen scrolls inside it @ 844×390", { skip, timeout: 40000 }, async () => {
    await open("/info", 844, 390);
    await toggle();
    await until(`document.querySelector("header nav.open")`, "the open menu");
    const m = await ev(`(() => {
        const nav = document.querySelector("header nav"), last = nav.lastElementChild;
        last.scrollIntoView();
        const n = nav.getBoundingClientRect(), l = last.getBoundingClientRect();
        return { bottom: n.bottom, innerHeight, lastInside: l.top >= n.top && l.bottom <= n.bottom + 1 };
    })()`);
    assert.ok(m.bottom <= m.innerHeight, `the menu ends at ${m.bottom} px on a ${m.innerHeight} px screen`);
    assert.ok(m.lastInside, "the last link is not reachable by scrolling the menu");
});
