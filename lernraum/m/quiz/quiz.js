// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Quiz page: start screen (three ways to practise) -> one task at a time -> closing summary.
// Study content only through /lernraum/shared/store.js (works in server and static mode). Pure logic: quiz_logic.js.
// Learning-science choices (docs/LEARNING_SCIENCE.txt):
//   R15/R17 retrieval first, feedback after every answer | R24 interleaved order (quiz_logic.js)
//   R28 teach-back: explain aloud before the model answer appears | R29/R30 honest, process-focused closing words.
// Views are rebuilt from `state` (render), so a language switch redraws everything in place.

import { renderInline } from "/lernraum/shared/markup.js";
import { LANGUAGE_EVENT, applyStrings, loadStrings, t } from "/lernraum/shared/i18n.js";
import { addProgress, getCatalog, getExam, getProgress, getUnit, itemScore, listUnits } from "/lernraum/shared/store.js";
import { buildRound, gradeChoice, markMockFinished, ratingFromPoints, summarize } from "./quiz_logic.js";
import { setPref } from "/lernraum/shared/prefs.js";

const stage = document.getElementById("stage");
const MODES = ["oral", "quick", "mock"];
const RECOMMENDED = { oral: "oral", written_open: "oral", multiple_choice: "quick", mixed: "mock" };
const ROUND_SIZE = { oral: 10, quick: 10, mock: 5 };
const FOLLOW_UPS = 3;

const state = {
  exam: null, catalog: null, units: [], events: [], q: null,
  screen: "start", mode: null, round: [], index: 0, phase: "ask", ratings: {},
  notes: "", covered: new Set(), chosen: null, picked: [], timer: { running: false, startedAt: 0, elapsed: 0 },
};
let timerHandle = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, onClick) {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** Heading or line that receives focus after a step, so screen readers announce what is new. */
function focusTarget(node) {
  node.tabIndex = -1;
  node.dataset.focus = "";
  return node;
}

const questionOf = (id) => state.catalog.questions.find((question) => question.id === id);
const currentItem = () => state.round[state.index];
const roundFor = (mode) => buildRound(state.units, state.catalog, state.events, {
  mode, count: ROUND_SIZE[mode], q: state.q, format: state.exam.exam_format, random: Math.random,
  scoreOf: (id) => itemScore(state.events, id), // the derived mastery decides what comes first (R21)
});

// ---------- start ----------

function formatLine(recommended) {
  const line = el("p", "meta");
  const format = state.exam.exam_format;
  line.append(format
    ? t("quiz.format_set", { format: t(`quiz.format_${format}`), mode: t(`quiz.mode_${recommended}_title`) })
    : t("quiz.format_unset"), " ");
  const link = el("a", "", t("quiz.format_link"));
  link.href = "../progress/";
  line.append(link);
  return line;
}

function focusLine() {
  const line = el("p", "meta", `${t("quiz.focus_q", { number: questionOf(state.q).number })} `);
  const link = el("a", "", t("quiz.focus_all"));
  link.href = location.pathname;
  line.append(link);
  return line;
}

function modeCard(mode, count, primary) {
  const card = el("section", "card mode-card");
  card.setAttribute("aria-labelledby", `mode-${mode}`);
  const title = el("h2", "", t(`quiz.mode_${mode}_title`));
  title.id = `mode-${mode}`;
  const meta = el("div", "meta-row");
  meta.append(el("span", "pill", count ? t("quiz.mode_count", { n: count }) : t("quiz.mode_none")));
  const start = button(t("quiz.start"), primary ? "button primary" : "button", () => startRound(mode));
  start.disabled = count === 0;
  start.setAttribute("aria-describedby", `mode-${mode}`);
  card.append(title, el("p", "mode-text", t(`quiz.mode_${mode}_text`)), meta, start);
  return card;
}

function startView() {
  const counts = Object.fromEntries(MODES.map((mode) => [mode, roundFor(mode).length]));
  const view = el("div", "stack");
  if (!MODES.some((mode) => counts[mode])) {
    view.append(el("p", "lead", t("quiz.empty")));
    return view;
  }
  const wanted = RECOMMENDED[state.exam.exam_format] ?? "oral";
  const recommended = counts[wanted] ? wanted : MODES.find((mode) => counts[mode]);
  const grid = el("div", "mode-grid");
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", t("quiz.modes_aria"));
  grid.append(...MODES.map((mode) => modeCard(mode, counts[mode], mode === recommended)));
  view.append(el("p", "lead", t("quiz.lead")), formatLine(recommended));
  if (state.q) view.append(focusLine());
  view.append(grid);
  return view;
}

function startRound(mode) {
  state.mode = mode;
  state.round = roundFor(mode);
  state.index = 0;
  state.ratings = {};
  state.screen = "item";
  resetItem();
  render();
}

// ---------- one task ----------

function resetItem() {
  clearInterval(timerHandle);
  Object.assign(state, { phase: "ask", notes: "", covered: new Set(), chosen: null, picked: [], timer: { running: false, startedAt: 0, elapsed: 0 } });
}

function itemHead(item) {
  const head = el("div");
  const number = questionOf(item.q)?.number ?? "";
  head.append(el("p", "meta", `${t("quiz.progress", { n: state.index + 1, total: state.round.length })} · ${t("quiz.question_label", { number })}`));
  const prompt = el("h2", "prompt");
  if (state.phase === "ask") focusTarget(prompt); // later phases focus their own new content
  prompt.append(renderInline(item.prompt));
  head.append(prompt);
  return head;
}

function nextButton() {
  const last = state.index + 1 >= state.round.length;
  return button(t(last ? "quiz.finish" : "quiz.next"), "button primary", () => {
    state.index += 1;
    if (state.index >= state.round.length) {
      state.screen = "summary";
      markMockFinished(state.mode, new Date(), setPref); // D4: the progress page says "bereit" only after a Probeprüfung
    }
    resetItem();
    render();
  });
}

function setStatus(text, tone) {
  const line = document.getElementById("status");
  line.textContent = text;
  line.className = `status${tone ? ` is-${tone}` : ""}`;
}

/** Saves a rating; on failure the round goes on and the calm note stays visible. */
async function saveRating(item, rating) {
  try {
    state.events.push(await addProgress(item.id, rating));
    return true;
  } catch (error) {
    console.error("Progress:", error);
    setStatus(t("quiz.save_failed"));
    return false;
  }
}

// -- open items: teach-back (R28)

const formatTime = (ms) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const timerElapsed = () => state.timer.elapsed + (state.timer.running ? Date.now() - state.timer.startedAt : 0);

function timerRow() {
  const row = el("div", "timer-row");
  const text = el("span", "meta", t("quiz.timer_text", { time: formatTime(timerElapsed()) }));
  text.id = "timer-text";
  const toggle = button(t(state.timer.running ? "quiz.timer_stop" : "quiz.timer_start"), "button quiet", () => {
    const timer = state.timer;
    if (timer.running) timer.elapsed += Date.now() - timer.startedAt;
    else timer.startedAt = Date.now();
    timer.running = !timer.running;
    clearInterval(timerHandle);
    if (timer.running) timerHandle = setInterval(() => { document.getElementById("timer-text").textContent = t("quiz.timer_text", { time: formatTime(timerElapsed()) }); }, 1000);
    toggle.textContent = t(timer.running ? "quiz.timer_stop" : "quiz.timer_start");
  });
  row.append(toggle, text);
  return row;
}

function notesField() {
  const wrap = el("div");
  const label = el("label", "field", t("quiz.notes_label"));
  label.htmlFor = "notes";
  const area = el("textarea");
  area.id = "notes";
  area.value = state.notes;
  area.addEventListener("input", () => { state.notes = area.value; });
  wrap.append(label, area);
  return wrap;
}

function paintRating(row) {
  for (const choice of row.querySelectorAll("button")) choice.setAttribute("aria-pressed", String(Number(choice.dataset.rating) === state.chosen));
  document.getElementById("save").disabled = state.chosen === null;
}

function ratingRow() {
  const row = el("div", "rating");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("quiz.rating_title"));
  for (let rating = 0; rating <= 3; rating += 1) {
    const choice = button(t(`quiz.rating_${rating}`), "", () => { state.chosen = rating; paintRating(row); });
    choice.dataset.rating = String(rating);
    row.append(choice);
  }
  return row;
}

function checklist(item, row) {
  const group = el("fieldset");
  group.append(el("legend", "", t("quiz.checklist")));
  item.points.forEach((point, index) => {
    const label = el("label", "check");
    const box = el("input");
    box.type = "checkbox";
    box.checked = state.covered.has(index);
    box.addEventListener("change", () => {
      box.checked ? state.covered.add(index) : state.covered.delete(index);
      state.chosen = ratingFromPoints(state.covered.size, item.points.length);
      paintRating(row);
    });
    const text = el("span");
    text.append(renderInline(point));
    label.append(box, text);
    group.append(label);
  });
  return group;
}

function revealedPart(item) {
  const part = document.createDocumentFragment();
  if (state.notes.trim()) {
    const notes = el("div", "answer-box");
    notes.append(el("h3", "", t("quiz.notes_shown")), el("p", "", state.notes));
    part.append(notes);
  }
  const answer = el("div", "answer-box");
  const heading = focusTarget(el("h3", "", t("quiz.model_answer")));
  const body = el("p");
  body.append(renderInline(item.answer));
  answer.append(heading, body);
  const row = ratingRow();
  const save = button(t("quiz.save"), "button primary", async () => {
    save.disabled = true;
    if (await saveRating(item, state.chosen)) {
      state.ratings[item.id] = state.chosen;
      state.phase = "saved";
      render();
    } else {
      save.disabled = false;
    }
  });
  save.id = "save";
  save.disabled = true;
  const status = el("p", "status");
  status.id = "status";
  part.append(answer);
  if (item.points.length) part.append(checklist(item, row));
  else part.append(el("p", "meta", t("quiz.rating_hint")));
  part.append(el("h3", "", t("quiz.rating_title")), row, status, save);
  return part;
}

function savedPart(item) {
  const part = document.createDocumentFragment();
  const status = focusTarget(el("p", "status is-ok", t("quiz.saved", { rating: t(`quiz.rating_${state.ratings[item.id]}`) })));
  status.id = "status";
  status.setAttribute("role", "status");
  const followUp = el("p", "invite-line", `${t("quiz.followup_lead")} ${t(`quiz.followup_${(state.index % FOLLOW_UPS) + 1}`)}`);
  part.append(status, followUp, nextButton());
  return part;
}

function openView(item) {
  const view = el("div", "stack");
  view.append(itemHead(item));
  if (state.phase === "ask") {
    const reveal = button(t("quiz.reveal"), "button primary", () => {
      clearInterval(timerHandle);
      state.timer.running = false;
      state.phase = "revealed";
      render();
    });
    view.append(el("p", "invite-line", t("quiz.oral_invite")), timerRow(), notesField(), reveal);
  } else {
    view.append(state.phase === "revealed" ? revealedPart(item) : savedPart(item));
  }
  return view;
}

// -- choice items: quick questions

function choiceStatus(item, right) {
  const answers = item.correct.map((index) => item.options[index]).join(", ");
  const status = focusTarget(el("p", `status ${right ? "is-ok" : "is-grow"}`, right ? t("quiz.right") : t("quiz.wrong", { answer: answers })));
  status.id = "status";
  status.setAttribute("role", "status");
  const explanation = el("p");
  explanation.append(renderInline(item.answer));
  return [status, explanation];
}

async function answerChoice(item) {
  const right = gradeChoice(item, state.picked);
  state.ratings[item.id] = right ? 3 : 0;
  state.phase = "answered";
  render();
  await saveRating(item, state.ratings[item.id]);
}

function optionButton(item, index, multi) {
  const answered = state.phase === "answered";
  const isRight = item.correct.includes(index);
  const picked = state.picked.includes(index);
  const choice = button("", `option${answered && isRight ? " is-correct" : ""}${answered && picked && !isRight ? " is-picked-wrong" : ""}`, () => {
    state.picked = multi ? (state.picked.includes(index) ? state.picked.filter((entry) => entry !== index) : [...state.picked, index]) : [index];
    if (!multi) answerChoice(item);
    else {
      choice.setAttribute("aria-pressed", String(state.picked.includes(index)));
      document.getElementById("check").disabled = state.picked.length === 0;
    }
  });
  choice.append(el("span", "", item.options[index]));
  if (answered && isRight) choice.append(el("span", "option-mark", t("quiz.mark_correct")));
  else if (answered && picked) choice.append(el("span", "option-mark", t("quiz.mark_picked")));
  if (multi && !answered) choice.setAttribute("aria-pressed", String(picked));
  choice.disabled = answered;
  return choice;
}

function choiceView(item) {
  const multi = item.correct.length > 1;
  const view = el("div", "stack");
  const options = el("div", "options");
  options.setAttribute("role", "group");
  options.setAttribute("aria-label", t(multi ? "quiz.choose_many" : "quiz.choose_one"));
  options.append(...item.options.map((_, index) => optionButton(item, index, multi)));
  view.append(itemHead(item), el("p", "meta", t(multi ? "quiz.choose_many" : "quiz.choose_one")), options);
  if (state.phase === "answered") view.append(...choiceStatus(item, state.ratings[item.id] === 3), nextButton());
  else if (multi) {
    const check = button(t("quiz.check"), "button primary", () => answerChoice(item));
    check.id = "check";
    check.disabled = state.picked.length === 0;
    view.append(check);
  }
  return view;
}

// ---------- summary ----------

function summaryRow(row) {
  const item = el("li", "summary-row");
  const label = el("span", "summary-q", `${t("quiz.question_label", { number: questionOf(row.q).number })} · ${questionOf(row.q).text}`);
  const right = el("span");
  right.append(el("span", `pill ${row.sure === row.total ? "ok" : "grow"}`, t("quiz.summary_row", row)));
  if (row.sure < row.total) {
    const link = el("a", "", t("quiz.look_again"));
    link.href = `../study/?q=${encodeURIComponent(row.q)}`;
    right.append(" ", link);
  }
  item.append(label, right);
  return item;
}

function summaryView() {
  const result = summarize(state.round, state.ratings);
  const view = el("div", "stack");
  const heading = focusTarget(el("h2", "", t("quiz.summary_heading")));
  const count = result.sure === result.total
    ? t("quiz.summary_all", result)
    : t("quiz.summary_count", { ...result, again: result.total - result.sure });
  const list = el("ul", "summary-list");
  list.append(...result.questions.map(summaryRow));
  const actions = el("div", "actions");
  actions.append(button(t("quiz.another_round"), "button primary", () => startRound(state.mode)),
    button(t("quiz.back"), "button quiet", () => { state.screen = "start"; render(); }));
  view.append(heading, el("p", "", t("quiz.summary_effort", result)), el("p", "invite-line", count),
    el("h3", "", t("quiz.summary_by_question")), list, el("p", "", t("quiz.summary_note")), actions);
  return view;
}

// ---------- page ----------

function render() {
  const item = currentItem();
  const view = state.screen === "start" ? startView()
    : state.screen === "summary" ? summaryView()
      : item.kind === "open" ? openView(item) : choiceView(item);
  stage.replaceChildren(view);
  stage.querySelector("[data-focus]")?.focus({ preventScroll: false });
  applyStrings();
}

async function load() {
  await loadStrings("/lernraum/m/quiz/");
  applyStrings();
  const [exam, catalog, listed, progress] = await Promise.all([getExam(), getCatalog(), listUnits(), getProgress()]);
  const units = (await Promise.all(listed.map((entry) => getUnit(entry.id)))).filter(Boolean);
  const wanted = new URLSearchParams(location.search).get("q");
  Object.assign(state, { exam, catalog, units, events: progress.events, q: catalog.questions.some((question) => question.id === wanted) ? wanted : null });
}

load().then(render, (error) => {
  console.error("Quiz:", error);
  stage.replaceChildren(el("p", "lead", t("quiz.load_failed")));
});
window.addEventListener(LANGUAGE_EVENT, () => { if (state.catalog) render(); });
