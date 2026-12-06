// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the viewport guard: every main page at two phone sizes, a tablet and a phone on its side (test/browser-harness.mjs:
// headless Chrome, the page from a Vite dev server, the hub from tools/demo-server.mjs). A page passes when it does not scroll
// sideways and every control is on screen or in a box the user can swipe. KNOWN_RED lists the pages that fail today; the fix for
// each deletes its entry (a page that is green with an entry fails the run: "stale allowlist entry"). Skipped when there is no Chrome.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until, setViewport, REACH, reachReport } from "./browser-harness.mjs";

// The demo hub (tools/demo-server.mjs): the radiator valve has States, the kitchen plug has Timers, the lamp has Options.
// DEMO_LONG_NAME=1 gives the plug a 47-character name with no break in it, and adds a rule that names the plug (the Rules page).
const LONG_NAME = "kitchen_plug_in_the_far_corner_by_the_back_door";
const VALVE = "0xA4C138B9C4F7E801", PLUG = "0xA4C138F3E2D10B77", LAMP = "0x000B57FFFE8C4D21";

// The pages that fail today: "<page> @ <w>×<h>" (U+00D7, never the letter x) → "S2 <item>: <what fails>".
// Tasks 6-9 delete the entries their fixes turn green.
const KNOWN_RED = new Map([
    ["Info @ 820×1180", "S2 nav: header 66 px"],
    ["Info @ 844×390", "S2 nav: header 42 px"],
    ["Devices @ 360×800", "S2 tables: Devices table 343 px"],
    ["Devices @ 390×844", "S2 tables: Devices table 313 px"],
    ["Devices @ 820×1180", "S2 tables + S2 nav: Devices table 240 px, header 66 px (the nav fix alone leaves it red)"],
    ["Devices @ 844×390", "S2 tables + S2 nav: Devices table 216 px, header 42 px (the nav fix alone leaves it red)"],
    ["Device States @ 360×800", "S2 tabs: tab strip clips Groups, Options; S2 thermostat row: value input and Set out of reach"],
    ["Device States @ 390×844", "S2 tabs: tab strip clips Options; S2 thermostat row: value input and Set out of reach"],
    ["Device States @ 820×1180", "S2 nav: header 67 px"],
    ["Device States @ 844×390", "S2 nav: header 42 px"],
    ["Device Timers @ 360×800", "S2 tabs: tab strip clips Bind, Groups, Options"],
    ["Device Timers @ 390×844", "S2 tabs: tab strip clips Groups, Options"],
    ["Device Timers @ 820×1180", "S2 nav: header 67 px"],
    ["Device Timers @ 844×390", "S2 nav: header 42 px"],
    ["Device Options @ 360×800", "S2 tabs: tab strip clips Groups, Options"],
    ["Device Options @ 390×844", "S2 tabs: tab strip clips Options"],
    ["Device Options @ 820×1180", "S2 nav: header 67 px"],
    ["Device Options @ 844×390", "S2 nav: header 42 px"],
    ["Rules @ 360×800", "S2 tables: Rules table 195 px"],
    ["Rules @ 390×844", "S2 tables: Rules table 165 px"],
    ["Rules @ 820×1180", "S2 nav: header 66 px"],
    ["Rules @ 844×390", "S2 nav: header 42 px"],
    ["New Rule @ 360×800", "S2 tables: Rules table behind the dialog 195 px"],
    ["New Rule @ 390×844", "S2 tables: Rules table behind the dialog 165 px"],
    ["New Rule @ 820×1180", "S2 nav: header 66 px"],
    ["New Rule @ 844×390", "S2 nav: header 42 px"],
    ["Scripts @ 820×1180", "S2 nav: header 67 px"],
    ["Scripts @ 844×390", "S2 nav: header 42 px"],
    ["Safety @ 820×1180", "S2 nav: header 67 px"],
    ["Safety @ 844×390", "S2 nav: header 42 px"],
    ["Settings @ 820×1180", "S2 nav: header 68 px"],
    ["Settings @ 844×390", "S2 nav: header 44 px"],
    ["OTA @ 820×1180", "S2 nav: header 65 px"],
    ["OTA @ 844×390", "S2 nav: header 40 px"],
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
    { name: "Rules", route: "/rules", open: () => shows(LONG_NAME) },
    { name: "New Rule", route: "/rules", async open() {
        await shows("Hallway light on motion");
        await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ New Rule").click()`);
        await until(`document.querySelector(".modal-box")`, "the New Rule dialog");
    } },
    { name: "Scripts", route: "/scripts", open: () => shows("plug_watchdog") },
    { name: "Safety", route: "/safety", open: () => shows("Intrusion") },
    { name: "Settings", route: "/settings", open: () => shows("Ethernet") },
    { name: "OTA", route: "/ota", open: () => shows("Installed:") },
];

// Opens `page` at the viewport and measures it.
async function measure(page, [w, h]) {
    await setViewport(w, h);
    await navigate(page.route);
    await page.open();
    await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);   // layout settled
    return ev(REACH);
}

const keys = PAGES.flatMap((p) => VIEWPORTS.map(([w, h]) => `${p.name} @ ${w}×${h}`));
for (const key of KNOWN_RED.keys()) assert.ok(keys.includes(key), `KNOWN_RED names no test: ${key} (the sign is × U+00D7, not the letter x)`);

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
