// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// One device on the Devices page's Tiles view: name, online/offline, a status line, and up to four rows picked
// by utils/deviceTiles.js (switches and lights you can use, the numbers and states the device reported).
// Presentation only: it shows what the hub reports and sends what the device page sends (setDeviceAttr).
// The whole tile opens the device page: the name is the link, stretched over the tile by CSS, and the controls sit above it.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { setDeviceAttr } from "../stores/devices.js";
import { navigate, showToast, hrefFor } from "../stores/ui.js";
import { attrSetQueued, attrSetToast } from "../utils.js";
import { tileRows, tileStatus } from "../utils/deviceTiles.js";
import { isOn, pctFromRaw, rawFromPct, writesFor } from "../light.js";
import { Badge } from "./Badge.jsx";
import { ToggleRow } from "./ToggleRow.jsx";
import { t, tn } from "../i18n.js";

// A press the hub has not confirmed yet (null = none); a report from the hub ends it.
const usePending = (reported) => {
    const s = useState(null);
    useLayoutEffect(() => s[1](null), [reported]);   // before the paint: a later one could drop a press made right after it
    return s;
};

// A switch's on/off as the hub last reported it. Our own press shows at once and is dropped when the hub answers "queued"
// (a sleepy device: nothing is known yet) or refuses, so the switch never claims what the hub has not said;
// a report from the hub ends it too (as the device page's switches do).
function TileToggle({ ieee, row, aria, reported, pending }) {   // `pending`: a light keeps the press itself (usePending)
    const own = usePending(reported);
    const [local, setLocal] = pending || own;
    const [busy, setBusy] = useState(false);
    async function toggle(next) {
        setLocal(next);
        setBusy(true);
        try {
            const r = await setDeviceAttr(ieee, row.key, next);
            if (attrSetQueued(r)) setLocal(null);
            showToast(...attrSetToast(row.key, next, r));
        } catch (err) {
            setLocal(null);
            showToast(t("Set failed: {error}", { error: err.message }), "err");
        } finally { setBusy(false); }
    }
    return <ToggleRow label={row.label} ariaLabel={aria} checked={local ?? reported} disabled={busy} onChange={toggle}
                      style=";margin-bottom:0;flex-direction:row-reverse;justify-content:space-between" />;
}

// A light: its switch, and a brightness slider in percent. The slider's figure follows the drag; the write goes out on
// release or key press (change), 250 ms after the last one (a held arrow key fires a change per repeat), never below 1 %.
function TileLight({ ieee, name, row, attrs }) {
    const reportedOn = isOn(attrs[row.key]);
    const power = usePending(reportedOn);                   // our own press of the switch, until the hub reports
    const on = power[0] ?? reportedOn;
    const reported = attrs[row.levelKey];
    const have = reported != null && Number.isFinite(Number(reported));
    const [drag, setDrag] = useState(null);                 // % while dragging, until the hub reports
    useEffect(() => setDrag(null), [reported]);
    const pct = drag ?? pctFromRaw(reported, row.max);
    const now = useRef();                                   // what the write sees when it goes out, 250 ms after the slider
    now.current = { on, attrs };
    const waiting = useRef(null);                           // {t, run}: the write still due
    const fire = () => { const w = waiting.current; waiting.current = null; if (w) { clearTimeout(w.t); w.run(); } };
    useEffect(() => fire, []);                              // leaving the page still sends it
    async function send(p) {
        const { on: isLit, attrs: a } = now.current;
        try {
            // The light is switched on first when it is off (as the tile shows it, an Off just pressed included), as the light card does.
            for (const [k, v] of writesFor({ keys: { state: row.key } }, { ...a, [row.key]: isLit }, row.levelKey, rawFromPct(p, row.min, row.max))) {
                if (k === row.key) power[1](v);
                await setDeviceAttr(ieee, k, v);
            }
        } catch (err) {
            setDrag(null);
            power[1](null);
            showToast(t("Set failed: {error}", { error: err.message }), "err");
        }
    }
    function commit(e) {
        const p = Number(e.currentTarget.value);
        setDrag(p);
        if (waiting.current) clearTimeout(waiting.current.t);
        waiting.current = { t: setTimeout(fire, 250), run: () => send(p) };
    }
    const who = row.label === t("Light##lamp") ? name : `${row.label}, ${name}`;
    return (
        <div class="dev-tile-light">
            <TileToggle ieee={ieee} row={row} aria={t("Power, {name}", { name: who })} reported={reportedOn} pending={power} />
            <div class="dev-tile-slider">
                <input type="range" class="light-range" min="1" max="100" step="1" value={pct}
                       aria-label={t("Brightness, {name}", { name: who })} aria-valuetext={have || drag != null ? `${pct} %` : t("Not reported")}
                       style={`background:linear-gradient(90deg,var(--blue) 0 ${pct}%,var(--border) ${pct}% 100%)`}
                       onInput={(e) => setDrag(Number(e.currentTarget.value))} onChange={commit} />
                <span class="dev-tile-val">{have || drag != null ? `${pct} %` : "—"}</span>
            </div>
        </div>
    );
}

const shown = (v) => (typeof v === "number" && Number.isFinite(v) ? String(+v.toFixed(2)) : String(v));
// States stay in English in every language, as the device page shows them.
const yesNo = (v) => (isOn(v) ? "yes" : "no");
// A contact sensor's `contact` is true when the contact is made, i.e. the door or window is closed.
const binaryText = (key, v) => (key === "contact" ? (isOn(v) ? "closed" : "open") : yesNo(v));

function TileRow({ ieee, name, row, attrs }) {
    if (row.kind === "toggle") return <TileToggle ieee={ieee} row={row} aria={`${row.label}, ${name}`} reported={isOn(attrs[row.key])} />;
    if (row.kind === "light") return <TileLight ieee={ieee} name={name} row={row} attrs={attrs} />;
    const v = attrs[row.key];
    const text = row.kind === "value" ? `${shown(v)} ${row.unit}` : row.kind === "binary" ? binaryText(row.key, v) : String(v);
    return (
        <div class="dev-tile-row">
            <span class="dev-tile-label" title={row.label}>{row.label}</span>
            <span class="dev-tile-val" title={text}>{text}</span>
        </div>
    );
}

// The same click handling as the table's name link: a plain click navigates in the app, a modified one opens the link as the browser would.
function open(e, ieee) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate("device", { ieee });
}

// `device`: the row of the devices list (live); `detail`: its device.get answer, once it has come (exposes and a first set of attrs).
export function DeviceTile({ device, detail }) {
    const name = device.name || device.ieee;
    const href = hrefFor("device", { ieee: device.ieee });
    const attrs = { ...detail?.attrs, ...device.attrs };    // the live report beats the snapshot
    const { rows, more } = tileRows(detail?.exposes, attrs);
    const status = tileStatus(device, attrs, detail).join(" · ");
    return (
        <article class="card dev-tile">
            <div class="dev-tile-head">
                <a class="dev-tile-name" href={href} title={name} onClick={(e) => open(e, device.ieee)}>{name}</a>
                <Badge kind={device.offline ? "err" : "ok"}>{device.offline ? t("offline") : t("online")}</Badge>
            </div>
            {status && <div class="dev-tile-status">{status}</div>}
            {!detail && <div class="dev-tile-row dev-tile-loading">{t("loading…")}</div>}
            {rows.map((row) => <TileRow key={row.key} ieee={device.ieee} name={name} row={row} attrs={attrs} />)}
            {more > 0 && <a class="dev-tile-more" href={href} aria-label={tn(more, "{n} more value, {name}", "{n} more values, {name}", { name })}
                                  onClick={(e) => open(e, device.ieee)}>{t("+{n} more", { n: more })}</a>}
        </article>
    );
}
