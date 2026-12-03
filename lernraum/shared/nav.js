// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Draws the top bar on every page: brand, one link per module that has a page, and the DE | EN switch.
// A page only needs:
//   <header class="topbar" data-topbar></header>
//   <script type="module" src="/lernraum/shared/nav.js"></script>
// The links come from /lernraum/modules.json, so a new module appears here by itself. A module whose manifest says
// "entry": null has no page and is skipped. This file also loads the shared texts and every module's texts,
// applies them to the page ([data-i18n]) and applies the chosen reading font, so every page gets both for free.

import { getJson } from "./api.js";
import { applyStrings, currentLanguage, LANGUAGE_EVENT, LANGUAGES, loadStrings, setLanguage, t } from "./i18n.js";
import { applyFont, applyReadingPrefs } from "./prefs.js";

/** Title or description of a module in the current language; falls back to the manifest's German text. */
export function moduleText(module, field) {
  const key = `${module.name}.${field}`;
  const text = t(key);
  return text === key ? module[field] : text;
}

function languageSwitch() {
  const group = document.createElement("div");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("lang.label"));
  group.className = "lang-switch";
  LANGUAGES.forEach((language, index) => {
    if (index > 0) {
      const divider = document.createElement("span");
      divider.textContent = "|";
      divider.setAttribute("aria-hidden", "true");
      group.append(divider);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = language.toUpperCase();
    button.lang = language;
    button.setAttribute("aria-label", t(`lang.${language}.aria`));
    const pressed = currentLanguage() === language;
    button.setAttribute("aria-pressed", String(pressed));
    button.addEventListener("click", () => setLanguage(language));
    group.append(button);
  });
  return group;
}

function draw(target, modules) {
  const brand = document.createElement("a");
  brand.className = "brand";
  brand.href = new URL("../", import.meta.url).pathname; // start page; also right when exported below a sub-path
  brand.textContent = "Lernraum";
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", t("nav.areas"));
  for (const module of modules) {
    const link = document.createElement("a");
    link.href = module.entry;
    link.textContent = moduleText(module, "title");
    if (location.pathname.startsWith(module.entry)) {
      link.setAttribute("aria-current", "page");
    }
    nav.append(link);
  }
  target.replaceChildren(brand, nav, languageSwitch());
}

/** Builds the top bar inside the given element. Resolves with the modules that have a page. Exported for the start page. */
export async function renderTopbar(target) {
  await loadStrings("/lernraum/shared/");
  const { modules } = await getJson("/lernraum/modules.json");
  const withPage = modules.filter((module) => module.entry);
  await Promise.all(withPage.map((module) => loadStrings(module.entry)));
  draw(target, withPage);
  window.addEventListener(LANGUAGE_EVENT, () => draw(target, withPage));
  applyStrings();
  applyReadingPrefs();
  applyFont().catch((error) => console.error("Font:", error));
  return withPage;
}

const bar = document.querySelector("[data-topbar]");
if (bar && !bar.hasAttribute("data-manual")) {
  renderTopbar(bar).catch((error) => console.error("Navigation:", error));
}
