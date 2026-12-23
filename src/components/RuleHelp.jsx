// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Inline DSL reference shown inside the Rules modal "Help" tab. Mirrors
// the most-used surface of docs/RULES_DSL.md so users don't need to
// open the full file. The full reference stays the source of truth.

// A rule entry holds one rule, so each example rule has its own box.
const Examples = ({ rules }) => rules.map(r => <pre key={r} class="dsl-snippet">{r}</pre>);

export function RuleHelp() {
    return (
        <div class="rule-help">
            <p class="field-hint">
                Brief reference. Full doc: <code>docs/RULES_DSL.md</code>.
            </p>

            <h4>Syntax</h4>
            <pre class="dsl-snippet">ON &lt;trigger&gt; DO &lt;action&gt; [; &lt;action&gt; ...] ENDON</pre>
            <p class="field-hint">Up to 4 actions per rule, separated by <code>;</code>.</p>
            <p class="field-hint"><strong>One rule per entry.</strong> Each box below is a rule of its own. The hub
                refuses text after <code>ENDON</code>, and words left over after an action's last argument
                (<code>log</code> takes free text).</p>

            <h4>Triggers</h4>
            <p><b>Device attribute change</b> — fires when the value changes:</p>
            <pre class="dsl-snippet">{`ON <device>#<attr>[<op><value>] DO ... ENDON`}</pre>
            <p class="field-hint">Operators: <code>=</code> <code>!=</code> <code>&lt;</code> <code>&gt;</code> <code>&lt;=</code> <code>&gt;=</code>; omit for "any change".
                A comparison fires when it becomes true, not again while it stays true; a repeated
                report of the same value (a sensor's heartbeat, a reboot) fires nothing.{" "}
                <code>action</code>, <code>click</code>, <code>event</code> and <code>scene</code> fire on every report.</p>
            <Examples rules={[
                `ON kitchen switch#action="single" DO zigbee.set kitchen_light state 1 ENDON`,
                `ON 0x001234567890ABCD#temperature>2500 DO publish home/alert hot ENDON`,
                `ON door sensor#contact DO event motion ENDON`,
            ]} />

            <p><b>Wildcard</b> — match every attribute on a device (route to a Lua script):</p>
            <pre class="dsl-snippet">{`ON kitchen_motion DO script.run "kitchen_motion" ENDON`}</pre>

            <p><b>System / Time / Event / Timer / MQTT / Offline:</b></p>
            <Examples rules={[
                `ON System#Boot DO log hub started ENDON`,
                `ON Time#Cron=0 0 22 * * * DO zigbee.set lamp state 0 ENDON`,
                `ON Event#motion_detected DO zigbee.set lamp state 1 ENDON`,
                `ON Rules#Timer=1 DO zigbee.set lamp state 0 ENDON`,
                `ON Mqtt#home/alarm DO log alarm message ENDON`,
                `ON Offline#kitchen_plug DO publish home/alert plug_offline ENDON`,
            ]} />
            <p class="field-hint">Cron fields are sec, min, hour, day of month, month, weekday. Timer index 1–8.{" "}
                <code>Offline</code> fires when a device is silent for 1 h and does not answer a ping (battery: 48 h).</p>

            <h4>Actions</h4>
            <pre class="dsl-snippet">{`zigbee.set <device> <key> <value>      // set attribute by name
zigbee.toggle <device> <key>           // flip binary attr (0↔1)
publish <topic> <payload>              // MQTT publish
event <name>                           // fire internal event
timer <index> <ms>                     // rule countdown (ms 0 = stop it)
log <message>                          // serial log (INFO)
script.run "<name>"                    // run /scripts/<name>.lua
gpio.set <pin> on|off                  // drive a pin set up as out (Settings › I/O)
gpio.toggle <pin>                      // flip an out pin
pwm.set <pin> <0-100>                  // duty in percent for a pwm pin
strip.set <pin> #RRGGBB [0-100]        // fill a strip pin with one colour; brightness, default 100
strip.off <pin>                        // every LED of a strip pin off
sound.play <name> [0-100] [loop]       // a built-in sound (Settings › Sound); capped at 70
sound.stop [<name>]                    // stop; with a name, only that sound`}</pre>
            <p class="field-hint">A rule <code>timer</code> is lost when the hub restarts. To switch a mains plug,
                relay or light off after a while, use its own timer, which the hub keeps:{" "}
                <code>zigbee.set Lamp off_in 5</code> (minutes, 1–1440; 0 cancels).</p>
            <p class="field-hint"><code>&lt;pin&gt;</code> is the name from Settings › I/O or the GPIO number.
            Inputs and ADC pins are triggers on the Hub I/O device:
            <code>ON Hub I/O#button=1 DO gpio.toggle relay ENDON</code></p>
            <p class="field-hint">Device names in actions are a single token, no quotes — rename
            devices with spaces (e.g. <code>kitchen_light</code>) or use the IEEE address.</p>
            <p class="field-hint"><code>zigbee.set</code> sends a value that is not a number as text:
            <code>zigbee.set Lamp effect colorloop</code>, <code>zigbee.set Alarm alarm_state armed_away</code>.
            IAS WD sirens take <code>warning</code> as text <code>mode[,level[,strobe[,duration]]]</code>,
            e.g. <code>zigbee.set Siren warning burglar,high,1,180</code>. A value is one word, no spaces.</p>

            <h4>Value substitution &amp; expressions</h4>
            <p><code>zigbee.set</code> values and <code>publish</code> payloads accept the trigger
            value as <code>%value%</code>, or an integer expression over it:</p>
            <p>Pass the value on:</p>
            <Examples rules={[`ON motion#occupancy DO zigbee.set lamp state %value% ENDON`]} />
            <p>Invert it:</p>
            <Examples rules={[`ON door#contact DO zigbee.set lamp state !%value% ENDON`]} />
            <p>Scale it:</p>
            <Examples rules={[`ON sensor#lux DO zigbee.set lamp brightness %value%/4 ENDON`]} />
            <p>A ×100 reading in whole units:</p>
            <Examples rules={[`ON room#temperature DO publish home/temp/c %value%/100 ENDON`]} />
            <p class="field-hint">Operators <code>+ - * / %</code>, parentheses, unary
            <code>-</code>/<code>!</code>; 32-bit integer math (overflow clamps). Division by zero
            or a non-numeric trigger value skips the action.</p>

            <h4>Examples</h4>
            <p><b>Motion → light on, off 5 minutes after the motion stops</b></p>
            <Examples rules={[
                `ON motion sensor#occupancy=1 DO zigbee.set hallway_light state 1 ; zigbee.set hallway_light off_in 0 ENDON`,
                `ON motion sensor#occupancy=0 DO zigbee.set hallway_light off_in 5 ENDON`,
            ]} />
            <p class="field-hint">Two rules: save each as its own entry.</p>

            <p><b>Door open → MQTT alert + log</b></p>
            <pre class="dsl-snippet">ON front door#contact=0 DO publish home/door opened ; log door opened ENDON</pre>

            <p><b>Toggle binary attr (single-rule, no script needed)</b></p>
            <pre class="dsl-snippet">ON kitchen switch#action="single" DO zigbee.toggle kitchen_light state ENDON</pre>
            <p class="field-hint">Only works for binary attrs (0/1). For non-binary attrs, use a Lua script instead:</p>
            <Examples rules={[`ON kitchen switch#action="single" DO script.run "toggle_kitchen_light" ENDON`]} />
            <p class="field-hint">The script <code>toggle_kitchen_light</code>, on the Scripts page:</p>
            <pre class="dsl-snippet">{`local cur = zhac.get_attr("0x...", "brightness")
zhac.set_attr("0x...", "brightness", cur == 0 and 128 or 0)`}</pre>

            <h4>Limits</h4>
            <ul class="dsl-limits">
                <li>Actions per rule: 4</li>
                <li>Device name: 29 chars</li>
                <li>Attribute key: 27 chars</li>
                <li><code>zigbee.set</code> value: 95 chars</li>
                <li>Cron expression: 63 chars</li>
                <li>Event name: 63 chars</li>
                <li>MQTT topic: 63 chars</li>
                <li>Timer indices: 1–8</li>
                <li>Value expression: 48 chars, 12 operations, parens 6 deep</li>
                <li>Rule source length: 499 bytes</li>
            </ul>
        </div>
    );
}
