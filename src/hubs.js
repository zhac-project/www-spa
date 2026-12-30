// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › Neighbour hubs: the hub's /api/hubs calls. The hub checks every word and refuses with an error word; its
// text is here. Every operation but "code" answers with the new state, as the GET does.
import { rest } from "./rest.js";
import { t, msg } from "./i18n.js";

export const loadHubs = () => rest("GET", "/api/hubs");
// create {name}, join {code, name}, rename {name}, add {ip}, remove {name}, leave, search, code
export const hubsDo = (op, args) => rest("POST", "/api/hubs", { op, ...args });

const ERRORS = new Map(Object.entries({
    bad_name: msg("A hub's name is 1 to 15 characters: a-z, 0-9, _ and -, a letter first"),
    bad_code: msg("This is not a group code"),
    bad_ip: msg("This is not the address of a hub, e.g. 192.168.1.20"),
    name_taken: msg("Another hub in the group has this name"),
    full: msg("The group is full: 16 hubs"),
    in_group: msg("This hub is in a group already"),
    no_group: msg("This hub is in no group"),
    unknown_hub: msg("This hub is not in the list any more"),
    not_saved: msg("The hub could not save it"),
    no_answer: msg("No answer"),
    other_group: msg("This hub is in another group, or in none"),
    not_a_hub: msg("The neighbour hub is not at this address"),
    self: msg("This is the address of this hub"),
    safe_mode: msg("Not available: the hub is in safe mode"),
}));
export const hubError = (word) => (ERRORS.has(word) ? t(ERRORS.get(word)) : word);
