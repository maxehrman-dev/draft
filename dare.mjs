// Dare links and the daily draft. A finished team travels inside the link itself, so nothing is stored
// on a server: a friend drafts on the same wheel whenever they like, then the two teams play it out.
import { TEAMS, POSITION_ORDER, getEntry } from "./data.mjs";
import { SLOTS, TOTAL_SLOTS, STARTING_BUDGET, lineupAverage, rand } from "./engine.mjs";

export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  return (h ^ (h >>> 15)) >>> 0;
}

// ---------- a team as text ----------
// mode letter, then three characters per slot (player, player, price), a three character check, and the wheel's seed.
const SLOT_LIST = POSITION_ORDER.flatMap((pos) => Array(SLOTS[pos]).fill(pos));
const MODE_CHAR = { current: "c", alltime: "a" };
const CODE = /^([ca])([0-9a-z]{27})([0-9a-z]{3})([0-9a-z]{1,7})$/;
// Changes when a roster update moves or re-rates anyone on the team, so an old link never shows the wrong player.
const checkOf = (entries) => (hash(entries.map((e) => `${e.name}:${e.ovr}`).join("|")) % 46656).toString(36).padStart(3, "0");

export function encodeTeam(mode, seed, lineup) {
  const slots = POSITION_ORDER.flatMap((pos) => lineup[pos]);
  const body = slots
    .map(({ id, price }) => {
      const [, team, , n] = id.split(":");
      return (TEAMS.findIndex((t) => t.id === team) * 16 + Number(n)).toString(36).padStart(2, "0") + price.toString(36);
    })
    .join("");
  return `${MODE_CHAR[mode]}${body}${checkOf(slots.map((s) => getEntry(s.id)))}${(seed >>> 0).toString(36)}`;
}

// Returns { mode, seed, picks, avg } or { error: "bad" | "old" }. Links can be edited by anyone, so every rule is checked.
export function decodeTeam(code) {
  const m = CODE.exec(String(code || ""));
  if (!m) return { error: "bad" };
  const mode = m[1] === "c" ? "current" : "alltime";
  const seed = parseInt(m[4], 36);
  if (seed > 0xffffffff) return { error: "bad" };
  const picks = SLOT_LIST.map((pos, i) => {
    const s = m[2].slice(i * 3, i * 3 + 3);
    const n = parseInt(s.slice(0, 2), 36);
    return { id: `${mode}:${TEAMS[n >> 4]?.id}:${pos}:${n & 15}`, price: parseInt(s[2], 36) };
  });
  const entries = picks.map((p) => getEntry(p.id));
  if (entries.some((e) => !e) || checkOf(entries) !== m[3]) return { error: "old" };
  const spent = picks.reduce((n, p) => n + p.price, 0);
  if (new Set(entries.map((e) => e.name)).size !== TOTAL_SLOTS || picks.some((p) => p.price < 1) || spent > STARTING_BUDGET) return { error: "bad" };
  const lineup = Object.fromEntries(POSITION_ORDER.map((pos) => [pos, picks.filter((_, i) => SLOT_LIST[i] === pos)]));
  return { mode, seed, picks, avg: lineupAverage({ lineup }) };
}
export const picksOf = (player) => POSITION_ORDER.flatMap((pos) => player.lineup[pos]);

// The same draft should meet the same computer: its choices come from the seed and the move number.
export function cpuRand(g) {
  const h = { rng: (g.seed ^ Math.imul(g.rev + 1, 0x9e3779b1)) >>> 0 };
  return () => rand(h);
}

// ---------- the daily draft ----------
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const dailySeed = (day, mode) => hash(`daily:${day}:${mode}`);
const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86400000);
export function dayLabel(day) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
// Days in a row, still alive if the last one was today or yesterday.
export function liveStreak(daily, today = dayKey()) {
  return daily.last && dayNumber(today) - dayNumber(daily.last) <= 1 ? daily.streak : 0;
}
// Saves a finished daily draft. The first finish for a day and era is the one that counts.
export function recordDaily(daily, day, mode, result) {
  if (daily.done[`${day}:${mode}`]) return false;
  const gap = daily.last ? dayNumber(day) - dayNumber(daily.last) : null;
  if (gap === null || gap > 0) {
    daily.streak = gap === 1 ? daily.streak + 1 : 1;
    daily.last = day;
    daily.best = Math.max(daily.best, daily.streak);
  }
  daily.done[`${day}:${mode}`] = result;
  // Two weeks is plenty: only today's are shown.
  for (const k of Object.keys(daily.done)) if (dayNumber(day) - dayNumber(k.slice(0, 10)) > 14) delete daily.done[k];
  return true;
}
export function seasonLine(season) {
  return {
    rec: `${season.w}-${season.l}${season.t ? `-${season.t}` : ""}`,
    finish: season.finish,
    weeks: season.games.map((x) => x.res).join("")
  };
}
// The message people paste into a group chat. Groups of five so a season reads at a glance.
export function dailyText(day, modeLabel, r, streak) {
  return [
    `NFL Auction Draft, ${dayLabel(day)}, ${modeLabel}`,
    `${r.rec}, ${r.finish.charAt(0).toLowerCase()}${r.finish.slice(1)}`.replace("super Bowl Champion", "won the Super Bowl"),
    r.weeks.match(/.{1,5}/g).join(" "),
    `${r.avg.toFixed(1)} average overall${streak > 1 ? `, ${streak} days in a row` : ""}`,
    "Same wheel, your turn:"
  ].join("\n");
}
