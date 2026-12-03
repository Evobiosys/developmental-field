// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Cards page: start (what is ready), session (front, turn over, self-rating), end (process summary), deck (all cards).
// Study content only through /lernraum/shared/store.js (works in static mode). Scheduling and queue logic: cards_logic.js.
// Design: one calm card, one primary action per view (Kosslyn R1-R8); learning science rule numbers in cards_logic.js.

import { applyStrings, LANGUAGE_EVENT, loadStrings, t } from "/lernraum/shared/i18n.js";
import { plainText, renderInline } from "/lernraum/shared/markup.js";
import { addProgress, getCatalog, getProgress, getUnit, listUnits } from "/lernraum/shared/store.js";
import {
  collectCards, createSession, dueOrder, latestRating, nextDueAt, parseCloze, relativeTime, summary,
} from "./cards_logic.js";

const app = document.getElementById("app");
const live = document.getElementById("live");
const state = { catalog: null, units: [], events: [], view: "start", focusQuestion: null, session: null, stage: "front", error: null };

// ---------- small helpers ----------

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, onClick) {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function link(label, href, className) {
  const node = element("a", className, label);
  node.href = href;
  return node;
}

const plural = (key, n) => t(`${key}_${n === 1 ? "one" : "other"}`, { n });
const allCards = (scope = {}) => collectCards(state.units, { catalog: state.catalog, ...scope });
const questionById = (id) => state.catalog.questions.find((question) => question.id === id);

/** Card text as plain words for lists and aria: blanks become an ellipsis. */
function plainFront(card) {
  if (card.kind !== "cloze") return plainText(card.front);
  return parseCloze(card.front).map((part) => (part.type === "blank" ? "…" : plainText(part.text))).join("");
}

function plainBack(card) {
  if (card.kind !== "cloze") return plainText(card.back);
  return parseCloze(card.front).filter((part) => part.type === "blank").map((part) => part.text).join(", ");
}

/** Front or back of a card as DOM. Cloze blanks are soft underlined gaps; revealed = the answer sits in the gap. */
function cardText(card, text, revealed) {
  const box = element("div", "card-text");
  if (card.kind !== "cloze" || text !== card.front) {
    box.append(renderInline(text));
    return box;
  }
  for (const part of parseCloze(text)) {
    if (part.type === "text") {
      box.append(renderInline(part.text));
      continue;
    }
    const gap = element("span", revealed ? "gap is-revealed" : "gap", revealed ? part.text : "");
    if (!revealed) {
      gap.setAttribute("role", "img");
      gap.setAttribute("aria-label", t("cards.gap"));
    }
    box.append(gap);
  }
  return box;
}

function announce(text) {
  live.textContent = text;
}

function show(view) {
  state.view = view;
  render();
}

// ---------- start ----------

function readyLine(n) {
  return plural("cards.ready", n);
}

function startSession(cards) {
  state.session = createSession(cards);
  state.stage = "front";
  show("session");
}

function startScope(scope) {
  startSession(dueOrder(allCards(scope), state.events, Date.now()));
}

function areaRows(due) {
  const list = element("ul", "area-list");
  for (const area of state.catalog.areas) {
    const count = due.filter((card) => card.area === area.id).length;
    if (!allCards({ area: area.id }).length) continue;
    const row = element("li", "area-row");
    const start = button(t("cards.area_start"), "button quiet", () => startScope({ area: area.id }));
    start.setAttribute("aria-label", t("cards.area_start_aria", { title: area.title }));
    start.disabled = count === 0;
    row.append(element("span", "area-title", area.title), element("span", count ? "pill grow" : "pill", t("cards.area_ready", { n: count })), start);
    list.append(row);
  }
  return list;
}

function questionPicker(due) {
  const wrap = element("div", "question-picker");
  const select = element("select");
  select.id = "question-select";
  const label = element("label", "", t("cards.question_label"));
  label.htmlFor = select.id;
  for (const unit of state.units.filter((candidate) => candidate.cards?.length)) {
    const number = questionById(unit.id)?.number ?? unit.id;
    const n = due.filter((card) => card.question === unit.id).length;
    const option = element("option", "", t("cards.question_option", { number, text: unit.question, n }));
    option.value = unit.id;
    option.selected = unit.id === state.focusQuestion;
    select.append(option);
  }
  const start = button(t("cards.area_start"), "button quiet", () => startScope({ q: select.value }));
  wrap.append(label, select, start);
  return wrap;
}

function nothingDue(cards) {
  const box = element("section", "card start-box");
  box.append(element("p", "invite", t("cards.nothing_due")), element("p", "lead", t("cards.nothing_due_hint")));
  const next = nextDueAt(cards, state.events, Date.now());
  if (next !== null) {
    const { unit, n } = relativeTime(next - Date.now());
    box.append(element("p", "", t("cards.next_due", { when: plural(`cards.in_${unit}`, n) })));
  }
  box.append(button(t("cards.repeat_anyway"), "button", () => startSession(dueOrder(cards, [], Date.now()))));
  return box;
}

function renderStart() {
  const cards = allCards();
  if (!cards.length) {
    const box = element("section", "card start-box");
    box.append(element("p", "invite", t("cards.empty_title")), element("p", "lead", t("cards.empty_hint")), link(t("cards.to_intake"), "/lernraum/m/intake/", "button"));
    return [box];
  }
  const due = dueOrder(cards, state.events, Date.now());
  const parts = [];
  if (!due.length) {
    parts.push(nothingDue(cards));
  } else {
    const focus = state.focusQuestion && due.filter((card) => card.question === state.focusQuestion);
    const head = element("section", "card start-box");
    head.append(element("p", "invite", readyLine(due.length)), element("p", "lead", t("cards.ready_lead")));
    if (focus?.length) {
      head.append(element("p", "focus-line", t("cards.focus_line", { text: focus[0].questionText })));
      head.append(button(t("cards.start_question"), "button primary", () => startScope({ q: state.focusQuestion })));
      head.append(button(t("cards.start_all_instead"), "button quiet", () => { state.focusQuestion = null; render(); }));
    } else {
      head.append(button(t("cards.start_all", { n: due.length }), "button primary", () => startSession(due)));
    }
    const part = element("section", "part");
    part.append(element("h2", "", t("cards.part_title")), areaRows(due), questionPicker(due));
    parts.push(head, part);
  }
  parts.push(button(t("cards.deck_link"), "button quiet deck-link", () => show("deck")));
  return parts;
}

// ---------- session ----------

function progressBar(session) {
  const { seen, total } = session.progress();
  const bar = element("div", "session-bar");
  const meter = element("div", "meter");
  meter.setAttribute("role", "progressbar");
  meter.setAttribute("aria-label", t("cards.progress_aria"));
  meter.setAttribute("aria-valuemin", "0");
  meter.setAttribute("aria-valuemax", String(total));
  meter.setAttribute("aria-valuenow", String(seen));
  const fill = element("span");
  fill.style.width = `${total ? (seen / total) * 100 : 0}%`;
  meter.append(fill);
  bar.append(element("span", "session-count", t("cards.progress", { seen, total })), meter,
    button(t("cards.stop"), "button quiet", () => show("end")));
  return bar;
}

function ratingRow() {
  const row = element("div", "rating");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("cards.rate_prompt"));
  for (let rating = 0; rating <= 3; rating += 1) {
    const choice = element("button");
    choice.type = "button";
    choice.dataset.rating = String(rating);
    choice.setAttribute("aria-keyshortcuts", String(rating + 1));
    choice.append(element("span", "key", String(rating + 1)), element("span", "", t(`cards.rating_${rating}`)));
    choice.addEventListener("click", () => rate(rating));
    row.append(choice);
  }
  return row;
}

function frontStage() {
  const write = element("div", "write");
  const area = element("textarea");
  area.id = "own-words";
  area.rows = 2;
  const label = element("label", "", t("cards.write_label"));
  label.htmlFor = area.id;
  area.setAttribute("aria-describedby", "own-words-hint");
  const hint = element("p", "hint", t("cards.write_hint"));
  hint.id = "own-words-hint";
  write.append(label, area, hint);
  const flipRow = element("div", "flip-row");
  flipRow.append(button(t("cards.flip"), "button primary", flipCard), element("span", "hint", t("cards.flip_hint")));
  return [write, flipRow];
}

function backStage(card) {
  const parts = [element("hr", "divider")];
  if (card.kind !== "cloze" || (card.back && card.back !== plainBack(card))) {
    const back = cardText(card, card.back, true);
    back.classList.add("is-answer");
    parts.push(back);
  }
  parts.push(link(t("cards.read_script"), `/lernraum/m/study/?q=${encodeURIComponent(card.question)}`, "script-link"));
  const rating = element("div", "rating-block");
  rating.append(element("p", "hint", `${t("cards.rate_prompt")} · ${t("cards.rating_keys")}`), ratingRow());
  parts.push(rating);
  return parts;
}

function renderSession() {
  const card = state.session.current();
  const wrap = element("div", "session");
  const box = element("section", "card flashcard");
  box.tabIndex = -1;
  box.setAttribute("aria-label", t("cards.card_aria"));
  box.append(element("p", "about", t("cards.about_question", { text: card.questionText })), cardText(card, card.front, state.stage === "back"));
  box.append(...(state.stage === "front" ? frontStage() : backStage(card)));
  wrap.append(progressBar(state.session), box);
  return [wrap];
}

function focusCard() {
  document.querySelector(".flashcard")?.focus({ preventScroll: true });
}

function flipCard() {
  if (state.view !== "session" || state.stage !== "front") return;
  state.stage = "back";
  render();
  focusCard();
}

let saving = false;
async function rate(rating) {
  if (saving || state.view !== "session" || state.stage !== "back") return;
  saving = true;
  const card = state.session.current();
  try {
    state.events.push(await addProgress(card.id, rating));
  } catch {
    announce(t("cards.save_failed"));
    saving = false;
    return;
  }
  saving = false;
  state.session.rate(rating);
  state.stage = "front";
  if (state.session.finished()) {
    show("end");
  } else {
    render();
    focusCard();
  }
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || state.view !== "session") return;
  if (event.target.closest?.("textarea, input, select, button, a")) return; // those keep their own keys
  if (event.key === " " && state.stage === "front") {
    event.preventDefault();
    flipCard();
  } else if (/^[1-4]$/.test(event.key) && state.stage === "back") {
    rate(Number(event.key) - 1);
  }
});

// ---------- end ----------

function endText(result) {
  const lines = [element("p", "invite", t("cards.end_heading")), element("p", "", plural("cards.end_effort", result.reviews))];
  const back = result.comingBack.length;
  lines.push(element("p", "end-line", back ? t("cards.end_line", { remembered: result.remembered, total: result.total, back }) : t("cards.end_line_all", { total: result.total })));
  if (result.recovered) lines.push(element("p", "", t("cards.end_recovered", { n: result.recovered })));
  return lines;
}

function renderEnd() {
  const result = summary(state.session?.log() ?? []);
  if (!result.total) {
    state.view = "start";
    return renderStart();
  }
  const box = element("section", "card start-box");
  box.append(...endText(result));
  const parts = [box];
  if (result.comingBack.length) {
    const again = element("section", "part");
    const list = element("ul", "again-list");
    for (const id of result.comingBack) list.append(element("li", "", plainFront(allCards().find((card) => card.id === id))));
    again.append(element("h2", "", t("cards.comes_back")), element("p", "hint", t("cards.comes_back_hint")), list);
    parts.push(again);
  }
  const next = element("div", "end-links");
  next.append(link(t("cards.to_quiz"), "/lernraum/m/quiz/", "button primary"), link(t("cards.to_progress"), "/lernraum/m/progress/", "button quiet"),
    button(t("cards.back_to_start"), "button quiet", () => { state.session = null; show("start"); }));
  parts.push(next);
  return parts;
}

// ---------- deck ----------

function deckRow(card) {
  const rating = latestRating(card.id, state.events);
  const row = element("li", "deck-row");
  const front = element("div", "deck-side");
  front.append(element("span", "side-label", t("cards.deck_front")), cardText(card, card.front, false));
  const back = element("div", "deck-side");
  back.append(element("span", "side-label", t("cards.deck_back")), cardText(card, card.kind === "cloze" ? card.front : card.back, true));
  const pill = element("span", rating === null ? "pill" : `pill ${rating >= 2 ? "ok" : "grow"}`, rating === null ? t("cards.unrated") : t(`cards.rating_${rating}`));
  row.append(front, back, pill);
  return row;
}

function renderDeck() {
  const parts = [element("h2", "", t("cards.deck_heading")), element("p", "lead", t("cards.deck_lead"))];
  for (const unit of state.units.filter((candidate) => candidate.cards?.length)) {
    const group = element("section", "deck-group");
    const list = element("ul", "deck-list");
    list.append(...allCards({ q: unit.id }).map(deckRow));
    group.append(element("h3", "", unit.question), list);
    parts.push(group);
  }
  parts.push(button(t("cards.deck_close"), "button", () => show("start")));
  return parts;
}

// ---------- page ----------

function render() {
  const views = { start: renderStart, session: renderSession, end: renderEnd, deck: renderDeck };
  const parts = state.error ? [element("p", "lead", t("cards.load_failed", { error: state.error }))] : views[state.view]();
  app.replaceChildren(...parts);
  if (state.view === "session") announce(state.stage === "back" ? `${t("cards.answer")}: ${plainBack(state.session.current())}` : plainFront(state.session.current()));
}

async function load() {
  const [catalog, list, progress] = await Promise.all([getCatalog(), listUnits(), getProgress()]);
  const units = await Promise.all(list.map((entry) => getUnit(entry.id)));
  Object.assign(state, { catalog, units: units.filter(Boolean), events: progress.events });
  const wanted = new URLSearchParams(location.search).get("q");
  if (state.units.some((unit) => unit.id === wanted && unit.cards?.length)) state.focusQuestion = wanted;
}

window.addEventListener(LANGUAGE_EVENT, () => { if (!state.error) render(); });
await loadStrings("/lernraum/m/cards/");
applyStrings();
try {
  await load();
} catch (error) {
  state.error = error.message;
}
render();
