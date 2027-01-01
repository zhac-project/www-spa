// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from "./i18n.js";

// A hub on Linux: what is wrong with its Zigbee stick, and what to do about it.
export function stickText(error) {
    switch (error) {
        case "no_radio":        return t("No Zigbee stick is set: start the hub with ZHAC_RADIO=/dev/serial/by-id/…");
        case "stick_not_found": return t("The Zigbee stick is not plugged in. The hub takes it up as soon as it is.");
        case "stick_no_access": return t("The hub is not allowed to open the Zigbee stick: its user must be in the group of the port, usually dialout.");
        case "stick_busy":      return t("Another program uses the Zigbee stick.");
        case "stick_silent":    return t("The Zigbee stick does not answer. Plug it out and in again. It needs the Z-Stack 3 coordinator firmware.");
        case "stick_empty":     return t("The hub's network is gone from the Zigbee stick, for example after new firmware. Form a new one in Settings › Zigbee network and pair every device again.");
        case "stick_firmware":  return t("The hub does not know the firmware of the Zigbee stick. It needs the Z-Stack 3 coordinator firmware.");
        case "stick_other":     return t("This is not the Zigbee stick the hub's network is on. Plug the old one in, or form a new network in Settings › Zigbee network.");
        case "stick_foreign_network": return t("The Zigbee stick holds a network this hub did not make, so the hub left it alone. Plug in an empty stick, or erase that network in Settings › Zigbee network.");
        default:                return null;
    }
}
