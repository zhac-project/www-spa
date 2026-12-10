// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- highlightLua: token classes, HTML escaping, and that the
// highlighted text (tags stripped, entities decoded) is the source unchanged,
// so the overlay lines up with the textarea character for character.
import { test } from "node:test";
import assert from "node:assert/strict";
import { highlightLua } from "../src/editor/lua-highlight.js";

const plain = html => html.replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const spans = (html, cls) => [...html.matchAll(new RegExp(`<span class="${cls}">([^<]*)</span>`, "g"))]
    .map(m => m[1]);

test("keywords", () => {
    const src = "local function f() if a then return end end";
    assert.deepEqual(spans(highlightLua(src), "t-kw"), ["local", "function", "if", "then", "return", "end", "end"]);
});

test("true, false, nil", () => {
    assert.deepEqual(spans(highlightLua("x = true or false or nil"), "t-bool"), ["true", "false", "nil"]);
    assert.deepEqual(spans(highlightLua("x = true or false or nil"), "t-kw"), ["or", "or"]);
});

test("a keyword inside a name is not a keyword", () => {
    assert.deepEqual(spans(highlightLua("ending = endless"), "t-kw"), []);
});

test("numbers", () => {
    assert.deepEqual(spans(highlightLua("a = 10 + 0x1F + 1.5e3 + .5"), "t-num"), ["10", "0x1F", "1.5e3", ".5"]);
});

test("strings with escapes", () => {
    assert.deepEqual(spans(highlightLua(`a = "x\\"y" .. 'z'`), "t-str"), ["&quot;x\\&quot;y&quot;", "'z'"]);
});

test("long strings and long comments", () => {
    const h = highlightLua("s = [==[a]]b]==] --[[c\nd]] e");
    assert.deepEqual(spans(h, "t-str"), ["[==[a]]b]==]"]);
    assert.deepEqual(spans(h, "t-com"), ["--[[c\nd]]"]);
});

test("line comments end at the line", () => {
    const h = highlightLua("-- note\nlocal x");
    assert.deepEqual(spans(h, "t-com"), ["-- note"]);
    assert.deepEqual(spans(h, "t-kw"), ["local"]);
});

test("a name before ( is a function", () => {
    assert.deepEqual(spans(highlightLua("zhac.set_state(dev, 1); print (x)"), "t-fn"), ["set_state", "print"]);
});

test("HTML in the source is escaped", () => {
    const h = highlightLua(`x = "<script>" -- & </pre>`);
    assert.ok(!h.includes("<script>") && !h.includes("</pre>"));
    assert.ok(h.includes("&lt;script&gt;") && h.includes("&amp;"));
});

test("unterminated string and comment run to the end", () => {
    assert.deepEqual(spans(highlightLua(`a = "open`), "t-str"), ["&quot;open"]);
    assert.deepEqual(spans(highlightLua("--[[ open\nmore"), "t-com"), ["--[[ open\nmore"]);
});

test("the text is the source unchanged", () => {
    const src = `local t = { a = 1, ["k"] = 'v' } -- c\nfor i = 1, #t do print(i <= 2 and "&" or [[x]]) end\n\t~= ^ % ...`;
    assert.equal(plain(highlightLua(src)), src);
    assert.equal(highlightLua(""), "");
});
