// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings › VPN: the hub's /api/vpn calls. The hub reads the client file and refuses it with an error word; its text is
// here. Every call answers with the state: {state, address, server, port}, never the file or a key.
import { rest } from "./rest.js";
import { t, msg } from "./i18n.js";

export const loadVpn = () => rest("GET", "/api/vpn");
export const saveVpn = (file) => rest("PUT", "/api/vpn", file);
export const removeVpn = () => rest("DELETE", "/api/vpn");

export const SAMPLE = "[Interface]\nPrivateKey = …\nAddress = 10.8.0.5/24\n\n[Peer]\nPublicKey = …\nEndpoint = …\nAllowedIPs = 10.8.0.0/24";

const ERRORS = new Map(Object.entries({
    private_key: msg("The file has no valid private key: paste all of it, from [Interface] on"),
    address: msg("The file has no IPv4 address for the hub (Address)"),
    peer: msg("The file has no server in it ([Peer])"),
    peers: msg("The file has several servers ([Peer]); the hub takes one"),
    public_key: msg("The server's public key is not valid (PublicKey)"),
    psk: msg("The shared key is not valid (PresharedKey)"),
    endpoint: msg("The server's address is not valid (Endpoint): a name or an IPv4 address, and a port"),
    allowed: msg("The hub takes one or two IPv4 ranges in AllowedIPs"),
    mtu: msg("The MTU is not valid (576 to 1420)"),
    too_long: msg("The file is longer than 1024 characters"),
    bad_request: msg("Paste the file first"),
    not_saved: msg("The hub could not save it"),
    not_running: msg("Not available: the hub is in safe mode, or the VPN did not start"),
}));
export const vpnError = (word) => (ERRORS.has(word) ? t(ERRORS.get(word)) : word);
