# Changelog

All notable changes to **www-spa** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to the `vYYYYMMDDVV` versioning scheme used
across the ZHAC platform.

## [Unreleased]

### Added

- **Settings > Wall panels**: lets HomeTiles panels connect straight to the hub. The card shows the address for them, adds a panel
  with its name and devices, shows its token once, and says which panels are connected. On a firmware without it the card is not
  shown.
- **Settings > Home modes**: what the whole home can be set to (`home`, `away`, `night`, an on/off, a number), for rules and
  scripts. The rule help describes the new `IF` and `FOR`, there are three templates that use them, and the Rules page says when a
  rule is counting its time or its condition did not hold. On a firmware without the modes the card is not shown.
- **Settings > Ethernet sets a fixed address** for the hub, or the one from the router. The page says where to sign in to keep a new
  address, and why a change was undone. On a firmware without it the card stays as it was.
- **Device page > States has a chart of the last 24 hours** for every number the device reports. On a firmware without it the
  block is not shown.
- **Device page > States has ready lines** for each value: a rule, a condition, an action, the script calls and the MQTT topics,
  each with a copy button.
- **Rule templates for other services**: a message through ntfy, Discord or Slack, a WLED strip, a Tasmota plug.
- **Settings > Misc has the list of hosts that rules and scripts may call** with `http.get`, `http.post` and Lua's
  `zhac.http_*`; the help on the Rules and Scripts pages describes them. On a firmware without it nothing changes.
- **Settings > Time has a Location field**, for rules at sunrise and sunset, and shows today's times. The Rules page says when
  such a rule waits because no location is set; there is a template and a help entry. On a firmware without it nothing changes.
- **Settings > Neighbour hubs.** Several ZHAC hubs in one network can send events to each other's rules. The card makes a group
  or joins one with its code, and lists the other hubs: name, address, whether the hub answers, and how many events did not
  reach it. The rule help has the new action `hub.event <hub> <event>` and the trigger `Event#<hub>/<event>`. Needs a hub
  with API 1.4; with an older one the card is not shown.
- **Settings > Zigbee network measures the noise on every channel** (needs the matching hub firmware): a bar for each of the 16,
  the channel in use, and the hub's advice when another one is clearly quieter.
- **Settings > Zigbee network: another channel, or a new network key, for the running network** (needs the matching hub
  firmware). The devices stay; the card says what must be switched on, follows the change and says how it ended, and names a
  network key that can be guessed. A network import keeps the count of the old network's channel changes, so its devices
  follow the next one.
- **Settings says when the API token should be replaced** (needs the matching hub firmware): under the token, while it is one
  that an older version made. Changing the admin password makes a new one.
- **Settings > VPN (WireGuard)**, on firmware built with the WireGuard client: paste the client file of your WireGuard server
  and the hub joins that network. The card shows whether it is connected and the hub's address there, says in words what is
  wrong with a file the hub refuses, and warns while sign-in is off. The file's keys are never shown again. Not tested on
  hardware yet.
- **The page speaks Ukrainian.** **Settings > Appearance** has a language choice, English or Ukrainian, kept in this browser;
  until you choose, the page takes the browser's language. Only the page's own words are translated: menus, titles, buttons,
  hints, questions and messages. What the hub sends stays as it is: device names, properties, states and actions, the hub's own
  error texts, the log, and the words of rules and scripts. The translation is a file of its own that loads only when it is
  chosen. `docs/TRANSLATING.md` says how to add a language.
- **Device page: a weekly schedule for the Moes BHT-002 thermostat.** Its `program` (Monday to Friday, Saturday and Sunday,
  four periods each) is now a table of start times and temperatures on the States tab instead of a text box. **Save** sends the
  whole week in one write. A thermostat that has not reported its schedule yet shows blank periods; fill in all of them to set
  one (needs the matching hub firmware). The card says when `preset` is not `program`, because the thermostat ignores the
  schedule then. Not tested on hardware yet.
- **Device page: Firmware update shows what the device runs and what its maker offers, with an update check and a policy**
  (needs the matching zhac-wired-core; not tested on hardware yet). The card now says which firmware version the device runs
  (as it told the hub, and how long ago) and, when the maker's update list has a newer one, which version and from which list.
  **Check for updates** asks the maker's list now and says what came of it, or in words why not: no list for this maker, the
  device has not told the hub what it runs yet (a sleeping device does when it wakes: press a button), the hub's clock is not
  set, the maker's server cannot be reached. **Update to 0x...** asks first (10 to 60 minutes, keep the device powered), then
  starts the download and the update; **Update from a file...** still works as before. **Policy** is **Manual** or
  **Automatic** with a window of two times (02:00 to 05:00 to start from, in the hub's time zone); an automatic update starts
  only inside the window, when the device is online and no other update runs. The hub runs one update at a time, and a device
  page says so when another device's update is under way. **Settings > Misc > More update sources** switches on IKEA's (plain
  http) and LEDVANCE's lists, which are off by default. The demo hub (`npm run demo`) answers all of it with a lamp that has an
  update on offer (`DEMO_OTA_EXTRA=1` starts the extra lists on). The card shows only for Zigbee devices (a device of the hub
  itself, such as Hub I/O, Alarm or Hub Sound, has no firmware to update) and says in a line when the hub cannot answer, instead
  of spinning. After **Update to**, the card keeps asking the hub for up to 3 minutes while the hub still holds the start, and says
  in words why it did not begin (no newer version, another update running, the radio down, a failed download). A window that
  ends at 24:00 is saved as 24:00 again, not 00:00. The hub's other answers (bad address, out of memory, a setting the hub could
  not save) have words too. `DEMO_OTA_START_RACE=1` makes the demo hub refuse an update a moment after it said ok.
- **Info: a Last crash card** (needs the matching zhac-wired-core; not tested on hardware yet). While the hub holds a core
  dump from a crash, the Info page shows a **Last crash** card with the cause, the task, the program counter (PC) and the
  firmware's ELF id, and says whether the crash was "From this boot" or "Older". **Download core dump** saves the dump (a raw
  partition image, not a plain ELF) as `zhac-coredump-<id>.bin`; attach it to a bug report, with the firmware version shown on
  the page. With the .elf of the same build: `esp-coredump info_corefile -t raw -c <file> zhac-wired-core.elf`. **Clear**
  erases the dump from the hub after a confirmation, because it cannot be undone, and the chip card's Crash row goes with it.
  The dump leaves the hub only through that download. The card is hidden when no dump is stored. The demo hub (`npm run demo`) holds a fake crash and dump (`DEMO_CRASH=older` or `none` for the other states).
- **Map: a Live view, a weak-link badge, a Link card and Weak-link flags** (needs the matching zhac-wired-core; not tested on
  hardware yet). On the Map tab, **Scan | Live** picks the source: **Live** draws what the hub already hears from its own tables
  and the frames it received, sends nothing on the air and needs no scan; **Refresh** asks again. A link's tooltip reads
  "LQI 82 · -78 dBm · last frame 14 s ago", and a device the hub reaches through a router says "via <name>" in its tooltip, its
  details and the by-parent list (it is not drawn as a link). Devices the hub's tables do not place are listed under **Not
  placed** ("The hub's tables don't say how it reaches these; most are heard through a router"); the scan keeps its own **Not
  seen in scan**. A device with something weak shows a **weak link** badge beside its LQI in the device list; hover it for the
  reasons (weak signal, route keeps changing, commands often fail, rejoins often). The device page has a **Link** card on the
  Info tab: the signal at the hub (for a device behind a relay it says "the relay's link": the hub's reception of a frame is the
  relay's), when it was last heard, the last relay (when the hub holds a route record for it), the last 24 hours of sends
  ("3 of 40 sends failed"), route changes and rejoins, and, as text, the reasons it is flagged for. **Settings, Weak-link
  flags** holds the five limits (0 turns a flag off) and shows the range the hub accepts under each; only the numbers you change
  are sent, and the hub's refusal of a number is shown as it comes. The page decides nothing: the hub raises the flags. The demo
  hub (`npm run demo`) answers all of this, and its Map tab now has a scan too.
- **Devices: an Install code panel** (needs the matching zhac-wired-core; not tested on hardware yet): the **Install
  code** button on the toolbar opens a panel for a device that joins only with the install code printed on it. Paste
  the code (hex with its CRC) or the text of its QR code; the IEEE address field is needed only when the text has none.
  Tick "The label's CRC is wrong: let the hub recompute it" when the hub refuses a code for its CRC and the label
  really prints that code. **Add code** gives the code to the hub; **Add and open join** then opens pairing for two
  minutes as **+ Add a device** does. The hub checks the code and its error shows in the panel; the page sends the
  text as typed and judges nothing. Once the hub took a code, the panel clears the code, the IEEE address and the CRC
  tick, so the next code cannot go to the last device. Add the code shortly before pairing: the hub may not keep it
  across a restart.
- **Info: an Identify button** (needs the matching zhac-wired-core; not tested on hardware yet): the hub's own card on the
  Info page has an **Identify** button that makes the hub beep and blink its status LED for a few seconds, so you can find
  it on a shelf. It shows only on a hub that offers it; a hub that cannot (no speaker and no LED) or has its speaker muted
  says why in a message. The demo hub (`npm run demo`) answers it, and the install code command, too.
- **Device page: how well the hub supports the device, and a "Copy device report" button** (needs zhac-wired-core with the
  support status; not tested on hardware yet): next to Converter on the Info tab a badge says **Supported**, **Generic
  support**, **Partly supported**, **Not supported yet** or **Interview incomplete**, and below it one plain line for each
  thing the hub misses: a cluster it has no generic support for, a manufacturer-specific one, commands it ignores, Tuya
  datapoints it does not know, and frames it could not decode (with how often). **Copy device report** puts Markdown for a
  device request on the clipboard: model, manufacturer, application version, power source, support and gaps, endpoints
  with their clusters, and the attributes seen (at most 100). The report holds no IEEE, network address, name, IP or MAC
  address, and no secret value (a keypad PIN reads `<hidden>`). The page shows none of this for the hub's own devices or
  on a hub without the support status.
- **Settings: a "Move a network to this hub" card, under Backup** (wired hubs; needs zhac-wired-core with the network import):
  move the Zigbee network of a Zigbee2MQTT, ZHA or zigpy install onto this hub, so its devices stay paired. Not tested
  on hardware yet. Pick where it comes from, then the files: for Zigbee2MQTT `coordinator_backup.json` (required),
  `database.db` and `configuration.yaml` or `devices.yaml` (optional: device names); for ZHA or zigpy the open
  coordinator backup. Zigbee2MQTT with an ember, ezsp or deCONZ adapter needs `database.db`: their backup carries no
  device addresses (deCONZ's no devices at all), and an ember or ezsp backup writes its addresses the other way round,
  which only `database.db` settles, so such a backup is refused without it. With a Z-Stack adapter it is optional: with
  it the hub knows each device's model and endpoints at once, and devices only `database.db` knows come along too;
  without it the hub identifies each device when it next sends something; if one stays unidentified, wake it and
  press **Re-interview** on its page.
  "Check" reads the files in the browser and asks the hub for a preview: channel, PAN, extended PAN, the coordinator,
  how many routers and end devices (and how many with endpoints), what the hub replaces, the hub's warnings in plain
  words, and how many devices are left out and why (no known network address, or one another device has). A
  `database.db` from another network is refused. The network key is read and sent, never shown. Importing asks for a
  full backup first (a link to the Full backup section) and for the old coordinator to be switched off, then for the
  word IMPORT typed; "Import and restart" sends it and waits for the hub to come back, as after a restore. The hub's
  refusals read as sentences: no recent full backup, a firmware update still in its trial, Zigbee not running or too
  little free memory (both: restart the hub), an import already restarting the hub, a network whose key was changed
  (the hub cannot take it over yet). A file over the hub's 256 KiB is refused in the browser, with the way out for a
  Z-Stack backup: check it again without `database.db`.
- **Same card: "Download network backup (open format)"**: this hub's network (key, PAN, channel, frame counter,
  device addresses) in the open coordinator backup format that zigpy (ZHA) and Zigbee2MQTT use; not tested with them
  yet. The file holds the network key; the button says to keep it private. Parsing and shaping are in
  `src/network_import.js` (node tests, `test/network_import.test.mjs`); the page decides nothing, the hub checks every
  value again.
- **Devices: a Table | Tiles switch in the page header** (the choice is remembered in the browser). Tiles show
  each device as a card: name, online or offline, and a status line (battery, link quality, last seen, mains or
  battery power). Below it come up to four live values you can use right there: an on/off toggle per gang, a light's
  switch with a brightness slider, sensor readings, yes/no states such as leak or smoke (open or closed for a contact sensor), and the last
  action the device sent. "+N more" and a click on the card open the device page. Which values a tile picks lives in
  `src/utils/deviceTiles.js` (node tests, `test/deviceTiles.test.mjs`); the page decides nothing, the hub checks
  every command. Device details now load three at a time and appear as they arrive, on Devices, Rules and Safety
  alike: a hub with many devices no longer gets one request per device at once, and a tile no longer waits for the
  slowest reply. A device that does not answer is asked again next time, instead of showing nothing until the page
  is reloaded.

### Changed

- **Rules help: one rule per entry.** Every example is a rule of its own, and the help says the hub refuses text after
  `ENDON` and words left over after an action's last argument (needs the matching hub firmware).
- **Device page: the Bind tab keeps only what works:** bind the device's cluster to the hub, or unbind it from the hub. The
  target picker and the bindings table are gone; the hub never used the chosen target and never listed a binding.
- **Settings and the Options tab no longer show controls the hub does not have:** the RainMaker hint and the channel /
  network key form, which always failed (the factory reset button stays). Code for the hubs that are no longer built went
  with them.
- **CI runs the tests** (review 2026-12-16 R20): `ci.yml` built the UI and ran none; it now runs `npm test` too
  (the browser tests use the runner's Chrome, and skip themselves without one).
- **Phones and tablets: the main pages now fit a phone** (`src/styles.css`, `src/app.jsx`, `pages/DeviceDetail.jsx`). Needs nothing from the firmware. Desktop at 1024 px and up with a mouse is unchanged.
  - **The menu is a hamburger up to 1023 px.** On a hub with the network map the header has 12 links and the bar needs about 988 px, so below that width the links would wrap or clip. The menu closes when you open another page (back button, a link on a page, a typed address), scrolls inside a short screen such as a phone on its side, and the button tells a screen reader whether it is open (`aria-expanded`).
  - **Tables scroll inside their box up to 1023 px** instead of making the whole page scroll sideways.
  - **The device page's tab strip scrolls up to 1023 px**, with the focus ring kept whole on a tab at the edge, and the open tab scrolls into view.
  - **The thermostat value row fits 360 px** (the setpoint field shrinks to the screen, the unit wraps under it and a long attribute name breaks; the rule is at max-width 800 px).
  - **The New Rule dialog fits 360 px**, with a long device name in its pickers and its footer buttons in view.
  - **Touch sizes under a coarse pointer** (`@media (pointer: coarse)`): buttons, switches and tabs are 44 px tall, inputs are 16 px (a smaller one makes iOS zoom the page when it is focused), and table heads, badges, hints, the rule preview and rule warnings are 12 px at least. The network map's small edge labels stay 11 px. The Table | Tiles switch segments are 44 px tall, and the Lua editor is 16 px as a whole, so its colour layer stays under the text. A mouse keeps today's sizes.
  - **A viewport guard** (`test/viewport-ui.test.mjs` and `test/viewport-login-ui.test.mjs`) opens Info, Devices (table and tiles), the install code panel, a device's Info, States, Timers, Options and Bind tabs, Rules, the New Rule dialog, Scripts and the Lua editor, Safety, Settings, OTA and the sign-in card at 360×800, 390×844, 820×1180 and 844×390 in headless Chrome, and fails when a page scrolls sideways or a control is off screen. Map, Collections, Groups, Log and Diag are not opened by it. Its allowlist holds only stage-2 entries (`stage 2: <what> — <page> rework`) and is empty today. `test/nav-ui.test.mjs` covers the hamburger and `test/touch-ui.test.mjs` the touch sizes (eleven pages at 390×844). The browser tests skip on a machine without Chrome; with `CI` set they fail instead.

### Fixed

- **Rule help: the MQTT example works.** Its topic was outside the hub's own (`zhac/…`), so the hub never saw a message on it. It also
  shows how to use the message, `%value%`.
- **Settings and the weekly schedules keep what is typed while the page is still opening.** The hub's answer, or a thermostat's
  report, arriving at that moment could replace it.
- **The sign-in page says how to get in without the password.** It sent people to the serial console for the API token, but the hub
  hides the token there once a password is set. It shows it after five wrong passwords and a restart.
- **After a full restore or a moved network the page notices that the hub is back.** It waited 3 minutes and then said the hub had
  not come back, though it had been running for long: it asked for the uptime without signing in, and the hub tells strangers none.
- **A dark page no longer flashes light while it loads.** The hub's own security rule had blocked the small script that sets the theme.
- **Rule help:** the limits said 63 characters for every event name and MQTT topic. That is the trigger's limit; `event` and
  `publish` take 31.
- **Device page, States: every property of a device is listed at once,** with "not reported yet" where the device has sent no
  value. A property that can only be read was missing until its first report, so a new smoke detector seemed to have a battery
  only.
- **With a wide system font (DejaVu Sans on some Linux desktops) the header and the Settings page keep to the screen.** On a window
  just over 1024 px the menu squeezed the connection light away; on a phone the file fields of the network import went past the edge.
- **Devices, tiles: a press on a switch right after its tile appeared could show the old state.** The command went to the hub,
  but the switch went back until the hub reported.
- **A saved device option stays as saved:** the Options tab no longer shows the old value after a tab switch.
- **Log: Clear stays cleared;** the next refresh no longer brings the old lines back.
- **Groups: members show by name** and are no longer offered in "Add device" again.
- **Scripts: a script that does not compile is not saved;** the page names the line, and says when the hub cannot hold another script.
- **The motion light recipe no longer leaves the light on after a hub restart.** It makes two rules with the device's own
  off timer (`off_in`) instead of three with a rule timer, which a restart loses. It offers lights and plugs that have timers
  (mains-powered), and whole minutes from 1 to 120. Rules saved earlier stay as they are: delete them and save the recipe
  again to get the new ones.
- **Rule and script editors no longer lose your text by accident.** Closing one with unsaved changes (Escape, a click outside,
  Cancel) asks first. A text selection that ends outside a dialog no longer closes it.
- **Device page: an empty number box no longer sends 0 to the device.** **Set**, **Send**, adding to a group and **Bind** now
  say what to enter and send nothing when a number is missing or unreadable.
- Restoring a backup no longer writes several rules with the same name into one: each rule on the hub gets at most one saved rule.
- Saving a new script under the name of an existing one asks before it replaces it.
- A device renamed from somewhere else shows its new name without a reload (needs matching hub firmware).
- After the connection to the hub drops and comes back, device pages and tiles ask for the values again instead of showing old ones.
- Pressing Enter in an unchanged device name field no longer undoes a rename made elsewhere meanwhile.
- Safety: editing a profile starts from what the hub holds now, so saving no longer undoes a change made in another tab or on a phone before you pressed Edit.
- **Device page: a value that is an object or a list shows as its JSON**, not as `[object Object]` (Moes ZHT-002
  `programming_mode`, zone lists and other composite settings), and can be edited and sent as text.
- **A value the hub dropped leaves the page at once.** Re-interview makes the hub forget the values a device's definition
  gave up, and a renamed Hub I/O pin or a deleted safety profile leaves its device too; the page kept showing its own copy,
  on the device page and on the tile, until the browser was reloaded. The hub now names each value it drops
  (`attr.removed`), and every open page takes it away. `npm run demo` answers the Re-interview button.
- **A sign-in the hub no longer accepts no longer keeps the page asking, and the browser's IP locked out.** When the hub refused the
  saved token on the WebSocket (the password was changed, the token was replaced from another browser), the page never noticed:
  it sent the same token again every few seconds, the hub counted each as a failed sign-in, and the sign-in card's own password
  login from that browser then got "too many attempts". Now the page checks the token once: if the hub does not know it, the token
  is forgotten and the sign-in card says "This browser's sign-in is no longer valid. Sign in again."; if the hub has locked the
  address out, the page waits a minute before it tries once more; if the token is fine (a race), it tries again after 5 seconds.
  The socket also stays closed until the sign-in check has passed, so a browser with no valid token does not retry in the
  background behind the sign-in card. Opening the page while the address is locked out shows "Too many sign-in attempts
  from this address. Wait a minute, then press Retry." instead of a sign-in card whose login would be refused too. The demo
  hub gains `DEMO_AUTH=token` for this (`test/ws-auth-ui.test.mjs`).
- **"Not everything started" card** (review 2026-12-16 R13): Settings shows the hub's `start_failure` (rules, alarm
  or device timers that did not start); the firmware-trial note names them among what must be healthy.
- **Full restore without the scripts** (review 2026-12-16 R12): when the hub answers `scripts_skipped` (a backup of
  the earlier flash layout), the restore window says that the Lua scripts are not restored and how to bring them
  over (a regular backup), and waits for a Reload instead of reloading the page away.
- **The weekly schedule editor shows and saves Zigbee2MQTT-style day texts** (`schedule.js`, `DeviceDetail.jsx`). A thermostat
  that reports 6 or 8 transitions a day no longer shows a blank week, and one that reports 4 keeps a day padded with repeats
  as it is, so a save sends the number of transitions the device reported (`HH:MM/TT.T`, no 5-30 °C check: the hub judges
  the range). A Fahrenheit device shows "°F". A day that is not that text (mode words, `HH:MM/T/P`) becomes a plain text
  field with the expose description as help; writable text attributes show their description too. Saswell SEA801/SEA802
  keep their editor and its checks. The demo hub gains a six-transition thermostat.

## [v2026121002] - 2026-12-10

### Changed
- **The script editor is light: no CodeMirror** (`components/LuaEditor.jsx`, new `editor/lua-highlight.js` + node
  test). A textarea sits over a highlighted copy of its text, with line numbers. Kept: Lua colours, Tab indents,
  Ctrl/Cmd-S save, Ctrl/Cmd-Enter run, Copy, and the hub's parse check 600 ms after typing stops, now shown as
  "Line N: message" under the field with the line marked. Gone: completions, bracket matching, smart indent. Esc
  then Tab leaves the editor; Esc again closes the dialog. The packed web UI shrinks from ~222 KB to ~90 KB
  gzipped (the firmware image by ~132 KB).

### Removed
- `@codemirror/*` and `codemirror` dependencies, `tools/gen-zhac-completions.js`, `src/editor/zhac-completions.js`
  and its test, the `gen:completions` prebuild step and the `cm-editor` chunk rule.

## [v2026121001] - 2026-12-10

Web UI changes for the Zigbee2MQTT parity release (both boards). Device-level changes, including the renamed
keys that rules and automations must follow, are in embedded-zhc's CHANGELOG.

### Summary

- A Shelly Gen4 setting, which the hub sends in the background, shows "Sent — shown once the device
  confirms" and the row keeps the last confirmed value until the device takes it.
- Safety and the rule recipes offer sensors that name their keys per channel (`water_leak_alarm_1`,
  `contact_l1`, `occupancy_left`); the rule help gives the `zigbee.set` value limit as 95 characters.

### Changed
- **README: the demo hub has twelve devices** (`npm run demo`; it said six).
- **A Shelly RPC setting shows "Sent — shown once the device confirms"** (`pages/DeviceDetail.jsx`, `attrSetToast` in `src/utils.js`, node test; needs zhac-wired-core with queued sets). The hub sends such a setting (`switch_type_swN`, `power_on_behavior_N` on Shelly Gen4) in the background and answers `device.attr.set` with `{"status": "queued"}`. The device page then shows a neutral toast instead of the green "Set …", and the row keeps the last confirmed value until the hub's state push brings the new one. A device that refuses or does not answer leaves the row as it was.

### Fixed
- **The rule help gives the `zigbee.set` value limit as 95 characters** (`RuleHelp.jsx`, with zhac-components' longer rule values). It said 19, the hub's old limit.
- **Safety and the rule recipes offer sensors that name their keys per channel** (`alarm.js`, `recipes.js`, `pages/Rules.jsx`, `utils.js`, with zhac-wired-core's matching panel). A device that reports `water_leak_alarm_1` / `_2` (Pulsar LPC-V1), `contact_l1` or `occupancy_left` was no sensor to the Safety page and fit no recipe. `isChannelOf(key, base)` is the hub's rule (`<base>_alarm_<n>`, `_<n>`, `_l<n>`, `_left`, `_right`; not `water_leak_alarm_delay` or `occupancy_timeout`). A recipe's sensor picker lists each channel as its own choice ("Leak · water_leak_alarm_2"), and the rule watches that key; a writable field still takes its own key only. The device page's "No motion since" control shows for a sensor with per-channel occupancy too (`reportsKey`; zhac-components' shadow counts it once no channel sees motion).

## [v2026120401] - 2026-12-04

Everything up to and including v2026120401. This list was not split per release before, so it also
holds earlier releases since the last version heading below.

### Security

- **Settings › Remote: "Cloud control" and "Allow the cloud to disarm the alarm"** (needs zhac-wired-core with `remote_level` and `remote_alarm` in status, review 2026-11-26 HL-02, HL-03). A select sets what the cloud may do on this hub: view only, devices, or devices and rules (rules, pairing, logs and scripts); a switch, off by default, lets the cloud disarm the alarm (off: the cloud and the app can arm it, not disarm it). The page sends the choice and shows the value the hub reports; after a refusal it reads the hub's value again. Words and payloads: `src/cloudControl.js` (node tests).

### Added

- **Timers tab with a Timer card** on the device page, next to States; the tab shows only for devices that have timers (needs zhac-wired-core with device timers, spec 2026-12-03; the hub lists the gangs in `device.get` `timers`): one card per switch gang, titled "Timer" or "Timer · L1". "On for" has 15, 30 and 60 minute presets and a figure box; "Turn on in" and "Turn off in" take minutes; each box sends on Set or Enter, as `on_for`, `on_in` and `off_in` through `device.attr.set`. The status line shows the hub's `on_at` / `off_at` as local clock time and a label that ages every 30 s ("Turns on at 14:02 (in 12 min) · off at 14:32 (in 42 min)"; "Timer running" while the hub has no clock); Cancel, shown only while a timer is pending, sends `on_for` 0. The hub checks every write and a refusal shows in its words ("Timer: Turn-off time is before turn-on time"). The page decides nothing: `on_at*` / `off_at*` leave the States table, and `src/timer.js` (node tests) only names the keys and formats the hub's values.
- **Options › Transition** on the device page of a light with brightness (needs zhac-wired-core with the `transition` option, 6e93492): the light's default fade in seconds, for commands that name none. The field shows the hub's value from `device.get` (empty = none), takes 0 to 6553.4 in steps of 0.1, and Save sends `device.options.set {ieee, transition}` with a number, or `null` when the field is empty; the hub checks it and a refusal is shown in the toast in the hub's words. The demo hub simulates the option (the colour strip starts at 2 s). Browser test: `test/options-transition-ui.test.mjs`.
- **Sortable device list** (`pages/Devices.jsx`, `src/utils/deviceSort.js`, node tests): click the Name, Manufacturer, Model, LQI or Last seen header to sort by it, click again to reverse; the active header shows ▲ or ▼. Names sort A to Z without regard to case, with numbers by value ("Lamp 2" before "Lamp 10"); LQI starts with the lowest; Last seen starts with the most recently seen. A device with nothing in the column (never seen, no model) is always last, and ties keep the name order. Until you click, the list keeps the hub's order; the choice is remembered in this browser.
- **Safety page: alarm profiles** (needs zhac-wired-core with alarm profiles, spec 2026-11-24 safety profiles). It replaces the Security page below; `#/security` still opens it. A card per profile (intrusion, water, fire, gas or other) shows its state, since when, the countdown (armed in, alarm in, alarm stops in), the sensor that set it off and the sensors left unguarded, with Arm, Silence and Disarm; an arm the hub refuses for an open door or window lists them and offers "Arm anyway"; a flood, fire or gas profile that is disarmed says it is not guarding. The main Disarm disarms the intrusion profiles and silences any other alarm. "+ Add profile" starts one from a template (Away, Home and Night while their keypad button is free, Vacation, Flood, Fire and smoke, Gas and CO, Empty profile). The editor sets the name, the id and the class (fixed once saved), the keypad button of an intrusion profile, the arm delay, trigger delay and alarm time, the arm/disarm notification, the sensors ("delayed"; the ones that suit the class first) and the outputs (signal `warning`, `alarm` or `state`; a switch or valve set off is "left so", and a switch added to a water or gas profile starts as off and left so: a valve the alarm closes); Save is off while an alarm runs, and Delete asks first. When the hub's `alarm.changed` lists other profiles than the page has (added, deleted or moved in another tab), the page reads the config again; an open editor keeps what was typed. Each save sends the hub's config as it is now with only this change, and the hub's refusal is shown in its words. The keypads and codes card and the two rule shortcuts work on profiles (`ON Alarm#<profile>="triggered" …`, a button that arms or disarms one profile or disarms them all). The demo hub simulates the profiles with a leak and a smoke sensor (`DEMO_ALARM_TRIP`, `DEMO_DOOR_OPEN`).
- **Security page: the hub's alarm panel** (needs zhac-wired-core with `alarm.*`, security mode stage 1, spec 2026-11-24). The hub owns the panel; the page shows and sends. A state card shows the state, since when, a countdown of the exit delay, entry delay or siren time (the hub's `left`, re-synced on each `alarm.changed`), what set it off and the sensors left unguarded until disarm, with Arm away / home / night and Disarm; when doors or windows are open it lists them and offers "Arm anyway" (`force`). The settings card edits sensors (modes, entry delay), delays, sirens (the signal suggested from the device's exposes: `warning`, `alarm` with melody and volume, or `state`), keypads (trusted), codes and arm/disarm notifications, and saves them whole with `alarm.config.set`, showing the hub's refusal as is. Codes are write-only: the page shows how many are set and sends `codes` only after "Replace the codes…". Two shortcuts save ordinary rules: **Add a reaction** (`ON Alarm#alarm_state="triggered" DO zigbee.set <device> <key> <value> ENDON`) and **Arm with a button**; a device is named by its current name when the rule parser reads it back as that device, else by its address. The pickers leave out the hub's own devices (`local`). Words, countdown, picker filters and rule text: `src/alarm.js` (node tests). The exposes cache the pickers read (`loadDetails`) moved from the Rules page to `stores/devices.js`. The demo hub simulates `alarm.*` and `alarm.changed` (`DEMO_DOOR_OPEN`, `DEMO_ALARM_TRIP`).
- **Rule help: text values.** `zigbee.set` sends a value that is not a number as text (`zigbee.set Alarm alarm_state armed_away`); IAS WD sirens take `warning` as `mode[,level[,strobe[,duration]]]`; a value is one word of up to 19 characters.
- **Firmware update** on the device page's Info tab (needs a firmware that reports `device_ota`, zhac-wired-core research 2026-11-18 C2): "Update firmware…" uploads the device's OTA file; the card then shows the hub's state in words (waiting, the version the device runs, a file the device will not take, sending with a bar, done, the device's refusal, a newer version on the device, a download that stopped, cancelled), polls every 2 s while an update runs and offers Cancel. Words: `src/device_ota.js` (node tests).
- **Full backup** in Settings › Backup (needs a firmware that reports `full_backup`, zhac-wired-core research 2026-11-18 C1): a password and its repeat, "Download full backup" (the whole hub as one file the hub encrypts) and "Restore full backup…" with a confirm that says what is replaced, that the old hub must stay off and that the hub restarts. A restore runs in a dialog that cannot be closed until it ends: a progress bar while the hub checks and writes the file as it arrives, then a wait for the hub to restart, after which the page reloads by itself (or says so after 3 minutes); a refusal shows its reason and a Close button. The page only carries the bytes (`src/full_backup.js`, `stores/backup.js`).
- **Offline badge** on Devices and the device page for a device that stopped answering the hub's availability ping (firmware research 2026-11-18 B7; needs a firmware that reports it). The rule help and a new template show the `Offline#<device>` trigger.
- **Info shows why the hub started and, after a crash, where it crashed** (`pages/Info.jsx`; needs zhac-wired-core with `reset_reason`/`last_crash` in status, research 2026-11-18 A2).
- **Hub GPIO control** (needs a firmware with `/api/io`): Settings › **I/O** edits the hub's pin table (`GET`/`PUT /api/io`: GPIO from the allowed list, mode out/pwm/in/adc/strip, name, invert, pull, boot, frequency, ADC interval/delta, LED count) and shows each pin's value and error; the firmware's refusal text is shown as is. The section is hidden when the hub answers 404. Devices with `local: true` (the Hub I/O device) lose the Zigbee-only controls: Re-interview, Configure, Remove, the Bind and Groups tabs, and the remove button in the list (`isLocal` in `utils.js`). Rule help lists `gpio.set`, `gpio.toggle` and `pwm.set` with a rule template; script help lists the six `zhac.gpio_*`/`pwm_write`/`adc_read`/`ws_write` functions, and the editor completes them.
- **Hub sounds** (needs a firmware with `/api/sound`, spec 2026-11-25 hub sounds): Settings › **Sound** (`pages/SoundCard.jsx`, `src/sound.js`) has a volume slider that goes up to the hub's cap, a Mute switch (urgent sounds still play), the hub's list of built-in sounds with a ▶ button on each and a Stop button; a firmware without audio hides the card and a board whose codec did not answer says "No speaker found on this board". The rule help lists `strip.set`, `strip.off`, `sound.play` and `sound.stop`, and the script help the six `zhac.sound_*` calls. The Safety page offers the hub's own Hub Sound as an alarm output (`alarmCandidate`, `src/alarm.js`; its Alarm and Hub I/O stay out). `ToggleRow` moved from Settings to `components/ToggleRow.jsx`. The demo hub answers `/api/sound` with the 16 built-in sounds.

### Changed

- **The Offline badge's tooltip** on Devices and on a device's page now says when a device counts as offline: not heard from for an hour (mains devices, which the hub pings) or 48 hours (battery devices), the firmware's rule from 2026-11-27; the rule help's `Offline#` line says the same.
- **`LICENSE` is the plain AGPL-3.0 text**, so GitHub shows the license. The copyright, the contribution terms and the third-party note moved to the new `NOTICE`. The test files under `test/` carry SPDX headers.
- **IEEE addresses blurred** in the README's device list screenshot (`docs/screenshots/devices.png`). They were the demo hub's made-up addresses.
- **The WebSocket client sends frames up to 32 KB** (`src/ws/frame.js`), as the hub takes them since zhac-components 8583cb5 (8 KB before): the largest Safety config is about 22 KB, and it must pass in one frame. The script editor's syntax check now sends a source of up to 32 KB on the socket; a longer one still goes over REST.
- **README and ONBOARDING describe the one-board hub**: the SPA ships inside zhac-wired-core's app image (not a SPIFFS partition), the archived repos are named as such, the project link goes to zhac-docs, and the cache and WebSocket notes match the hub.
- **The archived-repo link test also catches a link that ends at the repo name** (`…/zhac-platform`, `…#readme`, `…?tab=`).
- **The OTA and Info pages know only the one-board hub** (`src/pages/Ota.jsx`, `src/pages/Info.jsx`,
  `src/stores/ota.js`, `src/releases.js`, `src/links.js`): the dual-chip page (S3 and P4 cards,
  `ota.s3` / `ota.p4`) and the dual-chip and single-chip release lookups are gone; the version list
  reads zhac-wired-core's releases only, "Allow an older version" is always offered, and "Latest
  release" opens zhac-wired-core. The editor checks a long script over REST whatever the hub
  reported (`src/stores/scripts.js`). Settings keeps its dual-chip branches for now.
- **"Report a bug", "Request a device" and Discussions open zhac-docs** (`src/links.js`, CONTRIBUTING): zhac-platform is archived and takes no new issues. A test keeps every link that asks the user to act off the archived repos; the release links of the archived builds stay.
- **Brand images 108 KB → 17 KB** (`src/assets/brand/`, research 2026-11-18 A14): 64 colours, no dithering, same look side by side. The wired firmware packs the SPA into its app image, so this is ~91 KB of the 6 MB slot.

### Fixed

- **Script help gives `zhac.sound_tone` its range as 100-7900 Hz** (`components/ScriptHelp.jsx`), as the hub now holds it: 8000 Hz played as silence.
- **Switches can be reached with the keyboard and are read out by name** (`src/styles.css`, `components/ToggleRow.jsx`, `pages/Settings.jsx`, `pages/DeviceDetail.jsx`). The checkbox behind each switch was `display: none`, so Tab skipped it and a screen reader never found it, even where it had an `aria-label` (Rules, the light card). It is now hidden by opacity with a focus ring on the switch, and every switch is named by its label (the RainMaker one by the text beside it). Settings › Sound saves the volume once the slider is let go (a held arrow key saved every step), and sends a volume still waiting when Settings closes. No answer moves the slider off a newer value (an older save's, one during a drag, or Mute's), only the newest save's toast shows, and a failed save with the hub gone keeps what the hub confirmed last.
- **Safety page: the small findings of the profiles review** (`alarm.js`, `pages/Safety.jsx`, `tools/demo-server.mjs`). A late `alarm.get` reply no longer rolls back a newer `alarm.changed` push (the page keeps the push's status and takes only the reply's config). A shortcut rule names a device by its address when another device has the same name, and a generated rule name fits the hub's 23 bytes (an id of 13 characters drops the leading word instead of being cut; names differ by profile, state and target). A copy of a template is named "Night 2", and the Arm, Silence, Disarm, Edit and Arm anyway buttons carry their own text and then the profile's name as their label ("Arm anyway: Flood") for a screen reader. While a save is out the editor's fields are off, and a refusal clears with the next edit (the editor and the keypads card). Closing the editor gives focus back to the button that opened it (after a Delete, to + Add profile; after a refused save, to Save), and a click on the add menu's padding or separator no longer takes the keys from it. `proposeId` no longer proposes `pin_code`, `action_code` or `color_hex` (the hub refuses them), never ends in `_`, and takes a missing name or profile list. The demo hub refuses a profile id the hub would refuse (not of its form, reserved, or taken), in the hub's words; the reserved ids are `src/alarm.js`'s list. New tests: `test/safety-ui.test.mjs` drives the page in headless Chrome against the demo hub (skipped without Chrome; `CHROME_BIN`), `test/demo-server.test.mjs`.
- **Settings › Erase storage says what it does** (`pages/Settings.jsx`, research 2026-11-18 A4). It said the network keys are lost and every device must pair again; the network is kept, and devices come back once Permit join is on and they send something.
- **The Storage error card says to restart first** (`pages/Settings.jsx`, review 2026-10-29, fix re-review N2). A wired hub whose device store stays shut for one boot (its move to `zhac_data` not yet final, and `nvs` not read back whole) shows this card, whose only button erased all storage, the copy it protects included. The card now has Restart hub beside the erase and says to erase only if it comes back after a restart. It says sign-in needs the serial token only when sign-in storage failed too (`auth_storage_error`).
- **A backup restore creates a switched-off rule switched off** (`stores/backup.js`, review 2026-10-28 R-08). It created every rule On and switched the Off ones off only after the whole restore; it now passes `enabled` to `rule.create`, and the pass after it still covers older hubs and updated rules.
- **MQTT Save sends the address again and reconnects** (`mqtt_url.js` `brokerPatch`, LOW round review M6). The hub now keeps the stored user name and password itself when it gets back the address the status shows (zhac-components `mqtt_gw_url.h`), so the page no longer leaves the address out, and a Save of the same address reconnects as before.
- **MQTT: the broker certificate fingerprint, a warning for cleartext credentials, and Save keeps the stored password** (`mqtt_url.js`, Settings; review 2026-10-24 HS-13). A hub that reports `mqtt_tls_pin` shows a field for an mqtts:// broker's SHA-256 fingerprint (as openssl prints it). An mqtt:// or ws:// address with a user name is flagged as sent in clear. Save sent the broker URL as the status shows it, without its user name and password, so saving the card for any other change replaced the stored URL and lost them; the hub now keeps them when it gets that address back (see the next entry).
- **The version list calls an older pre-release older** (`releases.js` `tagOrder`, review 2026-10-24, the LOW round's review M3). A `vYYYYMMDDVV-rcN` tag was "not a release", so it got no "Older" label and installed without the older-version warning. A pre-release now ranks just before its release, as on the hub (zhac-wired-core `ota_image.h`).
- **Firmware page: installing an older release asks first, and says so** (firmware review 2026-10-24 HS-10). zhac-wired-core now refuses an update image built from another project, and an older release unless `ota.update` carries `allow_older`. The version list passes it for a release marked "Older", whose confirm now warns that older firmware may lack fixes and may not read everything this version saved. The URL form on a wired hub has "Allow an older version" (`stores/ota.js` `triggerOtaSelf(url, allowOlder)`); its confirm says "if this is an older release", since the page does not know the image's version. The trial notice now says what the hub does since PB-04: it keeps an update after five healthy minutes in a row, and a restart before then rolls it back (it said "under a minute").

- **Checking a long script no longer drops the hub page's connection** (firmware review 2026-10-24 HS-12). The editor's syntax check sent the whole source in one `script.check` WebSocket frame; past the hub's 8 KB frame cap that garbled the socket, and the check never answered (the hub now closes the session instead). `call()` refuses a command too long for one frame with `too_large` (`ws/frame.js`), and the check (`checkScript` in `stores/scripts.js`) then goes over `POST /api/scripts/check/check` on wired and single-chip hubs. The dual-chip S3 has no such route (it would save a script named `check`), so there a long source is not checked as it is typed. Test `test/script-check.test.mjs`.

- **Settings → Zigbee: the network reset says what it does on a wired hub** (firmware review 2026-10-24 PB-06): zhac-wired-core now performs `zigbee.reset` (a new network with new keys; every device must be paired again, settings, rules, scripts and sign-in stay). The warning and the hint said all rules and scripts would be erased too; on a wired hub they now say what really goes. The dual-chip text is unchanged.

- **"Too many wrong passwords" instead of "Login failed (429)"** (`stores/auth.js`, Settings → change password). zhac-wired-core now answers a peer, or the hub as a whole, that keeps entering wrong passwords with 429 for a minute (firmware review 2026-10-24 HS-06); the sign-in card and the password change say to wait a minute.

- **A hub that refuses the page's address says how to reach it** (`stores/auth.js`, `app.jsx`). zhac-wired-core now refuses requests that do not come from its own page (firmware review 2026-10-24 HS-01): with sign-in off it answers only at its IP address or `<name>.local`, and the first password set-up does the same. Its 403 `cross_site` on status, login or setup used to read as "Can't reach the controller" or "A password was already set"; the page now says to open the hub at its IP address or `.local` name, and that a reverse proxy in front of it must pass the Host header through.

- **ZCL Groups page: a member is removed from its own endpoint**: membership is per endpoint now (hub `groups.all` members carry `ep`); the page always removed on endpoint 1. A member on another endpoint shows `(ep N)`.

### Added

- **Settings: the WiFi card on wired hubs with a Wi-Fi co-processor** (`status.wifi_hosted`, the P4 test variant): shown beside the Ethernet card, same scan / join / forget. Such a hub has no AP mode, so the card reads "Not connected" (or "Co-processor not answering") instead, "Forget WiFi" does not reboot, and the card refreshes itself after a join.
- **Settings → Remote: "Log to cloud"** (wired hubs whose `status` reports `log_to_cloud`): a switch, off by default, and when on a choice of Errors, Warnings (the default) or Everything, each with what it sends. The card shows "Sent N lines · N dropped (since the hub started)" from its `remote.status` poll. Only this page can turn it on; the cloud relay refuses the setting.
- **"No motion since (s)" on every motion sensor** (Device → Options): sets the hub's `no_occupancy_since` option (z2m `no_occupancy_since`, one interval). After the sensor reports no motion, the hub sets `no_occupancy_since` to that many seconds once that long passes without motion and back to 0 on the next motion, for rules such as `ON hall#no_occupancy_since=300 DO light#state=0`. Shown when the device exposes `occupancy` and the firmware carries `no_occupancy_since` in `device.get`.

- **Map tab: a Zigbee network map.** Scan the mesh from the hub page and see it as a graph (coordinator, routers, end devices; links coloured by LQI, both ends' LQI on each link; drag, zoom, tap a device) and as a by-parent list, plus the hub's devices no router listed. The tab only shows on hubs that can scan (wired hubs).

- **Light card.** A dimmable or colour light's States tab opens with a card: power, brightness in %, Colour/White, a colour picker with eight presets, colour temperature in kelvin (warm left), and the raw values folded away. Picking a brightness, colour or white while the light is off switches it on first; sliders send once, on release.
- **Light card, final fixes.** A colour bulb in white mode opens on White, named by its white: the card reads the reported `color_mode` whether or not the definition lists it (most do not). A brightness with no power switch (a thermostat's display or backlight) is a setting again, not a "Light". Black from the colour picker is refused before anything is sent, power included. Picks made while a switch-on waits for the hub's answer wait with it and go out in order; a refused switch-on drops them, and so does an Off, which goes out at once (never "Set failed" because of that switch-on); a pick after the Off switches the light on again. A preset's ring stays lit when the hub shows the colour at full brightness (Green, Cyan, Violet). The bulb glows with its white's tint, and its ink is chosen to read on the colour (white on deep blue).
- **"Restart hub" button** (Settings → Misc, wired hub only, gated on the firmware reporting `restart: true` in `/api/status`/`status.get` so older firmware just doesn't show it): confirms ("Restart the hub now? Devices stay paired…"), sends WS `system.restart`, then shows "Restarting…" until the WebSocket actually drops and reconnects (not just until the command replies), then "Hub is back" for a few seconds. Reuses the existing auto-reconnect in `src/ws/client.js` and the header's connected flag — no new polling loop.

- **The ZHAC logo and favicons**: the new mark (28 px) before the word in the header. The sign-in card shows the mark above the word on the light theme and the dark logo (it carries the word) on the dark theme, switched by CSS on `data-theme`; the splash shows the mark above the word in both themes (`components/BrandHero.jsx`; only the sign-in card carries the dark logo, and it is lazy-loaded, so a splash or a light page never downloads it). Browser-tab and home-screen icons are new: `favicon.ico`, a 192 px icon and an Apple touch icon, linked from `index.html`. The five images (≈118 KB together) live in `src/assets/brand/`, so Vite gives them hashed names under `/assets/` (the hub caches those for a year, so a future logo change shows at once); keep their names short, the S3 SPIFFS image allows 31 characters for the whole path.
- **Settings → Remote: "Allow script changes from the cloud"** (wired hubs whose `status` reports `remote_scripts`): when on, people with Owner or Admin access to this hub in ZHAC Cloud can save, run and restart Lua scripts, and restart the hub; only this page can turn it on.

- **Scripts → Apply** (same firmware): restarts the Lua engine (`script.reload`) so handlers use the saved text, and says "Scripts restarted: 3 of 3 started", or "The hub is still restarting scripts" after 5 s.

- **Scripts page: why the scripts are not running**, when the hub held them after restarting twice in a row while they were starting (`status.scripts_held`, the wired firmware's boot-loop guard): which script was loading at the last crash, and that Apply starts them again once it is fixed or deleted. The banner goes on the first `status.tick` without `scripts_held` (`mergeTick` in `utils.js`, tested), so an Apply from the cloud clears it too.

### Fixed

- **Apply showed a green toast when a script failed to start**: "Scripts restarted: 2 of 3 started" is now an error toast and says "1 failed: see Log.", as ZHAC Cloud shows it (a tested `reloadKind()` in `utils.js`).
- **The Lua editor offered "zhac.sleep: timer pool exhausted" as a completion**: the generator now takes only `zhac.<name>` function headings from LUA_API.md (15 entries); a test checks every label.

- **Firmware → Install on a P4+C6 wired hub installed the C6 radio installer instead of the hub firmware**: the release picker kept every `-ota.bin` whose name contained the chip token, and each wired release since v2026092601 also carries `zhac-c6-rcp-installer-p4-rev1x-<tag>-ota.bin` (a one-off P4 app that writes the C6 radio), which GitHub lists first and Install took. The hub ran it, dropped off the network and only rolled back after a power cycle. Assets are now matched by exact product prefix and chip (`zhac-wired-p4-…`, `zhac-wired-s31-…`, `zhac-dualchip-…`, `zhac-mono-…`), so the installer can never be offered. S31 hubs were not affected.

- **Device page → Options: saving the report throttle showed no confirmation and threw in the console**: the toast was given the `withToast` success sentinel (a Symbol) as its style, which the toast cannot render. It now gets "ok" / "err".

- **Settings switches sprang back a few seconds after being changed** (Metrics, Auth, Stream logs to MQTT, …): the page never re-read the hub's settings after a change, so the next status push redrew each switch from the old value although the hub had applied the new one. Settings now re-reads status after every change it saves.

- **Renaming a device left the old name showing everywhere except the device page itself**: no firmware event tells the SPA a rename happened, and the Devices list, the Rules device picker and the backup-restore merge all read a cached copy that renaming never touched. `renameDevice()` now patches that cache itself once the rename call succeeds, so every caller (device page, Devices list, backup restore) sees the new name immediately.
- **Copy buttons did nothing on a hub reached over plain HTTP** (e.g. `http://10.42.0.66`): `navigator.clipboard` does not exist outside a secure context, so the RainMaker node-ID copy, the API token copy and the Lua editor's Copy button either showed "Clipboard unavailable" or failed silently. All three now go through a shared helper (`src/utils/clipboard.js`) that falls back to a hidden textarea + `document.execCommand("copy")`.
- **A writable setting the device had not reported yet had no row anywhere**: the States tab listed only reported values and Commands only write-only ones, so e.g. a Neo alarm's melody (a Tuya MCU often reports settings only at power-up) could not be set. Writable state+set exposes without a value now get a row too.
- **Weekly schedule: a day with fewer than four periods could not be saved.** The thermostat stores a short day padded with repeats of its last period, and the editor showed those repeats as entered rows, so saving any day (or copying Monday to the weekdays) failed with "start times must go up through the day" unless every row got a distinct time. Repeats of the last period now show as empty rows.

### Added

- **Device page → Options: "No motion interval (s)"** for motion sensors that report motion but never "no motion" (the ones zigbee2mqtt gives the `occupancy_timeout` option: Aqara/Xiaomi PIRs, Tuya TS0202_1/SM0202, Bitron, Konke, Hive, …): the hub reports no motion that many seconds after the last motion. Shows the interval in force with the device's default ("Default 90 (like zigbee2mqtt)"; Aqara RTCGQ12/13/15LM 62, RTCGQ14LM 32), 0 = never; saved through `device.options.set`. Shown only when the firmware's `device.get` carries `occupancy_timeout_default`.

### Changed

- **External links point at zhac.org.** The browser-flasher link (Settings → Update) is now `https://zhac.org/flash/`, and "Supported devices" (Info page) opens the searchable list at `https://zhac.org/devices/` instead of the GitHub-rendered brand list (`src/links.js`). The old github.io address only redirects.
- **Recipe "Light on with motion" now turns the light off N minutes after the motion stops** (it counted from when motion started): three rules — motion starts → light on and the off-timer stopped (`timer <n> 0`); motion stops → the timer starts; it runs out → light off. Works with the hub's change-only triggers. The rule help's motion example shows the same pattern and uses timer 1 (the help said 0–7; the hub takes 1–8).

### Added

- **Rules page: when each rule last ran, and "Run now".** Under each rule's text: how long ago it ran ("Never ran" until it does), how many times since the hub started, and why it last did not run or what failed ("last report: no change", "last report: condition not met", "last run: zigbee.set failed"); refreshed every 5 s while the page is visible. A line under the rule rather than a new column, so the table gets no wider on a phone. **Run now** runs a rule's actions at once, as if its trigger had fired. Read from the hub's separate `rules.status` / `rule.run` commands, never from the rule objects; hidden on firmware without them (older builds, the dual-chip and single-chip hubs). The rule help now says that a device rule fires when the value changes, not on every report, and that `action` / `click` / `event` / `scene` fire on every press.

- **Settings → Time: Timezone.** A dropdown of time zones by name (e.g. `Europe/Kyiv`) under the time server, with a "Hub time now" line showing the hub's own clock (`local_time`). A hub with no timezone yet (it runs on UTC) starts on this browser's zone; Save sends it as the POSIX string the hub runs on (`timezone`, e.g. `EET-2EEST,M3.5.0/3,M10.5.0/4`). A string set some other way is shown as it is and left alone. Hidden on firmware that does not report `timezone`. The name → POSIX table (`src/tzdata.js`, 445 zones, ~4 KB gzipped) is generated from the IANA tz database 2026c by `tools/gen-timezones.mjs`, the method of nayarsystems/posix_tz_db, whose own list predates renames such as Kyiv; the lookup (`src/tz.js`, tested) also understands the older names some browsers report, such as `Europe/Kiev`.
- **Settings → Misc: "Stream metrics to MQTT"** with an interval (1–60 s): the hub publishes the Info page's Resources figures to `<root>/bridge/metrics`, and adds Home Assistant sensors to the hub while discovery is on. It needs Metrics and MQTT turned on and says so while they are not. Shown on firmware that reports `metrics_mqtt_enabled`. The demo hub (`npm run demo`) has both new settings.
- **Devices page: filter box.** A text field above the device table narrows rows by a case-insensitive substring of name, IEEE, model or vendor, and the count next to it reads "N of M" while a filter is active. Client-side only, not persisted; predicate lives in `src/utils/deviceFilter.js` with a test.
- **Logs page: Copy button** next to Clear/Pause. Copies the currently visible lines (respecting the level filter) as plain text, one per line with time, level, tag and message, with a brief "Copied"/"Copy failed" toast.
- **Info page: Cloud row + a third card.** The hub's card on the Info page now shows a "Cloud" row (Off / Connecting / Reconnecting / Connected / Disconnected, from the new `remote_state` status field) between MQTT and the Zigbee radio row, and its memory/CPU figures move out into their own "Resources" card so the first card stays a single screenful.
- **Weekly schedule editor** on the device page, for thermostats that expose writable `schedule_<day>` strings (Saswell SEA801/SEA802 first): a Monday-to-Sunday grid of four periods (start time + °C), "Copy Monday to Tue–Fri", undo, and one Save that sends only the changed days. Days sent but not yet reported back by the (sleepy) valve show "waiting for device". Parsing, formatting and the pre-send check live in `src/schedule.js` with tests; the firmware still checks every write. The demo hub gains a Saswell valve to preview it (`npm run demo`).
- **Diag page: Tasks card** (wired and single-chip hubs): CPU share per task over the last 5 s,
  core, priority, stack headroom; polled while the page is open.

- **Storage error card** on Settings (`storage_error`): explains that nothing was erased, what an
  erase costs, and offers "Erase storage and restart" behind a confirmation.

- **Restore preview.** Before a restore the confirm dialog says when and where the backup was
  made, what it holds (names, rules with how many enabled, scripts, collections), which saved
  names have no paired device here and will be skipped, and what a backup never contains
  (the Zigbee network, passwords, MQTT and Wi-Fi credentials). Pure logic unit-tested.
- **Settings → Time shows the router's time server** when the hub uses one (`ntp_dhcp_server`).
- **"Add a device" reads the hub's `known` flag** to tell a matched device from one the hub has
  no definition for, instead of guessing from the model name.

- **Numeric command inputs accept decimals** (`step="any"`), so a 21.5 °C setpoint can be
  typed and sent; the hub now writes it as a decimal instead of truncating or refusing it.

- **Recipes: a first rule without typing.** New Rule opens on a Recipe tab: choose what should
  happen (motion light with auto-off, light follows motion, button toggles a light, light on
  when a door opens, switch off at a time, leak closes the valve), pick the devices from lists
  limited to those that can do it (read from what each device exposes), set the minutes or
  time, read the rule as one sentence, press *Test the action now* to see the light react, and
  save. Recipes reference devices by address, so a rename does not break them; the list shows
  names in their place and flags a rule whose device the hub no longer has. The motion recipe
  uses the engine's timers and picks a free one. Pure logic is unit-tested (`npm test`).

- **"Add a device" replaces the permit-join box** on the Devices page. One button opens
  pairing for two minutes and shows a panel with the reset instructions, a countdown, and
  every device that appears while it is open, each with what the hub knows so far and one next
  step: *reading what it is…*, *ready — open it to name it*, *no definition for what it reports
  (ask for it with these two values)*, or, after a minute without answers, *press its button
  or move it closer and Retry*. Two minutes with nothing joined gives the reset-until-it-blinks
  step. A hub whose radio is down says so in the panel instead of listening in vain. Permit
  join with a chosen number of seconds stays under *Advanced*.

- **OTA page offers published versions.** The browser reads the project's GitHub releases,
  keeps the `-ota.bin` files that fit this hub (chip, and the P4's silicon family from the
  `rev1x` / `rev3x` name token), marks the installed one, and installs a chosen version with
  one confirmation. A hub whose network cannot reach GitHub gets a plain explanation, and the
  URL field lives on under *Advanced* for images that are not releases. Pure matching
  functions are unit-tested (`npm test`).

- **Set-up card knows when the hub stops accepting a password.** While open it shows the
  minutes left; once the hub's ten-minute first-claim window has passed it shows what to do
  (power-cycle, wait, try again) instead of a form that fails with "Setup failed (403)".

- **OTA page: trial and rollback notes** (wired build). While a new firmware is on trial the
  page says what the hub is checking and how long it can take; after a rollback it shows the
  hub's reason (`ota_rollback_reason`) instead of leaving the owner to guess why the version
  did not change.

### Added

- **A Time card in Settings**: whether the clock is set, the time server the hub asks, and,
  while the clock is unset, a button that hands over this device's time.
- **An offline hub gets the time from the browser.** When a hub reports `clock_set: false`,
  the web UI sends it the browser's clock (`time.set`, at most once a minute), so its schedules
  can run without internet access. If the hub cannot take it, the Rules page explains that
  `Time#Cron` rules and Lua cron handlers wait, with a "Use this device's time" button. The
  demo hub starts with an unset clock under `DEMO_CLOCK_UNSET=1`.
- **The UI adapts to the board it runs on.** On the wired Ethernet build, Settings shows an
  Ethernet card instead of Wi-Fi, and hides the cloud-uplink selector and the access-point
  toggle; Info shows one card for the one chip; the OTA page offers a single update field,
  or says plainly when the build cannot update itself yet. The dual-chip layout is unchanged.
- **Backup and restore** (Settings → Backup): device names, rules, Lua scripts and collections
  to one JSON file and back. Restore merges by name and never deletes; devices not paired on
  the hub are listed as skipped. It runs over the ordinary API, so it works on every ZHAC
  firmware. The Zigbee network (keys, PAN id) is not included — devices re-pair on a new
  radio, then a restore brings their names and automations back.
- **Templates in the Rules and Scripts editors** — seven single-rule starting points (motion
  light, door lamp, button toggle, nightly off, leak valve, over-temperature alert) and four
  Lua scripts (motion light with timeout, heating schedule, debounced leak alarm, power
  watchdog), from the automation cookbook. Every rule template passes the firmware's DSL
  parser.
- **Home Assistant discovery switch** in Settings → MQTT, with the discovery prefix. Shown
  only when the firmware supports it.
- **Radio-down warning.** When the hub reports its Zigbee radio is not running, the Devices
  page says so before anyone waits on permit join, and — when the radio crashed at start on
  an ESP32-P4 board — points to flashing the C6 radio firmware.
- **Web UI version on the Info page**, so bug reports say which UI build they came from.
- **First-run help.** An empty Devices page now walks through pairing a first device
  instead of one line of text, and the Info page has a Help card linking the getting-started
  guide, docs, supported devices, device requests, bug reports and the latest release.
- **Demo hub for UI work without hardware** — `npm run demo` serves the built UI with six
  realistic devices on :8080, and `npm run dev` proxies to it. `DEMO_KIND=dual` imitates the
  dual-chip build.

### Fixed

- **Sign-in card explains a storage fault** (`auth_storage_error`): sign in with the serial
  token, then reset storage; the hub no longer opens itself in that state.

- **The in-app rule help showed button triggers the parser rejects.** Text values must be
  quoted — `#action="single"`, not `#action=single` (an unquoted word is read as a number).
- **The rule help's limits were wrong.** They now match the parser: device name 29, attribute
  key 27, event name and MQTT topic 63, and timer indices 1–8 (it said 0–7).

### Changed

- **Docs match the code again**: README lists the real pages and development flow, adds
  screenshots, and fixes links; CONTRIBUTING no longer claims a Vitest suite (there is none)
  or 2-space/single-quote style; ONBOARDING describes the three firmwares that serve the UI.
- **Visual identity remapped onto the Soft Utility design system.** The palette,
  type scale, radii, elevation tiers and focus ring now derive from shared design
  tokens instead of literals scattered through the stylesheet: 25 tokens
  introduced, 9 `font-family` / 55 `font-size` / 24 `border-radius` / 5
  `box-shadow` declarations converted, plus 17 inline literals in the JSX.
  The Lua editor, badge and OTA palettes were retuned off the old accent.

  This is the local tier of the design system — **tokens only**. www-spa keeps
  Preact, its own markup and the platform font stack; the component and widget
  layers stay a premium feature of the cloud and mobile clients. No web fonts,
  no framework change, no new dependencies. CSS grows 2.0 kB raw / 0.36 kB
  gzipped; total bundle +2.2 kB against a 7 MB SPIFFS partition.

  Dark mode continues to be driven solely by the `data-theme` attribute, so the
  Settings theme chooser and its explicit "light" override are unaffected.

  The type scale moved from `px` to `rem`, so the UI now scales with the
  browser's font-size setting rather than staying pinned to the OS default —
  an intended behaviour change carried over from the token remap.

### Fixed

- **Focus indicators were suppressed in three places** — `textarea:focus`, the
  shared form-input rule, and `.code-editor-input`, the last removing its outline
  unconditionally rather than only on focus, so the Lua editor had no focus
  indicator in any state. All three now render a 2 px `--color-focus` ring at
  2 px offset via `:focus-visible`.
- **Base font was hardcoded to Arial** rather than a platform stack, so the app
  never rendered in the system UI font on any platform.
- **Dark mode collapsed the OTA progress bar's in-progress and complete colours**
  to a single value, removing the colour signal that a firmware flash had
  finished — on a control where rebooting mid-flash is destructive. Light mode
  had always kept them distinct.

### Added

- **Global Groups tab: by-gid native ZCL membership.** A new top-level "Groups"
  nav tab (after Collections) lists native ZCL group membership fleet-wide, one
  card per group id with member device chips, sourced from the new `groups.all`
  gateway-mirror op (read-only; gids ascending; members carry ieee only).
  Add/remove reuse the existing per-device `device.groups.add/remove` API
  (ep 1); a "+ New group" control creates a group by joining its first device.
  Distinct from the per-device Groups tab (live single-device query) and from
  Collections (gateway fan-out) — this is the fleet-wide view of real ZCL
  groups (e.g. MiBoxer zone remotes).

- **Device Groups tab: live membership list.** The Groups tab now loads and shows
  the device's tracked ZCL group membership as chips (each with a remove ×), via
  the dedicated `device.groups.list/add/remove` API (replacing the increment-1
  `device.attr.set` overload). Each add/remove returns the updated list. A
  "Refresh from device" button (`device.groups.refresh`, inc 2b) reads the
  device's actual ZCL group table and reconciles the displayed list to it.

### Changed

- **Sidebar "Groups" renamed to "Collections".** The synthetic gateway-fan-out
  feature (a named set of devices that one command is re-sent to) is now
  "Collections", freeing the precise term "Groups" for native ZCL group
  membership (the device Groups tab). UI label only — the `group.*` WS/REST API,
  routes, and `zhac_grp` NVS namespace are unchanged, so there is no migration
  and no API break.

### Added

- **Device page: dedicated Groups tab (native ZCL membership).** A new "Groups"
  tab on the device page adds / removes the device to a Zigbee group id (EP +
  group id → `setDeviceGroup`, sent over `device.attr.set` with cluster 0x0004,
  key group_add/group_remove). Lets a light obey a hardware zone-remote directly
  (MiBoxer FUT089Z zones = groups 101-108). The tab copy notes this is native ZCL
  membership on the device, distinct from the sidebar Collections page (gateway
  fan-out). Fire-and-forget with a toast; the membership list + "refresh from
  device" is a later increment.

- **Bind tab: Target picker.** The Add-binding form only collected source
  EP + cluster and sent no destination, which the firmware turned into a ZDO
  bind to IEEE `0x0` — a bind to nowhere. The form now has a Target select:
  "Coordinator (reporting)" (default — firmware substitutes its own IEEE +
  ep 1) or any other paired device + target EP for direct device→device
  bindings (remote → bulb without a rule). Requires the paired
  `zhac-main-core` coordinator-default fix for the coordinator option.

- **Groups: add-member control.** Each group card now has a device picker +
  Add button (devices not already members; `ep` defaults to 1, matching the
  command fan-out and the firmware member parser), with a client-side cap at
  the firmware's 16-member limit. Previously there was NO way to add a device
  to a group anywhere in the SPA — the create-modal hint pointed at the
  device Bind tab, which only manages ZDO cluster bindings; the hint text is
  corrected. Group mutations (create/delete/member add/remove) now re-pull
  `group.list` on success, so cards reflect changes without a manual Refresh
  (groups have no push-event wiring).

- **Password sign-in + first-boot setup card.** The login gate now asks for
  the admin password (exchanged for the API token via `POST /api/auth/login`;
  the token stays the wire credential in `localStorage.zhac_token`). A fresh
  device with no password (`auth_setup_required` on `/api/status`) gets a
  one-time "Set admin password" card instead of the serial-log token hunt.
  Settings gains an "Admin password" card (change password; rotates the API
  token, signing other browsers out). The raw-token paste remains as an
  "advanced" toggle on the login card and the existing Settings row.

- **Sign-in gate**: when the controller has API auth enabled (secure-by-default
  on fresh units) and this browser holds no valid token, the SPA now shows a
  full-screen login card instead of a blank shell. It probes the public
  `/api/status` for `auth_enabled`, validates any stored token against a gated
  endpoint (explicit 2xx, so a wrong URL or a network error fails closed), and
  starts the WebSocket only once past the gate. Pre-app "connecting…" and
  "can't reach the controller / retry" splashes replace the silent blank.
  Submitting a valid 32-char token stores it and reloads to re-handshake (same
  flow as Settings). To disable auth for development, log in with the serial
  token and turn Auth off under Settings — the device default stays secure. Dev:
  the Vite server now proxies `/api` (not just `/ws`) to `:8080` so the probe and
  REST work under `npm run dev`.
- **Device → Options tab**: per-device "Report throttle (ms)" field — a number
  input + Save that POSTs `device.options.set {ieee, throttle_ms}`. Caps the
  update flood from chatty Tuya-DP sensors (air-quality monitors). Presentation
  only — the throttle is enforced firmware-side (device_shadow). (#84)

### Fixed (Critical)

- **C-1** `onOpen` now returns an unsubscribe function symmetric with
  `on()`. Page-level effects that wire WS-open handlers can detach
  cleanly on unmount instead of growing the `openHandlers` array
  across navigation. (`src/ws/client.js`)
- **C-2** `createCrudStore` returns a `teardown()` that detaches its
  `added/updated/deleted` subscribers. Vite HMR re-execution or test
  re-imports no longer stack duplicate handlers that would double-
  apply each event. (`src/stores/crud.js`)
- **C-3** `PermitJoinStatus` polling is now a self-scheduling
  `setTimeout` chain instead of `setInterval`, so slow httpd round-
  trips can't stack concurrent inflight `zigbee.permit_join.status`
  calls. (`src/pages/Devices.jsx`)
- **C-4** Removed the 5-second `bootstrapStatus()` poll from
  `InfoPage`; the page now relies entirely on the existing
  `status.tick` push stream + the one-shot mount-time refresh. Halves
  Info-page httpd load and removes the race that made the 11/12 flip
  bug observable. (`src/pages/Info.jsx`)

### Fixed (High)

- **I-1** API bearer token in Settings is now masked by default with
  explicit "Show" and "Copy" controls (clipboard write + toast
  confirmation). Token no longer appears in DevTools / screenshots.
  (`src/pages/Settings.jsx`)
- **I-2** Removed the duplicate OTA card from Settings. The card now
  links to `OtaPage`, which is the single canonical trigger with URL
  validation, confirm dialog, and progress feedback.
  (`src/pages/Settings.jsx`)
- **I-3** `Modal` now traps keyboard focus inside `.modal-box`
  (Tab / Shift-Tab cycle), restores focus to the trigger element on
  close, and exposes `role="dialog"`, `aria-modal="true"`, and
  `aria-labelledby`. WCAG 2.1 + ARIA APG modal pattern compliant.
  (`src/components/Modal.jsx`)
- **I-4** Minimal hash routing. `navigate()` writes `location.hash`;
  a `hashchange` listener drives `ui.activePage`. URLs now reflect
  state (`#/devices`, `#/device/<ieee>`, …), back/forward works,
  bookmarks work, middle-click / cmd-click open in a new tab. No
  router library. (`src/stores/ui.js`, `src/app.jsx`,
  `src/pages/Devices.jsx`, `src/pages/DeviceDetail.jsx`)
- **I-9** Added a Preact `ErrorBoundary` wrapping `<main>`. A single
  thrown render error now surfaces as a recoverable error pane with
  a Retry button instead of white-screening the whole SPA.
  (`src/app.jsx`)

### Fixed (Medium / Low)

- **I-5** Documented the CSP requirement in `README.md` — meta CSP is
  intentionally NOT shipped because it cannot cover the WebSocket
  `connect-src`; CSP must be emitted as a response header by the S3
  httpd. Recommended header value included. Also added `description`
  and `theme-color` meta tags. (`index.html`, `README.md`)
- **I-6** `withToast` now returns a `SUCCESS` `Symbol` sentinel
  instead of overloading "value is not `undefined`". Callers in
  `Rules`, `Groups`, and `DeviceDetail` updated to branch on
  `=== SUCCESS`, so a server returning `null` / `false` /
  `{ok: false}` no longer trips a false-positive close.
  (`src/stores/ui.js`, `src/pages/Rules.jsx`,
  `src/pages/Groups.jsx`, `src/pages/DeviceDetail.jsx`)
- **I-7** `DeviceDetail` now cancels stale `getDevice(ieee)` inflight
  requests when `ieee` changes, and clears the previous detail
  synchronously so the old device's UI does not flash during the
  switch. (`src/pages/DeviceDetail.jsx`)
- **I-8** `LuaEditor` keymap and updateListener now read `onSave`,
  `onRun`, and `onInput` through refs so the CM6 instance always
  fires the current props, not the closure captured at mount.
  (`src/components/LuaEditor.jsx`)
- **I-10** `OptionsTab` now self-describes as a read-only reference
  view of `category: "config"` exposes and points users to the
  States tab for the write path, removing the impression of two
  inconsistent edit surfaces. (`src/pages/DeviceDetail.jsx`)
- **I-11** `writeScript` POST sends `Cache-Control: no-store` and
  `cache: "no-store"` as a belt-and-braces guard against a future
  service-worker caching the state-mutating endpoint.
  (`src/stores/scripts.js`)

### Changed (Open-source readiness)

- `gen-zhac-completions.js` now emits an empty completions module +
  warns when `LUA_API.md` is unavailable instead of failing the
  build. Fresh checkouts without a sibling `zhac-docs/` clone now
  build successfully (autocomplete will simply be empty).
  (`tools/gen-zhac-completions.js`)
- README expanded with hash-routing description, environment-
  variable table, CSP guidance, and a "deferred open-source
  readiness" section.

### Improved (Open-source readiness)

- **Dark theme.** The SPA now auto-switches between light and dark
  palettes based on the browser-reported `prefers-color-scheme`
  media query. No toggle UI is shipped — the OS / browser preference
  is the only driver. Every text / background pair was re-vetted for
  WCAG AA contrast (≥ 4.5:1 normal text, ≥ 3:1 large / UI text):
  main background, navigation, cards, modals, inputs, buttons,
  tables, badges, toasts, status pills, chips, toggle switches,
  spinner, log viewer, and CodeMirror Lua editor (chrome + syntax
  tokens). Every hard-coded colour previously baked into individual
  rules (`#fff`, `#f3f3f3`, `#6b7280`, `#eef1f5`, the Lua syntax
  hex literals, etc.) was promoted to a `:root` CSS variable so a
  single `@media (prefers-color-scheme: dark)` block re-tunes the
  whole UI. `<meta name="theme-color">` is now duplicated with
  `media="(prefers-color-scheme: ...)"` so the mobile address-bar
  tint also tracks the system preference. The CodeMirror theme
  dropped its hard-coded `{ dark: false }` flag and now flows
  through the same CSS variables. No layout or component logic
  changed; this is a pure colour-and-contrast sweep.
  (`src/styles.css`, `src/editor/lua-theme.js`, `index.html`)

### Deferred

- i18n. All strings are hardcoded English. Requires picking an i18n
  approach + extraction tooling before any string-touching work
  becomes meaningful.
