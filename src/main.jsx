// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { render } from "preact";
import { App } from "./app.jsx";
import { initLanguage } from "./i18n.js";
import "./styles.css";

// The language file first, so the page does not show in English for a moment. It never rejects.
initLanguage().then(() => render(<App />, document.getElementById("app")));
