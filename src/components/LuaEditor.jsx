// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Light Lua editor: a plain textarea over a highlighted copy of its text,
// with line numbers and the hub's parse check. No editor library: the SPA is
// packed into the firmware image, and CodeMirror alone was ~140 KB of it.
// Undo, find and selection are the browser's own.
//   Tab           indents (4 spaces)
//   Esc, Tab      leaves the editor (Esc again closes the dialog)
//   Ctrl/Cmd-S    save          Ctrl/Cmd-Enter  run
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { copyText } from "../utils/clipboard.js";
import { highlightLua } from "../editor/lua-highlight.js";
import { checkScript } from "../stores/scripts.js";
import { t, tx } from "../i18n.js";

const INDENT = "    ";

// Inserts text at the caret the way typing would, so the browser's undo keeps it.
function insert(ta, text, onInput) {
    ta.focus();
    if (document.execCommand?.("insertText", false, text)) return;
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end");
    onInput?.(ta.value);
}

export function LuaEditor({ value, onInput, rows = 16, onSave, onRun }) {
    const src = value ?? "";
    const taRef = useRef(null);
    const preRef = useRef(null);
    const gutRef = useRef(null);
    const codeRef = useRef(null);
    const numsRef = useRef(null);
    const tabOut = useRef(false);
    const [err, setErr] = useState(null);   // { line, msg } from the hub's parser

    // The hub's parser, 600 ms after typing stops. A transport failure shows nothing.
    useEffect(() => {
        if (!src.trim()) { setErr(null); return; }
        let live = true;
        const timer = setTimeout(async () => {
            let r;
            try { r = await checkScript(src); } catch (_) { return; }
            if (live) setErr(r && !r.ok ? { line: Math.max(1, r.line || 1), msg: r.err || t("parse error") } : null);
        }, 600);
        return () => { live = false; clearTimeout(timer); };
    }, [src]);

    // A trailing newline needs a character after it, or the overlay is a line short.
    const html = useMemo(() => highlightLua(src) + (src.endsWith("\n") || !src ? " " : ""), [src]);
    const nLines = useMemo(() => src.split("\n").length, [src]);

    // The textarea's scrollbars take room the overlay and the gutter do not have: give them that much extra
    // scroll room, or at the bottom / far right they stop short and drift off the caret.
    function sync() {
        const ta = taRef.current;
        if (!ta) return;
        const sbw = ta.offsetWidth - ta.clientWidth, sbh = ta.offsetHeight - ta.clientHeight;
        if (codeRef.current) codeRef.current.style.padding = `0 ${sbw}px ${sbh}px 0`;
        if (numsRef.current) numsRef.current.style.paddingBottom = `${8 + sbh}px`;
        if (preRef.current) { preRef.current.scrollTop = ta.scrollTop; preRef.current.scrollLeft = ta.scrollLeft; }
        if (gutRef.current) gutRef.current.scrollTop = ta.scrollTop;
    }
    useEffect(sync, [html]);
    useEffect(() => {   // the textarea is resizable
        const ta = taRef.current;
        if (!ta || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(() => sync());
        ro.observe(ta);
        return () => ro.disconnect();
    }, []);

    function onKeyDown(e) {
        const ta = e.currentTarget;
        if (e.isComposing || e.keyCode === 229) return;   // an IME (Chinese, Japanese, ...) owns Enter and Tab
        const mod = e.ctrlKey || e.metaKey;
        if (mod && (e.key === "s" || e.key === "S")) { e.preventDefault(); onSave?.(); return; }
        if (mod && e.key === "Enter") { e.preventDefault(); onRun?.(); return; }
        if (e.key === "Escape") {
            if (tabOut.current) return;           // second Esc: the dialog closes
            tabOut.current = true;
            e.stopPropagation();
            return;
        }
        if (e.key === "Tab" && !e.shiftKey && !tabOut.current) {
            e.preventDefault();
            insert(ta, INDENT, onInput);
            return;
        }
        if (e.key === "Enter" && !mod && !e.shiftKey && !e.altKey) {
            // Keep the current line's indentation.
            const start = ta.value.lastIndexOf("\n", ta.selectionStart - 1) + 1;
            const indent = /^[ \t]*/.exec(ta.value.slice(start, ta.selectionStart))[0];
            if (indent) { e.preventDefault(); insert(ta, "\n" + indent, onInput); }
        }
        if (e.key !== "Tab") tabOut.current = false;
    }

    const height = `calc(${Math.max(10, rows) * 1.5}em + 16px)`;

    return (
        <div class="lua-editor-wrap">
            <div class="lua-editor-toolbar">
                <button type="button" class="small" onClick={() => copyText(src)}>{t("Copy")}</button>
                <span class="muted">
                    {tx("{esc}, {tab} leaves the editor", { esc: <code>Esc</code>, tab: <code>Tab</code> })}
                </span>
            </div>
            <div class="lua-editor">
                <div class="lua-editor-gutter" ref={gutRef} aria-hidden="true"
                     style={{ width: `calc(${String(nLines).length}ch + 14px)` }}>
                    <div class="lua-editor-nums" ref={numsRef}>
                        {Array.from({ length: nLines }, (_, i) => (
                            <div key={i} class={err && err.line === i + 1 ? "err" : undefined}>{i + 1}</div>
                        ))}
                    </div>
                </div>
                <div class="lua-editor-area">
                    <pre ref={preRef} aria-hidden="true">
                        {err && <div class="lua-err-bar" style={{ top: `calc(8px + ${err.line - 1} * 1.5em)` }} />}
                        <code ref={codeRef} dangerouslySetInnerHTML={{ __html: html }} />
                    </pre>
                    <textarea ref={taRef} aria-label={t("Lua source")} spellcheck={false} wrap="off"
                              autocapitalize="off" autocomplete="off"
                              style={{ height }}
                              value={src}
                              onInput={(e) => onInput?.(e.currentTarget.value)}
                              onKeyDown={onKeyDown}
                              onFocus={() => { tabOut.current = false; }}
                              onScroll={sync} />
                </div>
            </div>
            {err && <p class="err-text lua-editor-err" role="status">{t("Line {line}: {error}", { line: err.line, error: err.msg })}</p>}
        </div>
    );
}
