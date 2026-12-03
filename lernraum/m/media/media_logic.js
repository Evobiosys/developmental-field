// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// PURE helpers (no DOM) of the "Hören & Sehen" page. Node-tested: tests/js/media_logic.test.mjs.
export const SPEEDS = [0.8, 1, 1.25, 1.5];
const KINDS = ["audio", "video"];

/** Index of the segment to light up at `time` seconds: the last one that has started (so a short pause keeps it lit); -1 before the first. */
export function activeSegment(segments, time) {
  if (!Number.isFinite(time)) return -1;
  let found = -1;
  for (let i = 0; i < segments.length; i += 1) {
    if (segments[i].start <= time) found = i;
    else break;
  }
  return found;
}

/** Whole minutes, rounded up, at least 1; null when the length is unknown. */
export function minutesOf(seconds) {
  return typeof seconds === "number" && seconds >= 0 ? Math.max(1, Math.ceil(seconds / 60)) : null;
}

/** A stored speed (number or string) if it is one of SPEEDS, else 1. */
export function speedOrDefault(value) {
  const speed = Number(value);
  return SPEEDS.includes(speed) ? speed : 1;
}

/** Items of a schema-1 av_index.json that carry what the page needs; anything else is dropped (the file is data, never trusted). */
export function parseIndex(data) {
  if (!data || data.schema !== 1 || !Array.isArray(data.items)) return [];
  return data.items.filter((item) => item && typeof item.id === "string" && KINDS.includes(item.kind)
    && typeof item.file === "string" && typeof item.title === "string" && Array.isArray(item.questions));
}

/** [["audio", items], ["video", items]] in that order; kinds without items are left out. */
export function groupByKind(items) {
  return KINDS.map((kind) => [kind, items.filter((item) => item.kind === kind)]).filter(([, list]) => list.length);
}
