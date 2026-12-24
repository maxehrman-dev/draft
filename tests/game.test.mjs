import test from "node:test";
import assert from "node:assert/strict";
import { TEAMS, CURRENT, ALLTIME, POSITION_ORDER, teamEntries } from "../data.mjs";
import {
  createGame, applyAction, maxBid, totalOpen, canTake, eligibleTeams, SLOTS, STARTING_BUDGET,
  eloUpdate, legacyTier, simGame, leagueTeam, openerOf, declineOutcome, replayGame,
  auctionRivals, nextOpener, eloUpdateMulti, MAX_PLAYERS, spinnableTeams
} from "../engine.mjs";

function playRandomDraft(mode, seed, n = 2) {
  const state = createGame({ mode, players: Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` })), seed });
  let guard = 0;
  let r = seed;
  const coin = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  while (state.phase === "draft" && guard++ < 2000) {
    const s = state.starter;
    if (state.step === "spin") {
      assert.equal(applyAction(state, { type: "spin" }, s).ok, true);
    } else if (state.step === "open") {
      const o = openerOf(state);
      assert.ok(teamEntries(mode, state.team).some((e) => canTake(state, o, e)), "whoever opens must have something they can take");
      if (declineOutcome(state) && coin() < 0.3) {
        assert.equal(applyAction(state, { type: "decline" }, o).ok, true);
        continue;
      }
      const bid = 1 + Math.floor(coin() * Math.min(4, maxBid(state.players[o])));
      assert.equal(applyAction(state, { type: "open", bid }, o).ok, true);
    } else if (state.step === "choose") {
      const who = state.pick.player;
      const options = teamEntries(mode, state.team).filter((e) => canTake(state, who, e));
      assert.ok(options.length > 0, "the pick winner always has someone to choose");
      const entry = options[Math.floor(coin() * options.length)];
      assert.equal(applyAction(state, { type: "choose", entryId: entry.id }, who).ok, true);
    } else if (state.step === "bid") {
      const a = state.auction;
      const me = state.players[a.turn];
      if (coin() < 0.5 && maxBid(me) > a.high) {
        assert.equal(applyAction(state, { type: "raise", bid: a.high + 1 }, a.turn).ok, true);
      } else {
        assert.equal(applyAction(state, { type: "pass" }, a.turn).ok, true);
      }
    }
  }
  return state;
}

test("every team has a full pool in both modes", () => {
  assert.equal(TEAMS.length, 32);
  for (const data of [CURRENT, ALLTIME]) {
    for (const t of TEAMS) {
      const roster = data[t.id];
      assert.ok(roster, `missing ${t.id}`);
      for (const pos of POSITION_ORDER) assert.ok(roster[pos]?.length >= 1, `${t.id} missing ${pos}`);
      assert.ok(roster.WR.length >= 3, `${t.id} needs 3 WRs`);
      for (const pos of POSITION_ORDER) for (const [name, ovr] of roster[pos]) {
        assert.ok(name && ovr >= 50 && ovr <= 99, `${t.id} ${pos} ${name} ${ovr}`);
      }
    }
  }
});

test("mode must be chosen explicitly", () => {
  assert.throws(() => createGame({ mode: undefined, players: [{}, {}] }));
  assert.throws(() => createGame({ mode: "random", players: [{}, {}] }));
});

test("random drafts always finish with full lineups within budget, then simulate a season", () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const mode = seed % 2 ? "current" : "alltime";
    const state = playRandomDraft(mode, seed);
    assert.equal(state.phase, "results", `seed ${seed} did not finish`);
    for (const p of state.players) {
      assert.equal(totalOpen(p), 0);
      assert.ok(p.budget >= 0);
      const spent = STARTING_BUDGET - p.budget;
      const prices = POSITION_ORDER.flatMap((pos) => p.lineup[pos].map((s) => s.price));
      assert.equal(prices.reduce((a, b) => a + b, 0), spent);
      for (const pos of POSITION_ORDER) assert.equal(p.lineup[pos].length, SLOTS[pos]);
    }
    const names = state.takenNames;
    assert.equal(new Set(names).size, names.length, "no real player drafted twice");
    const res = state.results;
    assert.ok([0, 1].includes(res.showdown.winner));
    for (const s of res.seasons) {
      assert.equal(s.w + s.l + s.t, 17);
      assert.equal(s.games.length, 17);
      assert.ok(s.finishLevel >= 0 && s.finishLevel <= 5);
      assert.equal(Boolean(s.seed), s.finishLevel > 0);
    }
    assert.ok([0, 1].includes(res.winner));
    assert.ok(res.champion.name);
  }
});

test("same seed and same actions give identical results (host and guest agree)", () => {
  const a = playRandomDraft("current", 77);
  const b = playRandomDraft("current", 77);
  assert.deepEqual(a.results, b.results);
});

test("bid rules: turn order, limits, and passing awards to the leader", () => {
  const state = createGame({ mode: "current", players: [{ name: "A" }, { name: "B" }], seed: 5 });
  const s = state.starter;
  const o = 1 - s;
  assert.equal(applyAction(state, { type: "spin" }, o).ok, false, "only the starter spins");
  assert.equal(applyAction(state, { type: "spin" }, s).ok, true);
  assert.equal(applyAction(state, { type: "open", bid: 15 }, s).ok, false, "max bid keeps $1 per open slot");
  assert.equal(maxBid(state.players[s]), STARTING_BUDGET - 8);
  assert.equal(applyAction(state, { type: "open", bid: 3 }, s).ok, true);
  assert.equal(state.step, "bid", "bidding is on the team, no player chosen yet");
  assert.equal(applyAction(state, { type: "raise", bid: 3 }, o).ok, false, "raise must beat the high bid");
  assert.equal(applyAction(state, { type: "raise", bid: 5 }, s).ok, false, "can't bid on your own turn twice");
  assert.equal(applyAction(state, { type: "raise", bid: 5 }, o).ok, true);
  assert.equal(applyAction(state, { type: "pass" }, s).ok, true);
  assert.equal(state.step, "choose");
  assert.equal(state.pick.player, o, "the high bidder wins the pick");
  assert.equal(state.players[o].budget, STARTING_BUDGET, "nothing is paid until a player is chosen");
  const entry = teamEntries("current", state.team).find((e) => canTake(state, o, e));
  assert.equal(applyAction(state, { type: "choose", entryId: entry.id }, s).ok, false, "only the winner chooses");
  const otherTeam = teamEntries("current", state.team === "KC" ? "BUF" : "KC")[0];
  assert.equal(applyAction(state, { type: "choose", entryId: otherTeam.id }, o).ok, false, "must choose from the spun team");
  assert.equal(applyAction(state, { type: "choose", entryId: entry.id }, o).ok, true);
  assert.equal(state.players[o].budget, STARTING_BUDGET - 5);
  assert.equal(state.players[o].lineup[entry.pos].length, 1);
  assert.equal(state.starter, o, "players take turns starting the bid");
});

test("no team comes up twice in a draft, re-spins included", () => {
  for (let seed = 200; seed < 240; seed += 1) {
    const state = createGame({ mode: seed % 2 ? "current" : "alltime", players: [{ name: "A" }, { name: "B" }], seed });
    const seen = [];
    let guard = 0;
    while (state.phase === "draft" && guard++ < 2000) {
      const s = state.starter;
      if (state.step === "spin") {
        applyAction(state, { type: "spin" }, s);
        seen.push(state.team);
        if (state.players[s].respins > 0 && seed % 3 === 0) {
          applyAction(state, { type: "respin" }, s);
          seen.push(state.team);
        }
      } else if (state.step === "open") {
        applyAction(state, { type: "open", bid: 1 }, s);
      } else if (state.step === "bid") {
        applyAction(state, { type: "pass" }, state.auction.turn);
      } else if (state.step === "choose") {
        const who = state.pick.player;
        const e = teamEntries(state.mode, state.team).find((x) => canTake(state, who, x));
        applyAction(state, { type: "choose", entryId: e.id }, who);
      }
    }
    assert.equal(state.phase, "results");
    assert.equal(new Set(seen).size, seen.length, `seed ${seed} repeated a team: ${seen.join(",")}`);
  }
});

test("re-spins are limited", () => {
  const state = createGame({ mode: "alltime", players: [{ name: "A" }, { name: "B" }], seed: 9 });
  const s = state.starter;
  applyAction(state, { type: "spin" }, s);
  assert.equal(applyAction(state, { type: "respin" }, s).ok, true);
  assert.equal(applyAction(state, { type: "respin" }, s).ok, true);
  assert.equal(applyAction(state, { type: "respin" }, s).ok, false);
  assert.ok(eligibleTeams(state, s).includes(state.team));
});

test("stronger teams win more often but upsets happen", () => {
  const h = { rng: 42 };
  const strong = leagueTeam("alltime", "PIT");
  const weak = leagueTeam("current", "CAR");
  let wins = 0;
  for (let i = 0; i < 2000; i += 1) wins += simGame(h, strong, weak).winner === 0 ? 1 : 0;
  assert.ok(wins / 2000 > 0.6 && wins / 2000 < 0.97, `win rate ${wins / 2000}`);
});

test("legacy rating behaves like Elo", () => {
  assert.equal(eloUpdate(1000, 1000, 1), 1016);
  assert.equal(eloUpdate(1000, 1000, 0), 984);
  assert.ok(eloUpdate(1000, 1400, 1) - 1000 > 16, "beating a stronger player is worth more");
  assert.equal(legacyTier(1000), "Starter");
  assert.equal(legacyTier(1350), "Hall of Fame");
});

test("guest replay rebuilds the exact host game and rejects tampered moves", async () => {
  const { replayGame } = await import("../engine.mjs");
  const host = playRandomDraft("alltime", 123);
  const copy = replayGame(JSON.parse(JSON.stringify(host.init)), JSON.parse(JSON.stringify(host.history)));
  assert.equal(copy.ok, true);
  assert.deepEqual(copy.state.results, host.results);
  assert.deepEqual(copy.state.players, host.players);

  // A host that edits a bid past the budget rule gets caught.
  const tampered = JSON.parse(JSON.stringify(host.history));
  const i = tampered.findIndex((m) => m.type === "open");
  tampered[i].bid = 21;
  assert.equal(replayGame(host.init, tampered).ok, false);
  // Moves made by the wrong player are rejected too.
  const wrongActor = JSON.parse(JSON.stringify(host.history));
  wrongActor[0].by = 1 - wrongActor[0].by;
  assert.equal(replayGame(host.init, wrongActor).ok, false);
  assert.equal(replayGame(null, []).ok, false);
  assert.equal(replayGame({ mode: "nope", seed: 1, players: [{}, {}] }, []).ok, false);
});

test("names and ratings from another browser are cleaned", async () => {
  const { createGame } = await import("../engine.mjs");
  const g = createGame({ mode: "current", seed: 3, players: [{ name: "  <b>Max</b>\u0000 ", elo: "Infinity" }, { name: "", elo: -5 }] });
  assert.equal(g.players[0].name, "<b>Max</b>");
  assert.equal(g.players[0].elo, 1000);
  assert.equal(g.players[1].name, "Player 2");
  assert.equal(g.players[1].elo, 100);
});

test("malformed player ids never crash the host", async () => {
  const { getEntry } = await import("../data.mjs");
  const { createGame, applyAction } = await import("../engine.mjs");
  for (const bad of [undefined, null, 5, "", "x", "nope:KC:QB:0", "current:ZZZ:QB:0", "current:KC:QB:9", "a".repeat(500), {}]) {
    assert.equal(getEntry(bad), null);
  }
  const g = createGame({ mode: "current", seed: 8, players: [{}, {}] });
  applyAction(g, { type: "spin" }, g.starter);
  applyAction(g, { type: "open", bid: 1 }, g.starter);
  if (g.step === "bid") applyAction(g, { type: "pass" }, 1 - g.starter);
  assert.equal(applyAction(g, { type: "choose", entryId: "constructor" }, g.pick.player).ok, false);
  assert.equal(applyAction(g, { type: "nominate", entryId: "x", bid: 1 }, g.pick.player).ok, false, "old move types are rejected");
  assert.equal(applyAction(g, null, g.starter).ok, false);
  assert.equal(applyAction(g, { type: "spin" }, 7).ok, false);
});

test("playoffs: 7 seeds per conference, 13 games, one champion", () => {
  const state = playRandomDraft("current", 55);
  const res = state.results;
  assert.equal(res.playoffGames.length, 13);
  for (const conf of ["AFC", "NFC"]) {
    const seeds = res.standings[conf].filter((r) => r.seed).map((r) => r.seed);
    assert.deepEqual(seeds, [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(res.standings[conf].length, 17);
  }
  const sb = res.playoffGames.find((g) => g.round === 3);
  assert.equal(sb.winner, res.champion.id);
  for (const g of res.playoffGames) assert.notEqual(g.score[0], g.score[1], "playoff games can't tie");
});

test("both players can pass: then nobody takes the pick and the other player spins next", () => {
  let skips = 0;
  for (let seed = 1; seed < 80; seed += 1) {
    const state = createGame({ mode: seed % 2 ? "current" : "alltime", players: [{ name: "A" }, { name: "B" }], seed });
    applyAction(state, { type: "spin" }, state.starter);
    const s = state.starter;
    const other = 1 - s;
    assert.equal(applyAction(state, { type: "decline" }, other).ok, false, "only the opener can pass");
    assert.ok(declineOutcome(state), "passing is always allowed");
    assert.equal(applyAction(state, { type: "decline" }, s).ok, true);
    if (state.step === "open") {
      assert.equal(openerOf(state), other);
      assert.equal(applyAction(state, { type: "respin" }, s).ok, false, "no re-spin after passing");
      assert.equal(applyAction(state, { type: "open", bid: 1 }, s).ok, false, "the passer can't open now");
      assert.equal(declineOutcome(state), "skip");
      const team = state.team;
      assert.equal(applyAction(state, { type: "decline" }, other).ok, true, "the second player can pass too");
      assert.equal(state.lastSkip.team, team);
    }
    skips += 1;
    assert.equal(state.step, "spin");
    assert.equal(state.starter, other, "the next spin goes to the other player");
    assert.equal(state.players[0].budget + state.players[1].budget, 2 * STARTING_BUDGET, "nobody paid");
  }
  assert.ok(skips > 70, `skips ${skips}`);
});

test("drafts with lots of passing still finish, and the wheel can repeat teams once all 32 are used", () => {
  for (const n of [2, 3, 4]) {
    for (let seed = 300; seed < 316; seed += 1) {
      const state = createGame({ mode: seed % 2 ? "current" : "alltime", players: Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), seed });
      let r = seed;
      const coin = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      let guard = 0;
      while (state.phase === "draft" && guard++ < 20000) {
        if (state.step === "spin") assert.equal(applyAction(state, { type: "spin" }, state.starter).ok, true);
        else if (state.step === "open") {
          const o = openerOf(state);
          if (coin() < 0.6) assert.equal(applyAction(state, { type: "decline" }, o).ok, true);
          else assert.equal(applyAction(state, { type: "open", bid: 1 }, o).ok, true);
        } else if (state.step === "bid") applyAction(state, { type: "pass" }, state.auction.turn);
        else if (state.step === "choose") {
          const who = state.pick.player;
          const e = teamEntries(state.mode, state.team).find((x) => canTake(state, who, x));
          applyAction(state, { type: "choose", entryId: e.id }, who);
        }
      }
      assert.equal(state.phase, "results", `${n} players, seed ${seed} never finished`);
      for (const p of state.players) assert.equal(totalOpen(p), 0);
    }
  }
});

test("everyone sees one overall: the average OVR of the nine players", () => {
  const state = playRandomDraft("current", 515, 3);
  state.players.forEach((p, i) => {
    const entries = Object.values(p.lineup).flat().map((x) => teamEntries(state.mode, x.id.split(":")[1]).find((e) => e.id === x.id));
    const avg = Math.round((entries.reduce((s, e) => s + e.ovr, 0) / entries.length) * 10) / 10;
    assert.equal(state.results.ratings[i].avg, avg);
  });
});

test("a passed pick replays identically for the online guest", () => {
  const state = createGame({ mode: "current", players: [{ name: "A" }, { name: "B" }], seed: 77 });
  applyAction(state, { type: "spin" }, state.starter);
  applyAction(state, { type: "decline" }, openerOf(state));
  if (state.step === "open") applyAction(state, { type: "decline" }, openerOf(state));
  applyAction(state, { type: "spin" }, state.starter);
  const copy = replayGame(state.init, state.history);
  assert.equal(copy.ok, true);
  assert.deepEqual(copy.state.history, state.history);
  assert.equal(copy.state.team, state.team);
});

test("three and four player drafts finish with full lineups, every team plays 17 games, and everyone is ranked", () => {
  for (const n of [3, 4]) {
    for (let seed = 1; seed <= 30; seed += 1) {
      const state = playRandomDraft(seed % 2 ? "current" : "alltime", seed * 7 + n, n);
      assert.equal(state.phase, "results", `${n} players, seed ${seed} didn't finish`);
      for (const p of state.players) {
        assert.equal(totalOpen(p), 0);
        assert.ok(p.budget >= 0);
      }
      const r = state.results;
      assert.equal(r.seasons.length, n);
      for (const season of r.seasons) assert.equal(season.games.length, 17, "drafted teams never get a bye");
      assert.deepEqual([...r.places].sort(), Array.from({ length: n }, (_, i) => i));
      assert.equal(r.winner, r.places[0]);
      assert.equal(r.showdown, null);
      assert.equal(r.roundRobin.games.length, (n * (n - 1)) / 2);
      for (let k = 0; k < n - 1; k += 1) {
        const a = r.seasons[r.places[k]], b = r.seasons[r.places[k + 1]];
        assert.ok(a.finishLevel >= b.finishLevel, "ranked by playoff run first");
      }
      const ids = new Set(Object.values(state.taken));
      assert.ok(ids.size <= n);
    }
  }
});

test("bidding goes around the table: drop out and the last bidder standing wins", () => {
  const state = createGame({ mode: "current", players: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }], seed: 11 });
  applyAction(state, { type: "spin" }, state.starter);
  const s = state.starter;
  const seat = (k) => (s + k) % 4;
  assert.equal(applyAction(state, { type: "open", bid: 1 }, s).ok, true);
  if (state.step !== "bid") return; // team useless to everyone else: covered by "uncontested"
  const order = [];
  let guard = 0;
  while (state.step === "bid" && guard++ < 50) {
    const a = state.auction;
    order.push(a.turn);
    assert.notEqual(a.turn, a.leader, "the leader never bids against themselves");
    assert.ok(auctionRivals(state).includes(a.turn));
    // Everyone after the opener raises once by $1, then passes.
    const raised = a.history.some((x) => x.p === a.turn && !x.pass);
    const r = raised ? applyAction(state, { type: "pass" }, a.turn) : applyAction(state, { type: "raise", bid: a.high + 1 }, a.turn);
    assert.equal(r.ok, true);
  }
  assert.equal(state.step, "choose");
  assert.equal(order[0], [seat(1), seat(2), seat(3)].find((i) => order.includes(i)), "the first call goes to the next seat");
  const last = state.auction === null && state.history.filter((x) => x.type === "raise").pop();
  if (last) assert.equal(state.pick.player, last.by, "the last raiser wins");
  assert.equal(applyAction(state, { type: "raise", bid: 9 }, seat(1)).ok, false, "no bids once the pick is won");
});

test("with three players a pass goes to the next seat, and if everyone passes nobody takes the pick", () => {
  let chains = 0;
  for (let seed = 1; seed < 60; seed += 1) {
    const state = createGame({ mode: seed % 2 ? "current" : "alltime", players: [{ name: "A" }, { name: "B" }, { name: "C" }], seed });
    applyAction(state, { type: "spin" }, state.starter);
    const seen = [state.starter];
    let guard = 0;
    while (state.step === "open" && guard++ < 5) {
      const o = openerOf(state);
      const next = nextOpener(state);
      assert.equal(applyAction(state, { type: "decline" }, o).ok, true);
      if (state.step === "open") {
        assert.equal(openerOf(state), next);
        assert.ok(!seen.includes(next), "nobody is offered the same pick twice");
        seen.push(next);
      }
    }
    if (seen.length === 3) chains += 1;
    assert.equal(state.step, "spin", "everyone passed, so play moved on");
    for (const p of state.players) assert.equal(p.budget, 22);
  }
  assert.ok(chains > 20, `full pass chains: ${chains}`);
});

test("a four player online game replays exactly for every guest", () => {
  const state = playRandomDraft("alltime", 4242, 4);
  const copy = replayGame(state.init, state.history);
  assert.equal(copy.ok, true);
  assert.deepEqual(copy.state.results.places, state.results.places);
  assert.deepEqual(copy.state.results.seasons.map((x) => [x.w, x.l, x.finishLevel]), state.results.seasons.map((x) => [x.w, x.l, x.finishLevel]));
});

test("player count is limited to 2–4", () => {
  const make = (n) => () => createGame({ mode: "current", players: Array.from({ length: n }, () => ({ name: "X" })) });
  assert.throws(make(1));
  assert.throws(make(MAX_PLAYERS + 1));
  assert.doesNotThrow(make(3));
  const g = createGame({ mode: "current", players: [{ name: "A" }, { name: "B" }, { name: "C" }] });
  assert.equal(applyAction(g, { type: "spin" }, 3).ok, false, "no fourth seat in a three player game");
});

test("multiplayer legacy: winners gain, losers drop, and two players match the classic rating", () => {
  const two = eloUpdateMulti([1000, 1100], [0, 1]);
  assert.equal(two[0], eloUpdate(1000, 1100, 1));
  assert.equal(two[1], eloUpdate(1100, 1000, 0));
  const four = eloUpdateMulti([1000, 1000, 1000, 1000], [2, 0, 3, 1]);
  assert.ok(four[2] > 1000 && four[1] < 1000, "first gains, last loses");
  assert.ok(four[2] > four[0] && four[0] > four[3] && four[3] > four[1], "order follows the places");
  assert.ok(Math.abs(four.reduce((a, b) => a + b, 0) - 4000) <= 2, "points are conserved");
});

test("computer players finish drafts at every table size and every level", async () => {
  const { cpuDecide, LEVELS } = await import("../cpu.mjs");
  const whoActsForTest = (g) => (g.step === "bid" ? g.auction.turn : g.step === "choose" ? g.pick.player : g.step === "open" ? openerOf(g) : g.starter);
  const levels = Object.keys(LEVELS);
  for (const n of [2, 3, 4]) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const g = createGame({ mode: seed % 2 ? "current" : "alltime", players: Array.from({ length: n }, (_, i) => ({ name: `CPU ${i}` })), seed: seed * 31 + n });
      let r = seed;
      const rng = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      let guard = 0;
      while (g.phase === "draft" && guard++ < 3000) {
        const who = whoActsForTest(g);
        const move = cpuDecide(g, who, levels[(who + seed) % levels.length], rng);
        assert.ok(move, `no move for seat ${who} at step ${g.step}`);
        const res = applyAction(g, move.action, who);
        assert.equal(res.ok, true, `${n} players, seed ${seed}: ${res.error}`);
      }
      assert.equal(g.phase, "results", `${n} CPU players, seed ${seed} never finished`);
    }
  }
});

test("the wheel shows every team it can before any team comes up again", () => {
  const g = createGame({ mode: "current", players: [{ name: "A" }, { name: "B" }], seed: 77 });
  const count = {};
  for (let k = 0; k < 90; k += 1) {
    const pool = spinnableTeams(g);
    applyAction(g, { type: "spin" }, g.starter);
    assert.ok(pool.includes(g.team), "the wheel lands on a team it showed as live");
    count[g.team] = (count[g.team] || 0) + 1;
    applyAction(g, { type: "decline" }, openerOf(g));
    if (g.step === "open") applyAction(g, { type: "decline" }, openerOf(g));
  }
  const shown = Object.values(count);
  assert.equal(shown.length, 32);
  assert.ok(Math.max(...shown) - Math.min(...shown) <= 1, "nobody shows up twice more than anyone else");
});

test("the automatic move for an absent player is always legal, from any point", async () => {
  const { safeMove } = await import("../cpu.mjs");
  for (let seed = 1; seed <= 30; seed += 1) {
    const n = 2 + (seed % 3);
    const g = createGame({ mode: seed % 2 ? "current" : "alltime", players: Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), seed });
    let r = seed;
    const coin = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let k = 0; k < 3000 && g.phase === "draft"; k += 1) {
      const who = g.step === "bid" ? g.auction.turn : g.step === "choose" ? g.pick.player : g.step === "open" ? openerOf(g) : g.starter;
      const a = safeMove(g, who);
      const res = applyAction(g, g.step === "open" && coin() < 0.6 ? { type: "open", bid: 1 } : a, who);
      assert.equal(res.ok, true, `seed ${seed} at ${g.step}: ${res.error}`);
    }
    assert.equal(g.phase, "results", `seed ${seed} never finished`);
  }
});

test("pick verdicts follow the gap between price and worth", async () => {
  const { fairPrice, pickVerdict } = await import("../cpu.mjs");
  const e = teamEntries("current", "KC")[0];
  const fair = fairPrice(e);
  assert.ok(fair >= 1);
  assert.equal(pickVerdict(e, fair).tone, "even");
  assert.equal(pickVerdict(e, fair + 2).tone, "bad");
  assert.equal(pickVerdict({ ...e, ovr: 96 }, 1).tone, "good");
});

test("trophies are given once and the awards come from the draft's own prices", async () => {
  const { earnTrophies, draftAwards, TROPHIES } = await import("../trophies.mjs");
  const g = playRandomDraft("current", 11, 3);
  const me = g.results.winner;
  const profile = { trophies: {}, cpu: { w: 0, l: 0, streak: 0, best: 0 } };
  const got = earnTrophies(profile, g, me).map((t) => t.id);
  assert.ok(got.includes("first"));
  assert.deepEqual(earnTrophies(profile, g, me), []);
  assert.equal(new Set(TROPHIES.map((t) => t.id)).size, TROPHIES.length);
  const drafted = g.players.flatMap((p) => Object.values(p.lineup).flat());
  for (const a of draftAwards(g)) assert.ok(drafted.some((s) => s.id === a.e.id && s.price === a.e.price));
});

test("a shared wheel gives everyone the same teams in the same order", async () => {
  const run = (declineOdd) => {
    const g = createGame({ mode: "current", players: [{ name: "A" }, { name: "B" }], seed: 4242, wheel: true });
    const seen = [];
    for (let k = 0; k < 32; k += 1) {
      applyAction(g, { type: "spin" }, g.starter);
      seen.push(g.team);
      if (declineOdd || k > 5) {
        applyAction(g, { type: "decline" }, openerOf(g));
        if (g.step === "open") applyAction(g, { type: "decline" }, openerOf(g));
      } else {
        const who = openerOf(g);
        applyAction(g, { type: "open", bid: 1 }, who);
        if (g.step === "bid") applyAction(g, { type: "pass" }, g.auction.turn);
        applyAction(g, { type: "choose", entryId: teamEntries("current", g.team).find((e) => canTake(g, who, e)).id }, who);
      }
    }
    return { seen, g };
  };
  const a = run(true);
  const b = run(false);
  assert.deepEqual(a.seen, b.seen);
  assert.equal(new Set(a.seen).size, 32);
  const copy = replayGame(b.g.init, b.g.history);
  assert.equal(copy.ok, true);
  assert.deepEqual(copy.state.usedTeams, b.g.usedTeams);
});

test("a team survives the trip through a link, and edited links are refused", async () => {
  const { encodeTeam, decodeTeam, picksOf } = await import("../dare.mjs");
  for (let seed = 1; seed <= 30; seed += 1) {
    const mode = seed % 2 ? "current" : "alltime";
    const g = playRandomDraft(mode, seed * 99991);
    for (const p of g.players) {
      const code = encodeTeam(mode, g.seed, p.lineup);
      const t = decodeTeam(code);
      assert.equal(t.error, undefined, code);
      assert.equal(t.mode, mode);
      assert.equal(t.seed, g.seed);
      assert.deepEqual(t.picks, picksOf(p));
      assert.ok(code.length <= 38);
      assert.ok(decodeTeam(`${code.slice(0, 1)}zz${code.slice(3)}`).error);
      assert.equal(decodeTeam(`${code.slice(0, 3)}z${code.slice(4)}`).error, "bad", "a $35 player is over budget");
    }
  }
  for (const junk of ["", null, "c", "<script>", "c".repeat(400), "__proto__"]) assert.equal(decodeTeam(junk).error, "bad");
});

test("a face-off is the same for everyone who opens it", async () => {
  const { faceOff } = await import("../engine.mjs");
  const { picksOf } = await import("../dare.mjs");
  const [a, b] = [playRandomDraft("current", 5), playRandomDraft("current", 6)];
  const make = () => faceOff({ mode: "current", seed: 9, teams: [{ name: "A", picks: picksOf(a.players[0]) }, { name: "B", picks: picksOf(b.players[1]) }] });
  assert.deepEqual(make().results, make().results);
  assert.equal(make().phase, "results");
  assert.equal(make().results.showdown.score.length, 2);
});

test("daily drafts: one result per day and era, and the streak counts days", async () => {
  const { recordDaily, liveStreak, dailySeed, dayKey } = await import("../dare.mjs");
  const d = { done: {}, last: null, streak: 0, best: 0 };
  assert.equal(recordDaily(d, "2026-12-30", "current", { rec: "9-8" }), true);
  assert.equal(recordDaily(d, "2026-12-30", "current", { rec: "17-0" }), false);
  assert.equal(d.done["2026-12-30:current"].rec, "9-8");
  recordDaily(d, "2026-12-30", "alltime", {});
  assert.equal(d.streak, 1);
  recordDaily(d, "2026-12-31", "current", {});
  recordDaily(d, "2027-01-01", "current", {});
  assert.equal(d.streak, 3);
  assert.equal(liveStreak(d, "2027-01-02"), 3);
  assert.equal(liveStreak(d, "2027-01-03"), 0);
  recordDaily(d, "2027-01-05", "current", {});
  assert.deepEqual([d.streak, d.best], [1, 3]);
  assert.notEqual(dailySeed("2027-01-05", "current"), dailySeed("2027-01-05", "alltime"));
  assert.equal(dayKey(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
});

test("on a shared wheel, the games depend on the teams and not only on the seed", async () => {
  const { faceOff, lineupAverage } = await import("../engine.mjs");
  const { picksOf } = await import("../dare.mjs");
  const scores = new Set();
  let firstSeat = 0;
  let better = 0;
  const N = 300;
  for (let k = 0; k < N; k += 1) {
    const g = playRandomDraft("current", 1000 + k);
    const f = faceOff({ mode: "current", seed: 7, teams: g.players.map((p, i) => ({ name: `P${i}`, picks: picksOf(p) })) });
    scores.add(f.results.showdown.score.join("-"));
    if (f.results.winner === 0) firstSeat += 1;
    const [a, b] = f.players.map(lineupAverage);
    if (a !== b && (f.results.winner === 0) === a > b) better += 1;
  }
  assert.ok(scores.size > 60, `only ${scores.size} different scores`);
  assert.ok(firstSeat > N * 0.4 && firstSeat < N * 0.6, `first seat won ${firstSeat} of ${N}`);
  assert.ok(better > N * 0.55, `the better team won ${better} of ${N}`);
});
