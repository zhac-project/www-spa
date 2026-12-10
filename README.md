# www-spa

The web UI of [ZHAC], served by the hub itself. Preact 10 + Vite 8, one WebSocket
(`/ws`) plus a handful of REST calls. It ships inside the hub firmware, zhac-wired-core
(an ESP32-S31, or an ESP32-P4 with an ESP32-C6 radio).

[ZHAC]: https://github.com/zhac-project/zhac-docs#readme

| Devices | Device detail | Lua editor |
|---|---|---|
| ![Device list](docs/screenshots/devices.png) | ![Device detail](docs/screenshots/device.png) | ![Lua script editor](docs/screenshots/scripts.png) |

*Screenshots are taken against the demo hub (`npm run demo`), not real hardware.*

## Pages

- **Devices** — the paired devices, "Add a device" (guided pairing; permit join with a chosen time under Advanced), rename / re-interview / remove.
- **Device detail** — Info, States (live values, writable ones as controls), Commands,
  Bind, Groups (native Zigbee groups) and Options tabs.
- **Collections** — gateway-side groups: one command fans out to several devices.
- **Groups** — native Zigbee groups across all devices.
- **Rules** — `ON … DO … ENDON` automations: a Recipe tab (pick the sensor, the light, the time; preview; test the action) and the DSL editor with inline help.
- **Scripts** — Lua scripts in a light editor: highlighting, line numbers, the hub's parse check.
- **Log**, **Diag** — the hub's log ring and frames no definition handled.
- **Info**, **OTA**, **Settings** — system status, firmware update, network / MQTT /
  Zigbee / access settings.
- **Sign-in** — shown when the hub has authentication on; on first boot it asks you to
  choose the admin password.

Light, dark and system themes; the layout works down to phone width.

## Development

No hardware needed — the demo hub answers the same commands as a wired hub, with twelve
realistic devices:

```bash
git clone https://github.com/zhac-project/www-spa.git
cd www-spa
npm ci
npm run demo         # terminal 1: fake hub on localhost:8080
npm run dev          # terminal 2: Vite on localhost:5173, /ws + /api proxied to :8080
```

Against a real hub instead, change the proxy target in `vite.config.js` to its address.

## Build for flashing

```bash
npm run build        # output in dist/
```

The hub firmware, zhac-wired-core, packs `dist/` from this sibling checkout into its app
image (`tools/pack_spa.py`), so a firmware update brings the UI with it. `idf.py build`
never runs `npm`, so build here first.

## Tree

```
www-spa/
├── src/
│   ├── pages/           (12 pages, 1 file per page)
│   ├── components/      (shared UI primitives)
│   ├── editor/          (Lua highlighter for the script editor)
│   ├── stores/          (@preact/signals state containers)
│   ├── ws/              (WS client + envelope/reply matching)
│   ├── main.jsx
│   └── styles.css
├── public/
├── tools/
│   ├── check-tokens.mjs         (design-token guard, runs before every build)
│   └── demo-server.mjs          (fake hub for development and screenshots)
├── package.json
├── vite.config.js
└── index.html
```

## Protocol

WebSocket for everything except the auth probe (`GET /api/status`,
`GET /api/devices`), sign-in and first-boot password (`/api/auth/*`) and
Lua-script upload (`POST /api/scripts/:name`, which exceeds the httpd WS
frame cap).
Request/reply envelope:
```
client → { id, cmd, args }
server → { id, ok, data }   (success)
server → { id, ok: false, err: { code, msg } }   (error)
```

Push events (no `id`): `device.added`, `device.updated`,
`device.removed`, `attr.bulk`, `alert.*`.

See [`WS_API.md`](https://github.com/zhac-project/zhac-docs/blob/master/WS_API.md)
in the zhac-docs repo for the full command list.

## Routing

Hash-based, no router library. URLs look like `#/devices`,
`#/device/<ieee>`, `#/settings`, etc. The `hashchange` listener in
`stores/ui.js` keeps the `ui.activePage` signal and the URL in sync, so
back/forward, manual hash edits, and bookmarks all replay the right
page. `navigate(page, { ieee })` updates `location.hash`; the
re-entrant hashchange path then commits the signal.

## Content Security Policy

The SPA does NOT ship a `<meta http-equiv="Content-Security-Policy">`
because a meta-tag CSP cannot cover WebSocket (`connect-src` for the
`ws://` / `wss://` data path) on Chromium. CSP MUST be emitted by the
firmware's httpd as a response header on `/` and `/assets/*`. Recommended
minimum:

```
Content-Security-Policy:
    default-src 'self';
    connect-src 'self' ws: wss:;
    script-src  'self';
    style-src   'self' 'unsafe-inline';
    img-src     'self' data:;
    base-uri    'none';
    frame-ancestors 'none';
```

`'unsafe-inline'` covers the `style` attributes Preact sets (sizes and
positions computed at run time). Everything user-authored (rule names,
log messages) is rendered via JSX text nodes. The one
`dangerouslySetInnerHTML` is the script editor's highlight overlay: the
output of `src/editor/lua-highlight.js`, which escapes every character of
the source (`test/lua-highlight.test.mjs`).

## Not yet

- i18n. All strings are hardcoded English. Deferred — wire-up requires
  picking an i18n approach and adding extraction tooling.

## License

GNU AGPL v3 or later. The license text is in `LICENSE`; the copyright, the CLA and the
third-party notes are in `NOTICE`.

## Contributing

See `CONTRIBUTING.md`. All contributions require signing `CLA.md`.

## Versioning

Releases tagged `vYYYYMMDDVV` (date + two-digit revision); zhac-wired-core's
`release-manifest.json` pins the commit each firmware release uses.
