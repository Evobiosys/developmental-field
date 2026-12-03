// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Pure helpers of the study module (no DOM, node-tested in tests/js/blocks.test.mjs): self-explanation
// phrasings, neighbours in the catalogue, grouping by area, print parameters and the @page CSS.

export const LAYOUTS = ["tablet", "a4"];
const SELF_EXPLAIN_PHRASES = ["why", "follows", "connect", "explain"]; // study.prompt_<name> (Dunlosky 2013, self-explanation, R22)
// Page geometry in mm: [width, height, margin top, right, bottom, left]. 200x300 = 2:3, the Surface Pro 9 held upright.
const PAGE_MM = { tablet: [200, 300, 14, 12, 18, 12], a4: [210, 297, 15, 12, 18, 12] };
const SIZES = { tablet: "200mm 300mm", a4: "A4 portrait" };
const marginCss = (layout) => PAGE_MM[layout].slice(2).map((mm) => `${mm}mm`).join(" ");

// The mastery label (open / once / solid) is NOT here: /lernraum/shared/store.js masteryLevel is the one implementation.

/** Rotating phrasing key for the margin prompt of the section at `index` (R22: ask "why does this follow?"). */
export function selfExplainPrompt(index) {
  return `study.prompt_${SELF_EXPLAIN_PHRASES[index % SELF_EXPLAIN_PHRASES.length]}`;
}

/** {previous, next} question ids around `id` in catalogue order (null at the ends or when unknown). */
export function neighbours(catalog, id) {
  const ids = catalog.questions.map((question) => question.id);
  const at = ids.indexOf(id);
  if (at < 0) return { previous: null, next: null };
  return { previous: ids[at - 1] ?? null, next: ids[at + 1] ?? null };
}

/** [{id, title, questions}] in the order of catalog.areas; questions of an unknown area form a last group with title "". */
export function groupByArea(catalog) {
  const groups = catalog.areas.map((area) => ({ id: area.id, title: area.title, questions: [] }));
  const orphans = { id: "", title: "", questions: [] };
  for (const question of catalog.questions) {
    (groups.find((group) => group.id === question.area) ?? orphans).questions.push(question);
  }
  return [...groups.filter((group) => group.questions.length), ...(orphans.questions.length ? [orphans] : [])];
}

/** Reads ?layout=&font=&scope=&autoprint= of print.html; anything not valid falls back (tablet, no font, all, no print). */
export function parsePrintParams(search, fontIds) {
  const params = new URLSearchParams(search);
  const layout = params.get("layout");
  const font = params.get("font");
  const scope = params.get("scope");
  return {
    layout: LAYOUTS.includes(layout) ? layout : "tablet",
    font: fontIds.includes(font) ? font : null,
    scope: /^q\d{2,3}$/.test(scope ?? "") ? scope : "all",
    autoprint: params.get("autoprint") === "1",
  };
}

/** Relative URL of print.html for the chosen options (inverse of parsePrintParams). */
export function printUrl({ layout, font, scope, autoprint }) {
  const params = new URLSearchParams({ layout, scope: scope ?? "all" });
  if (font) params.set("font", font);
  if (autoprint) params.set("autoprint", "1");
  return `print.html?${params}`;
}

/**
 * CSS of the page box. footers = [{page: "u1", label: "Frage 1"}]: each unit sits on its own named page, so the running
 * footer (question + page number) can differ per question without any script at print time.
 */
export function pageCss(layout, footers = []) {
  const margins = `margin: ${marginCss(layout)};`;
  const rules = [`@page { size: ${SIZES[layout]}; ${margins} }`];
  for (const { page, label } of footers) {
    rules.push(`@page ${page} { size: ${SIZES[layout]}; ${margins}
  @bottom-left { content: ${JSON.stringify(label)}; font: 9pt var(--font-ui); color: var(--text-soft); }
  @bottom-right { content: counter(page); font: 9pt var(--font-ui); color: var(--text-soft); } }`);
  }
  return rules.join("\n");
}

/** Download entries of media/pdf/index.json: valid ones only, tablet before a4, then by file name. */
export function pdfLinks(index) {
  if (!Array.isArray(index)) return [];
  return index
    .filter((entry) => entry && typeof entry.file === "string" && LAYOUTS.includes(entry.layout))
    .sort((a, b) => LAYOUTS.indexOf(a.layout) - LAYOUTS.indexOf(b.layout) || a.file.localeCompare(b.file));
}

/** Writing height of one page in mm (page minus top and bottom margin). */
export const contentHeightMm = (layout) => PAGE_MM[layout][1] - PAGE_MM[layout][2] - PAGE_MM[layout][4];

/**
 * min-height (mm) that stretches a unit to whole pages, so its dot-grid note column reaches the bottom of its last page.
 * 2 mm less than the page multiple: a box as tall as the page could spill an empty extra page.
 */
export function fillHeightMm(contentMm, layout) {
  const page = contentHeightMm(layout);
  return Math.max(1, Math.ceil(contentMm / page)) * page - 2;
}

/** D5: true when the unit has no cards and no quiz items: only then the reading view offers the self-rating (item id = question id). */
export function needsSelfRating(unit) {
  return !(unit.cards?.length || unit.quiz?.length);
}
