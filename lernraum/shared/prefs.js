// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Small UI preferences of the person using the page (language, reading font, theme), kept in the
// browser's localStorage under ONE key. They never go to the server, so they work in static mode too.
//   import { getPref, setPref } from "/lernraum/shared/prefs.js";
//   setPref("font", "literata");           // fires window event "lernraum:prefs" {name, value}
// applyFont() puts the chosen reading font into the CSS variable --font-body (see fonts.json).

const KEY = "lernraum:prefs";
export const PREFS_EVENT = "lernraum:prefs";
const FALLBACK_BY_KIND = {
  serif: "Georgia, serif",
  sans: "var(--font-ui)",
  "dyslexia-friendly": "var(--font-ui)",
};

function readAll() {
  try {
    const stored = JSON.parse(globalThis.localStorage.getItem(KEY));
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {}; // no storage (private mode) or broken JSON: behave as if nothing was saved
  }
}

/** Value of one preference, or `fallback` when it was never set. */
export function getPref(name, fallback = null) {
  const value = readAll()[name];
  return value === undefined ? fallback : value;
}

/** Saves one preference (null removes it) and tells the page. */
export function setPref(name, value) {
  const all = readAll();
  if (value === null) delete all[name];
  else all[name] = value;
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // storage full or blocked: the change still applies for this page view
  }
  globalThis.dispatchEvent?.(new CustomEvent(PREFS_EVENT, { detail: { name, value } }));
}

/** Applies the chosen reading font to --font-body; no choice = the theme's own stack stays. */
const READING_THEMES = ["light", "dark"];

/**
 * Applies size, line spacing and theme to <html> as data attributes (theme.css reacts to them).
 * Prefs: font_size small|medium|large, line_height normal|airy, theme light|dark (anything else = like the device).
 * Called by nav.js on every page, and by the study settings panel after each change.
 */
export function applyReadingPrefs() {
  const root = document.documentElement;
  root.dataset.readingSize = getPref("font_size", "medium");
  root.dataset.readingLine = getPref("line_height", "normal");
  const theme = getPref("theme");
  if (READING_THEMES.includes(theme)) root.dataset.theme = theme;
  else delete root.dataset.theme;
}

export async function applyFont() {
  const root = document.documentElement;
  const id = getPref("font");
  if (!id) {
    root.style.removeProperty("--font-body");
    return;
  }
  const fonts = await (await fetch("/lernraum/shared/fonts.json")).json();
  const font = fonts.find((candidate) => candidate.id === id);
  if (!font) return;
  if (!document.querySelector("link[data-fonts]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/lernraum/shared/fonts.css";
    link.dataset.fonts = "";
    document.head.append(link);
  }
  root.style.setProperty("--font-body", `"${font.css_family}", ${FALLBACK_BY_KIND[font.kind]}`);
}
