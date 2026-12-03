// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The States tab's Timer card, one per gang the hub lists in device.get `timers`: "On for"
// (presets and a custom figure), "Turn on in", "Turn off in", all in minutes, and Cancel.
// The hub owns the timers and checks every write; the card sends the three keys and shows
// the hub's on_at / off_at (src/timer.js), plus the hub's error text when it refuses.
import { useEffect, useReducer, useState } from "preact/hooks";
import { setDeviceAttr } from "../stores/devices.js";
import { showToast } from "../stores/ui.js";
import { timerKeys, gangLabel, fmtAt } from "../timer.js";

const PRESETS = [15, 30, 60];
const at = (f) => `${f.clock} (${f.rel})`;

export function TimerCard({ ieee, gang, attrs }) {
    const keys = timerKeys(gang);
    const label = gangLabel(gang);
    const title = label ? `Timer · ${label}` : "Timer";
    const [typed, setTyped] = useState({});                 // field -> text in the box
    const [busy, setBusy] = useState(false);
    const [, tick] = useReducer((n) => n + 1, 0);
    useEffect(() => { const t = setInterval(tick, 30000); return () => clearInterval(t); }, []);   // only the "in 12 min" labels age

    async function send(key, minutes, field) {
        setBusy(true);
        try {
            await setDeviceAttr(ieee, key, minutes);
            if (field) setTyped((t) => ({ ...t, [field]: "" }));
        } catch (err) {
            showToast("Timer: " + err.message, "err");
        } finally {
            setBusy(false);
        }
    }
    const submit = (key, field) => (e) => {
        e.preventDefault();
        const text = (typed[field] ?? "").trim();
        if (text) send(key, Number(text), field);          // empty is not 0, which cancels
    };
    // One row: the label, optional presets, a figure box and Set. Enter in the box submits.
    const row = (id, key, text, presets) => {
        const inputId = `tm-${ieee}-${gang}-${id}`;
        return (
            <form class="timer-row" onSubmit={submit(key, id)}>
                <label for={inputId}>{text}</label>
                {presets && (
                    <span class="timer-presets" role="group" aria-label={`${text} presets`}>
                        {PRESETS.map((m) => (
                            <button key={m} type="button" class="secondary" disabled={busy}
                                    aria-label={`${text} ${m} minutes`} onClick={() => send(key, m)}>{m}</button>
                        ))}
                    </span>
                )}
                <input id={inputId} type="number" inputmode="numeric" min="1" max="1440" step="1" required
                       value={typed[id] ?? ""} onInput={(e) => setTyped((t) => ({ ...t, [id]: e.currentTarget.value }))} />
                <span class="timer-unit">min</span>
                <button type="submit" class="secondary" disabled={busy} aria-label={`Set ${text}`}>Set</button>
            </form>
        );
    };

    const on = fmtAt(attrs[keys.onAt], Date.now());        // display only: the hub says when
    const off = fmtAt(attrs[keys.offAt], Date.now());
    const pending = !!(on || off);
    const status = !pending ? "No timer running"
        : on?.unknown || off?.unknown ? "Timer running"
        : [on && `Turns on at ${at(on)}`, off && `${on ? "off" : "Turns off"} at ${at(off)}`].filter(Boolean).join(" · ");

    return (
        <section class="timer-card" aria-label={title}>
            <h4>{title}</h4>
            {row("for", keys.onFor, "On for", true)}
            {row("in", keys.onIn, "Turn on in")}
            {row("out", keys.offIn, "Turn off in")}
            <div class="timer-status">
                <span aria-live="polite">{status}</span>
                {pending && <button type="button" class="secondary" disabled={busy} onClick={() => send(keys.onFor, 0)}>Cancel</button>}
            </div>
        </section>
    );
}
