// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Draws study content (docs/CONTENT_MODEL.txt BLOCK types, terms, persons, footnotes) as DOM.
// Shared on purpose: the reading view, the print page and the notebook all show the same blocks the same way.
//
//   import { footnoteNumbers, renderBlock, renderTerms, renderPersons, renderFootnotes } from "/lernraum/shared/blocks.js";
//   const ctx = { numbers: footnoteNumbers(unit), mediaUrl, idPrefix: "q01-", sourceNames: {} };
//   section.append(renderBlock(block, ctx));          // null for an unknown block type: skip it
//   renderInline text uses ctx.numbers, so "[^f3]" shows the number in order of first use (1, 2, 3 ...).
//
// ctx (all optional except numbers):
//   numbers      Map footnote id -> number   (footnoteNumbers(unit))
//   mediaUrl     async path -> URL           (store.js mediaUrl; figures and person images)
//   idPrefix     prefix of footnote anchors so several units on one page (print) do not clash
//   sourceNames  {file_id: "Folien 1.pdf"}   (a material footnote shows the file name; footnote.file_name wins)
// Texts: keys blocks.* in web/shared/strings.*.json (shared texts, loaded on every page by nav.js).
// DOM only via createElement/textContent (never innerHTML). Tests of the pure helpers: tests/js/blocks.test.mjs.

import { t } from "./i18n.js";
import { renderInline, tokenizeInline } from "./markup.js";

// ---------- pure: footnote numbering ----------

function idsIn(text) {
  return tokenizeInline(text).filter((token) => token.type === "footnote").map((token) => token.id);
}

/** Every text of a block in reading order, then the id of its explicit footnote (quote). */
function blockTexts(block) {
  switch (block.type) {
    case "list": return { texts: block.items ?? [], ids: [] };
    case "compare": return { texts: (block.rows ?? []).flatMap((row) => row.cells ?? []), ids: [] };
    case "quote": return { texts: [block.text], ids: block.footnote ? [block.footnote] : [] };
    case "figure": return { texts: [block.caption], ids: [] };
    default: return { texts: [block.text], ids: [] };
  }
}

/** Footnote ids in order of first use: core, section blocks, terms; footnotes nobody cites come last. */
export function footnoteOrder(unit) {
  const order = [];
  const add = (id) => { if (!order.includes(id)) order.push(id); };
  idsIn(unit.core ?? "").forEach(add);
  for (const section of unit.sections ?? []) {
    for (const block of section.blocks ?? []) {
      const { texts, ids } = blockTexts(block);
      texts.flatMap(idsIn).forEach(add);
      ids.forEach(add);
    }
  }
  for (const term of unit.terms ?? []) {
    idsIn(term.definition ?? "").forEach(add);
    (term.footnotes ?? []).forEach(add);
  }
  (unit.footnotes ?? []).forEach((footnote) => add(footnote.id));
  return order;
}

/** Map footnote id -> 1-based number (the number the reader sees). */
export function footnoteNumbers(unit) {
  return new Map(footnoteOrder(unit).map((id, index) => [id, index + 1]));
}

// ---------- DOM helpers ----------

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const anchorId = (ctx, id) => `fn-${ctx.idPrefix ?? ""}${id}`;

/** Inline markup with footnote references pointing at this unit's numbered list. */
export function inline(text, ctx) {
  return renderInline(text, {
    footnoteLabel: (id) => String(ctx.numbers?.get(id) ?? "?"),
    footnoteHref: (id) => `#${anchorId(ctx, id)}`,
  });
}

function footnoteRef(id, ctx) {
  const sup = element("sup");
  const link = element("a", "fn-ref", String(ctx.numbers?.get(id) ?? "?"));
  link.href = `#${anchorId(ctx, id)}`;
  sup.append(link);
  return sup;
}

function withText(tag, className, text, ctx) {
  const node = element(tag, className);
  node.append(inline(text, ctx));
  return node;
}

function labelled(className, labelKey, body) {
  const box = element("aside", `block ${className}`);
  box.append(element("p", "block-label", t(labelKey)), body);
  return box;
}

function setImage(image, path, ctx) {
  if (!ctx.mediaUrl) return;
  // content paths are relative to the exam folder ("media/figures/x.svg"); store.mediaUrl wants them relative to media/
  ctx.mediaUrl(path.replace(/^media\//, "")).then((url) => { image.src = url; }, () => image.removeAttribute("src"));
}

// ---------- blocks ----------

const BLOCKS = {
  p: (block, ctx) => withText("p", "block b-p", block.text, ctx),
  list(block, ctx) {
    const list = element(block.ordered ? "ol" : "ul", "block b-list");
    for (const item of block.items ?? []) list.append(withText("li", "", item, ctx));
    return list;
  },
  definition(block, ctx) {
    const box = element("dl", "block b-definition");
    box.append(element("dt", "", block.term), withText("dd", "", block.text, ctx));
    return box;
  },
  compare(block, ctx) {
    const wrap = element("div", "block b-compare");
    wrap.tabIndex = 0; // a wide table scrolls inside its own box; keyboard users can reach it
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", t("blocks.compare"));
    const table = element("table");
    const head = element("tr");
    head.append(element("td"));
    for (const column of block.columns ?? []) {
      const cell = element("th", "", column);
      cell.scope = "col";
      head.append(cell);
    }
    table.append(head);
    for (const row of block.rows ?? []) {
      const line = element("tr");
      const label = element("th", "", row.label);
      label.scope = "row";
      line.append(label, ...(row.cells ?? []).map((text) => withText("td", "", text, ctx)));
      table.append(line);
    }
    wrap.append(table);
    return wrap;
  },
  quote(block, ctx) {
    const quote = element("blockquote", "block b-quote");
    quote.append(withText("p", "", block.text, ctx));
    if (block.footnote) quote.lastChild.append(footnoteRef(block.footnote, ctx));
    return quote;
  },
  mnemonic: (block, ctx) => labelled("b-mnemonic", "blocks.mnemonic", withText("p", "", block.text, ctx)),
  exam_tip: (block, ctx) => labelled("b-tip", "blocks.exam_tip", withText("p", "", block.text, ctx)),
  figure(block, ctx) {
    const figure = element("figure", "block b-figure");
    const image = element("img");
    image.alt = block.caption ?? "";
    setImage(image, block.src, ctx);
    figure.append(image);
    if (block.caption) figure.append(withText("figcaption", "", block.caption, ctx));
    return figure;
  },
};

/** One BLOCK of the content model as DOM; null for an unknown type (callers skip it). */
export function renderBlock(block, ctx) {
  return BLOCKS[block.type]?.(block, ctx) ?? null;
}

// ---------- unit parts ----------

/** The unit's terms as a definition list; null when there are none. */
export function renderTerms(unit, ctx) {
  if (!unit.terms?.length) return null;
  const list = element("dl", "u-terms");
  for (const term of unit.terms) {
    const entry = element("div", "u-term");
    const name = element("dt");
    name.append(element("mark", "term", term.term));
    const definition = withText("dd", "", term.definition, ctx);
    for (const id of term.footnotes ?? []) definition.append(footnoteRef(id, ctx));
    entry.append(name, definition);
    list.append(entry);
  }
  return list;
}

/** Persons with portrait (when there is one) and its credit; null when there are none. */
export function renderPersons(unit, ctx) {
  if (!unit.persons?.length) return null;
  const list = element("ul", "u-persons");
  for (const person of unit.persons) {
    const item = element("li", "u-person");
    if (person.image) {
      const image = element("img");
      image.alt = person.name;
        setImage(image, person.image, ctx);
      item.append(image);
    }
    const text = element("div");
    text.append(element("strong", "", person.years ? `${person.name} (${person.years})` : person.name));
    if (person.role) text.append(element("span", "u-role", person.role));
    if (person.image && person.image_credit) text.append(element("span", "u-credit", t("blocks.image_credit", { credit: person.image_credit })));
    item.append(text);
    list.append(item);
  }
  return list;
}

function materialNote(footnote, ctx) {
  const name = footnote.file_name ?? ctx.sourceNames?.[footnote.file_id] ?? t("blocks.material_unknown");
  const note = element("span", "fn-body");
  note.append(element("span", "fn-source", `${name}, ${t("blocks.page", { page: footnote.page })}`), " ", element("q", "", footnote.quote));
  return note;
}

/**
 * The URL when it is an absolute http(s) address, else null. Footnote URLs come from model-written content;
 * a "javascript:" link would run on click wherever no CSP header protects the page (static hosts).
 */
export function safeWebUrl(url) {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return null;
  try {
    return ["http:", "https:"].includes(new URL(url).protocol) ? url : null;
  } catch {
    return null;
  }
}

function webNote(footnote) {
  const note = element("span", "fn-body");
  const href = safeWebUrl(footnote.url);
  const link = element(href ? "a" : "span", "", String(footnote.url ?? ""));
  if (href) {
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  const tier = t("blocks.tier", { tier: footnote.tier });
  const checked = footnote.peer_reviewed ? `${tier}, ${t("blocks.peer_reviewed")}` : tier;
  note.append(element("span", "fn-source", footnote.citation), " ", link, " ",
    element("span", "fn-meta", `${t("blocks.accessed", { date: footnote.accessed })}; ${checked}.`), " ", element("q", "", footnote.quote));
  return note;
}

/** Numbered footnote list in the order of ctx.numbers; null when the unit has none. */
export function renderFootnotes(unit, ctx) {
  const byId = new Map((unit.footnotes ?? []).map((footnote) => [footnote.id, footnote]));
  const ids = [...(ctx.numbers?.keys() ?? [])].filter((id) => byId.has(id));
  if (!ids.length) return null;
  const list = element("ol", "u-footnotes");
  for (const id of ids) {
    const footnote = byId.get(id);
    const item = element("li");
    item.id = anchorId(ctx, id);
    item.value = ctx.numbers.get(id);
    item.append(footnote.kind === "web" ? webNote(footnote) : materialNote(footnote, ctx));
    list.append(item);
  }
  return list;
}
