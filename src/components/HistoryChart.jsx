// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Device page › States: the last 24 hours of a number, from the hub's memory (WS device.history). Geometry: ../history.js.
import { useEffect, useState } from "preact/hooks";
import { call } from "../ws/client.js";
import { axis, chart, hourMarks, DAY_S } from "../history.js";
import { locale, t } from "../i18n.js";

const POLL_MS = 60000;

export function HistoryChart({ d, ieee }) {
    const [open, setOpen] = useState(false);
    const [picked, setPicked] = useState(null);
    const [got, setGot] = useState(null);   // {h: the hub's answer, now} or {error}
    useEffect(() => {
        if (!open) return;
        let live = true;
        async function look() {
            let next;
            try {
                let h = await call("device.history", picked ? { ieee, key: picked } : { ieee });
                if (!picked && h.keys.length) h = await call("device.history", { ieee, key: [...h.keys].sort()[0] });
                next = { h, now: Date.now() };
            } catch (e) { next = { error: e.message }; }
            if (live) setGot(next);
        }
        look();
        const id = setInterval(look, POLL_MS);
        return () => { live = false; clearInterval(id); };
    }, [open, picked, ieee]);

    const h = got?.h, keys = [...(h?.keys || [])].sort(), key = h?.key;
    const unit = (d.exposes || []).find((e) => e?.name === key)?.unit;
    return (
        <details class="value-chart" onToggle={(e) => setOpen(e.currentTarget.open)}>
            <summary>{t("Last 24 hours")}</summary>
            {got?.error && <p class="error-text" role="alert">{t("Failed to load: {error}", { error: got.error })}</p>}
            {h && !keys.length && <p class="empty-text">{t("No numbers have come in since the hub started.")}</p>}
            {keys.length > 0 && <label>{t("Value")}{" "}
                <select value={picked || key} onChange={(e) => setPicked(e.currentTarget.value)}>
                    {keys.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
            </label>}
            {key && <Plot key={key} name={key} unit={unit} c={chart(h)} now={got.now} />}
            <p class="field-hint">{t("The hub keeps this in its memory only: after a restart it begins anew.")}</p>
        </details>
    );
}

function Plot({ name, unit, c, now }) {
    const [at, setAt] = useState(null);   // the crosshair, seconds before now
    if (!c) return <p class="empty-text">{t("No numbers have come in since the hub started.")}</p>;
    const num = (v) => Number(v.toFixed(2)).toLocaleString(locale()) + (unit ? ` ${unit}` : "");
    const clock = (s) => new Date(now + s * 1000).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
    const range = (r) => r.hi > r.lo ? ` (${num(r.lo)} … ${num(r.hi)})` : "";
    const y = axis(c.lo, c.hi);
    const px = (s) => (1 + s / DAY_S) * 1000, py = (v) => 100 - (v - y.lo) / (y.hi - y.lo) * 100;
    const pos = (s) => `${(1 + s / DAY_S) * 100}%`;
    const spot = at === null ? null : c.near(at);
    const summary = t("Now {last}, lowest {lo}, highest {hi}", { last: num(c.last), lo: num(c.lo), hi: num(c.hi) });
    function point(e) {
        const r = e.currentTarget.getBoundingClientRect();
        setAt(Math.min(0, Math.max(-DAY_S, ((e.clientX - r.left) / r.width - 1) * DAY_S)));
    }
    function key(e) {
        const by = { ArrowLeft: -600, ArrowRight: 600 }[e.key];
        if (!by) return;
        e.preventDefault();
        setAt((s) => Math.min(0, Math.max(-DAY_S, (s ?? 0) + by)));
    }
    return (
        <>
            <p class="chart-read" aria-live="polite">{at === null ? summary
                : <><b>{clock(spot ? spot.at : at)}</b> {spot ? num(spot.last) + range(spot) : t("nothing reported yet")}</>}</p>
            <div class="chart">
                <div class="chart-y" aria-hidden="true">{y.ticks.map((v) => <span key={v} style={`top:${py(v)}%`}>{v.toLocaleString(locale())}</span>)}</div>
                <div class="chart-plot" role="img" tabIndex={0} aria-label={`${name}, ${t("Last 24 hours")}. ${summary}`}
                     onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
                    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
                        {y.ticks.map((v) => <line key={v} class="chart-grid" x1="0" x2="1000" y1={py(v)} y2={py(v)} />)}
                        {c.spread.map((r) => <rect key={r.from} class="chart-spread" x={px(r.from)} width={px(r.to) - px(r.from)} y={py(r.hi)} height={py(r.lo) - py(r.hi)} />)}
                        <polyline class="chart-line" points={c.steps.map(([s, v]) => `${px(s)},${py(v)}`).join(" ")} />
                    </svg>
                    {at !== null && <i class="chart-cross" style={`left:${pos(spot ? spot.at : at)}`} />}
                    {spot && <i class="chart-dot" style={`left:${pos(spot.at)};top:${py(spot.last)}%`} />}
                </div>
                <div class="chart-x" aria-hidden="true">{hourMarks(now).map((m) => <span key={m.ms} style={`left:${pos(m.at)}`}>{clock(m.at)}</span>)}</div>
            </div>
            {c.rows.length > 0 && <details class="chart-table">
                <summary>{t("As a table")}</summary>
                <div><table class="data-table">
                    <thead><tr><th>{t("Time")}</th><th>{t("Lowest")}</th><th>{t("Highest")}</th><th>{t("Last")}</th></tr></thead>
                    <tbody>{[...c.rows].reverse().map((r) => <tr key={r.from}><td>{clock(r.from)}</td><td>{num(r.lo)}</td><td>{num(r.hi)}</td><td>{num(r.last)}</td></tr>)}</tbody>
                </table></div>
            </details>}
        </>
    );
}
