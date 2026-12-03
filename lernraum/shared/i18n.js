// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Interface texts in German (default) and English. Every module keeps its texts in
//   <module web folder>/strings.de.json   and   strings.en.json   (flat {"key": "text"}, keys start with the module name)
// Usage in a page:
//   import { loadStrings, t, applyStrings } from "/lernraum/shared/i18n.js";
//   await loadStrings("/lernraum/m/intake/");            // once at start; shared texts (nav, start page) load from nav.js
//   applyStrings();                              // fills <h1 data-i18n="intake.title"> and
//                                                //   <button data-i18n-attr="aria-label:intake.pick"> (several: "a:k1;b:k2")
//   statusLine.textContent = t("intake.arrived", { n: 3 });   // text "{n} files arrived"
// A key missing in the chosen language falls back to German, then to the key itself.
// Changing the language (setLanguage) reloads every loaded file, re-applies the static texts and fires
// window event "lernraum:language"; pages that build texts in JS listen to it and re-render.

import { getPref, setPref } from "./prefs.js";

export const LANGUAGES = ["de", "en"];
export const DEFAULT_LANGUAGE = "de";
export const LANGUAGE_EVENT = "lernraum:language";

const loaded = new Map(); // base -> { de: {...}, current: {...} }

export function currentLanguage() {
  const language = getPref("language", DEFAULT_LANGUAGE);
  return LANGUAGES.includes(language) ? language : DEFAULT_LANGUAGE;
}

async function fetchStrings(base, language) {
  try {
    const response = await fetch(`${base}strings.${language}.json`);
    return response.ok ? await response.json() : {};
  } catch {
    return {}; // a module without a strings file simply has none
  }
}

async function readBase(base) {
  const language = currentLanguage();
  const german = await fetchStrings(base, DEFAULT_LANGUAGE);
  const current = language === DEFAULT_LANGUAGE ? german : await fetchStrings(base, language);
  loaded.set(base, { de: german, current });
}

/** Loads the strings of one folder (e.g. "/lernraum/m/intake/", "/lernraum/shared/"). Calling it twice is harmless. */
export async function loadStrings(moduleBase) {
  if (!loaded.has(moduleBase)) await readBase(moduleBase);
}

/** "Hallo {name}" + {name: "Mira"} -> "Hallo Mira". Unknown placeholders stay visible. */
export function interpolate(template, vars = {}) {
  return template.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));
}

/** The text for `key` in the current language (German, then the key itself, as fallback). */
export function t(key, vars = {}) {
  for (const strings of loaded.values()) {
    if (key in strings.current) return interpolate(strings.current[key], vars);
  }
  for (const strings of loaded.values()) {
    if (key in strings.de) return interpolate(strings.de[key], vars);
  }
  return key;
}

/** Fills every [data-i18n] (text) and [data-i18n-attr] (attributes) below root. */
export function applyStrings(root = document) {
  document.documentElement.lang = currentLanguage();
  for (const node of root.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll("[data-i18n-attr]")) {
    for (const pair of node.dataset.i18nAttr.split(";")) {
      const [attribute, key] = pair.split(":");
      node.setAttribute(attribute.trim(), t(key.trim()));
    }
  }
}

/** Switches the language: saves it, reloads all strings, re-applies, announces it. */
export async function setLanguage(language) {
  if (!LANGUAGES.includes(language)) throw new Error(`unknown language: ${language}`);
  setPref("language", language);
  await Promise.all([...loaded.keys()].map(readBase));
  applyStrings();
  globalThis.dispatchEvent(new CustomEvent(LANGUAGE_EVENT, { detail: language }));
}
