// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Pure logic of the flashcards (no DOM, node-tested: tests/js/cards.test.mjs).
//   collectCards(units, {catalog, q, area})  flat card list, each card knows its question and area
//   dueAt(card, events) / dueOrder(cards, events, now) / nextDueAt(cards, events, now)   what is ready, in which order
//   createSession(cards)                     the queue of one learning session with successive relearning
//   parseCloze(text), summary(log), relativeTime(ms), latestRating(item, events)
// Learning science (docs/LEARNING_SCIENCE.txt): R19-R21 spaced, expanding gaps and
// successive relearning; R24 interleaving; R26 cloze (generation); R30 process-focused feedback.

const MINUTE = 60 * 1000;
export const SESSION_GAP = 30 * MINUTE; // = web/shared/store.js SESSION_GAP_MS (tests/js/cards.test.mjs checks they agree)
const KNOWN = 2; // rating >= 2 counts as a success
/**
 * Gap after the n-th successful session (n = 1, 2, 3, 4+): expanding, still fine for a cram (R19-R21).
 * The first gap is never shorter than SESSION_GAP: a review sooner would fall into the same session, and the
 * derived mastery (docs/CONTENT_MODEL.txt) would not count it as the second session the learner worked for.
 */
export const INTERVALS = [SESSION_GAP, 120 * MINUTE, 24 * 60 * MINUTE, 72 * 60 * MINUTE];
export const MIN_OTHERS_BEFORE_RETURN = 3; // a missed card comes back after at least this many other cards
export const MAX_RETURNS = 3;
const BLANK = /\{\{c(\d+)::([^}]*)\}\}/g;

const time = (event) => Date.parse(event.at);

/** Cards of all units, each with `question`, `questionText` and `area`. filter: {catalog, q: question id, area: area id}. */
export function collectCards(units, { catalog, q, area } = {}) {
  const areaOf = new Map((catalog?.questions ?? []).map((question) => [question.id, question.area]));
  const cards = [];
  for (const unit of units) {
    for (const card of unit.cards ?? []) {
      cards.push({ ...card, question: unit.id, questionText: unit.question, area: areaOf.get(unit.id) ?? null });
    }
  }
  return cards.filter((card) => (!q || card.question === q) && (!area || card.area === area));
}

/** Rating of the newest event of an item, null when it has none. */
export function latestRating(item, events) {
  let newest = null;
  for (const event of events) {
    if (event.item === item && (!newest || !(time(event) < time(newest)))) newest = event;
  }
  return newest ? newest.rating : null;
}

/**
 * When the card is due, in ms since epoch; 0 = due now (never seen, never succeeded, or the latest try failed).
 * Otherwise last success + interval for the number of separate sessions that hold a success.
 */
export function dueAt(card, events) {
  const own = events.filter((event) => event.item === card.id).sort((a, b) => time(a) - time(b));
  const lastEvent = own[own.length - 1];
  if (!lastEvent || lastEvent.rating < KNOWN) return 0;
  let sessions = 0;
  let successSession = -1;
  let session = 0;
  let lastSuccess = 0;
  own.forEach((event, index) => {
    if (index > 0 && time(event) - time(own[index - 1]) >= SESSION_GAP) session += 1;
    if (event.rating < KNOWN) return;
    if (session !== successSession) sessions += 1;
    successSession = session;
    lastSuccess = time(event);
  });
  return lastSuccess + INTERVALS[Math.min(sessions, INTERVALS.length) - 1];
}

/**
 * Due cards, oldest due first (never seen = first), then interleaved across questions (R24):
 * always take the next card from the question with most cards left, not the one just shown; the same
 * question twice in a row happens only when nothing else is left.
 */
export function dueOrder(cards, events, now) {
  const due = cards
    .map((card, index) => ({ card, index, at: dueAt(card, events) }))
    .filter((entry) => entry.at <= now)
    .sort((a, b) => a.at - b.at || a.index - b.index);
  const groups = new Map();
  due.forEach((entry, position) => {
    if (!groups.has(entry.card.question)) groups.set(entry.card.question, []);
    groups.get(entry.card.question).push({ ...entry, position });
  });
  const order = [];
  let previous = null;
  while (groups.size) {
    const others = [...groups.entries()].filter(([question]) => question !== previous);
    const pool = others.length ? others : [...groups.entries()];
    const [question, list] = pool.reduce((best, entry) =>
      entry[1].length > best[1].length || (entry[1].length === best[1].length && entry[1][0].position < best[1][0].position) ? entry : best);
    order.push(list.shift().card);
    if (!list.length) groups.delete(question);
    previous = question;
  }
  return order;
}

/** Earliest moment a not-yet-due card becomes due; null when something is due now or nothing is planned. */
export function nextDueAt(cards, events, now) {
  const times = cards.map((card) => dueAt(card, events));
  if (times.some((at) => at <= now)) return null;
  return times.length ? Math.min(...times) : null;
}

/** {unit: "minutes"|"hours"|"days", n} for a span in ms; the page turns it into "in 20 Minuten". */
export function relativeTime(ms) {
  const hour = 60 * MINUTE;
  if (ms < hour) return { unit: "minutes", n: Math.max(1, Math.round(ms / MINUTE)) };
  if (ms < 24 * hour) return { unit: "hours", n: Math.round(ms / hour) };
  return { unit: "days", n: Math.round(ms / (24 * hour)) };
}

/**
 * One session. A card rated 0 or 1 comes back after at least 3 other cards (or at the end when fewer are left),
 * at most 3 times, until it is rated >= 2 once; then it rests until a later session (successive relearning, R21).
 */
export function createSession(cards) {
  const queue = [...cards];
  const returns = new Map();
  const seen = new Set();
  const log = [];
  return {
    current: () => queue[0] ?? null,
    queue: () => [...queue],
    finished: () => queue.length === 0,
    progress: () => ({ seen: seen.size, total: cards.length }),
    log: () => [...log],
    rate(rating) {
      if (!Number.isInteger(rating) || rating < 0 || rating > 3) throw new Error("rating must be an integer 0-3");
      const card = queue.shift();
      if (!card) return;
      seen.add(card.id);
      log.push({ id: card.id, rating });
      const used = returns.get(card.id) ?? 0;
      if (rating < KNOWN && used < MAX_RETURNS) {
        returns.set(card.id, used + 1);
        queue.splice(MIN_OTHERS_BEFORE_RETURN, 0, card);
      }
    },
  };
}

/** Splits "... {{c1::text}} ..." into [{type:"text", text} | {type:"blank", text, index}]. Several blanks are fine. */
export function parseCloze(text) {
  const source = String(text ?? "");
  const parts = [];
  let end = 0;
  for (const found of source.matchAll(BLANK)) {
    if (found.index > end) parts.push({ type: "text", text: source.slice(end, found.index) });
    parts.push({ type: "blank", text: found[2], index: Number(found[1]) });
    end = found.index + found[0].length;
  }
  if (end < source.length) parts.push({ type: "text", text: source.slice(end) });
  return parts;
}

/**
 * Counts for the closing text (R30: name the process, effort first). log = session.log().
 * total cards seen, remembered (final rating >= 2), recovered (missed first, known at the end),
 * comingBack (ids still below 2, they return in a later session), reviews (every flip rated).
 */
export function summary(log) {
  const first = new Map();
  const final = new Map();
  for (const { id, rating } of log) {
    if (!first.has(id)) first.set(id, rating);
    final.set(id, rating);
  }
  const ids = [...first.keys()];
  return {
    total: ids.length,
    remembered: ids.filter((id) => final.get(id) >= KNOWN).length,
    recovered: ids.filter((id) => first.get(id) < KNOWN && final.get(id) >= KNOWN).length,
    comingBack: ids.filter((id) => final.get(id) < KNOWN),
    reviews: log.length,
  };
}
