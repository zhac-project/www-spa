// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// What test/i18n.test.mjs knows of the source: the texts given to t, tn, tx and msg, and the texts in the markup that
// were given to none of them. Run by hand, it lists what is left: node test/i18n-scan.mjs [file …]
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseAst } from "vite";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const SKIP = /^(lang\/|editor\/|tzdata\.js|i18n\.js)/;
export const sources = () => readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f) && !SKIP.test(f)).sort();

const CALLS = new Set(["t", "tn", "tx", "msg"]);
const SHOWN = new Set(["title", "label", "placeholder", "aria-label", "alt", "hint", "text", "confirmLabel"]);   // attributes a user reads
const TOASTS = { showToast: [0], withToast: [1, 2], confirm: [0], alert: [0] };
const AS_IS = new Set(["code", "pre", "kbd", "samp"]);   // code is not translated; nor is translate="no"
const WORDS = /\p{L}{2,}/u;

const literal = (n) => n?.type === "Literal" && typeof n.value === "string" ? n.value
    : n?.type === "TemplateLiteral" && n.expressions.length === 0 ? n.quasis[0].value.cooked : null;
// The strings an expression can end up as: "a", x ? "a" : "b", x && "a", x || "a", "a" + x, `a ${x}`
function* shown(n) {
    if (!n) return;
    if (literal(n) !== null) yield [literal(n), n.start];
    else if (n.type === "TemplateLiteral") yield [n.quasis.map((q) => q.value.cooked).join(" "), n.start];
    else if (n.type === "ConditionalExpression") { yield* shown(n.consequent); yield* shown(n.alternate); }
    else if (n.type === "LogicalExpression" || (n.type === "BinaryExpression" && n.operator === "+")) { yield* shown(n.left); yield* shown(n.right); }
    else if (n.type === "ParenthesizedExpression") yield* shown(n.expression);
}

export function scan(file) {
    const code = readFileSync(SRC + file, "utf8");
    const line = (at) => code.slice(0, at).split("\n").length;
    const keys = [], left = [];
    const miss = (s, at) => { if (WORDS.test(s)) left.push(`${file}:${line(at)}: ${s.replace(/\s+/g, " ").trim()}`); };
    const walk = (n, asIs) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) { for (const x of n) walk(x, asIs); return; }
        if (n.type === "CallExpression" && n.callee.type === "Identifier") {
            const f = n.callee.name;
            if (CALLS.has(f)) {
                const a = f === "tn" ? n.arguments[2] : n.arguments[0];
                const s = literal(a);
                if (s !== null) keys.push({ key: s, plural: f === "tn", one: f === "tn" ? literal(n.arguments[1]) : null, at: `${file}:${line(n.start)}` });
                else if (f !== "t") left.push(`${file}:${line(n.start)}: ${f}() needs its text written out`);
                else for (const [x, at] of shown(a)) miss(x, at);   // t(cond ? "a" : "b"): write t() on each
            }
            for (const i of TOASTS[f] || []) for (const [s, at] of shown(n.arguments[i])) miss(s, at);
        }
        if (n.type === "JSXElement") {
            const attrs = n.openingElement.attributes;
            const no = asIs || AS_IS.has(n.openingElement.name.name) ||
                attrs.some((a) => a.name?.name === "translate" && a.value?.value === "no");
            for (const a of attrs) {
                if (!no && SHOWN.has(a.name?.name)) for (const [s, at] of shown(a.value?.type === "JSXExpressionContainer" ? a.value.expression : a.value)) miss(s, at);
                walk(a, asIs);
            }
            kids(n.children, no);
            return;
        }
        if (n.type === "JSXFragment") { kids(n.children, asIs); return; }
        for (const k in n) if (k !== "type" && typeof n[k] === "object") walk(n[k], asIs);
    };
    const kids = (children, asIs) => {
        for (const c of children) {
            if (!asIs && c.type === "JSXText") miss(c.value, c.start);
            if (!asIs && c.type === "JSXExpressionContainer") for (const [s, at] of shown(c.expression)) miss(s, at);
            walk(c, asIs);
        }
    };
    const ast = parseAst(code, { lang: "jsx" }).body;
    // A parameter or variable named t in a file that uses t() would be called in its place: rename it.
    const used = ast.flatMap((n) => (n.type === "ImportDeclaration" && /i18n\.js$/.test(n.source.value) ? n.specifiers.map((x) => x.local.name) : []));
    const names = function* (p) {
        if (!p) return;
        if (p.type === "Identifier") yield p;
        else if (p.type === "ObjectPattern") for (const q of p.properties) yield* names(q.value ?? q.argument);
        else if (p.type === "ArrayPattern") for (const q of p.elements) yield* names(q);
        else if (p.type === "AssignmentPattern") yield* names(p.left);
        else if (p.type === "RestElement") yield* names(p.argument);
    };
    const shadows = (n) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) { n.forEach(shadows); return; }
        for (const p of [...(n.params?.items ?? n.params ?? []), ...(n.type === "VariableDeclarator" ? [n.id] : []), ...(n.type === "CatchClause" ? [n.param] : [])])
            for (const id of names(p)) if (used.includes(id.name)) left.push(`${file}:${line(id.start)}: "${id.name}" hides the i18n function`);
        for (const k in n) if (typeof n[k] === "object") shadows(n[k]);
    };
    if (used.length) shadows(ast);
    walk(ast, false);
    return { keys, left };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const files = process.argv.length > 2 ? process.argv.slice(2).map((f) => f.replace(/^.*src\//, "")) : sources();
    let n = 0;
    for (const f of files) for (const l of scan(f).left) { console.log(l); n++; }
    console.log(`${n} texts left`);
}
