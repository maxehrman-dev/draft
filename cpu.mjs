// Computer opponents. Pure: decides one move from the game state, for any seat, with 1-3 rivals.
import { TEAMS, teamEntries } from "./data.mjs";
import { canTake, maxBid, totalOpen, openerOf, declineOutcome } from "./engine.mjs";

// Computers only pass while the wheel still has unseen teams for everyone's remaining picks,
// so a table of computers always finishes.
function roomToPass(g) {
  return TEAMS.length - g.usedTeams.length > g.players.reduce((n, p) => n + totalOpen(p), 0);
}

export const LEVELS = {
  rookie: { label: "Rookie", blurb: "Bids on star power, ignores position", k: 0, naive: true, noise: 2.0, endgame: false, smart: false },
  pro: { label: "Pro", blurb: "Values positions, careful with money", k: 2.4, naive: false, noise: 1.2, endgame: true, smart: true },
  hof: { label: "Hall of Fame", blurb: "Makes you pay full price, spends every dollar", k: 3.0, naive: false, noise: 0.4, endgame: true, smart: true }
};
// How much each slot moves the team overall (from the engine's ratings and overall weights).
const EFF = { QB: 0.211, RB: 0.074, WR: 0.054, TE: 0.062, OL: 0.112, K: 0.08, DST: 0.3 };

const baseCache = {};
function positionBase(mode, pos) {
  const key = `${mode}:${pos}`;
  if (baseCache[key] == null) {
    const all = TEAMS.flatMap((t) => teamEntries(mode, t.id)).filter((e) => e.pos === pos).map((e) => e.ovr).sort((a, b) => a - b);
    baseCache[key] = all[Math.floor(all.length * 0.35)];
  }
  return baseCache[key];
}

// What a player adds over the replacement this seat could still get later for $1.
function talentValue(g, e, lvl) {
  if (lvl.naive) return 1 + Math.max(0, e.ovr - (g.mode === "alltime" ? 84 : 75)) / 3.2;
  return 1 + Math.max(0, e.ovr - positionBase(g.mode, e.pos)) * EFF[e.pos] * lvl.k;
}
// The most this seat should pay for a player right now.
function cpuValue(g, idx, e, lvl, noise = 0) {
  const p = g.players[idx];
  if (!canTake(g, idx, e)) return 0;
  let v = talentValue(g, e, lvl) + noise;
  const slotsLeft = totalOpen(p);
  const spare = p.budget - slotsLeft;
  // Money left at the end is wasted, so the last slots soak up what's left.
  if (lvl.endgame && slotsLeft <= 2) v = Math.max(v, 1 + spare / slotsLeft);
  return Math.max(1, Math.min(maxBid(p), Math.round(v)));
}

// What winning this team's pick is worth: the best player on it that fits.
function pickValue(g, idx, lvl, noise = () => 0) {
  let best = { value: 0, e: null };
  for (const e of teamEntries(g.mode, g.team)) {
    if (!canTake(g, idx, e)) continue;
    const v = cpuValue(g, idx, e, lvl, noise());
    if (v > best.value || (v === best.value && best.e && e.ovr > best.e.ovr)) best = { value: v, e };
  }
  return best;
}

// Returns { action, peek } (peek: what to show the other players before the move lands) or null.
export function cpuDecide(g, cpu, levelKey, rand = Math.random) {
  const lvl = LEVELS[levelKey] || LEVELS.pro;
  const noise = () => (rand() - 0.5) * 2 * lvl.noise;
  const others = g.players.map((_, i) => i).filter((i) => i !== cpu);
  if (g.step === "spin") return { action: { type: "spin" } };
  if (g.step === "open") {
    const mine = pickValue(g, cpu, lvl, noise);
    // The strongest rival interest, judged the way a careful player would.
    const theirs = Math.max(0, ...others.map((i) => pickValue(g, i, LEVELS.pro).value));
    const rivalCash = Math.max(0, ...others.map((i) => maxBid(g.players[i])));
    const outcome = roomToPass(g) ? declineOutcome(g) : null;
    // Someone passed this pick to us: take it for $1 if anything here helps, otherwise pass it on.
    if (openerOf(g) !== g.starter) {
      if (mine.value >= 2 || !outcome) return { action: { type: "open", bid: 1 }, peek: { bid: 1 } };
      return { action: { type: "decline" } };
    }
    // Re-spin when nothing here is worth more than a dollar and there's a better team to find.
    if (g.players[cpu].respins > 0 && mine.value <= 1 && mine.e && mine.e.ovr < positionBase(g.mode, mine.e.pos) && rand() < (lvl.smart ? 0.85 : 0.4)) {
      return { action: { type: "respin" } };
    }
    // Nothing worth a dollar and no re-spin left: pass and let the others have a look.
    if (outcome && mine.value <= 1 && rand() < (lvl.smart ? 0.7 : 0.3)) return { action: { type: "decline" } };
    let bid;
    if (theirs < 2 || rivalCash < 2) bid = 1; // nobody can or will fight: take it cheap
    else if (!lvl.smart) bid = Math.max(1, Math.round(mine.value * 0.6));
    else if (levelKey === "hof") bid = Math.max(1, Math.min(mine.value, theirs - 1)); // price enforcing: make them pay full value
    else bid = Math.max(1, Math.min(mine.value, Math.round(Math.min(mine.value, theirs) * 0.5)));
    bid = Math.max(1, Math.min(bid, maxBid(g.players[cpu])));
    return { action: { type: "open", bid }, peek: { bid } };
  }
  if (g.step === "bid") {
    const a = g.auction;
    const limit = pickValue(g, cpu, lvl, noise).value;
    if (a.high + 1 > limit) return { action: { type: "pass" } };
    const jump = !lvl.smart && limit - a.high >= 3 && rand() < 0.4 ? 2 : 1;
    const bid = Math.min(limit, a.high + jump, maxBid(g.players[cpu]));
    return { action: { type: "raise", bid }, peek: { raise: bid } };
  }
  if (g.step === "choose" && g.pick.player === cpu) {
    // Smart levels take the most valuable fit; Rookie grabs the biggest name.
    const options = teamEntries(g.mode, g.team).filter((e) => canTake(g, cpu, e));
    const pickE = lvl.naive
      ? options.sort((x, y) => y.ovr - x.ovr)[0]
      : options.sort((x, y) => cpuValue(g, cpu, y, lvl) - cpuValue(g, cpu, x, lvl) || y.ovr - x.ovr)[0];
    return { action: { type: "choose", entryId: pickE.id }, peek: { sel: pickE.id } };
  }
  return null;
}

// About what a careful bidder would pay for this player, in dollars. Used to call steals and overpays.
export function fairPrice(entry) {
  const mode = entry.id.split(":")[0];
  return Math.max(1, Math.round(talentValue({ mode }, entry, LEVELS.pro)));
}
// How a pick compares with that price. `diff` is dollars saved (negative: overpaid).
export function pickVerdict(entry, price) {
  const fair = fairPrice(entry);
  const diff = fair - price;
  const label = diff >= 5 ? "Highway robbery" : diff >= 3 ? "Steal" : diff === 2 ? "Good value" : diff <= -4 ? "Way overpaid" : diff <= -2 ? "Overpaid" : "Fair price";
  return { fair, diff, label, tone: diff >= 2 ? "good" : diff <= -2 ? "bad" : "even" };
}

// A move that is always legal for whoever is up. Used when a player runs out of time, and as the
// computer's fallback, so a draft can never stop on one seat.
export function safeMove(g, who) {
  if (g.step === "spin") return { type: "spin" };
  if (g.step === "open") return { type: "decline" };
  if (g.step === "bid") return { type: "pass" };
  if (g.step === "choose") return cpuDecide(g, who, "pro", () => 0.5).action;
  return null;
}
