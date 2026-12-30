// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Inline Lua API reference shown inside the Scripts modal "Help" tab. Mirrors
// the most-used surface of docs/LUA_API.md so users don't need to open the
// full file. The full reference stays the source of truth.

import { t, tx } from "../i18n.js";

export function ScriptHelp() {
    return (
        <div class="script-help">
            <p class="field-hint">
                {tx("Brief reference. Full doc: {doc}.", { doc: <code>docs/LUA_API.md</code> })}
            </p>

            <h4>{t("Lifecycle")}</h4>
            <ul>
                <li>{tx("Scripts live at {path}. Names ≤ 24 chars, {chars}, starts with a letter.", { path: <code>/scripts/&lt;name&gt;.lua</code>, chars: <code>[a-z0-9_-]</code> })}</li>
                <li>{tx("Scripts run on {task} (single coroutine scheduler). Cooperative — use {sleep} to yield.", { task: <code>TaskLua</code>, sleep: <code>zhac.sleep</code> })}</li>
                <li>{t("The script runs through once at load to register triggers, then stays idle until events fire.")}</li>
                <li>{t("Source size ≤ 4 KB.")}</li>
            </ul>

            <h4>{tx("Triggers ({api})", { api: <code>zhac.on_*</code> })}</h4>
            <pre class="dsl-snippet">{`zhac.on_attr_change(ieee_hex, key, fn)  -- fn(ieee, key, value)
zhac.on_cron("<expr>", fn)              -- sec min hour mday mon wday
zhac.on_mqtt("<topic>", fn)             -- fn(topic, payload)
zhac.on_boot(fn)                        -- once at boot
zhac.on_zcl_raw(fn)                     -- fn({ieee,nwk,ep,cluster,command,len,hex})`}</pre>
            <p class="field-hint">
                {tx("From a rule action {run} passes an {ev} table to top-level code: {fields}.",
                    { run: <code>script.run "&lt;name&gt;"</code>, ev: <code>ev</code>,
                      fields: <code>{" {value, key, ieee, cluster, attr_id, val_type, int_val, str_val}"}</code> })}
            </p>

            <h4>{tx("API ({api})", { api: <code>zhac.*</code> })}</h4>
            <pre class="dsl-snippet">{`zhac.log([level,] msg)                  -- level "I"/"W"/"E"; default INFO
zhac.millis()                    → int  -- monotonic ms since boot
zhac.sleep(ms)                          -- coroutine yield (must be in coroutine)
zhac.set_attr(ieee_hex, key, value)  → bool
zhac.get_attr(ieee_hex, key)    → int|string|bool|nil
zhac.publish(topic, payload [, qos [, retain]])
zhac.event(name)                        -- fires ON Event#<name> rules
zhac.sun()                       → {up, sunrise, sunset} | nil  -- needs Settings › Time › Location
zhac.http_get(url [, opts])       → status, body, err -- waits for the answer (must be in coroutine)
zhac.http_post(url, body [, opts]) → status, body, err -- opts {timeout_ms = 10000, headers = {Name = "value"}}
zhac.telegram_settoken(token)           -- persist bot token on the hub.
zhac.telegram_setchat(chat_id_str)     -- persist default chat id (string).
zhac.telegram_send(text [, chat [, parse_mode]]) -- async send; returns bool.`}</pre>

            <h4>{tx("GPIO ({api}, pins set up in Settings › I/O)", { api: <code>zhac.*</code> })}</h4>
            <pre class="dsl-snippet">{`zhac.gpio_write(pin, v)         → true | nil, err   -- out pin; v 0|1|true|false
zhac.gpio_toggle(pin)           → level | nil, err   -- out pin; returns new 0|1
zhac.gpio_read(pin)             → 0|1 | nil, err     -- out or in pin
zhac.pwm_write(pin, duty)       → true | nil, err    -- pwm pin; duty 0-100
zhac.adc_read(pin)              → value, raw | nil, err -- adc pin; mV or raw
zhac.ws_write(pin, colors)      → true | nil, err    -- strip pin; {0xRRGGBB, ...}`}</pre>
            <p class="field-hint">{tx("{pin} is the configured name or GPIO number.", { pin: <code>pin</code> })}</p>

            <h4>{tx("Sound ({api}, Settings › Sound)", { api: <code>zhac.*</code> })}</h4>
            <pre class="dsl-snippet">{`zhac.sound_play(name [, volume [, loop]]) → true | nil, err  -- a built-in sound; volume 0-100, max 70
zhac.sound_tone(hz, ms [, volume])        → true | nil, err  -- one tone; hz 100-7900, ms 1-10000
zhac.sound_melody(notes [, volume])       → true | nil, err  -- up to 32 notes {{hz, ms}, ...}; hz 0 = rest
zhac.sound_stop([name])                   → true             -- stop; with a name, only that sound
zhac.sound_volume([v])                    → volume | nil, err -- the default volume; v 0-100 sets it
zhac.sound_playing()                      → name | nil       -- "tone" and "melody" for those`}</pre>
            <p class="field-hint">{tx("The 16 built-in sounds are listed in Settings › Sound. A normal sound never replaces an urgent one ({alarm}, {siren}, {fire}, {co}), and mute silences all but those.",
                { alarm: <code>alarm</code>, siren: <code>siren</code>, fire: <code>fire</code>, co: <code>co</code> })}</p>

            <h4>{t("Examples")}</h4>
            <p><b>{t("Toggle a light from a button rule")}</b></p>
            <pre class="dsl-snippet">{`-- scripts/toggle_kitchen_light.lua
local cur = zhac.get_attr("0x00158D000A000003", "state")
zhac.set_attr("0x00158D000A000003", "state", not cur)`}</pre>

            <p><b>{t("Cron: lights off at 22:00")}</b></p>
            <pre class="dsl-snippet">{`zhac.on_cron("0 0 22 * * *", function()
    zhac.set_attr("0x00158D...A000003", "state", false)
    zhac.log("I", "good night")
end)`}</pre>

            <p><b>{t("Hot temperature → MQTT alert")}</b></p>
            <pre class="dsl-snippet">{`zhac.on_attr_change("0x00158D...A000004", "temperature", function(ieee, key, v)
    if v > 2500 then zhac.publish("home/alert", "hot") end
end)`}</pre>

            <p><b>{t("Boot logger")}</b></p>
            <pre class="dsl-snippet">{`zhac.on_boot(function()
    zhac.log("I", "scripts up at " .. zhac.millis() .. "ms")
end)`}</pre>

            <p><b>{t("Telegram alert when temperature crosses threshold")}</b></p>
            <pre class="dsl-snippet">{`zhac.telegram_settoken("1234567890:AAH...")
zhac.telegram_setchat("1234567890")
zhac.on_attr_change("0x00158D...", "temperature", function(_, _, v)
    if v > 2500 then zhac.telegram_send("hot: " .. v) end
end)`}</pre>

            <h4>{t("Limits / gotchas")}</h4>
            <ul>
                <li>{t("Source ≤ 4 KB")}</li>
                <li>{tx("{sleep} only inside a coroutine", { sleep: <code>zhac.sleep</code> })}</li>
                <li>{tx("{get} and {post} reach only the hosts listed in Settings › Misc. The text sent is at most 4 KB, the answer 8 KB; one request at a time, 4 more wait.", { get: <code>zhac.http_get</code>, post: <code>zhac.http_post</code> })}</li>
                <li>{tx("No {os}, {io}, {package} (sandbox). {string}, {table}, {math} available.", { os: <code>os</code>, io: <code>io</code>, package: <code>package</code>, string: <code>string</code>, table: <code>table</code>, math: <code>math</code> })}</li>
                <li>{tx("{run} returns immediately; queue-full requests are dropped with a warning.", { run: <code>script.run</code> })}</li>
            </ul>
        </div>
    );
}
