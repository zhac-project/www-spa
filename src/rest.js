// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// A REST call to the hub, with this browser's API key; a string body goes as text, anything else as JSON. A failure is an
// Error with the hub's {"error"} text, or
// "HTTP <status>", and `.status` (a 404 is a firmware without the feature).
export async function rest(method, path, body) {
    let tok = "";
    try { tok = localStorage.getItem("zhac_token") || ""; } catch (_) {}
    const headers = { "X-Api-Key": tok, "Cache-Control": "no-store" };
    const text = typeof body === "string";
    if (body) headers["Content-Type"] = text ? "text/plain" : "application/json";
    const r = await fetch(path, { method, headers, cache: "no-store", body: body ? text ? body : JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
        const e = new Error(data.error || ("HTTP " + r.status));
        e.status = r.status;
        throw e;
    }
    return data;
}
