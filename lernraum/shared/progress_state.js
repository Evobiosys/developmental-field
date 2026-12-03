// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
// Loads everything the progress page and the start page need in ONE place, only through /lernraum/shared/store.js
// (so it works in server and static mode): exam, catalogue, full units, events and the derived numbers.
// In web/shared/ because two pages use it (a module never imports another module, README.md rule 1).

import { getCatalog, getExam, getProgress, getUnit, isStaticMode, listUnits, masteryByQuestion, readiness } from "/lernraum/shared/store.js";

/** {exam, catalog, units, events, mastery: {q01: 0..1}, readiness: 0..1, isStatic}. A missing exam or catalogue gives empty parts. */
export async function loadState() {
  const [exam, catalog, shortUnits, progress, isStatic] = await Promise.all([
    getExam().catch(() => null),
    getCatalog().catch(() => ({ areas: [], questions: [] })),
    listUnits().catch(() => []),
    getProgress().catch(() => ({ events: [] })),
    isStaticMode(),
  ]);
  const units = (await Promise.all(shortUnits.map((unit) => getUnit(unit.id)))).filter(Boolean);
  const events = progress.events ?? [];
  return { exam, catalog, units, events, mastery: masteryByQuestion(catalog, units, events), readiness: readiness(catalog, units, events), isStatic };
}
