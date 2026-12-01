// Checks the "current" rosters in data.mjs against ESPN's live team rosters and depth charts.
// Run with network access to site.api.espn.com:
//   NODE_USE_ENV_PROXY=1 node tools/check-rosters.mjs > roster-report.txt
// For every team it reports listed players who are no longer on that roster, who are on injured
// reserve or otherwise out, and depth-chart starters (QB1, RB1, top WRs, TE1, K, OL, defense) the
// game doesn't list. It changes nothing; a person decides what to update.
import { TEAMS, CURRENT } from "../data.mjs";

const ESPN_TEAM_IDS = {
  ARI: 22, ATL: 1, BAL: 33, BUF: 2, CAR: 29, CHI: 3, CIN: 4, CLE: 5, DAL: 6, DEN: 7, DET: 8, GB: 9, HOU: 34, IND: 11, JAX: 30, KC: 12,
  LV: 13, LAC: 24, LAR: 14, MIA: 15, MIN: 16, NE: 17, NO: 18, NYG: 19, NYJ: 20, PHI: 21, PIT: 23, SF: 25, SEA: 26, TB: 27, TEN: 10, WAS: 28
};
const key = (n) =>
  String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.'’]/g, "").replace(/ (jr|sr|ii|iii|iv)$/, "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url) {
  for (let i = 0; i < 3; i += 1) {
    const res = await fetch(url, { headers: { "user-agent": "nfl-auction-draft-checker" } }).catch(() => null);
    if (res?.ok) return res.json();
    if (res?.status === 404) return null;
    await sleep(800 * (i + 1));
  }
  return null;
}
const injuryOf = (a) => {
  const inj = (a?.injuries || [])[0];
  return inj ? `${inj.status || inj.type?.description || "injured"}${inj.details?.type ? ` (${inj.details.type})` : ""}` : "";
};

// Everyone on any roster, for "where did he go?" lookups.
const everywhere = new Map();
const report = [];
for (const t of TEAMS) {
  const id = ESPN_TEAM_IDS[t.id];
  let roster = null;
  let depth = null;
  for (let tries = 0; tries < 4 && !(roster?.athletes || []).some((g) => g.items?.length); tries += 1) {
    if (tries) await sleep(1500 * tries);
    roster = await getJson(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${id}/roster`);
  }
  if (!(roster?.athletes || []).some((g) => g.items?.length)) throw new Error(`Couldn't load the ${t.id} roster from ESPN.`);
  for (let tries = 0; tries < 4 && !depth?.depthchart?.length; tries += 1) {
    if (tries) await sleep(1500 * tries);
    depth = await getJson(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${id}/depthcharts`);
  }
  const players = new Map();
  for (const g of roster?.athletes || []) for (const a of g.items || []) {
    players.set(key(a.fullName), a);
    everywhere.set(key(a.fullName), { team: t.id, a });
  }
  const starters = {};
  for (const formation of depth?.depthchart || []) {
    for (const [slot, info] of Object.entries(formation.positions || {})) {
      const names = (info.athletes || []).map((x) => x.displayName);
      (starters[slot] ||= []).push(...names.slice(0, 2));
    }
  }
  report.push({ t, players, starters });
  await sleep(150);
}

for (const { t, players, starters } of report) {
  const lines = [];
  const listed = CURRENT[t.id];
  const listedNames = new Set();
  for (const [pos, list] of Object.entries(listed)) {
    for (const [name, ovr, notable] of list) {
      const names = pos === "OL" || pos === "DST" ? String(notable || "").split(" · ").filter(Boolean) : [name];
      for (const n of names) {
        listedNames.add(key(n));
        const a = players.get(key(n));
        if (!a) {
          const elsewhere = everywhere.get(key(n));
          lines.push(`  GONE  ${pos} ${n}${elsewhere ? ` → now on ${elsewhere.team}` : " → not on any NFL roster"}`);
        } else {
          const inj = injuryOf(a);
          const status = a.status?.type && a.status.type !== "active" ? a.status.name : "";
          if (inj || status) lines.push(`  HURT  ${pos} ${n} (${ovr}): ${[status, inj].filter(Boolean).join(" · ")}`);
        }
      }
    }
  }
  // Depth-chart starters the game doesn't list (offense skill spots + kicker).
  const want = { qb: "QB", rb: "RB", wr1: "WR", wr2: "WR", wr3: "WR", te: "TE", pk: "K" };
  const missing = new Set();
  for (const [slot, pos] of Object.entries(want)) {
    const first = (starters[slot] || [])[0];
    if (first && !listedNames.has(key(first))) missing.add(`${pos} ${first}${injuryOf(players.get(key(first))) ? ` [${injuryOf(players.get(key(first)))}]` : ""}`);
  }
  if (missing.size) lines.push(`  START depth-chart starters not listed: ${[...missing].join(", ")}`);
  console.log(`${t.id}${lines.length ? "" : "  ok"}`);
  for (const l of lines) console.log(l);
  if (process.argv.includes("--depth")) {
    const show = (slots, n) => slots.flatMap((sl) => (starters[sl] || []).slice(0, n)).filter((v, i, a) => a.indexOf(v) === i)
      .map((nm) => { const inj = injuryOf(players.get(key(nm))); const st = players.get(key(nm))?.status?.type; return `${nm}${inj || (st && st !== "active") ? `[${inj || st}]` : ""}`; }).join(", ");
    console.log(`  depth QB: ${show(["qb"], 2)} | RB: ${show(["rb"], 2)} | WR: ${show(["wr1", "wr2", "wr3"], 2)} | TE: ${show(["te"], 2)} | K: ${show(["pk"], 1)}`);
    console.log(`  depth OL: ${show(["lt", "lg", "c", "rg", "rt"], 1)}`);
    console.log(`  depth DEF: ${show(["lde", "rde", "ldt", "rdt", "nt", "wlb", "mlb", "slb", "lilb", "rilb", "lolb", "rolb", "lcb", "rcb", "ss", "fs", "edge", "le", "re"], 1)}`);
  }
}
