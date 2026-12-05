// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test -- what test/browser-harness.mjs does with no Chrome: CI fails at import (the browser tests would all silently skip), anything else skips with a reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// Imports the harness in a fresh node with no Chrome anywhere: no CHROME_BIN, an empty PATH.
const importHarness = (ci, script) => spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: ROOT, encoding: "utf8",
    env: { ...(ci ? { CI: "1" } : {}), PATH: "/nonexistent", HOME: process.env.HOME },
});

test("CI without Chrome fails at import", () => {
    const r = importHarness(true, `await import("./test/browser-harness.mjs");`);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /CI is set and there is no Chrome/);
});

test("no CI, no Chrome: skip says why", () => {
    const r = importHarness(false, `const h = await import("./test/browser-harness.mjs"); console.log(h.skip);`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /no Chrome/);
});
