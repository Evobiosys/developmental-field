// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// THE ONLY WAY a page reads or writes study content (exam, catalogue, units, progress, media).
// Never fetch("/api/content/...") or data files yourself: in static mode (exported site on any web host)
// there is no server, and this file switches to plain files + localStorage by itself.
//
//   import { getCatalog, getUnit, addProgress } from "/lernraum/shared/store.js";
//   const unit = await getUnit("q01");            // null when the unit does not exist
//
// Which backend runs is decided by GET /lernraum/shared/mode.json:
//   {"mode": "server"}                                    (default, also when the file is missing) -> /api/content/...
//   {"mode": "static", "content_base": "content/"}        -> <content_base>exam.json, catalog.json, units/index.json,
//                                                            units/<id>.json, media/<path>; progress and the learner's exam
//                                                            date/format live in localStorage ("lernraum:<exam id>:progress" / ":exam")
// Return shapes (same in both modes, all functions async):
//   getExam() -> exam.json          setExam({exam_date, exam_format}) -> exam.json after the change
//   getCatalog() -> {schema, areas, questions}              listUnits() -> [{id, question, status}]
//   getUnit(id) -> full unit | null                         getProgress() -> {schema, events: [{item, at, rating}]}
//   addProgress(item, rating) -> the stored event           mediaUrl("persons/x.jpg") -> URL for <img src>
//   isStaticMode() -> true in an exported site (no server: no intake, no uploads)
// Derived numbers (never stored, pure, the ONLY implementation; docs/CONTENT_MODEL.txt "DERIVED"):
//   sessionsOf(events)  itemScore(events, itemId)  masteryByQuestion(catalog, fullUnits, events)  readiness(...)
//   masteryLevel(mastery) -> "open" | "once" | "solid"         SESSION_GAP_MS (30 min)

import { WRITE_HEADERS } from "./api.js";

const MODE_URL = "/lernraum/shared/mode.json";
const EXAM_FORMATS = ["oral", "written_open", "multiple_choice", "mixed"];
const UNIT_ID = /^q\d{2,3}$/;
const ITEM = /^q\d{2,3}(-[cz]\d+)?$/;
const EMPTY_CATALOG = { schema: 1, areas: [], questions: [] };

// ---------- derived numbers (pure) ----------

export const SESSION_GAP_MS = 30 * 60 * 1000; // events less than 30 min apart = one session (S4 R21/R29: repeated recall in SEPARATE sessions counts)

/**
 * Groups the events of ONE item into sessions: sorted by time (stable, equal times keep list order),
 * a new session starts when the gap to the previous event is >= 30 min. Events with an unreadable `at` are ignored.
 */
export function sessionsOf(events) {
  const sorted = events.filter((event) => Number.isFinite(Date.parse(event.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const sessions = [];
  for (const event of sorted) {
    const last = sessions.at(-1);
    if (last && Date.parse(event.at) - Date.parse(last.at(-1).at) < SESSION_GAP_MS) last.push(event);
    else sessions.push([event]);
  }
  return sessions;
}

/**
 * Item score (docs/CONTENT_MODEL.txt, DERIVED): 0 = no events or latest rating < 2; 0.5 = latest >= 2 but all
 * successes (rating >= 2) lie in one session; 1 = successes in >= 2 separate sessions. `events` may hold other items.
 * Honest by design: one good feeling is not readiness (S4 R21, R29).
 */
export function itemScore(events, itemId) {
  const sessions = sessionsOf(events.filter((event) => event.item === itemId));
  if (!sessions.length || sessions.at(-1).at(-1).rating < 2) return 0;
  const successSessions = sessions.filter((session) => session.some((event) => event.rating >= 2)).length;
  return successSessions >= 2 ? 1 : 0.5;
}

/**
 * Mastery 0..1 per catalogue question: mean item score of its items (cards + quiz of its unit).
 * A question whose unit is missing or has no items scores its own events (item "<qid>") the same way.
 * units: full unit objects (not the short list). Returns {q01: 0.5, ...} in catalogue order.
 */
export function masteryByQuestion(catalog, units, events) {
  const byItem = Map.groupBy(events, (event) => event.item);
  const score = (item) => itemScore(byItem.get(item) ?? [], item);
  const result = {};
  for (const question of catalog.questions) {
    const unit = units.find((candidate) => candidate.id === question.id);
    const items = [...(unit?.cards ?? []), ...(unit?.quiz ?? [])].map((entry) => entry.id);
    result[question.id] = items.length ? items.reduce((sum, item) => sum + score(item), 0) / items.length : score(question.id);
  }
  return result;
}

/**
 * The ONE mapping of a mastery value to its label: "open" (noch offen, 0 or unknown), "once" (einmal erinnert,
 * between 0 and 1), "solid" (gefestigt, every item recalled in two separate sessions). Study pills, the progress
 * map and the start page all use this, so they can never disagree.
 */
export function masteryLevel(mastery) {
  if (!(mastery > 0)) return "open";
  return mastery >= 1 ? "solid" : "once";
}

/** "Wie bereit bin ich?": mean mastery over all catalogue questions, 0..1 (0 for an empty catalogue). */
export function readiness(catalog, units, events) {
  const values = Object.values(masteryByQuestion(catalog, units, events));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

// ---------- shared validation (same rules as modules/content/content_store.py) ----------

const WRITABLE_EXAM_KEYS = ["exam_date", "exam_format"];

function checkExamChange(change) {
  if (!change || typeof change !== "object" || Array.isArray(change) || !Object.keys(change).length) {
    throw new Error('expected {"exam_date": ..., "exam_format": ...}');
  }
  const unknown = Object.keys(change).filter((key) => !WRITABLE_EXAM_KEYS.includes(key));
  if (unknown.length) throw new Error(`not writable: ${unknown.join(", ")}`);
  const { exam_date: date, exam_format: format } = change;
  if (date !== null && date !== undefined) {
    const real = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);
    if (!real) throw new Error("exam_date must be null or a real date YYYY-MM-DD");
  }
  if (format !== null && format !== undefined && !EXAM_FORMATS.includes(format)) {
    throw new Error(`exam_format must be null or one of ${EXAM_FORMATS.join(", ")}`);
  }
}

function checkProgress(item, rating) {
  if (typeof item !== "string" || !ITEM.test(item)) throw new Error("item must look like q01, q01-c1 or q01-z2");
  if (!Number.isInteger(rating) || rating < 0 || rating > 3) throw new Error("rating must be an integer 0-3");
}

// ---------- backends ----------

const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

function serverBackend(fetchFn) {
  async function call(method, url, payload, { allowMissing = false } = {}) {
    const options = { method, headers: { Accept: "application/json" } };
    if (method !== "GET") options.headers = { ...WRITE_HEADERS };
    if (payload !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(payload);
    }
    const response = await fetchFn(url, options);
    if (allowMissing && response.status === 404) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  }
  return {
    getExam: () => call("GET", "/api/content/exam"),
    setExam: (change) => call("PATCH", "/api/content/exam", change),
    getCatalog: () => call("GET", "/api/content/catalog"),
    listUnits: async () => (await call("GET", "/api/content/units")).units,
    getUnit: (id) => call("GET", `/api/content/units/${encodeURIComponent(id)}`, undefined, { allowMissing: true }),
    getProgress: () => call("GET", "/api/content/progress"),
    addProgress: (item, rating) => call("POST", "/api/content/progress", { item, rating }),
    mediaUrl: async (path) => `/api/content/media/${encodePath(path)}`,
    isStaticMode: async () => false,
  };
}

function staticBackend(fetchFn, storage, contentBase) {
  const base = contentBase.endsWith("/") ? contentBase : `${contentBase}/`;
  async function readFile(name, fallback) {
    const response = await fetchFn(`${base}${name}`);
    if (response.ok) return response.json();
    if (fallback !== undefined) return fallback;
    throw new Error(`${name}: HTTP ${response.status}`);
  }
  const stored = (key, fallback) => {
    try {
      return JSON.parse(storage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  let examIdPromise;
  const examId = () => (examIdPromise ??= readFile("exam.json").then((exam) => exam.id));
  return {
    async getExam() {
      const exam = await readFile("exam.json");
      return { ...exam, ...stored(`lernraum:${exam.id}:exam`, {}) };
    },
    async setExam(change) {
      checkExamChange(change);
      const id = await examId();
      const next = { ...stored(`lernraum:${id}:exam`, {}), ...change };
      storage.setItem(`lernraum:${id}:exam`, JSON.stringify(next));
      return { ...(await readFile("exam.json")), ...next };
    },
    getCatalog: () => readFile("catalog.json", EMPTY_CATALOG),
    listUnits: async () => (await readFile("units/index.json", { units: [] })).units,
    async getUnit(id) {
      return UNIT_ID.test(id) ? readFile(`units/${id}.json`, null) : null;
    },
    async getProgress() {
      return stored(`lernraum:${await examId()}:progress`, { schema: 1, events: [] });
    },
    async addProgress(item, rating) {
      checkProgress(item, rating);
      const key = `lernraum:${await examId()}:progress`;
      const progress = stored(key, { schema: 1, events: [] });
      const event = { item, at: new Date().toISOString(), rating };
      progress.events.push(event);
      storage.setItem(key, JSON.stringify(progress));
      return event;
    },
    mediaUrl: async (path) => `${base}media/${encodePath(path)}`,
    isStaticMode: async () => true,
  };
}

/** Builds a store. Tests pass stubs; pages use the exported functions below (real fetch + localStorage). */
export function createStore({ fetch: fetchFn, storage }) {
  let backend;
  async function choose() {
    let mode = { mode: "server" };
    try {
      const response = await fetchFn(MODE_URL);
      if (response.ok) mode = await response.json();
    } catch {
      // no mode.json: stay with the server
    }
    return mode.mode === "static" ? staticBackend(fetchFn, storage, mode.content_base) : serverBackend(fetchFn);
  }
  const use = async () => (backend ??= await choose());
  const forward = (name) => async (...args) => (await use())[name](...args);
  return Object.fromEntries(
    ["getExam", "setExam", "getCatalog", "listUnits", "getUnit", "getProgress", "addProgress", "mediaUrl", "isStaticMode"].map((name) => [name, forward(name)]),
  );
}

const pageStore = createStore({
  fetch: (...args) => globalThis.fetch(...args),
  storage: { getItem: (key) => globalThis.localStorage.getItem(key), setItem: (key, value) => globalThis.localStorage.setItem(key, value) },
});
export const { getExam, setExam, getCatalog, listUnits, getUnit, getProgress, addProgress, mediaUrl, isStaticMode } = pageStore;
