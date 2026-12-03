// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Study page. Two views in one file, chosen by the address:
//   /lernraum/m/study/            overview: all questions by area with a mastery pill, print/PDF panel, finished PDFs
//   /lernraum/m/study/?q=q01      reading view of one question: recall first (R15/R16), key message, sections with margin prompts (R22),
//                        terms, persons, sources, links to cards / quiz / neighbours
// Content only through /lernraum/shared/store.js (works on a server and as static export). Blocks come from /lernraum/shared/blocks.js.
// Reading settings ("Aa") use prefs.js keys font, font_size, line_height, theme, recall_first. Texts: strings.*.json (study.*).

import { footnoteNumbers, inline, renderBlock, renderFootnotes, renderPersons, renderTerms } from "/lernraum/shared/blocks.js";
import { applyStrings, currentLanguage, LANGUAGE_EVENT, loadStrings, t } from "/lernraum/shared/i18n.js";
import { applyFont, getPref, PREFS_EVENT, setPref } from "/lernraum/shared/prefs.js";
import { addProgress, getCatalog, getProgress, getUnit, listUnits, masteryByQuestion, masteryLevel, mediaUrl } from "/lernraum/shared/store.js";
import { applyReadingPrefs, LINES, SIZES, THEMES } from "./reading_prefs.js";
import { groupByArea, LAYOUTS, neighbours, pdfLinks, printUrl, needsSelfRating, selfExplainPrompt } from "./study_logic.js";

const view = document.getElementById("view");
const state = { catalog: null, fonts: [], hasUnit: new Set(), units: [], mastery: {}, pdfs: [], sourceNames: {}, unitId: null, unit: null,
  canIntake: true, revealed: false, settingsOpen: false };
const MASTERY_CLASS = { open: "pill grow", once: "pill", solid: "pill ok" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function anchor(href, text, className) {
  const link = el("a", className, text);
  link.href = href;
  return link;
}

async function fetchJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null; // optional file missing: the page works without it
  }
}

// ---------- reading settings ("Aa") ----------

function choice(type, name, value, label, checked, onChange) {
  const wrap = el("label", "choice");
  const input = el("input");
  input.type = type;
  input.name = name;
  input.value = value;
  input.checked = checked;
  input.addEventListener("change", () => onChange(input));
  wrap.append(input, el("span", "choice-label", label));
  return { wrap, input };
}

function radioGroup(legendKey, name, options, current, onPick) {
  const group = el("fieldset", "setting");
  group.append(el("legend", "", t(legendKey)));
  for (const option of options) {
    group.append(choice("radio", name, option.value, option.label, option.value === current, () => onPick(option.value)).wrap);
  }
  return group;
}

function fontGroup() {
  const language = currentLanguage();
  const group = el("fieldset", "setting font-setting");
  group.append(el("legend", "", t("study.settings_font")));
  const current = getPref("font") ?? "";
  const options = [{ id: "", label: t("study.settings_font_default"), family: "var(--font-ui)", sample: "", note: "" },
    ...state.fonts.map((font) => ({ id: font.id, label: font.label, family: `"${font.css_family}", serif`, sample: font.sample[language] ?? font.sample.de,
      note: font.note[language] ?? font.note.de }))];
  for (const option of options) {
    const { wrap } = choice("radio", "font", option.id, option.label, option.id === current, () => {
      setPref("font", option.id || null);
      applyFont().catch((error) => console.error("Font:", error));
    });
    const text = wrap.querySelector(".choice-label");
    text.replaceChildren(el("strong", "", option.label));
    if (option.sample) {
      const sample = el("span", "font-sample", option.sample);
      sample.style.fontFamily = option.family;
      text.append(sample, el("span", "font-note", option.note));
    }
    group.append(wrap);
  }
  return group;
}

function settingsPanel() {
  const panel = el("section", "card settings");
  panel.id = "settings";
  panel.hidden = !state.settingsOpen;
  panel.setAttribute("aria-label", t("study.settings_title"));
  const recall = choice("checkbox", "recall_first", "1", t("study.settings_recall"), getPref("recall_first", true), (input) => setPref("recall_first", input.checked));
  panel.append(
    el("h2", "", t("study.settings_title")),
    fontGroup(),
    radioGroup("study.settings_size", "font_size", SIZES.map((value) => ({ value, label: t(`study.size_${value}`) })), getPref("font_size", "medium"),
      (value) => { setPref("font_size", value); applyReadingPrefs(); }),
    radioGroup("study.settings_line", "line_height", LINES.map((value) => ({ value, label: t(`study.line_${value}`) })), getPref("line_height", "normal"),
      (value) => { setPref("line_height", value); applyReadingPrefs(); }),
    radioGroup("study.settings_theme", "theme", ["system", ...THEMES].map((value) => ({ value, label: t(`study.theme_${value}`) })), getPref("theme") ?? "system",
      (value) => { setPref("theme", value === "system" ? null : value); applyReadingPrefs(); }),
    recall.wrap,
  );
  return panel;
}

/** Header row (title block on the left, "Aa" on the right) + the settings panel below it. */
function head(...titleNodes) {
  const panel = settingsPanel();
  const button = el("button", "aa", t("study.settings_open"));
  button.type = "button";
  button.setAttribute("aria-label", t("study.settings_open_aria"));
  button.setAttribute("aria-controls", "settings");
  button.setAttribute("aria-expanded", String(state.settingsOpen));
  button.addEventListener("click", () => {
    state.settingsOpen = !state.settingsOpen;
    panel.hidden = !state.settingsOpen;
    button.setAttribute("aria-expanded", String(state.settingsOpen));
  });
  const row = el("div", "study-head");
  const titles = el("div", "study-titles");
  titles.append(...titleNodes);
  row.append(titles, button);
  return [row, panel];
}

// ---------- overview ----------

function emptyState() {
  const box = el("section", "card empty-state");
  box.append(el("p", "invite", t("study.empty_title")), el("p", "", t("study.empty_text")));
  if (state.canIntake) box.append(anchor("/lernraum/m/intake/", t("study.empty_intake")));
  return box;
}

function printPanel() {
  const box = el("section", "card print-panel");
  box.setAttribute("aria-labelledby", "print-title");
  const title = el("h2", "", t("study.print_title"));
  title.id = "print-title";
  let layout = getPref("print_layout", "tablet");
  const layouts = radioGroup("study.print_layout", "layout", LAYOUTS.map((value) => ({ value, label: t(`study.layout_${value}`) })), layout, (value) => { layout = value; });
  const fontLabel = el("label", "print-font");
  fontLabel.append(el("span", "", t("study.print_font")));
  const select = el("select");
  select.append(new Option(t("study.print_font_screen"), ""), ...state.fonts.map((font) => new Option(font.label, font.id)));
  select.value = getPref("font") ?? "";
  fontLabel.append(select);
  const go = el("button", "button primary", t("study.print_go"));
  go.type = "button";
  go.addEventListener("click", () => {
    setPref("print_layout", layout);
    window.open(printUrl({ layout, font: select.value || getPref("font"), scope: "all", autoprint: true }), "_blank", "noopener");
  });
  box.append(title, el("p", "lead", t("study.print_hint")), layouts, fontLabel, go);
  return box;
}

function pdfList() {
  const box = el("section", "pdf-list");
  box.append(el("h2", "", t("study.pdf_title")));
  const list = el("ul");
  for (const entry of state.pdfs) {
    const item = el("li");
    const font = state.fonts.find((candidate) => candidate.id === entry.font)?.label ?? entry.font ?? "";
    const size = `${Math.max(1, Math.round((entry.bytes ?? 0) / 1024))} KB`;
    const link = anchor(entry.href, t("study.pdf_entry", { layout: t(`study.layout_${entry.layout}`), font, pages: entry.pages ?? "?", size }));
    link.setAttribute("download", entry.file);
    item.append(link);
    list.append(item);
  }
  box.append(list);
  return box;
}

function questionRow(question) {
  const row = el("li", "q-row");
  const level = masteryLevel(state.mastery[question.id]);
  const hasText = state.hasUnit.has(question.id);
  row.append(el("span", "q-num", question.number),
    hasText ? anchor(`?q=${question.id}`, question.text) : el("span", "q-text-plain", question.text),
    el("span", hasText ? MASTERY_CLASS[level] : "pill", hasText ? t(`study.mastery_${level}`) : t("study.no_text")));
  return row;
}

function catalogue() {
  const wrap = el("section", "catalogue");
  wrap.setAttribute("aria-label", t("study.catalogue_aria"));
  for (const group of groupByArea(state.catalog)) {
    if (group.title) wrap.append(el("h2", "", group.title));
    const list = el("ol", "q-list");
    list.append(...group.questions.map(questionRow));
    wrap.append(list);
  }
  return wrap;
}

function overview() {
  const nodes = head(el("h1", "", t("study.heading")), el("p", "lead", t("study.lead")));
  if (!state.catalog.questions.length) return [...nodes, emptyState()];
  return [...nodes, printPanel(), ...(state.pdfs.length ? [pdfList()] : []), catalogue()];
}

// ---------- reading view ----------

function section(className, headingKey, ...content) {
  const wrap = el("section", className);
  wrap.append(el("h2", "", t(headingKey)), ...content);
  return wrap;
}

/** D5: a unit without cards and quiz items gets no mastery from the practice modules, so the reading view asks once, calmly. */
function selfRating(question) {
  const wrap = el("section", "self-rating");
  const status = el("p", "rating-status");
  status.setAttribute("role", "status");
  const row = el("div", "rating");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("study.rate_title"));
  for (let rating = 0; rating <= 3; rating += 1) {
    const choice = el("button", "", t(`study.rate_${rating}`));
    choice.type = "button";
    choice.dataset.rating = String(rating);
    choice.addEventListener("click", async () => {
      for (const other of row.querySelectorAll("button")) other.disabled = true;
      try {
        await addProgress(question.id, rating);
        choice.setAttribute("aria-pressed", "true");
        status.textContent = t("study.rate_saved");
      } catch {
        for (const other of row.querySelectorAll("button")) other.disabled = false;
        status.textContent = t("study.rate_failed");
      }
    });
    row.append(choice);
  }
  wrap.append(el("h2", "", t("study.rate_title")), row, status);
  return wrap;
}

function answerNodes() {
  const { unit } = state;
  const ctx = { numbers: footnoteNumbers(unit), mediaUrl, sourceNames: state.sourceNames };
  const core = el("section", "core");
  core.tabIndex = -1;
  core.id = "core";
  core.append(el("p", "core-label", t("study.core_label")), (() => { const text = el("p", "core-text"); text.append(inline(unit.core, ctx)); return text; })());
  const nodes = [core];
  const question = state.catalog.questions.find((candidate) => candidate.id === state.unitId);
  if (needsSelfRating(unit)) nodes.push(selfRating(question));
  unit.sections.forEach((entry, index) => {
    const wrap = el("section", "u-section");
    const main = el("div", "u-main");
    const heading = el("h2", "", entry.heading);
    heading.id = `h-${entry.id}`;
    wrap.setAttribute("aria-labelledby", heading.id);
    main.append(heading, ...entry.blocks.map((block) => renderBlock(block, ctx)).filter(Boolean));
    wrap.append(main, el("div", "u-margin", t(selfExplainPrompt(index))));
    nodes.push(wrap);
  });
  for (const [key, render] of [["study.terms_heading", renderTerms], ["study.persons_heading", renderPersons], ["study.footnotes_heading", renderFootnotes]]) {
    const body = render(unit, ctx);
    if (body) nodes.push(section("u-extra", key, body));
  }
  nodes.push(endLinks(question));
  return nodes;
}

function endLinks(question) {
  const nav = el("nav", "u-end");
  nav.setAttribute("aria-label", t("study.end_aria"));
  const { previous, next } = neighbours(state.catalog, question.id);
  const practice = el("p", "u-practice");
  practice.append(anchor(`/lernraum/m/cards/?q=${question.id}`, t("study.link_cards")), anchor(`/lernraum/m/quiz/?q=${question.id}`, t("study.link_quiz")),
    anchor(printUrl({ layout: getPref("print_layout", "tablet"), font: getPref("font"), scope: question.id, autoprint: true }), t("study.link_print")));
  practice.lastChild.target = "_blank";
  practice.lastChild.rel = "noopener";
  const around = el("p", "u-around");
  if (previous) around.append(anchor(`?q=${previous}`, t("study.previous")));
  if (next) around.append(anchor(`?q=${next}`, t("study.next")));
  nav.append(practice, around);
  return nav;
}

function recallGate(onShow) {
  const gate = el("section", "recall");
  const button = el("button", "button primary", t("study.recall_show"));
  button.type = "button";
  button.addEventListener("click", onShow);
  gate.append(el("p", "invite", t("study.recall_invite")), el("p", "recall-why", t("study.recall_why")), button);
  return gate;
}

function reveal(focusCore) {
  state.revealed = true;
  const body = document.getElementById("unit-body");
  if (!body) return;
  body.replaceChildren(...answerNodes());
  document.getElementById("live").textContent = t("study.recall_shown");
  if (focusCore) document.getElementById("core")?.focus();
}

function unitView() {
  const question = state.catalog.questions.find((candidate) => candidate.id === state.unitId);
  const back = anchor("./", t("study.back_overview"), "crumb");
  const nodes = head(back);
  const article = el("article", "unit");
  if (!question) return [...nodes, article];
  const live = el("p", "visually-hidden");
  live.id = "live";
  live.setAttribute("role", "status");
  article.append(live, el("p", "q-number", t("study.question_number", { n: question.number })), el("h1", "", question.text));
  const body = el("div", "unit-body");
  body.id = "unit-body";
  if (!state.unit) {
    body.append(el("p", "lead", t("study.unit_missing")));
  } else if (getPref("recall_first", true) && !state.revealed) {
    body.append(recallGate(() => reveal(true)));
  } else {
    body.append(...answerNodes());
  }
  article.append(body);
  return [...nodes, article];
}

// ---------- start ----------

function draw() {
  view.replaceChildren(...(state.unitId ? unitView() : overview()));
  applyStrings();
}

async function loadUnitData(id) {
  state.unit = state.hasUnit.has(id) ? await getUnit(id) : null;
  if (state.unit?.footnotes.some((footnote) => footnote.kind === "material")) {
    state.sourceNames = (await fetchJson(await mediaUrl("sources.json"))) ?? {};
  }
}

async function loadOverviewData() {
  state.units = (await Promise.all(state.catalog.questions.filter((q) => state.hasUnit.has(q.id)).map((q) => getUnit(q.id)))).filter(Boolean);
  state.mastery = masteryByQuestion(state.catalog, state.units, (await getProgress()).events);
  const index = await fetchJson(await mediaUrl("pdf/index.json"));
  state.pdfs = await Promise.all(pdfLinks(index).map(async (entry) => ({ ...entry, href: await mediaUrl(`pdf/${entry.file}`) })));
}

async function start() {
  await loadStrings("/lernraum/m/study/");
  applyReadingPrefs();
  state.catalog = await getCatalog();
  state.fonts = (await fetchJson("/lernraum/shared/fonts.json")) ?? [];
  state.canIntake = (await fetchJson("/lernraum/shared/mode.json"))?.mode !== "static";
  state.hasUnit = new Set((await listUnits()).map((unit) => unit.id));
  const id = new URLSearchParams(location.search).get("q");
  state.unitId = /^q\d{2,3}$/.test(id ?? "") ? id : null;
  if (state.unitId) await loadUnitData(state.unitId);
  else await loadOverviewData();
  draw();
  window.addEventListener(LANGUAGE_EVENT, draw);
  window.addEventListener(PREFS_EVENT, (event) => {
    if (event.detail.name === "recall_first" && event.detail.value === false && state.unitId && state.unit && !state.revealed) reveal(false);
  });
}

start().catch((error) => console.error("Lernskript:", error));
