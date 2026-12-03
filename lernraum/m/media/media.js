// SPDX-License-Identifier: LicenseRef-AMPL-1.0 OR AGPL-3.0-or-later
//
// Media page ("Hören & Sehen"): audio and video items from media/av_index.json (pipeline/av_index.py), each with a native player,
// the questions it covers, an optional transcript that follows playback (click a line = jump there) and a speed preference.
// Content only through /lernraum/shared/store.js (mediaUrl), so the page works in the static export. Pure helpers: media_logic.js.
// R13/R14 (learning science): listening is an addition to recalling, never a replacement: one honest line on top, no progress is recorded here.

import { applyStrings, currentLanguage, LANGUAGE_EVENT, loadStrings, t } from "/lernraum/shared/i18n.js";
import { getPref, setPref } from "/lernraum/shared/prefs.js";
import { getCatalog, mediaUrl } from "/lernraum/shared/store.js";
import { activeSegment, groupByKind, minutesOf, parseIndex, SPEEDS, speedOrDefault } from "./media_logic.js";

const app = document.getElementById("app");
const state = { items: [], urls: new Map(), questions: new Map(), speed: speedOrDefault(getPref("media_speed")), error: null, rerenderLater: false };
const reducedMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const allPlayers = () => [...app.querySelectorAll("audio, video")];
const isPlaying = () => allPlayers().some((player) => !player.paused && !player.ended);

function applySpeed() {
  for (const player of allPlayers()) player.playbackRate = state.speed;
}

// ---------- transcript ----------

async function loadSegments(item) {
  const response = await fetch(await mediaUrl(item.transcript));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  const rows = Array.isArray(data?.segments) ? data.segments : [];
  return rows.filter((row) => typeof row?.text === "string" && Number.isFinite(row.start) && Number.isFinite(row.end));
}

function drawSegments(panel, segments, player) {
  const list = element("div", "segments");
  const nodes = segments.map((segment, index) => {
    const node = element("button", "segment");
    node.type = "button";
    node.dataset.index = String(index);
    if (segment.speaker) node.append(element("span", "who", `${segment.speaker}:`));
    node.append(segment.text);
    node.addEventListener("click", () => {
      player.currentTime = segment.start;
      player.play().catch(() => {}); // a refused play (no gesture yet, tab hidden) leaves the player paused at the new place
    });
    list.append(node);
    return node;
  });
  let current = -1;
  const follow = () => {
    const index = activeSegment(segments, player.currentTime);
    if (index === current) return;
    nodes[current]?.classList.remove("now");
    nodes[current]?.removeAttribute("aria-current");
    current = index;
    const node = nodes[index];
    if (!node) return;
    node.classList.add("now");
    node.setAttribute("aria-current", "true");
    if (node.offsetTop < panel.scrollTop || node.offsetTop + node.offsetHeight > panel.scrollTop + panel.clientHeight) {
      panel.scrollTo({ top: Math.max(0, node.offsetTop - 16), behavior: reducedMotion() ? "auto" : "smooth" });
    }
  };
  player.addEventListener("timeupdate", follow);
  player.addEventListener("seeked", follow);
  follow();
  panel.append(list);
}

function drawTranscript(item, player) {
  const wrap = element("div", "transcript-wrap");
  const toggle = element("button", "button quiet transcript-toggle", t("media.transcript_show"));
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", "false");
  const panel = element("div", "transcript");
  panel.hidden = true;
  panel.setAttribute("aria-live", "off"); // a moving line must never be read out while the audio plays
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", t("media.transcript_label", { title: item.title }));
  let loaded = false;
  toggle.addEventListener("click", async () => {
    const open = panel.hidden;
    panel.hidden = !open;
    toggle.textContent = t(open ? "media.transcript_hide" : "media.transcript_show");
    toggle.setAttribute("aria-expanded", String(open));
    if (!open || loaded) return;
    loaded = true;
    try {
      const segments = await loadSegments(item);
      panel.append(element("p", "transcript-hint", t("media.transcript_hint")));
      drawSegments(panel, segments, player);
    } catch {
      loaded = false;
      panel.append(element("p", "transcript-hint", t("media.transcript_failed")));
    }
  });
  wrap.append(toggle, panel);
  return wrap;
}

// ---------- items ----------

function questionLinks(item) {
  const known = item.questions.filter((id) => state.questions.has(id));
  if (!known.length) return null;
  const box = element("span", "covers", `${t("media.covers")}: `);
  const list = element("ul");
  for (const id of known) {
    const { number, text } = state.questions.get(id);
    const link = element("a", "", t("media.question_link", { n: number }));
    link.href = `/lernraum/m/study/?q=${encodeURIComponent(id)}`;
    link.title = text;
    const entry = element("li");
    entry.append(link);
    list.append(entry);
  }
  box.append(list);
  return box;
}

function drawPlayer(item) {
  const player = element(item.kind === "video" ? "video" : "audio");
  player.controls = true;
  player.preload = "metadata";
  if (item.kind === "video") player.setAttribute("playsinline", "");
  player.src = state.urls.get(item.id);
  player.setAttribute("aria-label", t("media.player_label", { title: item.title }));
  player.defaultPlaybackRate = state.speed;
  player.playbackRate = state.speed;
  player.addEventListener("loadedmetadata", () => { player.playbackRate = state.speed; });
  player.addEventListener("play", () => { for (const other of allPlayers()) if (other !== player) other.pause(); }); // one voice at a time
  player.addEventListener("pause", () => { if (state.rerenderLater && !isPlaying()) render(); });
  return player;
}

function drawItem(item) {
  const card = element("li", "item card");
  card.dataset.id = item.id;
  const meta = element("p", "item-meta");
  const minutes = minutesOf(item.seconds);
  if (minutes !== null) meta.append(element("span", "minutes", t(`media.minutes_${minutes === 1 ? "one" : "other"}`, { n: minutes })));
  const links = questionLinks(item);
  if (links) meta.append(links);
  const player = drawPlayer(item);
  card.append(element("h3", "", item.title), meta, player);
  if (item.transcript) card.append(drawTranscript(item, player));
  if (item.credits) card.append(element("p", "credits", t("media.credits", { text: item.credits })));
  return card;
}

function drawSpeed() {
  const bar = element("div", "speed");
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", t("media.speed_label"));
  bar.append(element("span", "speed-label", t("media.speed_label")));
  for (const speed of SPEEDS) {
    const button = element("button", "", t("media.speed_x", { n: speed.toLocaleString(currentLanguage()) }));
    button.type = "button";
    button.dataset.speed = String(speed);
    button.setAttribute("aria-pressed", String(speed === state.speed));
    button.addEventListener("click", () => {
      state.speed = speed;
      setPref("media_speed", speed);
      for (const other of bar.querySelectorAll("button")) other.setAttribute("aria-pressed", String(other === button));
      applySpeed();
    });
    bar.append(button);
  }
  return bar;
}

function drawEmpty() {
  const box = element("div", "card empty-box");
  box.append(element("p", "invite", t("media.empty_title")), element("p", "lead", t("media.empty_hint")));
  return [box];
}

/** Where each item stands (position, transcript open) so a re-draw after a language switch does not send the learner back to 0:00. */
function captureState() {
  return [...app.querySelectorAll(".item")].map((card) => ({
    id: card.dataset.id,
    time: card.querySelector("audio, video").currentTime,
    open: card.querySelector(".transcript") && !card.querySelector(".transcript").hidden,
  }));
}

function restoreState(saved) {
  for (const { id, time, open } of saved) {
    const card = app.querySelector(`.item[data-id="${CSS.escape(id)}"]`);
    if (!card) continue;
    card.querySelector("audio, video").currentTime = time;
    if (open) card.querySelector(".transcript-toggle").click();
  }
}

function render() {
  const saved = captureState();
  state.rerenderLater = false;
  if (state.error) return app.replaceChildren(element("p", "lead", t("media.load_failed", { error: state.error })));
  if (!state.items.length) return app.replaceChildren(...drawEmpty());
  const groups = groupByKind(state.items).map(([kind, items]) => {
    const section = element("section", `kind kind-${kind}`);
    const list = element("ul", "items");
    list.append(...items.map(drawItem));
    section.append(element("h2", "", t(`media.kind_${kind}`)), list);
    return section;
  });
  app.replaceChildren(element("p", "honest", t("media.honest")), drawSpeed(), ...groups);
  return restoreState(saved);
}

// ---------- page ----------

async function load() {
  const response = await fetch(await mediaUrl("av_index.json"));
  state.items = response.ok ? parseIndex(await response.json()) : []; // no index yet = nothing made yet
  const catalog = await getCatalog();
  state.questions = new Map(catalog.questions.map((question) => [question.id, { number: question.number, text: question.text }]));
  await Promise.all(state.items.map(async (item) => state.urls.set(item.id, await mediaUrl(item.file))));
}

window.addEventListener(LANGUAGE_EVENT, () => {
  if (isPlaying()) state.rerenderLater = true; // re-drawing would stop the sound: wait for the next pause
  else render();
});
await loadStrings("/lernraum/m/media/");
applyStrings();
try {
  await load();
} catch (error) {
  state.error = error.message;
}
render();
