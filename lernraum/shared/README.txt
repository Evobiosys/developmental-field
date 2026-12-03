FOLDER web/shared: code and styles used by more than one page (served at /shared/)
RULE     A module never imports another module (README.md rule 1). Anything two pages need lives HERE.
         tests/test_module_boundaries.py fails when web/shared or a module imports /m/<other module>/.

FILES    theme.css         ALL colours, fonts, spacing (CSS variables), reading size/line rules, .button/.pill/.card. shell.css: start page only.
         api.js            getJson / sendJson for LOCAL-ONLY tools (intake). Study content goes through store.js instead.
         store.js          the only way to read/write study content; server or static backend chosen by mode.json; derived numbers
         mode.json         {"mode":"server"} (default). Static export writes {"mode":"static","content_base":"<base>content/"}.
         i18n.js           loadStrings, t, applyStrings, setLanguage, currentLanguage, interpolate (DE default, EN)
         prefs.js          getPref / setPref in localStorage "lernraum:prefs"; applyReadingPrefs() (font_size, line_height, theme
                           -> data attributes on <html>); applyFont() (--font-body from fonts.json)
         nav.js            top bar on every page (module links, DE | EN switch); loads shared + every module's strings,
                           calls applyStrings, applyReadingPrefs, applyFont
         markup.js         inline markup of content strings: tokenizeInline, plainText, renderInline(text, options) -> DocumentFragment
                           (**fett** *kursiv* ==Begriff== [^f3]; never HTML)
         blocks.js         draws content blocks (docs/CONTENT_MODEL.txt BLOCK): renderBlock, renderTerms, renderPersons, renderFootnotes,
                           footnoteNumbers, footnoteOrder, inline, safeWebUrl (only http(s) links). Used by study, print, notebook.
         blocks.css        styles of those blocks (b-p, b-list, b-compare, b-mnemonic, b-tip, u-footnotes ...)
         plan_logic.js     PURE: planFor(daysLeft, {readiness}), daysUntil, readinessView, milestonesReached, READY_AT (progress page + start page)
         progress_state.js loadState() -> {exam, catalog, units, events, mastery, readiness, isStatic} (progress page + start page)
         shell.js          start page: greeting, readiness + ONE next step (only when the progress module is installed), module cards
         strings.de.json / strings.en.json   shared texts (keys nav.*, lang.*, shell.*, blocks.*)
         fonts.css / fonts.json / fonts/<family>/   eight reading fonts, local, SIL OFL 1.1 (licence text in each folder)

STORE (web/shared/store.js; all async)
  getExam() setExam({exam_date, exam_format}) getCatalog() listUnits() getUnit(id) getProgress() addProgress(item, rating)
  mediaUrl(path) isStaticMode()
  getUnit -> null when missing; listUnits -> array [{id, question, status}]; getProgress -> {schema, events}
  setExam accepts ONLY exam_date / exam_format (same rule as modules/content/content_store.py; both backends refuse other keys).
  Pure helpers (the ONE implementation of docs/CONTENT_MODEL.txt DERIVED; never re-implement them in a module):
    sessionsOf(events)   itemScore(events, itemId) -> 0 | 0.5 | 1   masteryByQuestion(catalog, fullUnits, events) -> {q01: 0..1}
    readiness(catalog, fullUnits, events) -> 0..1   masteryLevel(mastery) -> "open" | "once" | "solid"   SESSION_GAP_MS
  Example:  import { getCatalog, addProgress } from "/shared/store.js";   await addProgress("q01-c1", 2);

I18N
  Every module: web/strings.de.json + web/strings.en.json, flat {"module.key": "text with {name}"}, keys start with the module name.
  Page: await loadStrings("/m/<name>/"); applyStrings();  HTML: <h1 data-i18n="intake.heading"></h1>,
  <button data-i18n-attr="aria-label:intake.x;title:intake.y">. JS texts: t("intake.key", {n: 3}) and re-render on window event "lernraum:language".
  nav.js loads the strings of every module with a page, so a new module's static texts work after applyStrings().
  A page WITHOUT nav.js (print.html) loads "/shared/" itself when it uses blocks.js.
  Module card/nav title: keys "<module>.title" and "<module>.description" (module.json stays the German fallback).
  Missing key in English -> German -> the key. tests/test_strings_parity.py: same keys in de/en, every used key exists, no "!".

FONTS (the learner picks the reading font in the study page settings "Aa")
  Pick: setPref("font", "<id from fonts.json>") (null = theme default); nav.js calls applyFont() on every page and
  sets --font-body. fonts.css loads only when a font is chosen. Latin + latin-ext subsets, regular/600/700 (+ italic where the family has it; Lexend has none).
  Source: npm packages @fontsource/<family> (all OFL-1.1), version 5.3.x, fetched 2026-12-03 with `npm pack`; copy files/<family>-(latin|latin-ext)-(400|600|700)-(normal|italic).woff2
  into fonts/<id>/, add the licence (package/LICENSE) as OFL.txt, add @font-face lines to fonts.css (url relative to the css file) and an entry to fonts.json.

  Symbols fallback (arrows, maths, check marks such as U+21D4 are missing in the reading fonts): fonts/noto-sans-math (subset face, unicode-range) is
  built by fonts/make_symbol_faces.py; fonts.css loads it as fallback after the chosen font. SVG figures embed the same face via pipeline/pdf/figure_fonts.py.

TEST     node --test tests/js/*.test.mjs   (pure helpers, both store backends, i18n)   |   scripts/e2e.sh foundation   |   scripts/e2e_static.sh
EXTEND   Example, a shared helper two modules need (say a date formatter): add web/shared/dates.js with a pure exported function,
         a test tests/js/dates.test.mjs (import "../../web/shared/dates.js"), import it in pages as "/shared/dates.js", list it above.
