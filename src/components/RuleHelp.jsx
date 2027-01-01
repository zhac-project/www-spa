// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Inline DSL reference shown inside the Rules modal "Help" tab. Mirrors
// the most-used surface of docs/RULES_DSL.md so users don't need to
// open the full file. The full reference stays the source of truth.

import { t, tx } from "../i18n.js";

// A rule entry holds one rule, so each example rule has its own box.
const Examples = ({ rules }) => rules.map(r => <pre key={r} class="dsl-snippet">{r}</pre>);

export function RuleHelp() {
    return (
        <div class="rule-help">
            <p class="field-hint">
                {tx("Brief reference. Full doc: {doc}.", { doc: <code>docs/RULES_DSL.md</code> })}
            </p>

            <h4>{t("Syntax")}</h4>
            <pre class="dsl-snippet">{`ON <trigger> [FOR <time>] [IF <condition> [AND <condition> ...]] DO <action> [; <action> ...] ENDON`}</pre>
            <p class="field-hint">{tx("Up to 4 actions per rule, separated by {sep}.", { sep: <code>;</code> })}</p>
            <p class="field-hint"><strong>{t("One rule per entry.")}</strong>{" "}
                {tx("Each box below is a rule of its own. The hub refuses text after {endon}, and words left over after an action's last argument ({log} takes free text).",
                    { endon: <code>ENDON</code>, log: <code>log</code> })}</p>

            <h4>{t("Triggers")}</h4>
            <p>{tx("{title} — fires when the value changes:", { title: <b>{t("Device attribute change")}</b> })}</p>
            <pre class="dsl-snippet">{`ON <device>#<attr>[<op><value>] DO ... ENDON`}</pre>
            <p class="field-hint">{tx('Operators: {eq} {ne} {lt} {gt} {le} {ge}; omit for "any change". A comparison fires when it becomes true, not again while it stays true; a repeated report of the same value (a sensor\'s heartbeat, a reboot) fires nothing. {action}, {click}, {event} and {scene} fire on every report.',
                { eq: <code>=</code>, ne: <code>!=</code>, lt: <code>&lt;</code>, gt: <code>&gt;</code>, le: <code>&lt;=</code>, ge: <code>&gt;=</code>,
                  action: <code>action</code>, click: <code>click</code>, event: <code>event</code>, scene: <code>scene</code> })}</p>
            <Examples rules={[
                `ON kitchen switch#action="single" DO zigbee.set kitchen_light state 1 ENDON`,
                `ON 0x001234567890ABCD#temperature>2500 DO publish home/alert hot ENDON`,
                `ON door sensor#contact DO event motion ENDON`,
            ]} />

            <p>{tx("{title} — match every attribute on a device (route to a Lua script):", { title: <b>{t("Wildcard")}</b> })}</p>
            <pre class="dsl-snippet">{`ON kitchen_motion DO script.run "kitchen_motion" ENDON`}</pre>

            <p><b translate="no">System / Time / Event / Timer / MQTT / Offline:</b></p>
            <Examples rules={[
                `ON System#Boot DO log hub started ENDON`,
                `ON Time#Cron=0 0 22 * * * DO zigbee.set lamp state 0 ENDON`,
                `ON Time#Sunset-30 DO zigbee.set lamp state 1 ENDON`,
                `ON Event#motion_detected DO zigbee.set lamp state 1 ENDON`,
                `ON Event#house_b/door_open DO sound.play doorbell ENDON`,
                `ON Event#*/fire DO sound.play siren loop ENDON`,
                `ON Rules#Timer=1 DO zigbee.set lamp state 0 ENDON`,
                `ON Mqtt#zhac/cmd/lamp DO zigbee.set lamp state %value% ENDON`,
                `ON Offline#kitchen_plug DO publish home/alert plug_offline ENDON`,
            ]} />
            <p class="field-hint">{tx("Cron fields are sec, min, hour, day of month, month, weekday. Timer index 1–8. {offline} fires when a device is silent for 1 h and does not answer a ping (battery: 48 h).",
                { offline: <code>Offline</code> })}</p>
            <p class="field-hint">{tx("{sunrise} and {sunset} may carry minutes before or after, up to 720. They need the hub's location: Settings › Time.",
                { sunrise: <code>Time#Sunrise</code>, sunset: <code>Time#Sunset</code> })}</p>

            <p class="field-hint">{tx("{named} is the event {event} that a neighbour hub, {hub}, sent with {action}; {any} takes the event from any neighbour hub (Settings › Neighbour hubs).",
                { named: <code>Event#house_b/door_open</code>, event: <code>door_open</code>, hub: <code>house_b</code>, action: <code>hub.event</code>, any: <code>Event#*/fire</code> })}</p>

            <h4>{t("Conditions")}</h4>
            <p>{tx("{word} asks about something else at the moment the rule would run; the rule runs only if it holds:", { word: <b translate="no">IF</b> })}</p>
            <Examples rules={[
                `ON motion#occupancy=1 IF Time#Sunset..Sunrise DO zigbee.set lamp state 1 ENDON`,
                `ON motion#occupancy=1 IF Time#22:00..06:00 AND room#illuminance<50 DO zigbee.set lamp brightness 20 ENDON`,
                `ON front door#contact=0 IF Home#mode="away" OR Home#mode="night" DO sound.play siren ENDON`,
                `ON Time#Cron=0 30 6 * * * IF Time#Days=1-5 AND workroom#temperature<1900 DO zigbee.set heater state 1 ENDON`,
            ]} />
            <p class="field-hint">{tx("Up to 4 conditions, joined with all {and} or all {or}. A device condition compares a value the hub knows ({eq} {ne} {lt} {gt} {le} {ge}); while it knows none, the condition does not hold. Text goes in quotes. A time range may run over midnight; {days} takes weekdays, Sunday is 0. {home} is the device from Settings › Home modes.",
                { and: <code>AND</code>, or: <code>OR</code>, eq: <code>=</code>, ne: <code>!=</code>, lt: <code>&lt;</code>, gt: <code>&gt;</code>, le: <code>&lt;=</code>, ge: <code>&gt;=</code>,
                  days: <code>Time#Days</code>, home: <code>Home</code> })}</p>
            <p>{tx("{word} lets the rule run only after the trigger has held for that long, up to 24 h:", { word: <b translate="no">FOR</b> })}</p>
            <Examples rules={[`ON fridge door#contact=0 FOR 2m DO sound.play chime ENDON`]} />
            <p class="field-hint">{tx("{word} needs a comparison and takes {s}, {m} or {h}. If the value changes back earlier, nothing runs. After a restart of the hub the time counts from the start.",
                { word: <code>FOR</code>, s: <code>30s</code>, m: <code>10m</code>, h: <code>2h</code> })}</p>

            <h4>{t("Actions")}</h4>
            <pre class="dsl-snippet">{`zigbee.set <device> <key> <value>      // set attribute by name
zigbee.toggle <device> <key>           // flip binary attr (0↔1)
publish <topic> <payload>              // MQTT publish
event <name>                           // fire internal event
hub.event <hub> <event>                // send an event to a neighbour hub
hub.event * <event>                    // send it to every hub of the group
timer <index> <ms>                     // rule countdown (ms 0 = stop it)
log <message>                          // serial log (INFO)
script.run "<name>"                    // run /scripts/<name>.lua
gpio.set <pin> on|off                  // drive a pin set up as out (Settings › I/O)
gpio.toggle <pin>                      // flip an out pin
pwm.set <pin> <0-100>                  // duty in percent for a pwm pin
strip.set <pin> #RRGGBB [0-100]        // fill a strip pin with one colour; brightness, default 100
strip.off <pin>                        // every LED of a strip pin off
sound.play <name> [0-100] [loop]       // a built-in sound (Settings › Sound); capped at 70
sound.stop [<name>]                    // stop; with a name, only that sound
http.get <url>                         // HTTP request; its host must be on the list in Settings › Misc
http.post <url> <text>                 // the same with a text, for example JSON`}</pre>
            <p class="field-hint">{tx("In {get} and {post}, {value} is the trigger's value. The rule does not wait for the answer; a script can read it: {api}.",
                { get: <code>http.get</code>, post: <code>http.post</code>, value: <code>%value%</code>, api: <code>zhac.http_get</code> })}</p>
            <p class="field-hint">{tx("A rule {timer} is lost when the hub restarts. To switch a mains plug, relay or light off after a while, use its own timer, which the hub keeps: {example} (minutes, 1–1440; 0 cancels).",
                { timer: <code>timer</code>, example: <code>zigbee.set Lamp off_in 5</code> })}</p>
            <p class="field-hint">{tx("{pin} is the name from Settings › I/O or the GPIO number. Inputs and ADC pins are triggers on the Hub I/O device: {example}",
                { pin: <code>&lt;pin&gt;</code>, example: <code>ON Hub I/O#button=1 DO gpio.toggle relay ENDON</code> })}</p>
            <p class="field-hint">{tx("Device names in actions are a single token, no quotes — rename devices with spaces (e.g. {example}) or use the IEEE address.",
                { example: <code>kitchen_light</code> })}</p>
            <p class="field-hint">{tx("{set} sends a value that is not a number as text: {effect}, {alarm}. IAS WD sirens take {warning} as text {format}, e.g. {siren}. A value is one word, no spaces.",
                { set: <code>zigbee.set</code>, effect: <code>zigbee.set Lamp effect colorloop</code>, alarm: <code>zigbee.set Alarm alarm_state armed_away</code>,
                  warning: <code>warning</code>, format: <code>mode[,level[,strobe[,duration]]]</code>, siren: <code>zigbee.set Siren warning burglar,high,1,180</code> })}</p>

            <h4>{t("Value substitution & expressions")}</h4>
            <p>{tx("{set} values and {publish} payloads accept the trigger value as {value}, or an integer expression over it:",
                { set: <code>zigbee.set</code>, publish: <code>publish</code>, value: <code>%value%</code> })}</p>
            <p>{t("Pass the value on:")}</p>
            <Examples rules={[`ON motion#occupancy DO zigbee.set lamp state %value% ENDON`]} />
            <p>{t("Invert it:")}</p>
            <Examples rules={[`ON door#contact DO zigbee.set lamp state !%value% ENDON`]} />
            <p>{t("Scale it:")}</p>
            <Examples rules={[`ON sensor#lux DO zigbee.set lamp brightness %value%/4 ENDON`]} />
            <p>{t("A ×100 reading in whole units:")}</p>
            <Examples rules={[`ON room#temperature DO publish home/temp/c %value%/100 ENDON`]} />
            <p class="field-hint">{tx("Operators {ops}, parentheses, unary {minus}/{not}; 32-bit integer math (overflow clamps). Division by zero or a non-numeric trigger value skips the action.",
                { ops: <code>+ - * / %</code>, minus: <code>-</code>, not: <code>!</code> })}</p>

            <h4>{t("Examples")}</h4>
            <p><b>{t("Motion → light on, off 5 minutes after the motion stops")}</b></p>
            <Examples rules={[
                `ON motion sensor#occupancy=1 DO zigbee.set hallway_light state 1 ; zigbee.set hallway_light off_in 0 ENDON`,
                `ON motion sensor#occupancy=0 DO zigbee.set hallway_light off_in 5 ENDON`,
            ]} />
            <p class="field-hint">{t("Two rules: save each as its own entry.")}</p>

            <p><b>{t("Door open → MQTT alert + log")}</b></p>
            <pre class="dsl-snippet">ON front door#contact=0 DO publish home/door opened ; log door opened ENDON</pre>

            <p><b>{t("Toggle binary attr (single-rule, no script needed)")}</b></p>
            <pre class="dsl-snippet">ON kitchen switch#action="single" DO zigbee.toggle kitchen_light state ENDON</pre>
            <p class="field-hint">{t("Only works for binary attrs (0/1). For non-binary attrs, use a Lua script instead:")}</p>
            <Examples rules={[`ON kitchen switch#action="single" DO script.run "toggle_kitchen_light" ENDON`]} />
            <p class="field-hint">{tx("The script {name}, on the Scripts page:", { name: <code>toggle_kitchen_light</code> })}</p>
            <pre class="dsl-snippet">{`local cur = zhac.get_attr("0x...", "brightness")
zhac.set_attr("0x...", "brightness", cur == 0 and 128 or 0)`}</pre>

            <h4>{t("Limits")}</h4>
            <ul class="dsl-limits">
                <li>{t("Actions per rule: 4")}</li>
                <li>{t("Conditions per rule: 4")}</li>
                <li>{t("Device name: 29 chars")}</li>
                <li>{t("Attribute key: 27 chars")}</li>
                <li>{tx("{set} value: 95 chars", { set: <code>zigbee.set</code> })}</li>
                <li>{t("Cron expression: 63 chars")}</li>
                <li>{tx("Event name: 31 chars, 47 in {action}", { action: <code>hub.event</code> })}</li>
                <li>{tx("MQTT topic: 63 chars in a trigger, 31 in {publish}", { publish: <code>publish</code> })}</li>
                <li>{t("Timer indices: 1–8")}</li>
                <li>{t("Value expression: 48 chars, 12 operations, parens 6 deep")}</li>
                <li>{t("Rule source length: 499 bytes")}</li>
            </ul>
        </div>
    );
}
