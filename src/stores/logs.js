// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from "@preact/signals";
import { call } from "../ws/client.js";

// Ring buffer of log lines. Hard-cap at LOG_CAP to keep memory bounded.
// LogEntry: { ts, level, tag, msg }
export const LOG_CAP = 1000;
export const logs = signal([]);

// "paused" blocks the poll in pages/Logs.jsx from refreshing.
export const paused = signal(false);

// Level filter: "" means "all", else one of 'D','I','W','E','V'.
export const levelFilter = signal("");

// Parse classic ring-buffer line format used by `/api/logs` today.
// Fall back to {msg: raw} if it doesn't match. We tolerate both
// structured `{ts, level, tag, msg}` and plain strings.
const LINE_RE = /^(\d+)\s+([DIWEV])\s+\((\d+)\)\s+([^:]+):\s*(.*)$/;

// Clear hides the hub's buffer up to the newest line read; the hub still holds it and every poll sends it again.
// The line itself is the mark, not its time: after a reboot it is gone from the buffer and everything shows.
let newest = null, clearedAt = null;

export async function bootstrapLogs() {
    try {
        const data = await call("logs.get");
        const raw = Array.isArray(data) ? data : (data?.logs || []);
        const keys = raw.map((x) => JSON.stringify(x));
        newest = keys.at(-1) ?? newest;
        const parsed = raw.slice(keys.lastIndexOf(clearedAt) + 1).map((x) => {
            if (typeof x === "string") {
                const m = x.match(LINE_RE);
                if (m) return { ts: Number(m[1]), level: m[2], tag: m[4].trim(), msg: m[5] };
                return { ts: Date.now(), level: "I", tag: "", msg: x };
            }
            return {
                ts:    x.ts ?? Date.now(),
                level: x.level ?? "I",
                tag:   x.tag ?? "",
                msg:   x.msg ?? "",
            };
        });
        // Replace wholesale on bootstrap so server snapshot wins.
        logs.value = parsed.slice(-LOG_CAP);
    } catch (_) { /* socket down; bootstrap will retry on reconnect */ }
}

export function clearLogs() { clearedAt = newest; logs.value = []; }
export function togglePause() { paused.value = !paused.value; }
export function setLevelFilter(lvl) { levelFilter.value = lvl || ""; }

// log.entry event subscription removed — live streaming caused
// server-side lock/alloc pressure. Logs page now polls via
// `bootstrapLogs()` on a 5 s interval (see pages/Logs.jsx).
