// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("..", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const [, name] = html.slice(0, html.indexOf("</head>")).match(/<script src="\/(assets\/theme-[0-9a-f]{8}\.js)"><\/script>/) ?? [];
const script = name && readFileSync(new URL(`public/${name}`, root), "utf8");

test("the hub's policy (script-src 'self') blocks a script written into the page", () => {
    for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) assert.match(tag, /\bsrc=/);
});

test("the theme is set before the page is drawn, by a file named after its content", () => {
    assert.ok(script);
    assert.equal(name, `assets/theme-${createHash("sha256").update(script).digest("hex").slice(0, 8)}.js`);
});

test("it follows the saved choice, else the system", () => {
    const run = (saved, dark) => {
        const documentElement = { dataset: {} };
        new Function("localStorage", "matchMedia", "document", script)(
            { getItem: () => saved }, () => ({ matches: dark }), { documentElement });
        return documentElement.dataset.theme;
    };
    assert.equal(run("dark", false), "dark");
    assert.equal(run("light", true), "light");
    assert.equal(run("system", true), "dark");
    assert.equal(run(null, false), "light");
});
