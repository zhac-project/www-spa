// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// How well the hub supports a device, in words: the badge, one line per gap, and the "Copy device report" text for a
// device request. The hub decides support and gaps (device.get: support, support_gaps, interview); this file only words
// and formats them. The report holds no IEEE, address, name or secret: it is built from the device.get reply
// (never the live-merged attributes) and never reads ieee, nwk, name or friendly.
import { hex16 } from "./utils.js";

const BADGES = {
    definition:       { kind: "ok",   text: "Supported" },
    generic_complete: { kind: "ok",   text: "Generic support" },
    generic_partial:  { kind: "warn", text: "Partly supported" },
    none:             { kind: "err",  text: "Not supported yet" },
    unknown:          { kind: "warn", text: "Interview incomplete" },
};

// -> {kind, text}, or null without a `support` (a local device, an older hub). A value this UI does not know shows as it is.
export function supportBadge(support) {
    if (!support) return null;
    return BADGES[support] || { kind: "warn", text: String(support) };
}

const times = (n) => (n > 1 ? `${n} times` : "once");

// One gap of support_gaps as a line of plain English; a reason this UI does not know shows as it is.
export function gapLine(g) {
    const ep = `Endpoint ${g.ep}`, cl = hex16(g.cluster);
    switch (g.reason) {
        case "interview_incomplete": return "The interview is not finished: the hub does not know the model yet.";
        case "unmapped_cluster":     return `${ep}: cluster ${cl} has no generic support.`;
        case "mfr_cluster":          return `${ep}: cluster ${cl} is manufacturer-specific.`;
        case "output_clusters":      return `${ep} sends commands the hub ignores: ${(g.clusters || []).map(hex16).join(", ")}.`;
        case "synth_limit":          return `${ep}: cluster ${cl} is beyond what the generic support takes.`;
        case "more":                 return `${g.count} more not shown.`;
        case "tuya_dp":              return `Unknown Tuya datapoints: ${(g.dps || []).join(", ")}.`;
        case "unhandled":
            if (g.id == null) return `Cluster ${cl}: a frame too short to read, ${times(g.count)}.`;
            return `Cluster ${cl}: ${g.kind === "cmd" ? "command" : "attribute"} ${hex16(g.id)}` +
                   `${g.mfr ? ` (manufacturer ${hex16(g.mfr)})` : ""} not decoded, ${times(g.count)}.`;
        default: return String(g.reason);
    }
}

// Device text for the report: a string stays, anything else is JSON; control characters become a space and a backtick a
// quote; an IEEE, MAC or IPv4 address and the value of a secret key are hidden; at most 120 characters.
const HIDDEN = "<hidden>";
const OCTETS = (n) => new RegExp(`\\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){${n - 1}}\\b`, "gi");
const ADDRESSES = [OCTETS(8), /(?<![0-9a-f])(?:0x)?[0-9a-f]{16}(?![0-9a-f])/gi, OCTETS(6), /\b\d{1,3}(?:\.\d{1,3}){3}\b/g];
function clean(v) {
    let s = typeof v === "string" ? v : JSON.stringify(v);
    s = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/`/g, "'");
    for (const re of ADDRESSES) s = s.replace(re, HIDDEN);
    return s.length > 120 ? s.slice(0, 119) + "…" : s;
}

const ATTRS_MAX = 100;
const CHECK = "Please check this report before you post it in public: it lists values your device reported.";

// d = the device.get reply (the page's snapshot), fw = the hub firmware or undefined -> Markdown.
export function deviceReport(d, fw) {
    const secret = new Set(d.secret_keys || []);
    const hexes = (a) => (a && a.length ? a.map(hex16).join(" ") : "none");
    const keys = Object.keys(d.attrs || {}).sort();
    const gaps = (d.support_gaps || []).map((g) => `- ${gapLine(g)}`);
    const out = [
        "### ZHAC device report",
        "",
        `- Model: \`${clean(d.model_id || "unknown")}\``,
        `- Manufacturer: \`${clean(d.manufacturer || "unknown")}\``,
        ...(d.support === "definition" ? [`- Definition: ${clean(d.vendor)} / ${clean(d.model)}`] : []),
        `- App version: ${d.app_version == null ? "unknown" : clean(d.app_version)}`,
        `- Power source: ${d.power_source ? clean(d.power_source) : "unknown"}`,
        ...(fw ? [`- Hub firmware: ${clean(fw)}`] : []),
        `- Support: ${clean(d.support || "unknown")}${d.interview ? ` (interview: ${clean(d.interview)})` : ""}`,
        "",
        "#### Gaps",
        ...(gaps.length ? gaps : ["- none"]),
        "",
        "#### Endpoints",
        ...(d.eps || []).map((ep, i) => `- ${ep}: in ${hexes((d.clusters || [])[i])}; out ${hexes((d.clusters_out || [])[i])}`),
        "",
        `#### Attributes seen (${keys.length})`,
        ...keys.slice(0, ATTRS_MAX).map((k) => `- \`${clean(k)}\`: \`${secret.has(k) ? HIDDEN : clean(d.attrs[k])}\``),
        ...(keys.length > ATTRS_MAX ? [`- ${keys.length - ATTRS_MAX} more not shown.`] : []),
        "",
        CHECK,
        "",
    ];
    return out.join("\n");
}
