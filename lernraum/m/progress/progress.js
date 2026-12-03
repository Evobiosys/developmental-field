// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// Progress page "Wie bereit bin ich?": headline + growth picture (bloom), map of all questions, today's plan,
// exam settings (date, format) and the optional name. Data only through /lernraum/shared/progress_state.js -> /lernraum/shared/store.js.
// Design: Kosslyn R1-R8 (one accent = the first plan step's button; colour = role: ok known, grow not yet).

import { applyStrings, currentLanguage, LANGUAGE_EVENT, loadStrings, t } from "/lernraum/shared/i18n.js";
import { applyFont, getPref, setPref } from "/lernraum/shared/prefs.js";
import { setExam } from "/lernraum/shared/store.js";
import { drawBloom } from "/lernraum/m/progress/bloom.js";
import { readyGate } from "/lernraum/m/progress/ready_gate.js";
import { daysUntil, milestonesReached, planFor, readinessView } from "/lernraum/shared/plan_logic.js";
import { loadState } from "/lernraum/shared/progress_state.js";
import { masteryLevel } from "/lernraum/shared/store.js";

const FORMATS = ["oral", "written_open", "multiple_choice", "mixed"];
const view = document.getElementById("view");
let state;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function section(className, titleKey) {
  const node = element("section", `card block ${className}`);
  if (titleKey) {
    const heading = element("h2", "", t(titleKey));
    heading.id = `${className}-title`;
    node.setAttribute("aria-labelledby", heading.id);
    node.append(heading);
  }
  return node;
}

function examLine() {
  const date = state.exam?.exam_date;
  const days = daysUntil(date);
  if (days === null || days < 0) return null;
  const [year, month, day] = date.split("-").map(Number);
  const long = new Date(year, month - 1, day).toLocaleDateString(currentLanguage(), { dateStyle: "long" });
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : "days";
  return t(`progress.exam_line.${when}`, { date: long, n: days });
}

/** D4: "bereit" only at >= 95 % plus a Probeprüfung in the last 24 h; before that a calm invitation (S4 R29). */
function gate() {
  return readyGate(readinessView(state.readiness).ready, getPref("last_mock_at"));
}

function drawHero() {
  const { percent } = readinessView(state.readiness);
  const stage = gate();
  const card = section("hero");
  const label = t({ ready: "progress.bloom_aria_ready", invite: "progress.bloom_aria_invite" }[stage] ?? "progress.bloom_aria", { n: percent });
  const text = element("div", "hero-text");
  const headline = element("p", "headline", { ready: t("progress.ready"), invite: t("progress.invite_headline") }[stage] ?? t("progress.percent", { n: percent }));
  text.append(headline, element("p", "how", t("progress.how")));
  if (stage === "invite") {
    const invite = element("p", "invite");
    invite.append(`${t("progress.invite_text")} `);
    const link = element("a", "", t("progress.invite_link"));
    link.href = "/lernraum/m/quiz/";
    invite.append(link);
    text.append(invite);
  }
  const reached = milestonesReached(state.readiness).filter((id) => id !== "ready" || stage === "ready");
  if (reached.length) {
    const list = element("ul", "milestones");
    list.setAttribute("aria-label", t("progress.milestones_aria"));
    for (const id of reached) list.append(element("li", "", t(`progress.milestone.${id}`)));
    text.append(list);
  }
  card.append(drawBloom(state.readiness, label), text);
  return card;
}

function stepNode(step, first) {
  const item = element("li", "step");
  item.append(element("span", "step-text", t(`progress.plan.${step.id}`)));
  if (step.href) {
    const link = element("a", first ? "button primary" : "button quiet", t(`progress.plan_short.${step.id}`));
    link.href = step.href;
    item.append(link);
  }
  return item;
}

function drawPlan() {
  const card = section("plan", "progress.plan_title");
  const line = examLine();
  if (line) card.append(element("p", "exam-line", line));
  card.append(element("p", "lead", t("progress.plan_lead")));
  const days = daysUntil(state.exam?.exam_date);
  const steps = planFor(days, { readiness: gate() === "invite" ? 0 : state.readiness }); // the light plan belongs to "bereit"
  const firstLinked = steps.findIndex((step) => step.href);
  const list = element("ol", "steps");
  steps.forEach((step, index) => list.append(stepNode(step, index === firstLinked)));
  card.append(list, element("p", "worry", t("progress.worry")));
  return card;
}

function groupedByArea() {
  const known = new Set(state.catalog.areas.map((area) => area.id));
  const groups = state.catalog.areas.map((area) => ({ title: area.title, questions: state.catalog.questions.filter((q) => q.area === area.id) }));
  const rest = state.catalog.questions.filter((q) => !known.has(q.area));
  if (rest.length) groups.push({ title: t("progress.area_other"), questions: rest });
  return groups.filter((group) => group.questions.length);
}

function cellNode(question, caption) {
  const status = masteryLevel(state.mastery[question.id]);
  const label = t("progress.cell_label", { number: question.number ?? question.id, text: question.text, state: t(`progress.state.${status}`) });
  const cell = element("a", `cell ${status}`, question.number ?? question.id);
  cell.href = `/lernraum/m/study/?q=${encodeURIComponent(question.id)}`;
  cell.setAttribute("aria-label", label);
  cell.title = label;
  const show = () => { caption.textContent = label; };
  const hide = () => { caption.textContent = t("progress.map_hint"); };
  cell.addEventListener("mouseenter", show);
  cell.addEventListener("focus", show);
  cell.addEventListener("mouseleave", hide);
  cell.addEventListener("blur", hide);
  return cell;
}

function drawMap() {
  const card = section("map", "progress.map_title");
  const caption = element("p", "caption", t("progress.map_hint"));
  const legend = element("ul", "legend");
  legend.setAttribute("aria-label", t("progress.legend_aria"));
  for (const status of ["open", "once", "solid"]) {
    const item = element("li", "", t(`progress.state.${status}`));
    item.prepend(element("span", `swatch ${status}`));
    legend.append(item);
  }
  card.append(legend);
  for (const group of groupedByArea()) {
    const row = element("div", "area");
    row.append(element("h3", "", group.title));
    const cells = element("div", "cells");
    group.questions.forEach((question) => cells.append(cellNode(question, caption)));
    row.append(cells);
    card.append(row);
  }
  card.append(caption);
  return card;
}

function field(labelKey, control) {
  const wrapper = element("div", "field");
  const label = element("label", "", t(labelKey));
  label.htmlFor = control.id;
  wrapper.append(label, control);
  return wrapper;
}

function drawSettings() {
  const card = section("settings", "progress.settings_title");
  const status = element("p", "status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const say = (key) => { status.textContent = t(key); };

  card.append(element("p", "lead", t("progress.exam_lead")));
  const date = element("input");
  date.type = "date";
  date.id = "exam-date";
  date.value = state.exam?.exam_date ?? "";
  const format = element("select");
  format.id = "exam-format";
  for (const value of ["", ...FORMATS]) {
    const option = element("option", "", t(`progress.format.${value || "unknown"}`));
    option.value = value;
    option.selected = (state.exam?.exam_format ?? "") === value;
    format.append(option);
  }
  const saveExam = async () => {
    try {
      state.exam = await setExam({ exam_date: date.value || null, exam_format: format.value || null });
      say("progress.saved");
      document.querySelector(".plan")?.replaceWith(drawPlan());
    } catch (error) {
      console.error("Exam:", error);
      say("progress.save_failed");
    }
  };
  date.addEventListener("change", saveExam);
  format.addEventListener("change", saveExam);

  const name = element("input");
  name.type = "text";
  name.id = "name";
  name.autocomplete = "given-name";
  name.maxLength = 40;
  name.value = getPref("name", "");
  name.addEventListener("change", () => { setPref("name", name.value.trim() || null); say("progress.saved"); });
  card.append(field("progress.date_label", date), field("progress.format_label", format), field("progress.name_label", name), status);
  return card;
}

function drawEmpty() {
  const card = section("empty", "progress.empty_title");
  card.append(element("p", "lead", t("progress.empty_text")));
  if (!state.isStatic) {
    const link = element("a", "button primary", t("progress.empty_link"));
    link.href = "/lernraum/m/intake/";
    card.append(link);
  }
  return card;
}

function draw() {
  const hasQuestions = state.catalog.questions.length > 0;
  view.replaceChildren(...(hasQuestions ? [drawHero(), drawPlan(), drawMap()] : [drawEmpty()]), drawSettings());
}

await loadStrings("/lernraum/m/progress/");
await loadStrings("/lernraum/shared/");
applyStrings();
applyFont().catch((error) => console.error("Font:", error));
state = await loadState();
draw();
window.addEventListener(LANGUAGE_EVENT, draw);
