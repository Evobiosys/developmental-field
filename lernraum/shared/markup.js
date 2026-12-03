// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Inline text markup of the study content (docs/CONTENT_MODEL.txt):
//   **fett**   *kursiv*   ==Schlüsselbegriff==   [^f3] (footnote reference)
// Two steps so the logic is testable without a browser:
//   tokenizeInline(text) -> [{type:"text"|"bold"|"italic"|"term", text} | {type:"footnote", id}]
//   renderInline(text, options) -> DocumentFragment (built with createElement/textContent, never innerHTML)
// Unclosed markers stay visible as plain text. Markers do not nest.
// Tests: tests/js/markup.test.mjs

// A marker only counts when it hugs the text ("**fett**", not "2 * 3"), so maths and loose stars stay plain.
const PATTERN = /\*\*(\S(?:[^*]*\S)?)\*\*|\*(\S(?:[^*]*\S)?)\*|==(\S(?:[^=]*\S)?)==|\[\^([A-Za-z0-9_-]+)\]/g;

/** Splits a content string into typed tokens. Pure function. */
export function tokenizeInline(text) {
  const tokens = [];
  let last = 0;
  for (const match of String(text ?? "").matchAll(PATTERN)) {
    if (match.index > last) tokens.push({ type: "text", text: text.slice(last, match.index) });
    if (match[1] !== undefined) tokens.push({ type: "bold", text: match[1] });
    else if (match[2] !== undefined) tokens.push({ type: "italic", text: match[2] });
    else if (match[3] !== undefined) tokens.push({ type: "term", text: match[3] });
    else tokens.push({ type: "footnote", id: match[4] });
    last = match.index + match[0].length;
  }
  if (last < String(text ?? "").length) tokens.push({ type: "text", text: text.slice(last) });
  return tokens;
}

/** The text without any markup or footnote references (for aria-labels, search, speech). */
export function plainText(text) {
  return tokenizeInline(text).map((token) => token.text ?? "").join("");
}

const TAGS = { bold: "strong", italic: "em", term: "mark" };

/**
 * Builds DOM nodes for a content string.
 * options.footnoteLabel(id) -> visible label of a footnote reference (default: the id without its letter prefix)
 * options.footnoteHref(id)  -> link target (default "#fn-<id>")
 */
export function renderInline(text, options = {}) {
  const label = options.footnoteLabel ?? ((id) => id.replace(/^[A-Za-z]+/, "") || id);
  const href = options.footnoteHref ?? ((id) => `#fn-${id}`);
  const fragment = document.createDocumentFragment();
  for (const token of tokenizeInline(text)) {
    if (token.type === "text") {
      fragment.append(document.createTextNode(token.text));
    } else if (token.type === "footnote") {
      const sup = document.createElement("sup");
      const link = document.createElement("a");
      link.className = "fn-ref";
      link.href = href(token.id);
      link.dataset.fn = token.id;
      link.textContent = label(token.id);
      sup.append(link);
      fragment.append(sup);
    } else {
      const node = document.createElement(TAGS[token.type]);
      if (token.type === "term") node.className = "term";
      node.textContent = token.text;
      fragment.append(node);
    }
  }
  return fragment;
}
