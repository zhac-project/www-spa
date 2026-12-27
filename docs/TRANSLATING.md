<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Translating the hub's page

The page picks its language in Settings > Appearance; until someone does, it takes the browser's. `src/i18n.js` says how a
text is written in the code. A language is one file, `src/lang/<code>.js`: the English text is the key, the translation is
the value. `npm test` fails when a text has no translation, when a translation is no longer used, and when the `{holes}`
differ.

**To add a language:** copy `src/lang/uk.js`, translate the values, and add the language to `LANGS`, `LOADERS` and `ORDER` in
`src/i18n.js`.

## What is translated

Only the words of the page itself: titles, buttons, labels, hints, questions and the messages the page words.

These stay as they are:

- what the hub sends: device names, models, descriptions, properties (`occupancy`), their values (`ON`, `single`), and the
  hub's own error texts;
- the words of rules and scripts (`ON … DO … ENDON`, `zigbee.set`), code samples and log lines;
- anything saved on the hub, such as the name a template proposes for a rule or an alarm profile;
- names: ZHAC, Zigbee, Home Assistant, MQTT, Matter, Wi-Fi, Telegram; short terms users know from elsewhere: IEEE, LQI, OTA,
  GPIO, API, IP. (The page named OTA has a translated name: «Оновлення».)

## Ukrainian

Address the user as "ви", in lower case. Buttons are infinitives: "Зберегти", "Скасувати". A state is a word or a short
phrase: "Збережено", "Завантаження…". Quotes are «…». The apostrophe is ’. No full stop where the English has none. Say what
the English says, in plain short sentences, not word by word.

| English | Ukrainian |
|---|---|
| hub | хаб |
| device | пристрій |
| pair, join / permit join | під’єднати / дозволити під’єднання |
| coordinator, router, end device | координатор, маршрутизатор, кінцевий пристрій |
| binding, to bind | прив’язка, прив’язати |
| reporting (of an attribute) | звітування |
| expose, property | властивість |
| endpoint, cluster | кінцева точка, кластер |
| group (Zigbee) / collection | група / колекція |
| rule, script, trigger, action | правило, скрипт, тригер, дія |
| scene, timer, schedule | сцена, таймер, розклад |
| firmware, update | прошивка, оновлення |
| backup, restore | резервна копія, відновити |
| restart, reset | перезапустити, скинути |
| log | журнал |
| token, password, sign in, sign out | токен, пароль, увійти, вийти |
| alarm / alarm profile | тривога / профіль тривоги |
| arm, disarm, armed, disarmed | поставити на охорону, зняти з охорони, на охороні, знято з охорони |
| siren, keypad, sensor, valve, plug | сирена, клавіатура, датчик, клапан, розетка |
| motion, water leak, smoke, gas | рух, протікання води, дим, газ |
| brightness, colour temperature | яскравість, колірна температура |
| battery, mains | батарея, мережа живлення |
| offline, online | офлайн, онлайн |
| link quality | якість зв’язку |
| settings, options | налаштування, параметри |
| throttle (reports) | обмеження частоти |
| core dump, crash | дамп пам’яті, збій |
