// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Applies the reading preferences (size, line spacing, theme) to <html> as data attributes; study.css reacts to them.
// Prefs (web/shared/prefs.js): font_size small|medium|large, line_height normal|airy, theme light|dark (null = like the device),
// recall_first true|false. The font itself is applied by prefs.js applyFont().
// applyReadingPrefs() itself lives in /lernraum/shared/prefs.js (every page applies it through nav.js); re-exported here.

export { applyReadingPrefs } from "/lernraum/shared/prefs.js";

export const SIZES = ["small", "medium", "large"];
export const LINES = ["normal", "airy"];
export const THEMES = ["light", "dark"];

