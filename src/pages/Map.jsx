// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Map tab: the Zigbee mesh as a graph and a by-parent list (spec 2026-10-12 §5,
// canvas 9zLNwYtN1mGWrJ8xZ7BJ1k). Data: stores/netmap.js. Geometry and the
// tree: netmap.js (pure, tested).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { netmap, startScan, livemap, loadLive } from "../stores/netmap.js";
import { navigate, hrefFor } from "../stores/ui.js";
import { fmtAgo, hex16 } from "../utils.js";
import { mergeLinks, buildTree, layout, scanAge, displayName, lqiBand, viaName } from "../netmap.js";
import { t, tn, msg } from "../i18n.js";

const WIDE = { w: 880, h: 580 }, NARROW = { w: 360, h: 460 };   // graph box: landscape, portrait on phones

function useBox() {
    const q = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(max-width: 600px)") : null;
    const [narrow, setNarrow] = useState(!!q?.matches);
    useEffect(() => {
        if (!q) return;
        const f = () => setNarrow(q.matches);
        f();
        q.addEventListener?.("change", f);
        return () => q.removeEventListener?.("change", f);
    }, []);
    return narrow ? NARROW : WIDE;
}
const TYPE_LABEL = { coordinator: msg("Coordinator"), router: msg("Router"), end_device: msg("End device"), unknown: msg("Unknown type") };
const typeText = (type) => (TYPE_LABEL[type] ? t(TYPE_LABEL[type]) : type);
const R = { coordinator: 24, router: 14, end_device: 8, unknown: 8 };

function openDevice(e, ieee) {
    e.preventDefault();
    navigate("device", { ieee });
}

export function MapPage() {
    const [src, setSrc] = useState("scan");   // "scan" = the hub asks every router; "live" = what it already hears (R8)
    const live = src === "live";
    useEffect(() => { if (live) loadLive(); }, [live]);
    const { scanning, progress, map: scanned, receivedAt } = netmap.value;
    const lv = livemap.value;
    const map = live ? lv.map : scanned;
    return (
        <div class="page netmap">
            <section class="card netmap-bar" aria-label={live ? t("Live view") : t("Scan##map")}>
                <div class="netmap-source" role="group" aria-label={t("Map source")}>
                    <button aria-pressed={!live} onClick={() => setSrc("scan")}>{t("Scan##map")}</button>
                    <button aria-pressed={live} onClick={() => setSrc("live")}>{t("Live##map")}</button>
                </div>
                {live
                    ? <LiveControls map={lv.map} receivedAt={lv.receivedAt} loading={lv.loading} />
                    : <ScanControls scanning={scanning} progress={progress} map={scanned} receivedAt={receivedAt} />}
                <span class="toolbar-spacer" />
                <ul class="netmap-legend" aria-label={t("Link quality")}>
                    <li><span class="lq good" />{t("Good ≥ 150")}</li>
                    <li><span class="lq fair" />{t("Fair 80–149")}</li>
                    <li><span class="lq poor" />{t("Poor < 80")}</li>
                    <li><span class="lq other" />{t("Not parent/child")}</li>
                </ul>
            </section>
            {!live && !map && !scanning && <EmptyCard />}
            {live && !map && <p class="muted">{t("Asking the hub…")}</p>}
            {map && (
                <div class="netmap-cols">
                    <GraphCard map={map} faded={live ? lv.loading : scanning} />
                    <div class="netmap-side">
                        <TreeCard map={map} />
                        <NotSeenCard map={map} live={live} />
                    </div>
                </div>
            )}
        </div>
    );
}

// Keeps "N min ago" fresh.
function useTick() {
    const [, tick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => tick((x) => x + 1), 30000);
        return () => clearInterval(timer);
    }, []);
}

function ScanControls({ scanning, progress, map, receivedAt }) {
    useTick();
    return (
        <>
            <button class="primary" disabled={scanning} onClick={startScan}>
                {scanning ? t("Scanning…##map") : t("Scan network")}
            </button>
            {scanning ? <Progress p={progress} /> : map && <Summary map={map} receivedAt={receivedAt} />}
        </>
    );
}

function LiveControls({ map, receivedAt, loading }) {
    useTick();
    const age = map && scanAge(map.ts, receivedAt);
    const unseen = map ? (map.not_seen || []).length : 0;
    return (
        <>
            <button class="primary" disabled={loading} onClick={loadLive}>{loading ? t("Refreshing…") : t("Refresh")}</button>
            <div class="netmap-summary">
                <strong>{t("Live view: what the hub already hears, nothing is sent")}</strong>
                {map && (
                    <span class="muted">
                        {age.clockSet ? t("Updated {ago}", { ago: fmtAgo(age.sec) }) : t("Updated {ago} (hub clock not set)", { ago: fmtAgo(age.sec) })}
                        {" · "}{tn(Math.max(0, map.nodes.length - 1), "{n} devices on the map", "{n} devices on the map")}
                        {unseen ? ", " + t("{unseen} not placed", { unseen }) : ""}{map.truncated ? " · " + t("map cut short: too many devices") : ""}
                    </span>
                )}
            </div>
        </>
    );
}

function Summary({ map, receivedAt }) {
    const age = scanAge(map.ts, receivedAt);
    const routers = map.nodes.filter((n) => n.type === "router");
    const failed = routers.filter((n) => n.failed).length;
    const unseen = (map.not_seen || []).length;
    return (
        <div class="netmap-summary">
            <strong>
                {age.clockSet ? t("Last scan {ago} · took {sec} s", { ago: fmtAgo(age.sec), sec: (map.duration_ms / 1000).toFixed(1) })
                    : t("Last scan {ago} (hub clock not set) · took {sec} s", { ago: fmtAgo(age.sec), sec: (map.duration_ms / 1000).toFixed(1) })}
            </strong>
            <span class="muted">
                {tn(routers.length, "{n} routers asked", "{n} routers asked")}{failed ? ", " + t("{failed} gave no reply", { failed }) : ""}{" · "}{tn(map.nodes.length - 1, "{n} devices on the map", "{n} devices on the map")}
                {unseen ? ", " + t("{unseen} not seen", { unseen }) : ""}{map.truncated ? " · " + t("map cut short: too many devices") : ""}
            </span>
        </div>
    );
}

function Progress({ p }) {
    const done = p?.done || 0, total = p?.total || 0;
    const pct = total ? Math.round((done / total) * 100) : 0;
    return (
        <div class="netmap-progress">
            <strong>{p?.current ? t("Asking {name}… {done} / {total} routers", { name: p.current, done, total }) : t("Starting… {done} / {total} routers", { done, total })}</strong>
            <div class="ota-progress" role="progressbar" aria-label={t("Scan progress")}
                 aria-valuemin="0" aria-valuemax={total} aria-valuenow={done}>
                <div class="ota-progress-bar" style={{ width: pct + "%" }} />
            </div>
            <span class="muted">{t("More routers can turn up as the scan goes. You can leave this page: the hub keeps scanning.")}</span>
        </div>
    );
}

function EmptyCard() {
    return (
        <section class="card netmap-empty">
            <h3>{t("No scan yet")}</h3>
            <p class="muted">
                {t("A scan asks every router for its neighbours and draws who hears whom. It adds a little radio traffic and takes about 1–2 s per router.")}
            </p>
            <button class="primary" onClick={startScan}>{t("Scan network")}</button>
        </section>
    );
}

function GraphCard({ map, faded }) {
    const { w: W, h: H } = useBox();
    const edges = useMemo(() => mergeLinks(map), [map]);
    const base = useMemo(() => layout(map.nodes, edges, { width: W, height: H }), [map, edges, W, H]);
    const byId = useMemo(() => new Map(map.nodes.map((n) => [n.ieee, n])), [map]);
    const [moved, setMoved] = useState({});
    const [view, setView] = useState({ x: 0, y: 0, w: W, h: H });
    const [sel, setSel] = useState(null);
    const svg = useRef(null);
    const drag = useRef(null);
    const pointers = useRef(new Map());
    useEffect(() => { setMoved({}); setSel(null); setView({ x: 0, y: 0, w: W, h: H }); }, [map, W, H]);

    const pos = (ieee) => moved[ieee] || base[ieee];
    // Screen point -> user space through the CTM, which knows the "meet" letterboxing.
    const toSvg = (cx, cy) => {
        const m = svg.current.getScreenCTM();
        if (!m) return { x: view.x, y: view.y };
        const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
        return { x: p.x, y: p.y };
    };
    const zoomAt = (f, px, py, v = view) => {
        const w = Math.min(W * 4, Math.max(W / 8, v.w * f)), h = w * (H / W);
        return { x: px - (px - v.x) * (w / v.w), y: py - (py - v.y) * (h / v.h), w, h };
    };
    const zoom = (f) => setView(zoomAt(f, view.x + view.w / 2, view.y + view.h / 2));

    const onWheel = (e) => {
        e.preventDefault();
        const p = toSvg(e.clientX, e.clientY);
        setView(zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, p.x, p.y));
    };
    const onDown = (e) => {
        svg.current.setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {   // pinch
            const [a, b] = [...pointers.current.values()];
            drag.current = { pinch: Math.hypot(a.x - b.x, a.y - b.y), view, mid: toSvg((a.x + b.x) / 2, (a.y + b.y) / 2) };
            return;
        }
        const ieee = e.target.closest?.("[data-ieee]")?.getAttribute("data-ieee") || null;
        drag.current = { ieee, cx: e.clientX, cy: e.clientY, view, moved: false, scale: svg.current.getScreenCTM()?.a || 1 };
    };
    const onMove = (e) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const d = drag.current;
        if (!d) return;
        if (d.pinch && pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            const mid = d.mid;
            setView(zoomAt(d.pinch / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid.x, mid.y, d.view));
            return;
        }
        if (Math.hypot(e.clientX - d.cx, e.clientY - d.cy) > 4) d.moved = true;
        if (!d.moved) return;
        if (d.ieee) {
            setMoved((m) => ({ ...m, [d.ieee]: toSvg(e.clientX, e.clientY) }));
        } else {
            const dx = (e.clientX - d.cx) / d.scale, dy = (e.clientY - d.cy) / d.scale;
            setView({ ...d.view, x: d.view.x - dx, y: d.view.y - dy });
        }
    };
    const onUp = (e) => {
        pointers.current.delete(e.pointerId);
        const d = drag.current;
        if (pointers.current.size === 0) drag.current = null;
        if (d && !d.pinch && !d.moved) setSel(d.ieee);   // a tap: select, or clear on the background
    };

    const lit = sel ? new Set(edges.filter((e) => e.a === sel || e.b === sel).flatMap((e) => [e.a, e.b])) : null;
    const pill = (e) => byId.get(e.a)?.type !== "end_device" && byId.get(e.b)?.type !== "end_device";

    return (
        <section class="card netmap-graph" aria-labelledby="nm-g">
            <div class="toolbar">
                <h3 id="nm-g">{t("Graph")}</h3>
                <span class="toolbar-spacer" />
                <span class="muted netmap-hint">{t("Drag to move · scroll or pinch to zoom · tap a device")}</span>
                <button aria-label={t("Zoom in")} onClick={() => zoom(1 / 1.3)}>+</button>
                <button aria-label={t("Zoom out")} onClick={() => zoom(1.3)}>−</button>
                <button onClick={() => { setView({ x: 0, y: 0, w: W, h: H }); setMoved({}); }}>{t("Fit")}</button>
            </div>
            <div class={"netmap-svgbox" + (faded ? " faded" : "")}>
                <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} role="img"
                     aria-label={tn(map.nodes.length, "Network graph: {n} devices", "Network graph: {n} devices")}
                     onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove}
                     onPointerUp={onUp} onPointerCancel={onUp}>
                    {edges.map((e) => {
                        const a = pos(e.a), b = pos(e.b);
                        const dim = lit && !(e.a === sel || e.b === sel);
                        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
                        return (
                            <g key={e.a + "|" + e.b} class={`nm-edge ${e.band}${e.tree ? "" : " other"}${dim ? " dim" : ""}`}>
                                {e.title && <title>{e.title}</title>}
                                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                                {pill(e) && <rect class="pill" x={mx - (e.label.length * 7 + 12) / 2} y={my - 10}
                                                  width={e.label.length * 7 + 12} height="20" rx="10" />}
                                <text class={pill(e) ? "" : "small"} x={mx} y={my + 4}>{e.label}</text>
                            </g>
                        );
                    })}
                    {map.nodes.map((n) => {
                        const p = pos(n.ieee), r = R[n.type] || 8;
                        const cls = `nm-node ${n.type}${n.failed ? " failed" : ""}${n.known ? "" : " unknown"}` +
                                    `${n.ieee === sel ? " sel" : ""}${lit && !lit.has(n.ieee) ? " dim" : ""}`;
                        return (
                            <g key={n.ieee} class={cls} data-ieee={n.ieee} transform={`translate(${p.x} ${p.y})`}>
                                <title>{nodeTip(n, byId)}</title>
                                {n.failed && <circle class="ring" r={r + 6} />}
                                <circle r={r} />
                                <text y={r + 15}>{displayName(n)}{n.failed ? " · " + t("no reply") : ""}</text>
                            </g>
                        );
                    })}
                </svg>
                {sel && byId.get(sel) && (
                    <NodeInfo node={byId.get(sel)} edges={edges} byId={byId} onClose={() => setSel(null)} />
                )}
            </div>
            <ul class="netmap-legend nodes" aria-label={t("Node types")}>
                <li><span class="dot coordinator" />{t("Coordinator")}</li>
                <li><span class="dot router" />{t("Router")}</li>
                <li><span class="dot end_device" />{t("End device")}</li>
                <li><span class="dot router failed" />{t("No reply")}</li>
                <li><span class="dot unknown" />{t("Not known to this hub")}</li>
            </ul>
        </section>
    );
}

// The tooltip of a node: "garage_sensor · End device · via living_room_strip" (via: the passive map's next hop, never an edge).
function nodeTip(n, byId) {
    const via = viaName(n, byId);
    return [displayName(n), typeText(n.type), n.failed && t("no reply"), via && t("via {name}", { name: via })].filter(Boolean).join(" · ");
}

function NodeInfo({ node, edges, byId, onClose }) {
    const mine = edges.filter((e) => e.a === node.ieee || e.b === node.ieee);
    return (
        <div class="netmap-info" role="dialog" aria-label={displayName(node)}>
            <div class="netmap-info-head">
                <strong>{displayName(node)}</strong>
                <button aria-label={t("Close")} onClick={onClose}>×</button>
            </div>
            <span class="muted">
                {typeText(node.type)}{node.model ? " · " + node.model : ""}{node.failed ? " · " + t("no reply") : ""}
            </span>
            {node.via && <span class="muted">{t("via {name}", { name: viaName(node, byId) })}</span>}
            <span class="muted mono" translate="no">nwk {hex16(node.nwk)} · {node.ieee}</span>
            <ul>
                {mine.map((e) => {
                    const other = byId.get(e.a === node.ieee ? e.b : e.a);
                    return (
                        <li key={other.ieee} title={e.title || undefined}>
                            <span>{displayName(other)}</span>
                            <span class={"lqv " + e.band}>{e.label}</span>
                        </li>
                    );
                })}
            </ul>
            {node.known && node.type !== "coordinator" && (
                <a class="netmap-open" href={hrefFor("device", { ieee: node.ieee })}
                   onClick={(e) => openDevice(e, node.ieee)}>{t("Open device")}</a>
            )}
        </div>
    );
}

function TreeCard({ map }) {
    const root = useMemo(() => buildTree(map), [map]);
    if (!root) return null;
    return (
        <section class="card netmap-tree" aria-labelledby="nm-t">
            <h3 id="nm-t">{t("By parent")}</h3>
            <ul class="nm-tree">
                <li class="nm-row root"><span class="dot coordinator" />{displayName(root)}<span class="muted">{" · " + t("coordinator##tree")}</span></li>
                {root.children.map((c) => <TreeRow key={c.ieee} n={c} depth={1} />)}
            </ul>
        </section>
    );
}

function TreeRow({ n, depth }) {
    return (
        <>
            <li class={"nm-row " + n.type} style={{ paddingLeft: depth * 18 + "px" }}>
                <span class={`dot ${n.type}${n.failed ? " failed" : ""}${n.known ? "" : " unknown"}`} />
                {n.known
                    ? <a href={hrefFor("device", { ieee: n.ieee })} onClick={(e) => openDevice(e, n.ieee)}>{displayName(n)}</a>
                    : <span class="nm-name muted">{t("Not known to this hub")} · <span class="mono">{n.ieee}</span></span>}
                {n.failed && <span class="badge badge-err">{t("No reply")}</span>}
                {n.via && <span class="muted">{t("via {name}", { name: n.via })}</span>}
                <LqiBar lqi={n.lqi} />
            </li>
            {n.children.map((c) => <TreeRow key={c.ieee} n={c} depth={depth + 1} />)}
        </>
    );
}

function LqiBar({ lqi }) {
    if (lqi == null) return <span class="nm-lqi muted">—</span>;
    const band = lqiBand(lqi);
    return (
        <>
            <span class="nm-bar" aria-hidden="true"><span class={band} style={{ width: Math.round((lqi / 255) * 100) + "%" }} /></span>
            <span class={"nm-lqi " + band}>{lqi}</span>
        </>
    );
}

function NotSeenCard({ map, live }) {
    const list = map.not_seen || [];
    if (!list.length) return null;
    const now = Date.now() / 1000;
    return (
        <section class="card netmap-notseen" aria-labelledby="nm-n">
            <h3 id="nm-n">{live ? t("Not placed") : t("Not seen in scan")} · {list.length}</h3>
            <p class="muted">
                {live
                    ? t("The hub's tables don't say how it reaches these; most are heard through a router.")
                    : t("No router listed these. Usually a sleeping device whose parent forgot it, or a device that is off.")}
            </p>
            <ul>
                {list.map((d) => (
                    <li key={d.ieee}>
                        <a href={hrefFor("device", { ieee: d.ieee })} onClick={(e) => openDevice(e, d.ieee)}>{d.name || d.ieee}</a>
                        <span class="muted">{d.last_seen ? t("last seen {ago}", { ago: fmtAgo(now - d.last_seen) }) : t("not seen yet")}</span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
