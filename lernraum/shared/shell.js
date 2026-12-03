// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// Start page logic: top bar, greeting (with the name if the learner gave one), readiness + the ONE next step, one card per module
// that has a page (texts: strings.<lang>.json in web/shared/). The next step comes from /lernraum/shared/plan_logic.js and
// /lernraum/shared/progress_state.js (shared, so no module import); it is shown only when the progress module is installed,
// because its step texts (progress.plan.*) and the "more" link belong to that module.

import { LANGUAGE_EVENT, t } from "/lernraum/shared/i18n.js";
import { moduleText, renderTopbar } from "/lernraum/shared/nav.js";
import * as logic from "/lernraum/shared/plan_logic.js";
import { getPref, PREFS_EVENT } from "/lernraum/shared/prefs.js";
import { loadState } from "/lernraum/shared/progress_state.js";
import { readinessStage } from "/lernraum/shared/ready_gate.js";
import { getExam, isStaticMode } from "/lernraum/shared/store.js";

const SOURCE_URL = "https://github.com/Evobiosys/lernraum";

const grid = document.getElementById("modules");
const next = document.getElementById("next");
const greeting = document.getElementById("greeting");
const demoNote = document.getElementById("demo-note");
// The line is true only for the DEMO exam (pipeline/demo/make_demo.py, id "demo"); a learner's own static export must not call itself example content.
const isDemo = (await isStaticMode()) && (await getExam().catch(() => null))?.id === "demo";
const modules = await renderTopbar(document.querySelector("[data-topbar]"));
let progress = null; // {state, logic} once the progress numbers are loaded

function drawGreeting() {
  const name = String(getPref("name", "") ?? "").trim();
  greeting.textContent = name ? t("shell.greeting_name", { name }) : t("shell.greeting");
}

/** Static export of the demo exam only: say honestly what this is and where the source lives. */
function drawDemoNote() {
  if (!isDemo) return;
  const link = document.createElement("a");
  link.href = SOURCE_URL;
  link.rel = "noopener";
  link.textContent = t("shell.demo_source");
  demoNote.replaceChildren(`${t("shell.demo_note")} `, link);
  demoNote.hidden = false;
}

function drawCards() {
  const cards = modules.map((module) => {
    const card = document.createElement("a");
    card.className = "card module-card";
    card.href = module.entry;
    const title = document.createElement("h2");
    title.textContent = moduleText(module, "title");
    const text = document.createElement("p");
    text.textContent = moduleText(module, "description");
    card.append(title, text);
    return card;
  });
  grid.replaceChildren(...cards);
}

function paragraph(text, className) {
  const node = document.createElement("p");
  node.className = className;
  node.textContent = text;
  return node;
}

function button(label, href, className) {
  const link = document.createElement("a");
  link.className = className;
  link.href = href;
  link.textContent = label;
  return link;
}

function drawEmpty(isStatic) {
  const items = [paragraph(t(isStatic ? "shell.empty_static" : "shell.empty_text"), "step-text")];
  if (!isStatic) items.push(button(t("shell.empty_link"), "/lernraum/m/intake/", "button primary"));
  return items;
}

function drawNextStep() {
  if (!progress) return;
  const { state, logic } = progress;
  if (!state.catalog.questions.length) {
    next.replaceChildren(...drawEmpty(state.isStatic));
    next.hidden = false;
    return;
  }
  const { percent } = logic.readinessView(state.readiness);
  const stage = readinessStage(state.readiness, getPref("last_mock_at")); // D4: "bereit" only after a fresh Probeprüfung, same as the progress page
  const line = { ready: t("shell.readiness_ready"), invite: t("shell.readiness_invite") }[stage] ?? t("shell.readiness", { n: percent });
  const steps = logic.planFor(logic.daysUntil(state.exam?.exam_date), { readiness: state.readiness });
  const first = steps.find((step) => step.href) ?? steps[0];
  const items = [paragraph(line, "small-readiness"), paragraph(t("shell.next_title"), "next-title"), paragraph(t(`progress.plan.${first.id}`), "step-text")];
  if (first.href) items.push(button(t(`progress.plan_short.${first.id}`), first.href, "button primary"));
  items.push(button(t("shell.more_progress"), "/lernraum/m/progress/", "button quiet"));
  next.replaceChildren(...items);
  next.hidden = false;
}

async function loadProgress() {
  if (!modules.some((module) => module.name === "progress")) return;
  try {
    progress = { logic, state: await loadState() };
  } catch (error) {
    console.error("Progress:", error);
  }
}

function drawAll() {
  drawGreeting();
  drawDemoNote();
  drawCards();
  drawNextStep();
}

await loadProgress();
drawAll();
window.addEventListener(LANGUAGE_EVENT, drawAll);
window.addEventListener(PREFS_EVENT, drawGreeting);
