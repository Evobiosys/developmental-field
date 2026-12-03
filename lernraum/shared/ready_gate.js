// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// Pure logic (no DOM; in web/shared/ since wave 4 so the start page and the progress page give ONE answer): may a page say "bereit"? Only when readiness >= 95 % (passed in as a flag) AND a Probeprüfung (mock round)
// was finished within the last 24 h. Why: S4 R29, a final full-recall check before the word "ready"; 95 % from
// repeated easy self-ratings can still hide gaps. Marker: pref "last_mock_at" (ISO time), written by the quiz module.
// Node-tested: tests/js/ready_gate.test.mjs. States: "ready" | "invite" (>= 95 %, no fresh mock) | "growing".
import { readinessView } from "./plan_logic.js";

export const MOCK_FRESH_MS = 24 * 60 * 60 * 1000;

/** Whether `lastMockAt` (ISO string, any garbage allowed) lies within the last 24 h before `now` (a Date). */
export function mockIsFresh(lastMockAt, now = new Date()) {
  const at = Date.parse(lastMockAt ?? "");
  if (!Number.isFinite(at)) return false;
  const age = now.getTime() - at;
  return age >= 0 && age <= MOCK_FRESH_MS; // a time in the future (clock change) does not count
}

/** "ready" | "invite" | "growing". atThreshold = readinessView(readiness).ready (plan_logic.js owns the 95 % line). */
export function readyGate(atThreshold, lastMockAt, now = new Date()) {
  if (!atThreshold) return "growing";
  return mockIsFresh(lastMockAt, now) ? "ready" : "invite";
}

/** Same answer for every page: "ready" | "invite" | "growing" from the raw readiness 0..1. */
export function readinessStage(readiness, lastMockAt, now = new Date()) {
  return readyGate(readinessView(readiness).ready, lastMockAt, now);
}
