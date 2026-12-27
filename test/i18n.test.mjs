// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- the page's languages: the helpers of src/i18n.js, and that every text in the code has its translation.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { t, tn, tx, msg, LANGS, language, preferred, setLanguage } from "../src/i18n.js";
import { scan, sources } from "./i18n-scan.mjs";

globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });   // the stores behind the client read the theme
globalThis.document = { documentElement: { dataset: {}, setAttribute() {}, style: {} } };
const { call } = await import("../src/ws/client.js");

const dicts = {};
for (const lang of Object.keys(LANGS)) if (lang !== "en") dicts[lang] = (await import(`../src/lang/${lang}.js`)).default;
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

beforeEach(() => setLanguage("en"));

test("English is the text in the code", () => {
    assert.equal(language(), "en");
    assert.equal(t("Delete {name}?", { name: "Hall" }), "Delete Hall?");
    assert.equal(t("No hole {here}", {}), "No hole {here}");
    assert.equal(t("Open##door"), "Open");
    assert.equal(tn(1, "{n} device", "{n} devices"), "1 device");
    assert.equal(tn(0, "{n} device", "{n} devices"), "0 devices");
    assert.equal(msg("Fire"), "Fire");
});

test("a value is put in as it is, never read as a pattern or another hole", () => {
    assert.equal(t("Delete {name}?", { name: "$& {name}" }), "Delete $& {name}?");
});

test("tx keeps the elements in their places", () => {
    const link = { type: "a" };
    assert.deepEqual(tx("See {link} first.", { link }), ["See ", link, " first."]);
    assert.deepEqual(tx("{link}", { link }), [link]);
});

test("Ukrainian: its words, its three forms of a count, English for a text it lacks", async () => {
    await setLanguage("uk");
    assert.equal(language(), "uk");
    assert.equal(t("Save"), "Зберегти");
    assert.equal(t("a text nobody translated"), "a text nobody translated");
    assert.equal(t("constructor"), "constructor");   // not Object's own
    const n = (x) => tn(x, "{n} device", "{n} devices");
    assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25, 0].map(n), ["1 пристрій", "2 пристрої", "5 пристроїв", "11 пристроїв",
        "12 пристроїв", "21 пристрій", "22 пристрої", "25 пристроїв", "0 пристроїв"]);
});

test("the language: the saved one, else the browser's first that the page has, else English", () => {
    assert.equal(preferred("uk", ["en-US"]), "uk");
    assert.equal(preferred("en", ["uk"]), "en");
    assert.equal(preferred(null, ["fr", "uk-UA", "en"]), "uk");
    assert.equal(preferred(null, ["de-DE"]), "en");
    assert.equal(preferred("xx", undefined), "en");
    assert.equal(preferred("constructor", []), "en");
});

test("a choice changed before its file came is not the one saved", async () => {
    const saved = {};
    globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
    try {
        await Promise.all([setLanguage("uk"), setLanguage("en")]);
        assert.equal(language(), "en");
        assert.equal(saved.lang, "en");
    } finally { delete globalThis.localStorage; }
});

test("a command with no connection fails in the page's words, and a caller can tell it from a hub's answer", async () => {
    await setLanguage("uk");
    await assert.rejects(call("status.get"), { message: "немає з’єднання з хабом", offline: true });
});

const found = sources().map((f) => scan(f));
const keys = new Map();
for (const { keys: ks } of found) for (const k of ks) keys.set(k.key, k);

test("every text in the markup goes through t, tn or tx", () => {
    assert.deepEqual(found.flatMap((f) => f.left), []);
});

for (const [lang, words] of Object.entries(dicts)) {
    test(`${lang}: every text is translated, and nothing is left over`, () => {
        assert.deepEqual([...keys.keys()].filter((k) => !Object.hasOwn(words, k)).map((k) => `${keys.get(k).at}: ${k}`), [], "not translated");
        assert.deepEqual(Object.keys(words).filter((k) => !keys.has(k)), [], "no longer in the code");
    });
    test(`${lang}: the holes and the forms match the English`, () => {
        const wrong = [];
        for (const [en, tr] of Object.entries(words)) {
            const k = keys.get(en);
            if (!k) continue;
            if (Array.isArray(tr) !== k.plural || (k.plural && tr.length < 3)) { wrong.push(`${en}: forms`); continue; }
            for (const s of [tr].flat()) if (holes(s).join() !== holes(en).join() || !s.trim()) wrong.push(`${en} → ${s}`);
        }
        assert.deepEqual(wrong, []);
    });
}
