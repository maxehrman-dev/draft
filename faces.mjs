// Player headshots. faces-index.json maps each game entry to a verified ESPN headshot URL
// (built by tools/build-faces.mjs). Players without a verified photo, or whose photo fails to load,
// show initials in team colors instead, so nobody ever gets someone else's face.
import { getTeam } from "./data.mjs";

const INDEX_URL = new URL("faces-index.json", import.meta.url).href;
const UNIT_POSITIONS = new Set(["OL", "DST"]);
const SAFE_URL = /^https:\/\/a\.espncdn\.com\/i\/headshots\/nfl\/players\/full\/\d+\.png$/;

let faces = {};
let loading = null;
const broken = new Set();
const waiting = new Set();

function loadIndex() {
  if (loading || typeof fetch !== "function") return loading;
  loading = fetch(INDEX_URL)
    .then((res) => (res.ok ? res.json() : { faces: {} }))
    .then((json) => {
      faces = json && typeof json.faces === "object" ? json.faces : {};
      for (const fn of waiting) fn();
      waiting.clear();
    })
    .catch(() => {
      faces = {};
    });
  return loading;
}

export function initials(name) {
  const parts = String(name).replace(/\s(Jr\.|Sr\.|II|III|IV)$/i, "").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

// Synchronous: the verified headshot URL for this entry, or null.
export function faceUrl(entry) {
  if (!entry || UNIT_POSITIONS.has(entry.pos)) return null;
  const url = faces[entry.id]?.url;
  return url && SAFE_URL.test(url) && !broken.has(url) ? url : null;
}

export function markBroken(url) {
  broken.add(url);
}

// Make sure the index is loaded; calls onUpdate once when it arrives so the page can redraw with photos.
export function wantFaces(_mode, _entries, onUpdate) {
  if (Object.keys(faces).length) return;
  if (onUpdate) waiting.add(onUpdate);
  loadIndex();
}

export function teamColor(teamId) {
  const t = getTeam(teamId);
  return t ? (t.colors[0] === "#000000" ? "#2a2f3a" : t.colors[0]) : "#334155";
}
