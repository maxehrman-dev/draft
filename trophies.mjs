// Trophies and the record against the computer. Kept on this device with the rest of the profile.
// Each trophy is checked once, when a draft you played from your own seat finishes.
import { lineupAverage, lineupEntries } from "./engine.mjs";
import { pickVerdict } from "./cpu.mjs";

export const TROPHIES = [
  { id: "first", name: "First win", how: "Win a draft", test: (x) => x.won },
  { id: "house", name: "Beat the house", how: "Beat a Hall of Fame computer", test: (x) => x.won && x.levels.includes("hof") },
  { id: "ring", name: "Champion", how: "Win the Super Bowl", test: (x) => x.season.finishLevel === 5 },
  { id: "perfect", name: "Perfect season", how: "Go 17-0", test: (x) => x.season.w === 17 },
  { id: "robbery", name: "Highway robbery", how: "Land a player for $5 or more under value", test: (x) => x.picks.some((e) => pickVerdict(e, e.price).diff >= 5) },
  { id: "roller", name: "High roller", how: "Spend $10 or more on one player", test: (x) => x.picks.some((e) => e.price >= 10) },
  { id: "stacked", name: "Stacked", how: "Finish with an average overall of 88 or better", test: (x) => x.avg >= 88 },
  { id: "bargain", name: "Money left over", how: "Win with $5 or more unspent", test: (x) => x.won && x.budget >= 5 },
  { id: "streak", name: "On a heater", how: "Win 3 in a row against the computer", test: (x) => x.streak >= 3 },
  { id: "dare", name: "Called it", how: "Beat a friend's team from a dare link", test: (x) => x.won && x.dared },
  { id: "daily", name: "Regular", how: "Play today's draft 7 days in a row", test: (x) => x.days >= 7 }
];

// Adds anything newly earned to profile.trophies and returns it.
export function earnTrophies(profile, g, me) {
  const p = g.players[me];
  const x = {
    won: g.results.winner === me,
    season: g.results.seasons[me],
    picks: lineupEntries(p),
    avg: lineupAverage(p),
    budget: p.budget,
    levels: Object.values(g.cpus || {}),
    streak: profile.cpu.streak,
    dared: g.faceoff === "answer",
    days: profile.daily?.streak || 0
  };
  const fresh = TROPHIES.filter((t) => !profile.trophies[t.id] && t.test(x));
  for (const t of fresh) profile.trophies[t.id] = Date.now();
  return fresh;
}

// Draft superlatives for the final screen: straight from prices and overalls.
export function draftAwards(g) {
  const all = g.players.flatMap((p, i) => lineupEntries(p).map((e) => ({ e, i, v: pickVerdict(e, e.price) })));
  const best = (score) => all.slice().sort((a, b) => score(b) - score(a) || b.e.ovr - a.e.ovr)[0];
  const steal = best((x) => x.v.diff);
  const splurge = best((x) => x.e.price);
  const star = best((x) => x.e.ovr);
  const out = [];
  if (steal.v.diff >= 2) out.push({ title: "Best steal", ...steal, note: `$${steal.e.price}, worth about $${steal.v.fair}` });
  out.push({ title: "Biggest splurge", ...splurge, note: `$${splurge.e.price}, worth about $${splurge.v.fair}` });
  out.push({ title: "Highest rated", ...star, note: `${star.e.ovr} overall for $${star.e.price}` });
  return out;
}
