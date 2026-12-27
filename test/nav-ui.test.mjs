// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the header navigation in a real browser (test/browser-harness.mjs: headless Chrome, the page from a Vite dev server, the
// hub from tools/demo-server.mjs): the hamburger up to 1023 px, a 44 px toggle at the right edge, a menu that closes on a route change.
// Skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, send } from "./browser-harness.mjs";

// DEMO_NETMAP: the hub has the map ops, so the header has its full 12 links (Map shows only on such a hub): the widest header there is.
before(() => startHarness({ hook: "", env: { DEMO_NETMAP: "1" } }));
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
// The bar must fit in a wide system font too (the CI runner's is not this computer's): half a pixel more per letter is DejaVu Sans's width.
const widerFont = () => ev(`document.head.insertAdjacentHTML("beforeend", "<style>nav a { letter-spacing: .5px }</style>")`);
const shown = (sel) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).display !== "none"`);
const toggle = () => ev(`document.querySelector(".nav-toggle").click()`);
const expanded = () => ev(`document.querySelector(".nav-toggle").getAttribute("aria-expanded")`);

test("hamburger at 1023, full nav at 1024", { skip, timeout: 40000 }, async () => {
    await open("/info", 1023, 900);
    assert.equal(await shown(".nav-toggle"), true, "the hamburger at 1023");
    assert.equal(await shown("header nav"), false, "the nav is folded at 1023");
    await open("/info", 1024, 900);
    await until(`document.querySelectorAll("header nav a").length === 12`, "the 12th link, Map");
    assert.equal(await shown(".nav-toggle"), false, "no hamburger at 1024");
    assert.equal(await shown("header nav"), true, "the nav is shown at 1024");
    await widerFont();
    const m = await ev(`(() => {
        const bar = document.querySelector("header").getBoundingClientRect(), dot = document.querySelector(".ws-dot").getBoundingClientRect();
        const de = document.documentElement;
        return {
            outside: [...document.querySelectorAll("header nav a")].filter((a) => {
                const r = a.getBoundingClientRect();
                return r.left < bar.left || r.right > bar.right || r.top < bar.top || r.bottom > bar.bottom + 1;
            }).map((a) => a.textContent.trim()),
            dotWidth: dot.width, free: dot.left - [...document.querySelectorAll("header nav a")].at(-1).getBoundingClientRect().right, dotInside: dot.left >= 0 && dot.right <= innerWidth,
            overflow: de.scrollWidth - de.clientWidth,
        };
    })()`);
    assert.deepEqual(m.outside, [], "links outside the header bar");
    assert.ok(m.dotWidth > 0, `the status light is squeezed to ${m.dotWidth} px`);
    assert.ok(m.free >= 0, "the status light covers the last link");
    assert.ok(m.dotInside, "the status light is off the screen");
    assert.ok(m.overflow <= 0, `scrolls sideways by ${m.overflow} px`);
});

test("the longer Ukrainian names fit the bar too", { skip, timeout: 40000 }, async () => {
    await open("/info", 1024, 900);
    await ev(`localStorage.setItem("lang", "uk")`);
    try {
        for (const w of [1024, 1140, 1240, 1360]) {
            await open("/info", w, 900);
            await until(`document.querySelector("header nav a[href*=settings]")?.textContent === "Налаштування" && document.querySelectorAll("header nav a").length === 12`, "the menu in Ukrainian");
            await widerFont();
            const m = await ev(`(() => {
                const last = [...document.querySelectorAll("header nav a")].at(-1).getBoundingClientRect(), dot = document.querySelector(".ws-dot").getBoundingClientRect();
                return { free: Math.round(dot.left - last.right), dot: dot.width > 0 && dot.right <= innerWidth };
            })()`);
            assert.ok(m.free >= 0 && m.dot, `at ${w}: ${JSON.stringify(m)}`);
        }
    } finally { await ev(`localStorage.setItem("lang", "en")`); }
});

test("a language file that does not come leaves the choice where it was, and says so", { skip, timeout: 40000 }, async () => {
    await send("Network.enable");
    await send("Network.setBlockedURLs", { urls: ["*/lang/uk.js*"] });
    try {
        await open("/settings", 1280, 900);
        const radio = (l) => `document.querySelector('input[name="lang"][value="${l}"]')`;
        await until(radio("uk"), "the language choice");
        await ev(`${radio("uk")}.click()`);
        await until(`document.body.textContent.includes("The language file did not load")`, "the message");
        assert.deepEqual(await ev(`[${radio("en")}.checked, ${radio("uk")}.checked, localStorage.getItem("lang")]`), [true, false, "en"]);
    } finally { await send("Network.setBlockedURLs", { urls: [] }); }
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

// The page stays "device" from one device to the next (the back button between two of them), so the page alone cannot tell the menu to fold.
test("moving from one device to another closes the menu @ 820", { skip, timeout: 40000 }, async () => {
    const VALVE = "0xA4C138B9C4F7E801", PLUG = "0xA4C138F3E2D10B77";   // the demo hub's radiator valve and kitchen plug
    await open(`/device/${VALVE}`, 820, 1180);
    await toggle();
    await until(`document.querySelector("header nav.open")`, "the open menu");
    await ev(`location.hash = "#/device/${PLUG}"`);
    await until(`location.hash === "#/device/${PLUG}"`, "the second device's route");
    await until(`!document.querySelector("header nav.open")`, "the menu to close");
    assert.equal(await shown("header nav"), false);
    assert.equal(await expanded(), "false");
});

// The menu's links are the phone's main targets: 44 px tall under a touch screen, on a phone and on a phone on its side.
test("menu links are 44 px tall on touch @ 390×844 and 844×390", { skip, timeout: 40000 }, async () => {
    for (const [w, h] of [[390, 844], [844, 390]]) {
        await open("/info", w, h);
        await toggle();
        await until(`document.querySelector("header nav.open")`, "the open menu");
        const short = await ev(`[...document.querySelectorAll("header nav a")].filter((a) => a.getBoundingClientRect().height < 44)
            .map((a) => a.textContent.trim() + " " + a.getBoundingClientRect().height.toFixed(1) + " px")`);
        assert.deepEqual(short, [], `menu links under 44 px at ${w}×${h}`);
    }
});

test("icon stays visible after hover",{ skip, timeout: 40000 }, async () => {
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
