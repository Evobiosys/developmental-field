// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Builds the print document: cover, then one block of pages per question in catalogue order.
//   tablet: 200x300 mm page (2:3 like the Surface Pro 9 upright), ~58 % text, ~40 % note column with a faint dot grid (R27)
//   a4:     A4, black/white/greys only, same note margin
// Per section: a margin prompt (R22) and a ruled "Mit eigenen Worten" box (free recall, R16). Footers (question + page) come from
// one named @page per question (pageCss). When everything is laid out, <html data-ready="1"> is set: pipeline/pdf/make_pdfs.cjs waits for it.
// Options: ?layout=tablet|a4 &font=<id> &scope=all|qNN &autoprint=1 (see study_logic.js parsePrintParams).

import { footnoteNumbers, inline, renderBlock, renderFootnotes, renderPersons, renderTerms } from "/lernraum/shared/blocks.js";
import { applyStrings, loadStrings, t } from "/lernraum/shared/i18n.js";
import { getCatalog, getExam, getUnit, listUnits, mediaUrl } from "/lernraum/shared/store.js";
import { fillHeightMm, pageCss, parsePrintParams, selfExplainPrompt } from "./study_logic.js";

const FALLBACK_BY_KIND = { serif: "Georgia, serif", sans: "var(--font-ui)", "dyslexia-friendly": "var(--font-ui)" };
const RECALL_LINES = 4;
const MM_PER_PX = 25.4 / 96;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function fetchJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

function cover(exam) {
  const page = el("section", "p-cover");
  page.style.page = "cover";
  page.append(el("p", "p-kicker", t("study.print_cover_title")), el("h1", "", exam.title));
  if (exam.exam_date) page.append(el("p", "p-date", t("study.print_cover_date", { date: exam.exam_date.split("-").reverse().join(".") })));
  const list = el("ol", "p-howto");
  for (let n = 1; n <= 4; n += 1) list.append(el("li", "", t(`study.print_howto_${n}`)));
  page.append(el("h2", "", t("study.print_howto_title")), list);
  return page;
}

function recallBox() {
  const box = el("div", "p-recall");
  // real rules, not a CSS gradient: Chromium rasterises gradients in the PDF and drops thin lines (seen 2026-12-03 review)
  const lines = el("div", "p-lines");
  for (let n = 0; n < RECALL_LINES; n += 1) lines.append(el("div", "p-line"));
  box.append(el("p", "p-recall-label", t("study.print_recall")), lines);
  return box;
}

/** One question as printable pages. `index` (1-based) names its @page so the footer can carry its number. */
async function unitPages(question, unit, index, sourceNames) {
  const ctx = { numbers: footnoteNumbers(unit), mediaUrl, sourceNames, idPrefix: `${unit.id}-` };
  const page = el("section", "p-unit");
  page.style.page = `u${index}`;
  const core = el("div", "p-core");
  const coreText = el("p");
  coreText.append(inline(unit.core, ctx));
  core.append(coreText);
  page.append(el("p", "p-kicker", t("study.print_footer", { n: question.number })), el("h1", "", question.text), core);
  unit.sections.forEach((entry, at) => {
    const wrap = el("section", "p-section");
    wrap.append(el("p", "p-prompt", t(selfExplainPrompt(at))), el("h2", "", entry.heading),
      ...entry.blocks.map((block) => renderBlock(block, ctx)).filter(Boolean), recallBox());
    page.append(wrap);
  });
  const extras = [["study.terms_heading", renderTerms], ["study.persons_heading", renderPersons], ["study.footnotes_heading", renderFootnotes]];
  for (const [key, render] of extras) {
    const body = render(unit, ctx);
    if (!body) continue;
    const wrap = el("section", "p-extra");
    wrap.append(el("h2", "", t(key)), body);
    page.append(wrap);
  }
  return page;
}

async function applyFontId(id, fonts) {
  const font = fonts.find((candidate) => candidate.id === id);
  if (font) document.documentElement.style.setProperty("--font-body", `"${font.css_family}", ${FALLBACK_BY_KIND[font.kind]}`);
  return font;
}

async function imagesLoaded() {
  await Promise.all([...document.images].map((image) => (image.complete ? null : new Promise((done) => { image.onload = done; image.onerror = done; }))));
}

async function build() {
  await Promise.all([loadStrings("/lernraum/shared/"), loadStrings("/lernraum/m/study/")]); // blocks.* texts are shared
  const fonts = (await fetchJson("/lernraum/shared/fonts.json")) ?? [];
  const options = parsePrintParams(location.search, fonts.map((font) => font.id));
  document.documentElement.dataset.theme = "light"; // paper is light, whatever the screen theme
  document.documentElement.classList.add(`layout-${options.layout}`); // on <html>: the @page footers inherit its colours
  const font = await applyFontId(options.font, fonts);
  const [exam, catalog, existing] = await Promise.all([getExam(), getCatalog(), listUnits()]);
  const wanted = catalog.questions.filter((question) => (options.scope === "all" || question.id === options.scope) && existing.some((unit) => unit.id === question.id));
  const doc = document.getElementById("doc");
  if (!wanted.length) {
    doc.append(el("p", "p-empty", t("study.print_empty")));
  } else {
    const sourceNames = (await fetchJson(await mediaUrl("sources.json"))) ?? {};
    if (options.scope === "all") doc.append(cover(exam));
    const pages = await Promise.all(wanted.map(async (question, at) => unitPages(question, await getUnit(question.id), at + 1, sourceNames)));
    doc.append(...pages);
  }
  const footers = wanted.map((question, at) => ({ page: `u${at + 1}`, label: t("study.print_footer", { n: question.number }) }));
  const style = el("style", "", pageCss(options.layout, footers));
  document.head.append(style);
  applyStrings();
  if (font) await document.fonts.load(`1em "${font.css_family}"`);
  await document.fonts.ready;
  await imagesLoaded();
  for (const unit of doc.querySelectorAll(".p-unit")) unit.style.minHeight = `${fillHeightMm(unit.offsetHeight * MM_PER_PX, options.layout)}mm`;
  doc.removeAttribute("aria-busy");
  document.documentElement.dataset.ready = "1";
  if (options.autoprint) window.print();
}

build().catch((error) => {
  console.error("Druckansicht:", error);
  document.documentElement.dataset.ready = "error";
});
