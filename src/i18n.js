// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The page's own words in the user's language. The English text in the code is the key, so a text with no
// translation shows in English. What the hub sends (device names, properties, values, its errors), and anything
// saved on the hub, is never translated here.
//
//   t("Save")                            a text
//   t("Delete {name}?", { name })        with values
//   tn(n, "{n} device", "{n} devices")   a count; the translation of the second text is a list of forms
//   tx("See {link}.", { link: <a…/> })   with elements: returns children for JSX
//   msg("Save")                          marks a text kept as data; t() it where it is shown
//   t("Open##door")                      "##…" tells two meanings of one English word apart; it is never shown
//
// Call t, tn and tx while rendering (or when the text is made), never at module level: they read the language signal,
// so a change of language redraws whatever used them. test/i18n.test.mjs keeps the code and src/lang/ in step.
import { signal } from "@preact/signals";

export const LANGS = { en: "English", uk: "Українська" };
// Each language is a file of its own, so a browser loads only the one it shows. Short names: src/lang/uk.js.
const LOADERS = { uk: () => import("./lang/uk.js") };
const KEY = "lang";

const current = signal({ lang: "en", words: {}, plural: null });

export const language = () => current.value.lang;
export const msg = (en) => en;

const plain = (s) => s.replace(/##.*$/, "");
const fill = (s, vars) => vars ? s.replace(/\{(\w+)\}/g, (hole, k) => (k in vars ? String(vars[k]) : hole)) : s;
const word = (en) => {
    const w = current.value.words;
    return Object.hasOwn(w, en) ? w[en] : plain(String(en ?? ""));
};

export const t = (en, vars) => fill(word(en), vars);

export function tn(n, one, other, vars) {
    const { words, plural } = current.value;
    const forms = Object.hasOwn(words, other) ? words[other] : null;
    const text = forms ? (forms[plural.indexOf(n)] ?? forms.at(-1)) : plain(n === 1 ? one : other);
    return fill(text, { n, ...vars });
}

// The text cut at its {holes}, each filled with its element (or value).
export const tx = (en, parts) =>
    word(en).split(/\{(\w+)\}/).map((s, i) => (i % 2 ? (s in parts ? parts[s] : `{${s}}`) : s)).filter((s) => s !== "");

// Which form of a count a language uses. Ukrainian: 1 пристрій, 2 пристрої, 5 пристроїв, 1,5 пристрою (the last form
// is optional: a list of three has none, and takes its last).
const ORDER = { uk: ["one", "few", "many", "other"] };
function pluralOf(lang) {
    const rules = new Intl.PluralRules(lang);
    return { indexOf: (n) => ORDER[lang].indexOf(rules.select(n)) };
}

// The saved choice, else the browser's first language that the page has, else English.
export function preferred(saved, wanted) {
    if (Object.hasOwn(LANGS, saved ?? "")) return saved;
    for (const w of wanted || []) {
        const l = String(w).toLowerCase().split("-")[0];
        if (Object.hasOwn(LANGS, l)) return l;
    }
    return "en";
}

// For toLocaleString: the page's language, or the browser's own English.
export const locale = () => (language() === "en" ? undefined : language());

let asked = 0;   // the last language asked for wins, whichever file comes first
async function use(lang) {
    const turn = ++asked;
    const words = LOADERS[lang] ? (await LOADERS[lang]()).default : {};
    if (turn !== asked) return false;
    current.value = { lang, words, plural: LOADERS[lang] ? pluralOf(lang) : null };
    if (typeof document !== "undefined") document.documentElement.lang = lang;
    return true;
}

// Before the first render. A language file that does not come leaves the page in English; a slow one holds the page for 5 s
// at most, and the page changes to it when it comes.
export async function initLanguage() {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch { /* storage off */ }
    const loaded = use(preferred(saved, navigator.languages)).catch(() => {});
    await Promise.race([loaded, new Promise((r) => setTimeout(r, 5000))]);
}

// The choice in Settings: kept once its file came. Throws when it did not.
export async function setLanguage(lang) {
    if (!await use(lang)) return;   // another choice came after this one
    try { localStorage.setItem(KEY, lang); } catch { /* storage off: until the page is closed */ }
}
