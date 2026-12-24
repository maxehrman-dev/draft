// Pure game logic for the NFL Auction Draft: auction state machine, game/season simulation, legacy rating.
// Runs in the browser and in Node tests. All randomness comes from a seeded RNG stored in state,
// so the host can replay or verify any result.
import { TEAMS, MODES, POSITION_ORDER, teamEntries, getEntry, getTeam } from "./data.mjs";

export const SLOTS = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 1, K: 1, DST: 1 };
export const TOTAL_SLOTS = Object.values(SLOTS).reduce((a, b) => a + b, 0);
export const STARTING_BUDGET = 22;
export const RESPINS_PER_PLAYER = 2;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const REPLACEMENT_OVR = 68;

// ---------- RNG (mulberry32, state kept as a uint32 in the game state) ----------
export function rand(holder) {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randInt(h, min, max) {
  return min + Math.floor(rand(h) * (max - min + 1));
}
function pick(h, list) {
  return list[Math.floor(rand(h) * list.length)];
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
export function newSeed() {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

// ---------- Players / lineup helpers ----------
function emptyLineup() {
  return Object.fromEntries(POSITION_ORDER.map((p) => [p, []]));
}
export function openSlots(player, pos) {
  return SLOTS[pos] - player.lineup[pos].length;
}
export function totalOpen(player) {
  return POSITION_ORDER.reduce((n, pos) => n + openSlots(player, pos), 0);
}
export function maxBid(player) {
  const open = totalOpen(player);
  if (!open) return 0;
  // Always keep $1 for every other open slot so a lineup can always be completed.
  return Math.max(0, player.budget - (open - 1));
}
export function isTaken(state, entry) {
  return Boolean(state.taken[entry.id]) || state.takenNames.includes(entry.name);
}
export function canTake(state, idx, entry) {
  const p = state.players[idx];
  return !isTaken(state, entry) && openSlots(p, entry.pos) > 0 && maxBid(p) >= 1;
}
// Can this player use anyone on the team? (needed to bid for that team's pick)
export function teamUseful(state, idx, teamId) {
  return teamEntries(state.mode, teamId).some((e) => canTake(state, idx, e));
}
export function eligibleTeams(state, idx) {
  return TEAMS.filter((t) => teamEntries(state.mode, t.id).some((e) => canTake(state, idx, e))).map((t) => t.id);
}

export function cleanName(value, fallback = "Player") {
  const name = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
  return name || fallback;
}
export function cleanElo(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(100, Math.min(3000, n)) : 1000;
}

// The wheel's order for a seed. Games made with `wheel: true` follow it, so two drafts from the same
// seed see the same teams in the same order whatever anyone bids.
export function wheelOrder(seed) {
  const h = { rng: (seed ^ 0x5bd1e995) >>> 0 };
  const order = TEAMS.map((t) => t.id);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand(h) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function createGame({ mode, players, seed = newSeed(), ranked = false, wheel = false }) {
  if (!MODES[mode]) throw new Error("Pick Current or All-Time rosters first.");
  if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new Error(`A game needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  }
  seed = Number(seed) >>> 0;
  const init = {
    mode,
    seed,
    ranked: Boolean(ranked),
    wheel: Boolean(wheel),
    players: players.map((p, i) => ({ name: cleanName(p?.name, `Player ${i + 1}`), elo: cleanElo(p?.elo) }))
  };
  const state = {
    v: 1,
    mode,
    ranked: init.ranked,
    seed,
    init,
    history: [],
    rng: seed,
    order: init.wheel ? wheelOrder(seed) : null,
    phase: "draft",
    step: "spin",
    players: init.players.map((p) => ({
      name: p.name,
      elo: p.elo,
      budget: STARTING_BUDGET,
      lineup: emptyLineup(),
      respins: RESPINS_PER_PLAYER
    })),
    starter: 0,
    opener: 0,
    declined: [],
    team: null,
    usedTeams: [],
    spin: { id: 0, team: null },
    auction: null,
    pick: null,
    taken: {},
    takenNames: [],
    lastAward: null,
    log: [],
    results: null,
    rev: 0
  };
  // Two players: a coin toss. More: draw for the first spin, then go around the table in seat order.
  state.starter = state.players.length === 2 ? (rand(state) < 0.5 ? 0 : 1) : Math.floor(rand(state) * state.players.length);
  state.opener = state.starter;
  addLog(state, state.players.length === 2 ? `Coin toss: ${state.players[state.starter].name} starts the first bid.` : `Draw: ${state.players[state.starter].name} spins first, then play goes around the table.`);
  return state;
}

function addLog(state, text) {
  state.log.push(text);
  if (state.log.length > 60) state.log.shift();
}

// Teams the wheel can land on right now: useful to the spinner, and shown the fewest times so far.
// So nothing repeats until every useful team has come up, and even then no team comes up a third
// time while another has only been seen once.
export function spinnableTeams(state) {
  const eligible = eligibleTeams(state, state.starter);
  const seen = {};
  for (const t of state.usedTeams) seen[t] = (seen[t] || 0) + 1;
  const least = Math.min(...eligible.map((t) => seen[t] || 0));
  return eligible.filter((t) => (seen[t] || 0) === least);
}

// Seats go around the table in player order. The next seat after `from` that passes the test, or null.
export function nextSeat(state, from, ok) {
  const n = state.players.length;
  for (let k = 1; k < n; k += 1) {
    const i = (from + k) % n;
    if (ok(i)) return i;
  }
  return null;
}

// Who may open the bidding right now: the spinner first; if they pass, the next player around the table.
export function openerOf(state) {
  return state.opener ?? state.starter;
}

// The next player who could open this pick if the current opener passes.
export function nextOpener(state) {
  const o = openerOf(state);
  const declined = state.declined || [];
  return nextSeat(state, o, (i) => !declined.includes(i) && teamUseful(state, i, state.team) && maxBid(state.players[i]) >= 1);
}

// What happens if the current opener passes: "handoff" (the next player who can use this team gets to
// open) or "skip" (everyone passed: nobody takes this pick and the next player spins).
// Passing is always allowed. Once every team has been shown, the wheel can land on a team again.
export function declineOutcome(state) {
  if (state.phase !== "draft" || state.step !== "open") return null;
  return nextOpener(state) !== null ? "handoff" : "skip";
}

function passTurn(state) {
  // Take turns starting the bid, around the table. A player with a full lineup is skipped.
  const next = nextSeat(state, state.starter, (i) => totalOpen(state.players[i]) > 0);
  state.starter = next ?? state.starter;
  state.opener = state.starter;
  state.declined = [];
  state.step = "spin";
}

// Players still in an auction besides the leader: they haven't passed, can use this team, and can top the bid.
export function auctionRivals(state) {
  const a = state.auction;
  if (!a) return [];
  return state.players
    .map((_, i) => i)
    .filter((i) => i !== a.leader && !a.out.includes(i) && teamUseful(state, i, a.team) && maxBid(state.players[i]) >= a.high + 1);
}

function doSpin(state) {
  const pool = spinnableTeams(state);
  const team = state.order ? state.order.find((t) => pool.includes(t)) : pick(state, pool);
  state.usedTeams.push(team);
  state.team = team;
  state.spin = { id: state.spin.id + 1, team, by: state.starter };
  state.opener = state.starter;
  state.declined = [];
  state.step = "open";
  const t = getTeam(team);
  addLog(state, `${state.players[state.starter].name} spun the ${t.city} ${t.name}.`);
}

// The bidding is for the team's pick: the winner then chooses one player from that team.
function winPick(state, idx, price, note) {
  const t = getTeam(state.team);
  state.auction = null;
  state.pick = { player: idx, price, note };
  state.step = "choose";
  addLog(state, `${state.players[idx].name} won the ${t.name} pick for $${price}${note ? ` · ${note}` : ""}.`);
}

function award(state, idx, entry, price, note) {
  const p = state.players[idx];
  p.lineup[entry.pos].push({ id: entry.id, price });
  p.budget -= price;
  state.taken[entry.id] = idx + 1;
  state.takenNames.push(entry.name);
  state.auction = null;
  state.pick = null;
  state.lastAward = { id: (state.lastAward?.id || 0) + 1, entryId: entry.id, player: idx, price, note };
  addLog(state, `${p.name} chose ${entry.name} (${entry.pos}, ${entry.ovr}) for $${price}.`);

  const done = state.players.every((pl) => totalOpen(pl) === 0);
  if (done) {
    state.phase = "results";
    state.step = null;
    state.team = null;
    if (state.order) reseedForGames(state);
    state.results = simulateAll(state);
    return;
  }
  passTurn(state);
}

export function applyAction(state, action, actor) {
  const fail = (error) => ({ ok: false, error });
  if (state.phase !== "draft") return fail("The draft is over.");
  if (!action || typeof action !== "object") return fail("Unknown action.");
  if (!Number.isInteger(actor) || actor < 0 || actor >= state.players.length) return fail("Unknown player.");
  const me = state.players[actor];
  if (!me) return fail("Unknown player.");
  const two = state.players.length === 2;

  switch (action.type) {
    case "spin": {
      if (state.step !== "spin") return fail("Not time to spin.");
      if (actor !== state.starter) return fail("It's not your spin.");
      doSpin(state);
      break;
    }
    case "respin": {
      if (state.step !== "open" || actor !== state.starter || openerOf(state) !== actor || (state.declined || []).length) return fail("You can only re-spin before you open the bid.");
      if (me.respins <= 0) return fail("No re-spins left.");
      me.respins -= 1;
      doSpin(state);
      break;
    }
    case "open": {
      if (state.step !== "open" || actor !== openerOf(state)) return fail("It's not your turn to open the bid.");
      const bid = Math.floor(Number(action.bid));
      if (!(bid >= 1 && bid <= maxBid(me))) return fail(`Opening bid must be $1–$${maxBid(me)}.`);
      const t = getTeam(state.team);
      state.auction = { team: state.team, high: bid, leader: actor, turn: null, out: [...(state.declined || [])].filter((i) => i !== actor), history: [{ p: actor, bid }] };
      const first = nextSeat(state, actor, (i) => auctionRivals(state).includes(i));
      if (first === null) {
        winPick(state, actor, bid, "uncontested");
      } else {
        state.auction.turn = first;
        state.step = "bid";
        addLog(state, `${me.name} opened the bidding on the ${t.name} pick at $${bid}.`);
      }
      break;
    }
    case "decline": {
      if (state.step !== "open" || actor !== openerOf(state)) return fail("It's not your turn to open the bid.");
      const outcome = declineOutcome(state);
      const t = getTeam(state.team);
      if (outcome === "handoff") {
        const next = nextOpener(state);
        state.declined = [...(state.declined || []), actor];
        state.opener = next;
        addLog(state, `${me.name} passed on the ${t.name} pick. ${state.players[next].name} can open the bidding.`);
      } else {
        addLog(state, `${me.name} passed. Nobody takes the ${t.name} pick.`);
        state.lastSkip = { id: (state.lastSkip?.id || 0) + 1, team: state.team, by: actor };
        state.team = null;
        passTurn(state);
      }
      break;
    }
    case "raise": {
      const a = state.auction;
      if (state.step !== "bid" || !a || a.turn !== actor) return fail("It's not your bid.");
      const bid = Math.floor(Number(action.bid));
      if (!(bid > a.high && bid <= maxBid(me))) return fail(`Raise must be $${a.high + 1}–$${maxBid(me)}.`);
      a.high = bid;
      a.leader = actor;
      a.history.push({ p: actor, bid });
      const next = nextSeat(state, actor, (i) => auctionRivals(state).includes(i));
      if (next === null) {
        winPick(state, actor, bid, two ? `${state.players[1 - actor].name} can't go higher` : "nobody can go higher");
      } else {
        a.turn = next;
      }
      break;
    }
    case "pass": {
      const a = state.auction;
      if (state.step !== "bid" || !a || a.turn !== actor) return fail("It's not your call.");
      a.out.push(actor);
      a.history.push({ p: actor, pass: true });
      const next = nextSeat(state, actor, (i) => auctionRivals(state).includes(i));
      if (next === null) {
        winPick(state, a.leader, a.high, two ? `${me.name} let it go` : "everyone else passed");
      } else {
        a.turn = next;
        addLog(state, `${me.name} dropped out at $${a.high}.`);
      }
      break;
    }
    case "choose": {
      const pk = state.pick;
      if (state.step !== "choose" || !pk || pk.player !== actor) return fail("It's not your pick.");
      const entry = getEntry(String(action.entryId || ""));
      if (!entry || entry.team !== state.team || !entry.id.startsWith(`${state.mode}:`)) return fail("Choose a player from this team.");
      if (!canTake(state, actor, entry)) return fail("You can't add that player (taken or slot full).");
      award(state, actor, entry, pk.price, pk.note);
      break;
    }
    default:
      return fail("Unknown action.");
  }
  const record = { type: action.type, by: actor };
  if (action.type === "open" || action.type === "raise") record.bid = Math.floor(Number(action.bid));
  if (action.type === "choose") record.entryId = String(action.entryId);
  state.history.push(record);
  state.rev += 1;
  return { ok: true };
}

// Drafts on a shared wheel start from the same seed, so the games need their own luck: it comes from
// the seed and the teams together. Otherwise everyone on today's wheel would see the same scores.
function reseedForGames(state) {
  let h = state.seed ^ 0x811c9dc5;
  for (const p of state.players) {
    for (const e of lineupEntries(p)) for (const c of `${e.id}$${e.price}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
    h = Math.imul(h ^ 0x7c, 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  state.rng = (h ^ (h >>> 15)) >>> 0;
}

// Two finished teams that were drafted separately play it out: showdown, season and playoffs.
// `teams` is [{ name, picks: [{ id, price }] }]. The same teams and seed always give the same result.
export function faceOff({ mode, seed, teams }) {
  const state = createGame({ mode, seed, players: teams });
  teams.forEach((t, i) => {
    const p = state.players[i];
    for (const { id, price } of t.picks) {
      const e = getEntry(id);
      p.lineup[e.pos].push({ id, price });
      p.budget -= price;
      state.taken[id] = i + 1;
      state.takenNames.push(e.name);
    }
  });
  state.phase = "results";
  state.step = null;
  reseedForGames(state);
  state.results = simulateAll(state);
  return state;
}

// Rebuild a game from its setup and the list of moves. The online guest uses this instead of
// trusting the host's state, so every move is re-checked against the rules on both devices.
export function replayGame(init, history) {
  if (!init || typeof init !== "object" || !Array.isArray(history) || history.length > 2000) {
    return { ok: false, error: "Bad game data." };
  }
  let state;
  try {
    state = createGame({ mode: init.mode, seed: init.seed, ranked: init.ranked, wheel: init.wheel, players: init.players });
  } catch (error) {
    return { ok: false, error: error.message };
  }
  for (const move of history) {
    const result = applyAction(state, move, move?.by);
    if (!result.ok) return { ok: false, error: `Out of sync: ${result.error}` };
  }
  return { ok: true, state };
}

// ---------- Ratings ----------
export function lineupEntries(player) {
  const out = [];
  for (const pos of POSITION_ORDER) for (const slot of player.lineup[pos]) out.push({ ...getEntry(slot.id), price: slot.price });
  return out;
}

function ratingsFrom(byPos) {
  const avg = (list) => list.reduce((s, e) => s + e.ovr, 0) / Math.max(1, list.length);
  const qb = avg(byPos.QB), rb = avg(byPos.RB), wr = avg(byPos.WR), te = avg(byPos.TE), ol = avg(byPos.OL);
  const off = qb * 0.34 + rb * 0.12 + wr * 0.26 + te * 0.1 + ol * 0.18;
  return { off: round1(off), def: avg(byPos.DST), k: avg(byPos.K) };
}
function round1(v) {
  return Math.round(v * 10) / 10;
}
export function overall(r) {
  return Math.round(r.off * 0.62 + r.def * 0.3 + r.k * 0.08);
}

// The overall shown everywhere: the plain average OVR of the drafted players (one decimal), or null.
export function lineupAverage(player) {
  const picks = lineupEntries(player);
  return picks.length ? Math.round((picks.reduce((sum, e) => sum + e.ovr, 0) / picks.length) * 10) / 10 : null;
}

export function userTeam(player) {
  const entries = lineupEntries(player);
  const byPos = Object.fromEntries(POSITION_ORDER.map((p) => [p, entries.filter((e) => e.pos === p)]));
  return { name: player.name, byPos, ...ratingsFrom(byPos) };
}

// Real NFL team, with any player drafted in this game replaced by a backup.
export function leagueTeam(mode, teamId, takenNames = []) {
  const t = getTeam(teamId);
  const entries = teamEntries(mode, teamId);
  const byPos = {};
  for (const pos of POSITION_ORDER) {
    const pool = entries
      .filter((e) => e.pos === pos)
      .map((e) => (takenNames.includes(e.name) ? { ...e, name: `${t.name} backup`, ovr: REPLACEMENT_OVR } : e))
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, SLOTS[pos]);
    while (pool.length < SLOTS[pos]) pool.push({ pos, name: `${t.name} backup`, ovr: REPLACEMENT_OVR });
    byPos[pos] = pool;
  }
  return { id: teamId, name: `${t.city} ${t.name}`, short: t.name, conf: t.conf, byPos, ...ratingsFrom(byPos) };
}

// ---------- Game simulation ----------
function weightedPick(h, list) {
  const total = list.reduce((s, e) => s + Math.pow(e.ovr - 50, 2), 0);
  let r = rand(h) * total;
  for (const e of list) {
    r -= Math.pow(e.ovr - 50, 2);
    if (r <= 0) return e;
  }
  return list[list.length - 1];
}
function last(name) {
  const parts = String(name).split(" ");
  return parts.length > 1 && !/(Jr\.|Sr\.|II|III)$/.test(parts[parts.length - 1]) ? parts[parts.length - 1] : parts.slice(-2).join(" ");
}

function driveResult(h, off, def, detail) {
  const edge = (off.off - def.def) / 10;
  const pDefTD = 0.012 + Math.max(0, def.def - 80) * 0.0015;
  const pTO = clamp(0.11 - 0.025 * edge, 0.04, 0.24);
  const pTD = clamp(0.21 + 0.06 * edge, 0.07, 0.48);
  const pFG = 0.17;
  const r = rand(h);
  if (r < pDefTD) return { kind: "defTD", text: detail ? `${defUnit(def)} returns a turnover for a touchdown` : "" };
  if (r < pDefTD + pTO) return { kind: "TO", text: detail ? turnoverText(h, off, def) : "" };
  if (r < pDefTD + pTO + pTD) {
    const xp = rand(h) < 0.95;
    return { kind: "TD", pts: xp ? 7 : 6, text: detail ? tdText(h, off) + (xp ? "" : " (PAT no good)") : "" };
  }
  if (r < pDefTD + pTO + pTD + pFG) {
    const dist = randInt(h, 24, 55);
    const make = clamp(0.98 - (dist - 20) * 0.012 + (off.k - 80) * 0.008, 0.35, 0.99);
    const kicker = off.byPos?.K?.[0]?.name || "Kicker";
    if (rand(h) < make) return { kind: "FG", pts: 3, text: detail ? `${kicker} ${dist}-yd field goal` : "" };
    return { kind: "FGX", text: detail ? `${kicker} misses from ${dist}` : "" };
  }
  return { kind: "punt" };
}
function defUnit(team) {
  return team.byPos?.DST?.[0]?.name || "Defense";
}
function tdText(h, team) {
  const qb = team.byPos?.QB?.[0];
  const yards = rand(h) < 0.55 ? randInt(h, 1, 15) : randInt(h, 16, 78);
  if (rand(h) < 0.62 && qb) {
    const target = weightedPick(h, [...(team.byPos.WR || []), ...(team.byPos.TE || [])]);
    return `${last(qb.name)} ${yards}-yd TD pass to ${target.name}`;
  }
  const runner = rand(h) < 0.82 ? team.byPos?.RB?.[0] : qb;
  return `${runner ? runner.name : "Running back"} ${yards}-yd TD run`;
}
function turnoverText(h, off, def) {
  const qb = off.byPos?.QB?.[0];
  return rand(h) < 0.6 && qb ? `${defUnit(def)} picks off ${last(qb.name)}` : `${defUnit(def)} forces a fumble`;
}

export const HOME_EDGE = 2.5; // offense rating bump for the home team in playoff games

export function simGame(h, A, B, { allowTie = false, detail = false, homeEdge = 0 } = {}) {
  const teams = homeEdge ? [{ ...A, off: A.off + homeEdge }, B] : [A, B];
  const score = [0, 0];
  const quarters = [[0, 0, 0, 0], [0, 0, 0, 0]];
  const plays = [];
  const drives = randInt(h, 11, 13);
  let poss = rand(h) < 0.5 ? 0 : 1;
  const total = drives * 2;
  for (let d = 0; d < total; d += 1) {
    const q = Math.min(3, Math.floor((d / total) * 4));
    const off = teams[poss];
    const def = teams[1 - poss];
    const res = driveResult(h, off, def, detail);
    if (res.kind === "defTD") {
      score[1 - poss] += 7;
      quarters[1 - poss][q] += 7;
    } else if (res.pts) {
      score[poss] += res.pts;
      quarters[poss][q] += res.pts;
    }
    if (detail && res.text) plays.push({ q: q + 1, team: res.kind === "defTD" || res.kind === "TO" ? 1 - poss : poss, kind: res.kind, text: res.text, score: [...score] });
    poss = 1 - poss;
  }
  let ot = false;
  if (score[0] === score[1]) {
    ot = true;
    const maxRounds = allowTie ? 1 : 8;
    for (let round = 0; round < maxRounds && score[0] === score[1]; round += 1) {
      for (let k = 0; k < 2 && score[0] === score[1]; k += 1) {
        const off = teams[poss];
        const res = driveResult(h, off, teams[1 - poss], detail);
        if (res.kind === "defTD") score[1 - poss] += 6;
        else if (res.pts) score[poss] += res.kind === "TD" ? 6 : 3;
        if (detail && res.text) plays.push({ q: "OT", team: res.kind === "defTD" || res.kind === "TO" ? 1 - poss : poss, kind: res.kind, text: res.text, score: [...score] });
        poss = 1 - poss;
      }
    }
    if (!allowTie && score[0] === score[1]) {
      const w = A.k + rand(h) * 10 >= B.k + rand(h) * 10 ? 0 : 1;
      score[w] += 3;
      if (detail) plays.push({ q: "OT", team: w, kind: "FG", text: `${teams[w].byPos?.K?.[0]?.name || "Kicker"} walk-off field goal`, score: [...score] });
    }
  }
  const winner = score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : -1;
  return { score, winner, ot, quarters: detail ? quarters : undefined, plays: detail ? plays : undefined };
}

// ---------- Season + playoffs ----------
const ROUND_NAMES = ["Wild Card", "Divisional", "Conference Championship", "Super Bowl"];
export const FINISH_LABELS = [
  "Missed the playoffs",
  "Lost in the Wild Card round",
  "Lost in the Divisional round",
  "Lost the Conference Championship",
  "Lost the Super Bowl",
  "Super Bowl Champion"
];

function compareStanding(a, b) {
  const pct = (t) => (t.w + t.t * 0.5) / Math.max(1, t.w + t.l + t.t);
  return pct(b) - pct(a) || b.pf - b.pa - (a.pf - a.pa) || a.tb - b.tb;
}

export function simulateAll(state) {
  const h = state; // advances the shared RNG
  const n = state.players.length;
  const users = state.players.map((p, i) => ({ ...userTeam(p), user: true, id: `U${i}`, conf: i % 2 ? "NFC" : "AFC" }));
  // Two players: one head-to-head showdown. Three or four: a round robin, everyone plays everyone once.
  const showdown = n === 2 ? simGame(h, users[0], users[1], { detail: true }) : null;
  const roundRobin = n === 2 ? null : roundRobinOf(h, users);

  const league = TEAMS.map((t) => leagueTeam(state.mode, t.id, state.takenNames));
  const all = [...league, ...users];
  const rec = Object.fromEntries(all.map((t) => [t.id, { id: t.id, name: t.name, conf: t.conf, w: 0, l: 0, t: 0, pf: 0, pa: 0, tb: rand(h) }]));
  const userGames = Object.fromEntries(users.map((u) => [u.id, []]));

  for (let week = 1; week <= 17; week += 1) {
    const order = all.map((t) => t);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand(h) * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    // An odd number of teams means one real NFL team has a bye this week. Drafted teams always play.
    if (order.length % 2) {
      const real = order.map((t, i) => (t.user ? -1 : i)).filter((i) => i >= 0);
      order.splice(real[Math.floor(rand(h) * real.length)], 1);
    }
    for (let i = 0; i < order.length; i += 2) {
      const A = order[i];
      const B = order[i + 1];
      const g = simGame(h, A, B, { allowTie: true });
      const ra = rec[A.id];
      const rb = rec[B.id];
      ra.pf += g.score[0]; ra.pa += g.score[1];
      rb.pf += g.score[1]; rb.pa += g.score[0];
      if (g.winner === 0) { ra.w += 1; rb.l += 1; } else if (g.winner === 1) { rb.w += 1; ra.l += 1; } else { ra.t += 1; rb.t += 1; }
      for (const [me, them, us, op] of [[A, B, g.score[0], g.score[1]], [B, A, g.score[1], g.score[0]]]) {
        if (userGames[me.id]) userGames[me.id].push({ week, opp: them.id, oppName: them.user ? them.name : them.short, us, them: op, res: us > op ? "W" : us < op ? "L" : "T" });
      }
    }
  }

  const standings = {};
  const seeds = {};
  for (const conf of ["AFC", "NFC"]) {
    const table = Object.values(rec).filter((r) => r.conf === conf).sort(compareStanding);
    standings[conf] = table.map((r, i) => ({ id: r.id, name: r.name, w: r.w, l: r.l, t: r.t, pf: r.pf, pa: r.pa, seed: i < 7 ? i + 1 : null }));
    seeds[conf] = table.slice(0, 7).map((r) => r.id);
  }

  const byId = Object.fromEntries(all.map((t) => [t.id, t]));
  const playoffGames = [];
  const exitRound = {}; // id -> round index where they lost (0..3), or 4 for champion
  const playGame = (round, conf, hiId, loId) => {
    const g = simGame(h, byId[hiId], byId[loId], { homeEdge: round < 3 ? HOME_EDGE : 0 });
    const winId = g.winner === 0 ? hiId : loId;
    const loseId = winId === hiId ? loId : hiId;
    exitRound[loseId] = round;
    playoffGames.push({ round, roundName: ROUND_NAMES[round], conf, home: hiId, away: loId, homeName: byId[hiId].name, awayName: byId[loId].name, score: g.score, ot: g.ot, winner: winId });
    return winId;
  };
  const confChamps = {};
  for (const conf of ["AFC", "NFC"]) {
    const s = seeds[conf];
    const seedOf = (id) => s.indexOf(id) + 1;
    const wc = [playGame(0, conf, s[1], s[6]), playGame(0, conf, s[2], s[5]), playGame(0, conf, s[3], s[4])];
    const remaining = [s[0], ...wc].sort((a, b) => seedOf(a) - seedOf(b));
    const d1 = playGame(1, conf, remaining[0], remaining[3]);
    const d2 = playGame(1, conf, remaining[1], remaining[2]);
    const [hi, lo] = seedOf(d1) < seedOf(d2) ? [d1, d2] : [d2, d1];
    confChamps[conf] = playGame(2, conf, hi, lo);
  }
  const champ = playGame(3, "SB", confChamps.AFC, confChamps.NFC);
  exitRound[champ] = 4;

  const seasons = users.map(({ id }) => {
    const r = rec[id];
    const conf = byId[id].conf;
    const seed = seeds[conf].includes(id) ? seeds[conf].indexOf(id) + 1 : null;
    const finishLevel = seed ? (exitRound[id] ?? 0) + 1 : 0;
    return {
      id,
      conf,
      w: r.w, l: r.l, t: r.t, pf: r.pf, pa: r.pa, tb: r.tb,
      rank: standings[conf].findIndex((x) => x.id === id) + 1,
      seed,
      games: userGames[id],
      playoffs: playoffGames.filter((g) => g.home === id || g.away === id),
      finishLevel,
      finish: FINISH_LABELS[finishLevel]
    };
  });

  const { places, reasons } = rankPlayers(seasons, showdown, roundRobin);
  return {
    // `avg` is the overall players see (average OVR of the lineup); `ovr` is the position-weighted
    // strength the simulation uses internally.
    ratings: users.map((u, i) => ({ off: u.off, def: u.def, k: u.k, ovr: overall(u), avg: lineupAverage(state.players[i]) })),
    showdown,
    roundRobin,
    seasons,
    standings,
    playoffGames,
    champion: { id: champ, name: byId[champ].name },
    places,
    placeReasons: reasons,
    winner: places[0],
    reason: reasons[0]
  };
}

// Every drafted team plays every other once. Ties stand (no overtime decider) like the regular season.
function roundRobinOf(h, users) {
  const games = [];
  const table = users.map((_, i) => ({ p: i, w: 0, l: 0, t: 0, pf: 0, pa: 0 }));
  for (let a = 0; a < users.length; a += 1) {
    for (let b = a + 1; b < users.length; b += 1) {
      const g = simGame(h, users[a], users[b], { allowTie: true });
      games.push({ a, b, score: g.score, winner: g.winner === 0 ? a : g.winner === 1 ? b : null, ot: g.ot });
      table[a].pf += g.score[0]; table[a].pa += g.score[1];
      table[b].pf += g.score[1]; table[b].pa += g.score[0];
      if (g.winner === 0) { table[a].w += 1; table[b].l += 1; } else if (g.winner === 1) { table[b].w += 1; table[a].l += 1; } else { table[a].t += 1; table[b].t += 1; }
    }
  }
  return { games, table };
}

// Final order: deeper playoff run, then better record, then the head-to-head (showdown or round robin),
// then point difference, then the season's coin-flip tiebreak.
function rankPlayers(seasons, showdown, roundRobin) {
  const idx = seasons.map((_, i) => i);
  const rr = roundRobin ? roundRobin.table : null;
  const h2h = (a, b) => {
    if (showdown) return showdown.winner === a ? -1 : showdown.winner === b ? 1 : 0;
    const ra = rr[a].w + rr[a].t / 2;
    const rb = rr[b].w + rr[b].t / 2;
    if (ra !== rb) return rb - ra;
    const g = roundRobin.games.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    return g && g.winner === a ? -1 : g && g.winner === b ? 1 : 0;
  };
  const why = (a, b) => {
    const A = seasons[a], B = seasons[b];
    if (A.finishLevel !== B.finishLevel) return "Went further in the playoffs";
    if (A.w !== B.w) return "Better regular-season record";
    if (h2h(a, b)) return showdown ? "Won the head-to-head showdown" : "Better round-robin record";
    if (A.pf - A.pa !== B.pf - B.pa) return "Better point difference";
    return "Won the tiebreak";
  };
  idx.sort((a, b) => {
    const A = seasons[a], B = seasons[b];
    return B.finishLevel - A.finishLevel || B.w - A.w || h2h(a, b) || (B.pf - B.pa) - (A.pf - A.pa) || A.tb - B.tb;
  });
  const reasons = idx.map((p, k) => (k < idx.length - 1 ? why(p, idx[k + 1]) : null));
  return { places: idx, reasons };
}

// ---------- Legacy rating (Elo, like chess ratings) ----------
export const LEGACY_START = 1000;
export function eloExpected(ra, rb) {
  return 1 / (1 + Math.pow(10, (rb - ra) / 400));
}
export function eloUpdate(ra, rb, scoreA, k = 32) {
  return Math.round(ra + k * (scoreA - eloExpected(ra, rb)));
}
// Three or four players: every pair is a mini Elo match (finishing above someone counts as a win),
// with K split across opponents so one game moves a rating about as much as a two-player game.
export function eloUpdateMulti(ratings, places, k = 32) {
  const n = ratings.length;
  const placeOf = places.map((_, i) => places.indexOf(i));
  return ratings.map((ra, i) => {
    let delta = 0;
    for (let j = 0; j < n; j += 1) {
      if (j === i) continue;
      const score = placeOf[i] < placeOf[j] ? 1 : 0;
      delta += (k / (n - 1)) * (score - eloExpected(ra, ratings[j]));
    }
    return Math.round(ra + delta);
  });
}
export function legacyTier(r) {
  if (r >= 1300) return "Hall of Fame";
  if (r >= 1200) return "All-Pro";
  if (r >= 1100) return "Pro Bowl";
  if (r >= 1000) return "Starter";
  if (r >= 900) return "Rookie";
  return "Practice Squad";
}
