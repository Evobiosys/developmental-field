// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// PURE LOGIC of the quiz module (no DOM, no fetch): which items come in a round, in which order,
// how an answer is graded and how a finished round is summed up. Tested by tests/js/quiz.test.mjs.
//
//   buildRound(units, catalog, events, {mode, count, q, area, format, random, scoreOf}) -> [item, ...]
//     scoreOf(itemId) -> 0 | 0.5 | 1: pass store.js itemScore (the derived mastery); without it the latest rating decides.
//     units: full unit objects. item = unit.quiz entry + {q: "<question id>"}.
//     mode "oral" = open items | "quick" = mc + truefalse | "mock" = one open item per random question | other = all items.
//   ratingFromPoints(covered, total) -> 0..3        gradeChoice(item, selected) -> bool
//   summarize(items, ratings) -> {sure, total, questions, again}
//
// Design (docs: docs/LEARNING_SCIENCE.txt):
//   R24 interleave: round-robin over questions instead of one question after the other.
//   R21 successive relearning: inside the order, items never answered or last rated < 2 come before strong ones.

const MODE_KINDS = { oral: ["open"], quick: ["mc", "truefalse"] };
const CHOICE_KINDS = ["mc", "truefalse"];
const DEFAULT_COUNT = { mock: 5, other: 10 };

/** Latest rating per item id. "Latest" = greatest `at`; equal or unreadable times: the later event wins. */
function latestRatings(events) {
  const latest = new Map();
  for (const event of events) {
    const previous = latest.get(event.item);
    if (!previous || !(Date.parse(event.at) < Date.parse(previous.at))) latest.set(event.item, event);
  }
  return latest;
}

/** Suggested rating 0..3 from how many points of the model answer the learner covered (none / under half / half or more / all). */
export function ratingFromPoints(covered, total) {
  if (!(total > 0) || !(covered > 0)) return 0;
  if (covered >= total) return 3;
  return covered * 2 >= total ? 2 : 1;
}

/** selected: one option index or an array of indices. Correct only when it equals item.correct as a set. */
export function gradeChoice(item, selected) {
  const chosen = new Set([selected].flat());
  const right = new Set(item.correct);
  return chosen.size === right.size && [...chosen].every((index) => right.has(index));
}

/** Format weighting: which kind of item comes first for the exam format (0 = first). Mixed or unknown: no preference. */
function formatRank(kind, format) {
  const isChoice = CHOICE_KINDS.includes(kind);
  if (format === "multiple_choice") return isChoice ? 0 : 1;
  if (format === "oral" || format === "written_open") return isChoice ? 1 : 0;
  return 0;
}

function shuffled(list, random) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/**
 * Sort key: lowest item score first (0 never/last missed, 0.5 recalled in one session only, 1 solid; R21: what was
 * recalled once comes back before what is solid), then the exam format's preferred kind.
 */
function sortKey(item, latest, format, scoreOf) {
  const score = scoreOf ? scoreOf(item.id) : (latest.get(item.id)?.rating ?? 0) < 2 ? 0 : 1;
  return [score, formatRank(item.kind, format)];
}

function byKey(keyOf) {
  return (a, b) => {
    const [ka, kb] = [keyOf(a), keyOf(b)];
    return ka[0] - kb[0] || ka[1] - kb[1];
  };
}

/** Questions the round may use: filtered by q / area, in catalogue order, only those with a unit. */
function chosenQuestions(units, catalog, { q, area }) {
  return catalog.questions
    .filter((question) => (!q || question.id === q) && (!area || question.area === area))
    .map((question) => ({ question, unit: units.find((unit) => unit.id === question.id) }))
    .filter((entry) => entry.unit);
}

function mockRound(entries, latest, options) {
  const { format, random = Math.random, count = DEFAULT_COUNT.mock, scoreOf } = options;
  const items = entries.map(({ question, unit }) => {
    const open = (unit.quiz ?? []).filter((item) => item.kind === "open").map((item) => ({ ...item, q: unit.id }));
    if (open.length) return open.sort(byKey((item) => sortKey(item, latest, format, scoreOf)))[0];
    return { id: question.id, q: question.id, kind: "open", prompt: question.text, answer: unit.core, points: [] };
  });
  return shuffled(items, random).slice(0, count);
}

/** Round-robin over questions (R24); each question's queue is weakest first (R21). */
function interleaved(entries, kinds, latest, format, scoreOf) {
  const key = (item) => sortKey(item, latest, format, scoreOf);
  const queues = entries.map(({ unit }) =>
    (unit.quiz ?? [])
      .filter((item) => !kinds || kinds.includes(item.kind))
      .map((item) => ({ ...item, q: unit.id }))
      .sort(byKey(key)),
  );
  const result = [];
  const depth = Math.max(0, ...queues.map((queue) => queue.length));
  for (let level = 0; level < depth; level += 1) {
    result.push(...queues.map((queue) => queue[level]).filter(Boolean).sort(byKey(key)));
  }
  return result;
}

export function buildRound(units, catalog, events, options = {}) {
  const { mode, format = null } = options;
  const latest = latestRatings(events);
  const entries = chosenQuestions(units, catalog, options);
  if (mode === "mock") return mockRound(entries, latest, options);
  const count = options.count ?? DEFAULT_COUNT.other;
  return interleaved(entries, MODE_KINDS[mode], latest, format, options.scoreOf).slice(0, count);
}

/** ratings: {itemId: 0..3} of the finished round. "sure" = rated 2 or 3. again = question ids with something not yet sure. */
export function summarize(items, ratings) {
  const rows = new Map();
  for (const item of items) {
    const row = rows.get(item.q) ?? { q: item.q, sure: 0, total: 0 };
    row.total += 1;
    row.sure += (ratings[item.id] ?? 0) >= 2 ? 1 : 0;
    rows.set(item.q, row);
  }
  const questions = [...rows.values()];
  return {
    sure: questions.reduce((sum, row) => sum + row.sure, 0),
    total: items.length,
    questions,
    again: questions.filter((row) => row.sure < row.total).map((row) => row.q),
  };
}

/** D4: the end of a mock round (Probeprüfung) is the marker the progress page needs before it says "bereit". `save` = prefs.js setPref. */
export function markMockFinished(mode, now, save) {
  if (mode === "mock") save("last_mock_at", now.toISOString());
}
