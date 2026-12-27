// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the viewport guard: the pages in PAGES below (Map, Collections, Groups, Log and Diag are not among them) at two phone
// sizes, a tablet and a phone on its side (test/browser-harness.mjs: headless Chrome, the page from a Vite dev server, the hub from
// tools/demo-server.mjs). A page passes when it does not scroll sideways and every control is on screen or in a box the user can swipe.
// KNOWN_RED lists the pages that stay red until stage 2 reworks them (every entry starts "stage 2:"); a page that is green with an entry
// fails the run: "stale allowlist entry". The browser tests are skipped when there is no Chrome (with CI set they fail instead).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

// The demo hub (tools/demo-server.mjs): the radiator valve has States, the kitchen plug has Timers, the lamp has Options.
// DEMO_LONG_NAME=1 gives the plug a 47-character name with no break in it, and adds a rule that names the plug (the Rules page).
const LONG_NAME = "kitchen_plug_in_the_far_corner_by_the_back_door";
const VALVE = "0xA4C138B9C4F7E801", PLUG = "0xA4C138F3E2D10B77", LAMP = "0x000B57FFFE8C4D21";

// The pages that stay red until stage 2: "<page> @ <w>×<h>" (U+00D7, never the letter x) → "stage 2: <what fails> — <page> rework".
// Empty: the device-page fixes (Task 8) were the last of them.
const KNOWN_RED = new Map([
]);

const VIEWPORTS = [[360, 800], [390, 844], [820, 1180], [844, 390]];

// ── the pages ──────────────────────────────────────────────────────────────
// The text a page shows once the hub's data has arrived (the textContent, so CSS capitals do not count).
const shows = (text) => until(`document.querySelector("main")?.textContent.includes(${JSON.stringify(text)})`, `"${text}" on the page`);
// On a device page: opens one of its tabs (a tab that the hub's data adds appears a moment after the page).
async function deviceTab(label, ready) {
    const tab = `[...document.querySelectorAll(".dev-tabs [role=tab]")].find((a) => a.textContent.trim() === ${JSON.stringify(label)})`;
    await until(tab, `the ${label} tab`);
    await ev(`${tab}.click()`);
    await until(`document.querySelector(".tab-panel") && (${ready})`, `the ${label} tab's content`);
}
const PAGES = [
    { name: "Info", route: "/info", open: () => shows("Uptime") },
    { name: "Devices", route: "/devices", open: () => shows(LONG_NAME) },
    { name: "Device States", route: `/device/${VALVE}`, open: () => deviceTab("States", `true`) },
    { name: "Device Timers", route: `/device/${PLUG}`, open: () => deviceTab("Timers", `true`) },
    { name: "Device Options", route: `/device/${LAMP}`, open: () => deviceTab("Options", `document.querySelector(".tab-panel .tab-hint")`) },
    // The long-named plug's Info tab (its Friendly Name row and the Edit button) and the lamp's Bind tab.
    { name: "Device Info", route: `/device/${PLUG}`, open: () => deviceTab("Info", `document.querySelector(".tab-panel .kv-table")`) },
    { name: "Device Bind", route: `/device/${LAMP}`, open: () => deviceTab("Bind", `document.querySelector(".tab-panel input")`) },
    // The tile view (the long-named plug's tile), the install code panel and the Lua editor came with the master of 2026-12-18.
    { name: "Devices Tiles", route: "/devices", async open() {
        await shows(LONG_NAME);
        await ev(`document.querySelector(".view-switch input[value=tiles]").click()`);
        await until(`document.querySelector(".dev-tiles .dev-tile")`, "the tile view");
    } },
    { name: "Install code", route: "/devices", async open() {
        await shows(LONG_NAME);
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Install code").click()`);
        await until(`document.querySelector(".card input")`, "the install code panel");
    } },
    { name: "Rules", route: "/rules", open: () => shows(LONG_NAME) },
    { name: "New Rule", route: "/rules", async open() {
        await shows("Hallway light on motion");
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ New Rule").click()`);
        await until(`document.querySelector(".modal-box")`, "the New Rule dialog");
    } },
    { name: "Scripts", route: "/scripts", open: () => shows("plug_watchdog") },
    { name: "Script editor", route: "/scripts", async open() {
        await shows("plug_watchdog");
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Edit").click()`);
        await until(`document.querySelector(".lua-editor-area textarea")`, "the Lua editor");
    } },
    { name: "Safety", route: "/safety", open: () => shows("Intrusion") },
    { name: "Settings", route: "/settings", open: () => shows("Ethernet") },
    { name: "OTA", route: "/ota", open: () => shows("Installed:") },
];

// Opens `page` at the viewport and measures it.
async function measure(page, [w, h]) {
    await setViewport(w, h);
    await navigate(page.route);
    await page.open();
    await ev(`localStorage.removeItem("zhac.devices.view")`);   // the Tiles page picked the tile view: the next page starts on the table
    await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);   // layout settled
    return ev(REACH);
}

const keys = PAGES.flatMap((p) => VIEWPORTS.map(([w, h]) => `${p.name} @ ${w}×${h}`));
for (const key of KNOWN_RED.keys()) assert.ok(keys.includes(key), `KNOWN_RED names no test: ${key} (the sign is × U+00D7, not the letter x)`);

// A red page is either fixed or handed to stage 2 by name; "fix it later" has no place in the list.
test("allowlist holds only stage-2 entries", () => {
    for (const [key, why] of KNOWN_RED) assert.ok(why.startsWith("stage 2:"), `${key}: "${why}" must start with "stage 2:" (fix the page, or name its stage-2 rework)`);
});

before(() => startHarness({ hook: "", env: { DEMO_LONG_NAME: "1" } }));
after(stopHarness);

for (const page of PAGES) {
    for (const [w, h] of VIEWPORTS) {
        const key = `${page.name} @ ${w}×${h}`;
        test(key, { skip, timeout: 40000 }, async () => {
            const m = await measure(page, [w, h]);
            const red = m.overflow > 0 || m.unreachable.length > 0;
            if (KNOWN_RED.has(key)) assert.ok(red, `stale allowlist entry: ${key}, remove it`);
            else assert.ok(!red, `${key}: ${reachReport(m)}`);
        });
    }
}

// The desktop header keeps its menu in one row: no hamburger, every link inside the bar.
test("desktop nav @ 1280×900", { skip, timeout: 40000 }, async () => {
    await setViewport(1280, 900);
    await navigate("/devices");
    await shows("hallway_motion");
    const m = await ev(`(() => {
        const nav = document.querySelector("header nav"), bar = document.querySelector("header").getBoundingClientRect();
        return {
            navShown: getComputedStyle(nav).display !== "none",
            toggle: getComputedStyle(document.querySelector(".nav-toggle")).display,
            below: [...nav.querySelectorAll("a")].filter((a) => a.getBoundingClientRect().bottom > bar.bottom).map((a) => a.textContent.trim()),
            ...${REACH},
        };
    })()`);
    assert.equal(m.navShown, true, "the nav is shown");
    assert.equal(m.toggle, "none", "no hamburger on a desktop");
    assert.deepEqual(m.below, [], "links that wrap out of the header bar");
    assert.ok(m.overflow <= 0, `scrolls sideways by ${m.overflow} px`);
});

// The New Rule dialog on a phone, with the 47-character device name in its pickers: the box stays inside the screen (a long option must
// not widen it), does not scroll sideways, and its footer buttons are on screen. REACH counts everything in .modal-box as swipeable, so
// this is the check on the dialog itself. The width is the emulated one (360), not innerWidth: that grows with an overflowing page.
// A file input is as wide as its own words, in the system's font: the import card grew with it (31 px off the screen in DejaVu Sans).
test("the import card's file inputs fit in a wide font @ 360×800", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await navigate("/settings");
    await until(`document.querySelector('.login-field input[type="file"]')`, "the import card");
    await ev(`document.head.insertAdjacentHTML("beforeend", '<style>input[type="file"] { letter-spacing: 3px }</style>')`);
    const over = await ev(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    assert.ok(over <= 0, `scrolls sideways by ${over} px`);
});

test("New Rule dialog fits @ 360×800", { skip, timeout: 40000 }, async () => {
    const W = 360;
    await setViewport(W, 800);
    await navigate("/rules");
    await shows("Hallway light on motion");
    await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ New Rule").click()`);
    await until(`document.querySelector(".modal-box")`, "the New Rule dialog");
    // Recipe tab with a recipe chosen, a sensor and the long-named plug picked as the light (the preview then names it too).
    const choose = (select, option) => ev(`(() => {
        const s = document.querySelectorAll(".modal-box select")[${select}], o = [...s.options].find((o) => ${option});
        s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await choose(0, `o.value === "motion_light"`);
    await until(`document.querySelectorAll(".modal-box select").length === 3`, "the recipe's device pickers");
    await choose(1, `o.value !== ""`);
    await choose(2, `o.textContent === ${JSON.stringify(LONG_NAME)}`);
    await until(`document.querySelector(".modal-box .dsl-preview")?.textContent.includes(${JSON.stringify(LONG_NAME)})`, "the preview naming the plug");
    for (const tab of ["Recipe", "DSL", "Help"]) {
        await ev(`[...document.querySelectorAll(".modal-box .tabs .tab")].find((b) => b.textContent.trim() === ${JSON.stringify(tab)}).click()`);
        await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
        const m = await ev(`(() => {
            const box = document.querySelector(".modal-box"), r = box.getBoundingClientRect();
            return { scrollW: box.scrollWidth, clientW: box.clientWidth, left: r.left, right: r.right,
                     footer: [...box.querySelectorAll(".modal-footer button")].map((b) => { const f = b.getBoundingClientRect();
                         return { text: b.textContent.trim(), in: f.left >= 0 && f.right <= ${W} && f.top >= 0 && f.bottom <= innerHeight }; }) };
        })()`);
        assert.ok(m.left >= 0 && m.right <= W, `${tab} tab: the dialog spans ${m.left}..${m.right} px of a ${W} px screen`);
        assert.ok(m.scrollW <= m.clientW, `${tab} tab: the dialog scrolls sideways (${m.scrollW} px of ${m.clientW} px)`);
        assert.ok(m.footer.length > 0 && m.footer.every((b) => b.in), `${tab} tab: footer buttons off screen: ${JSON.stringify(m.footer.filter((b) => !b.in))}`);
    }
});

// ── the device page ────────────────────────────────────────────────────────
// The tab strip is wider than a phone: it scrolls inside its own box, the last tab can be swiped to, and the tab that was opened is
// scrolled into view (the Options tab is off screen at 360 px, and so is Info after it).
const tabBox = (label) => `(() => {
    const t = [...document.querySelectorAll(".dev-tabs [role=tab]")].find((a) => a.textContent.trim() === ${JSON.stringify(label)});
    const r = t.getBoundingClientRect();
    return { active: t.classList.contains("active"), left: r.left, right: r.right, width: innerWidth };
})()`;
test("tab strip scrolls @ 360×800", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await navigate(`/device/${LAMP}`);
    await until(`document.querySelectorAll(".dev-tabs [role=tab]").length >= 6`, "the device's tabs");
    const m = await ev(`(() => {
        const s = document.querySelector(".dev-tabs");
        const overflowX = getComputedStyle(s).overflowX, scrolls = s.scrollWidth > s.clientWidth;
        s.scrollLeft = s.scrollWidth;
        const tabs = s.querySelectorAll("[role=tab]"), last = tabs[tabs.length - 1].getBoundingClientRect();
        return { overflowX, scrolls, lastRight: last.right, width: innerWidth };
    })()`);
    assert.equal(m.overflowX, "auto", ".dev-tabs overflow-x");
    assert.ok(m.scrolls, "the tabs are wider than the strip: it scrolls");
    assert.ok(m.lastRight <= m.width, `the last tab ends at ${m.lastRight} px of a ${m.width} px screen after scrolling to the end`);
});

// From 1024 px up (a desktop) the strip is as before: no scroll box, so a tab's focus ring is not cut by one.
test("tab strip unchanged on desktop @ 1280×900", { skip, timeout: 40000 }, async () => {
    await setViewport(1280, 900);
    await navigate(`/device/${LAMP}`);
    await until(`document.querySelectorAll(".dev-tabs [role=tab]").length >= 6`, "the device's tabs");
    assert.equal(await ev(`getComputedStyle(document.querySelector(".dev-tabs")).overflowX`), "visible");
});

test("active tab scrolls into view @ 360×800", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await navigate(`/device/${LAMP}`);
    await deviceTab("Options", `document.querySelector(".tab-panel .tab-hint")`);
    await until(`(() => { const t = ${tabBox("Options")}; return t.active && t.left >= 0 && t.right <= t.width; })()`, "the Options tab in view");
    await deviceTab("Info", `document.querySelector(".tab-panel .kv-table")`);
    await until(`(() => { const t = ${tabBox("Info")}; return t.active && t.left >= 0 && t.right <= t.width; })()`, "the Info tab in view");
});

// The radiator valve's setpoint row (a number input, the unit, Set) on a phone: Set stays on the card, the States table does not
// scroll, and the input still has room to type in. On a desktop the input keeps its 160 px.
const setpointRow = `[...document.querySelectorAll(".dev-states tr")].find((tr) => tr.querySelector("code")?.textContent === "current_heating_setpoint")`;
async function openSetpointRow() {
    await navigate(`/device/${VALVE}`);
    await deviceTab("States", `${setpointRow}`);
}
test("thermostat Set stays on the card @ 360×800", { skip, timeout: 40000 }, async () => {
    await setViewport(360, 800);
    await openSetpointRow();
    await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);   // layout settled
    const m = await ev(`(() => {
        const tr = ${setpointRow}, table = document.querySelector(".dev-states");
        return { setRight: tr.querySelector("button").getBoundingClientRect().right,
                 cardRight: document.querySelector(".dev-wrapper").getBoundingClientRect().right,
                 scrollW: table.scrollWidth, clientW: table.clientWidth,
                 inputW: tr.querySelector("input").getBoundingClientRect().width };
    })()`);
    assert.ok(m.setRight <= m.cardRight, `Set ends at ${m.setRight} px, the card at ${m.cardRight} px`);
    assert.ok(m.scrollW <= m.clientW, `the States table scrolls sideways (${m.scrollW} px of ${m.clientW} px)`);
    assert.ok(m.inputW >= 80, `the value input is ${m.inputW} px wide`);
});

test("value input unchanged on desktop @ 1280×900", { skip, timeout: 40000 }, async () => {
    await setViewport(1280, 900);
    await openSetpointRow();
    assert.equal(await ev(`getComputedStyle(${setpointRow}.querySelector("input")).width`), "160px");
});
