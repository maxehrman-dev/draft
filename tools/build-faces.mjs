// Builds faces-index.json: game entry id -> ESPN headshot URL, verified per player.
// Run with network access to site.api.espn.com and site.web.api.espn.com:
//   node tools/build-faces.mjs
// Current players come from ESPN team rosters. Legends come from ESPN search, accepted only when
// the full name matches exactly (suffixes like "Jr." included), the player is in the NFL league,
// and ESPN's position matches the game's position. Everyone else falls back to initials in the UI.
import fs from "node:fs";
import path from "node:path";
import { TEAMS, MODES, teamEntries } from "../data.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(here, "..", "faces-index.json");
const ESPN_TEAM_IDS = {
  ARI: 22, ATL: 1, BAL: 33, BUF: 2, CAR: 29, CHI: 3, CIN: 4, CLE: 5, DAL: 6, DEN: 7, DET: 8, GB: 9, HOU: 34, IND: 11, JAX: 30, KC: 12,
  LV: 13, LAC: 24, LAR: 14, MIA: 15, MIN: 16, NE: 17, NO: 18, NYG: 19, NYJ: 20, PHI: 21, PIT: 23, SF: 25, SEA: 26, TB: 27, TEN: 10, WAS: 28
};
const POS_OK = { QB: ["QB"], RB: ["RB", "FB"], WR: ["WR"], TE: ["TE"], K: ["PK", "K"] };
const UNITS = new Set(["OL", "DST"]);

// Exact-name key: accents and punctuation ignored, suffixes kept (Jerry Rice ≠ Jerry Rice Jr.).
const key = (n) => String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.'’]/g, "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Returns null when ESPN has no record (404) or keeps failing, so one bad lookup never stops the build.
async function getJson(url) {
  for (let i = 0; i < 3; i += 1) {
    const res = await fetch(url, { headers: { "user-agent": "nfl-auction-draft-builder" } }).catch(() => null);
    if (res?.ok) return res.json();
    if (res?.status === 404) return null;
    await sleep(800 * (i + 1));
  }
  return null;
}

const index = {};
const misses = [];

// 1) Current rosters: one feed per team.
const rosterByTeam = {};
for (const t of TEAMS) {
  const json = await getJson(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${ESPN_TEAM_IDS[t.id]}/roster`);
  if (!json) throw new Error(`Couldn't load the ${t.id} roster from ESPN.`);
  rosterByTeam[t.id] = new Map();
  for (const g of json.athletes || []) {
    for (const a of g.items || []) {
      const k = key(a.fullName || a.displayName);
      rosterByTeam[t.id].set(k, a);
      // On a team's own roster a suffix can't mix people up, so also index "Kyle Pitts Sr." as "kyle pitts".
      const bare = k.replace(/ (jr|sr|ii|iii|iv)$/, "");
      if (bare !== k && !rosterByTeam[t.id].has(bare)) rosterByTeam[t.id].set(bare, a);
    }
  }
  await sleep(120);
}

// 2) Search + verify, for anyone not on the expected roster (legends, mid-season moves).
const searchCache = new Map();
async function searchVerified(name, pos) {
  const k = `${key(name)}|${pos}`;
  if (searchCache.has(k)) return searchCache.get(k);
  let found = null;
  const json = await getJson(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(name)}&limit=10`);
  const players = (json?.results || []).find((r) => r.type === "player")?.contents || [];
  for (const c of players) {
    const id = String(c.uid || "").match(/^s:20~l:28~a:(\d+)$/)?.[1];
    // Exact name, or ESPN adding "Sr." (the older player of the name). Never "Jr.": that's how a son slips in.
    const espnName = key(c.displayName);
    if (!id || (espnName !== key(name) && espnName !== `${key(name)} sr`)) continue;
    const detail = await getJson(`https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/${id}`);
    if (!detail) continue;
    const a = detail.athlete || detail;
    const espnPos = a.position?.abbreviation;
    if (!POS_OK[pos]?.includes(espnPos)) continue;
    if (a.headshot?.href) found = { url: a.headshot.href, espnId: id };
    break;
  }
  searchCache.set(k, found);
  await sleep(150);
  return found;
}

for (const mode of Object.keys(MODES)) {
  for (const t of TEAMS) {
    for (const e of teamEntries(mode, t.id)) {
      if (UNITS.has(e.pos)) continue;
      let hit = null;
      if (mode === "current") {
        const a = rosterByTeam[t.id].get(key(e.name)) || rosterByTeam[t.id].get(key(e.name).replace(/ (jr|sr|ii|iii|iv)$/, ""));
        if (a && POS_OK[e.pos]?.includes(a.position?.abbreviation) && a.headshot?.href) hit = { url: a.headshot.href, espnId: String(a.id) };
      }
      if (!hit) hit = await searchVerified(e.name, e.pos);
      if (hit && /^https:\/\/a\.espncdn\.com\/i\/headshots\/nfl\/players\/full\/\d+\.png$/.test(hit.url)) index[e.id] = hit;
      else misses.push(`${e.id} ${e.name}`);
    }
  }
}

fs.writeFileSync(OUT, JSON.stringify({ built: new Date().toISOString().slice(0, 10), faces: index }, null, 0) + "\n");
console.log(`faces: ${Object.keys(index).length}, no verified photo: ${misses.length}`);
console.log(misses.join("\n"));
