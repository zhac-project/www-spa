// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Lua source -> escaped HTML with token spans, for the editor's overlay.
// One pass, no dependencies. The text content of the result is the source
// unchanged, so the overlay lines up with the textarea above it.

const KEYWORDS = new Set(("and break do else elseif end for function goto if in local not or " +
    "repeat return then until while").split(" "));
const BOOLS = new Set(["true", "false", "nil"]);

const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const span = (cls, s) => `<span class="${cls}">${esc(s)}</span>`;

// Length of a long bracket opener at i ("[[", "[=[", ...), or 0.
function longOpen(src, i) {
    if (src[i] !== "[") return 0;
    let j = i + 1;
    while (src[j] === "=") j++;
    return src[j] === "[" ? j - i + 1 : 0;
}

// End (exclusive) of a long bracket body whose opener at i is n chars long.
function longEnd(src, i, n) {
    const close = "]" + "=".repeat(n - 2) + "]";
    const k = src.indexOf(close, i + n);
    return k < 0 ? src.length : k + close.length;
}

export function highlightLua(src) {
    let out = "";
    let i = 0;
    const n = src.length;
    while (i < n) {
        const c = src[i];
        let j;
        if (c === "-" && src[i + 1] === "-") {                       // comment
            const lo = longOpen(src, i + 2);
            if (lo) j = longEnd(src, i + 2, lo);
            else { j = src.indexOf("\n", i); if (j < 0) j = n; }
            out += span("t-com", src.slice(i, j));
        } else if (c === '"' || c === "'") {                          // short string
            j = i + 1;
            while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
            j = Math.min(j < n && src[j] === c ? j + 1 : j, n);
            out += span("t-str", src.slice(i, j));
        } else if (longOpen(src, i)) {                                // long string
            j = longEnd(src, i, longOpen(src, i));
            out += span("t-str", src.slice(i, j));
        } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) {
            const m = /^(0[xX][0-9a-fA-F.]+([pP][+-]?\d+)?|\d*\.?\d+([eE][+-]?\d+)?)/.exec(src.slice(i, i + 64));
            j = i + (m ? m[0].length : 1);
            out += span("t-num", src.slice(i, j));
        } else if (/[A-Za-z_]/.test(c)) {                             // name
            j = i + 1;
            while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
            const w = src.slice(i, j);
            let k = j;
            while (src[k] === " " || src[k] === "\t") k++;
            out += KEYWORDS.has(w) ? span("t-kw", w)
                : BOOLS.has(w) ? span("t-bool", w)
                : src[k] === "(" ? span("t-fn", w)
                : esc(w);
        } else if (/[+\-*/%^#=<>~&|]/.test(c)) {                      // operator run
            j = i + 1;
            while (j < n && /[=<>~/]/.test(src[j]) && j - i < 3) j++;
            out += span("t-op", src.slice(i, j));
        } else {
            j = i + 1;
            out += esc(c);
        }
        i = j;
    }
    return out;
}
