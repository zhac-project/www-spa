// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Sound: the hub's /api/sound calls. The hub validates and caps the volume and owns the sound list;
// this only carries the words across. A 404 is a firmware built without audio.
import { rest } from "./rest.js";

// The GET and PUT body, as the card reads it: `max_volume` is `max`; the rest has its defaults.
const view = (d) => ({ present: d.present, volume: d.volume, max: d.max_volume, muted: d.muted, playing: d.playing,
                       error: d.error || "", sounds: d.sounds || [] });

export const loadSound = async () => view(await rest("GET", "/api/sound"));
export const saveSound = async (patch) => view(await rest("PUT", "/api/sound", patch));   // {volume?, muted?}
export const playSound = (name) => rest("POST", "/api/sound/play", { name });
export const stopSound = () => rest("POST", "/api/sound/stop");
