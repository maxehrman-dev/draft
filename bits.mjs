// Small pieces of markup shared by the draft, the results and the tutorial.
import { getTeam, logoSmall } from "./data.mjs";
import { faceUrl, markBroken, initials, teamColor } from "./faces.mjs";

export const POS_LABEL = { QB: "Quarterback", RB: "Running back", WR: "Wide receiver", TE: "Tight end", OL: "Offensive line", K: "Kicker", DST: "Defense" };
export const SLOT_ORDER = ["QB", "RB", "WR", "WR", "WR", "TE", "OL", "K", "DST"];

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export const ICON = {
  ball: '<svg viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="16" cy="16" rx="13" ry="8.5" transform="rotate(-35 16 16)" class="ball-skin"/><path d="M11.5 20.5l9-9M13.2 17.6l1.5 1.5M15.4 15.4l1.5 1.5M17.6 13.2l1.5 1.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>'
};

// ---------- logos and faces ----------
const failedLogos = new Set();
function badgeHtml(teamId) {
  const t = getTeam(teamId);
  return `<span class="fallback-badge" style="background:${t.colors[0]}">${t.id}</span>`;
}
export function logoImg(teamId, alt = false) {
  if (failedLogos.has(teamId)) return badgeHtml(teamId);
  const t = getTeam(teamId);
  return `<img src="${esc(logoSmall(teamId))}" alt="${alt ? esc(`${t.city} ${t.name} logo`) : ""}" data-team="${t.id}" decoding="async" />`;
}
export function miniLogo(teamId) {
  return teamId && getTeam(teamId) ? `<span class="mini-logo">${logoImg(teamId)}</span>` : "";
}
const isUnit = (e) => e.pos === "OL" || e.pos === "DST";
function photo(e) {
  const url = faceUrl(e);
  return url ? `<img src="${esc(url)}" alt="" data-face="1" decoding="async" />` : "";
}
// Round face. Players without a verified photo show initials on their team colour.
export function faceHtml(e, size = "") {
  if (isUnit(e)) return `<span class="face unit ${size}">${logoImg(e.team)}</span>`;
  return `<span class="face ${size}" data-eid="${e.id}" style="--tc:${teamColor(e.team)}"><span class="ini" aria-hidden="true">${esc(initials(e.name))}</span>${photo(e)}</span>`;
}
// Photo area of a trading card.
function cardArt(e) {
  if (isUnit(e)) return `<span class="art unit" style="--tc:${teamColor(e.team)}">${logoImg(e.team)}</span>`;
  return `<span class="art" data-eid="${e.id}" style="--tc:${teamColor(e.team)}"><span class="ini" aria-hidden="true">${esc(initials(e.name))}</span>${photo(e)}</span>`;
}
// The headshot list loads after the first cards are on screen. Fill photos in without redrawing them.
export function fillFaces(getEntry) {
  for (const el of document.querySelectorAll("[data-eid]")) {
    if (el.querySelector("img[data-face]")) continue;
    const e = getEntry(el.dataset.eid);
    if (e) el.insertAdjacentHTML("beforeend", photo(e));
  }
}

export const tierOf = (ovr) => (ovr >= 92 ? "elite" : ovr >= 84 ? "star" : "base");
const shortName = (e) => (isUnit(e) ? e.name.replace(/ (Legends )?O-Line$/, " O-Line") : e.name);

// Inside of a player card: overall and position, photo, name.
export function cardInner(e, foot = "") {
  return `<span class="c-top"><b>${e.ovr}</b><i>${e.pos}</i></span>${cardArt(e)}<span class="c-name">${esc(shortName(e))}</span>${foot ? `<span class="c-foot">${foot}</span>` : ""}`;
}
export function bigCard(e, foot = "") {
  return `<div class="pc big ${tierOf(e.ovr)}">${cardInner(e, foot)}</div>`;
}

// A finished image fades in; a failed one falls back to initials or the team's letters.
if (typeof document !== "undefined") {
  document.addEventListener("load", (ev) => ev.target.dataset?.face && ev.target.classList.add("ok"), true);
  document.addEventListener(
    "error",
    (ev) => {
      const img = ev.target;
      if (img.tagName !== "IMG") return;
      if (img.dataset.face) {
        markBroken(img.getAttribute("src"));
        img.remove();
      } else if (img.dataset.team) {
        failedLogos.add(img.dataset.team);
        img.outerHTML = badgeHtml(img.dataset.team);
      }
    },
    true
  );
}

// Write markup only when it changed, so finished animations don't replay, images don't flicker and the
// focused button keeps its focus.
export function put(el, html) {
  if (!el || el._html === html) return false;
  const active = el.contains(document.activeElement) && document.activeElement !== el ? document.activeElement : null;
  const sel = active?.dataset?.act ? `[data-act="${active.dataset.act}"]${active.dataset.v != null ? `[data-v="${active.dataset.v}"]` : ""}` : null;
  el._html = html;
  el.innerHTML = html;
  if (sel) el.querySelector(sel)?.focus({ preventScroll: true });
  return true;
}
