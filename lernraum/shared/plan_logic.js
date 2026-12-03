// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// Pure logic shared by the progress page and the start page (no DOM, node-tested in tests/js/progress.test.mjs):
// today's plan, days until the exam, the readiness headline and milestones. Lives in web/shared/ because two pages
// use it and a module never imports another module (README.md rule 1). Map-cell / pill states: store.js masteryLevel.
// WHY pure: the plan is the learning-science advice of docs/LEARNING_SCIENCE.txt (CRAM PLAN);
// keeping it free of text and DOM lets a small model change the advice without touching the page.
// Step texts live in strings.<lang>.json under "progress.plan.<id>".

export const READY_AT = 0.95; // from here on the page says "bereit" and shows no bigger number (S4 R29: no false 100 %)
const EPS = 1e-9; // guards float noise such as 0.29 * 100 = 28.999...
const MILESTONES = [["25", 0.25], ["50", 0.5], ["75", 0.75], ["ready", READY_AT]];
const STUDY = "/lernraum/m/study/";
const CARDS = "/lernraum/m/cards/";
const QUIZ = "/lernraum/m/quiz/";

const step = (id, href = null) => ({ id, href });

/**
 * Today's 3-5 steps. daysLeft: whole days until the exam, or null/NaN/negative when unknown or past (no pressure).
 * state: {readiness: 0..1}. Every plan starts with cold recall (R15), ends with sleep where the night counts (R-sleep).
 * Quiz-type steps carry no per-module parameter: the quiz module offers the oral "Prüfungsgespräch" itself.
 */
export function planFor(daysLeft, state) {
  if (state.readiness >= READY_AT - EPS) return [step("light", STUDY), step("explain", QUIZ)];
  if (!Number.isFinite(daysLeft) || daysLeft < 0) return [step("recall", STUDY), step("cards", CARDS), step("quiz", QUIZ), step("explain", QUIZ)];
  if (daysLeft <= 1) return [step("recall", STUDY), step("requiz", QUIZ), step("explain", QUIZ), step("sleep"), step("morning")];
  if (daysLeft === 2) return [step("recall", STUDY), step("blocks", STUDY), step("cards", CARDS), step("sleep"), step("tomorrow")];
  return [step("recall", STUDY), step("cards", CARDS), step("quiz", QUIZ), step("explain", QUIZ), step("sleep")];
}

/** Whole calendar days from today (local date of `now`) to a "YYYY-MM-DD" date; null for missing or impossible dates. */
export function daysUntil(date, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const target = new Date(Date.UTC(year, month - 1, day));
  if (target.getUTCMonth() !== month - 1) return null; // 30 February and friends
  // UTC midnight on both sides: a daylight-saving change cannot add or remove an hour
  return Math.round((target - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

/** Headline of the page: whole percent rounded DOWN (never flatter), and "ready" instead of a number from 95 %. */
export function readinessView(value) {
  if (!(value > 0)) return { percent: 0, ready: false };
  if (value >= READY_AT - EPS) return { percent: null, ready: true };
  return { percent: Math.floor(value * 100 + EPS), ready: false };
}

/** Milestone ids reached so far, in order: "25", "50", "75", "ready". */
export function milestonesReached(value) {
  return MILESTONES.filter(([, limit]) => value >= limit - EPS).map(([id]) => id);
}
