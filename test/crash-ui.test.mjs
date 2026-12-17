// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- Info › Last crash: the rows (pure), then the card in a real browser (test/browser-harness.mjs: headless Chrome, the page
// from a Vite dev server, the hub from tools/demo-server.mjs, which holds a fake crash and dump): download with the token, clear after
// a confirm. The browser tests are skipped when there is no Chrome (CHROME_BIN names one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness, stopHarness, navigate, ev, until } from "./browser-harness.mjs";
import { crashRows } from "../src/crash.js";

const CRASH = { present: true, id: "3fa9c1d2", size: 36, fresh: true, task: "TaskZigbee", pc: "0x4200a1b6", cause: "Load access fault", elf: "5e3a9b07c1" };

test("crashRows: cause, task, PC, firmware id, and whether it is from this boot", () => {
    assert.deepEqual(crashRows(CRASH), [["Cause", "Load access fault"], ["Task", "TaskZigbee"], ["PC", "0x4200a1b6"],
                                        ["Firmware (ELF id)", "5e3a9b07c1"], ["When", "From this boot"]]);
    assert.equal(crashRows({ ...CRASH, fresh: false }).at(-1)[1], "Older");
});

test("crashRows: a field the hub could not read shows a dash, not 'undefined'", () => {
    const rows = crashRows({ present: true, id: "3fa9c1d2", fresh: false });
    assert.deepEqual(rows.map((r) => r[1]), ["—", "—", "—", "—", "Older"]);
});

// Runs in the page before its own scripts: the token the page holds, every system.crash.* command it sends, every confirm it asks
// (answered with log.answer), the fetch of the dump, and what it saves: the real download is held back in a headless browser.
const TOKEN = "0123456789abcdef0123456789abcdef";
const HOOK = `(() => {
    try { localStorage.setItem("zhac_token", ${JSON.stringify(TOKEN)}); } catch (_) {}
    const log = window.__log = { cmds: [], confirms: [], answer: true, fetches: [], saved: [] };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
        try { const m = JSON.parse(data); if (String(m.cmd).startsWith("system.crash.")) log.cmds.push(m.cmd); } catch (_) {}
        return send.call(this, data);
    };
    window.confirm = (msg) => { log.confirms.push(msg); return log.answer; };
    const get = window.fetch;
    window.fetch = function (url, init) {
        if (String(url) === "/api/system/coredump") log.fetches.push({ key: new Headers(init && init.headers).get("X-Api-Key") });
        return get.apply(this, arguments);
    };
    let blob = null;
    const make = URL.createObjectURL;
    URL.createObjectURL = (b) => { blob = b; return make.call(URL, b); };
    HTMLAnchorElement.prototype.click = function () { log.saved.push({ name: this.download, blob }); };
})();`;

before(() => startHarness({ hook: HOOK }));
after(stopHarness);

const CARD = `[...document.querySelectorAll(".card")].find((c) => c.querySelector("h3")?.textContent.trim() === "Last crash")`;
const rows = () => ev(`[...${CARD}.querySelectorAll("tr")].map((r) => [r.querySelector("th").textContent.trim(), r.querySelector("td").textContent.trim()])`);
const buttons = () => ev(`[...${CARD}.querySelectorAll("button")].map((b) => b.textContent.trim())`);
const press = (label) => ev(`[...${CARD}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`);

// The page's script now and then fails to load from the Vite dev server and the document stays empty: load it again, up to three times.
async function open() {
    for (let tries = 1; ; tries++) {
        await navigate("/info");
        try { await until(`document.querySelector(".card h3")`, "the Info page", 5000); return; } catch (err) { if (tries >= 3) throw err; }
    }
}

test("the card shows the crash the hub holds, what to do with the dump, and the two buttons", { skip, timeout: 40000 }, async () => {
    await open();
    await until(CARD, "the Last crash card");
    assert.deepEqual(await rows(), [["Cause", "Load access fault"], ["Task", "TaskZigbee"], ["PC", "0x4200a1b6"],
                                    ["Firmware (ELF id)", "5e3a9b07c1"], ["When", "From this boot"]]);
    assert.equal(await ev(`${CARD}.querySelector(".field-hint").textContent.trim()`),
                 "Attach this file to a bug report, with the firmware version shown on this page. If you have the .elf of the same build: esp-coredump info_corefile -t raw -c <file> zhac-wired-core.elf");
    assert.deepEqual(await buttons(), ["Download core dump", "Clear"]);
    assert.ok((await ev(`window.__log.cmds`)).includes("system.crash.get"), "asked the hub on page open");
});

test("Download fetches /api/system/coredump with the token and saves the bytes as a file named for the dump", { skip, timeout: 40000 }, async () => {
    await open();
    await until(CARD, "the Last crash card");
    await press("Download core dump");
    await until(`window.__log.saved.length === 1`, "the saved file");
    assert.deepEqual(await ev(`window.__log.fetches`), [{ key: TOKEN }]);
    assert.equal(await ev(`window.__log.saved[0].name`), "zhac-coredump-3fa9c1d2.bin");
    assert.equal(await ev(`window.__log.saved[0].blob.size`), CRASH.size, "all the bytes the hub reports");
    assert.match(await ev(`window.__log.saved[0].blob.text()`), /^ZHAC demo core dump/);
});

test("Clear asks first: a no sends nothing; a yes sends system.crash.clear, asks the hub again; the card and the chip card's Crash row go", { skip, timeout: 40000 }, async () => {
    await open();
    await until(CARD, "the Last crash card");
    const CRASH_ROW = `[...document.querySelectorAll("th")].some((th) => th.textContent.trim() === "Crash")`;   // the chip card's row (status.last_crash)
    await until(CRASH_ROW, "the chip card's Crash row");
    await ev(`window.__log.answer = false`);
    await press("Clear");
    assert.equal(await ev(`window.__log.confirms.length`), 1);
    assert.match(await ev(`window.__log.confirms[0]`), /cannot be undone/);
    assert.deepEqual((await ev(`window.__log.cmds`)).filter((c) => c === "system.crash.clear"), [], "declined: nothing sent");
    assert.equal(await ev(`!!(${CARD})`), true, "declined: the card stays");
    await ev(`window.__log.answer = true`);
    await press("Clear");
    await until(`!(${CARD})`, "the card to go");
    await until(`!(${CRASH_ROW})`, "the chip card's Crash row to go (status asked again)");
    const cmds = await ev(`window.__log.cmds`);
    assert.deepEqual(cmds.slice(cmds.indexOf("system.crash.clear")), ["system.crash.clear", "system.crash.get"], "the hub is asked again after the clear");
    assert.equal(await ev(`fetch("/api/system/coredump").then((r) => r.status)`), 404, "no dump: the download answers 404");
});
