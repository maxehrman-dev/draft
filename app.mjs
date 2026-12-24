// NFL Auction Draft: screens and game flow. Rules and numbers come from engine.mjs.
import { MODES, getTeam, teamEntries, getEntry } from "./data.mjs";
import {
  createGame, applyAction, replayGame, faceOff, teamUseful, openerOf, declineOutcome, nextOpener, auctionRivals, eloUpdateMulti, lineupAverage,
  MIN_PLAYERS, MAX_PLAYERS, spinnableTeams, cleanName, cleanElo, maxBid, totalOpen, openSlots, canTake, isTaken, lineupEntries,
  legacyTier, LEGACY_START, STARTING_BUDGET, TOTAL_SLOTS
} from "./engine.mjs";
import { hostRoom, joinRoom, makeRoomId } from "./net.mjs";
import { renderShareCard } from "./share.mjs";
import { wantFaces } from "./faces.mjs";
import { openTutorial, tutorialNeeded } from "./tutorial.mjs";
import { cpuDecide, safeMove, pickVerdict, LEVELS } from "./cpu.mjs";
import { esc, put, ICON, logoImg, miniLogo, faceHtml, cardInner, bigCard, fillFaces, tierOf, POS_LABEL, SLOT_ORDER } from "./bits.mjs";
import { Wheel } from "./wheel.mjs";
import { mountResults } from "./results.mjs";
import { TROPHIES, earnTrophies } from "./trophies.mjs";
import { encodeTeam, decodeTeam, picksOf, cpuRand, dayKey, dayLabel, dailySeed, dailyText, liveStreak, recordDaily, seasonLine } from "./dare.mjs";
import { sfx, buzz, soundOn, setSound, rollNumber, reducedMotion, confetti } from "./fx.mjs";

const root = document.getElementById("app");
const modal = document.getElementById("modal");
const BASE = new URL(".", import.meta.url).pathname;
const PROFILE_KEY = "nflad:profile:v1";
const HOST_KEY = "nflad:host:v1";
const LOCAL_KEY = "nflad:local:v1";
const DAILY_KEY = "nflad:daily:v1";
const CLIENT_KEY = "nflad:client:v1";
const TEST_TRANSPORT = new URLSearchParams(location.search).get("transport") === "bc";
const DAY = 24 * 60 * 60 * 1000;
const AWAY_MS = 8000; // a guest who is gone this long gets a computer until they're back
const CLOCKS = [0, 30, 60];
const CPU_NAMES = {
  rookie: ["Rookie Rita", "Rookie Ray", "Rookie Russ"],
  pro: ["Dealer Dan", "Dealer Dee", "Dealer Drew"],
  hof: ["The House", "High Roller", "The Shark"]
};
// Table talk. Online, only the line's number is sent, never free text.
const LINES = ["Too rich for me", "Nice pick", "You'll regret that", "What a steal", "Bring it on", "Good game"];
const CPU_LINES = {
  pass: ["Too rich for me", "All yours", "I'll sit this one out", "Not at that price"],
  won: ["That one's mine", "Pay up and smile", "Worth every dollar"],
  over: ["You paid how much?", "Thanks for spending that", "Bold. Very bold."],
  steal: ["How did I let that go?", "That was too cheap", "Okay, good one"]
};
const anyOf = (list) => list[Math.floor(Math.random() * list.length)];

// ---------- storage (always guarded: private mode can throw) ----------
const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_e) {
      /* ignore */
    }
  },
  del(key) {
    try {
      localStorage.removeItem(key);
    } catch (_e) {
      /* ignore */
    }
  }
};
const session = {
  get(key) {
    try {
      return sessionStorage.getItem(key);
    } catch (_e) {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value == null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch (_e) {
      /* ignore */
    }
  }
};
function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("");
}
function count(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 99999) : 0;
}
function loadProfile() {
  const p = store.get(PROFILE_KEY) || {};
  const daily = p.daily && typeof p.daily === "object" ? p.daily : {};
  const cpu = p.cpu && typeof p.cpu === "object" ? p.cpu : {};
  return {
    name: typeof p.name === "string" ? p.name.slice(0, 20) : "",
    elo: p.elo == null ? LEGACY_START : cleanElo(p.elo),
    best: p.best == null ? LEGACY_START : cleanElo(p.best),
    played: count(p.played),
    wins: count(p.wins),
    losses: count(p.losses),
    titles: count(p.titles),
    playoffs: count(p.playoffs),
    history: Array.isArray(p.history) ? p.history.slice(0, 50) : [],
    cpu: { w: count(cpu.w), l: count(cpu.l), streak: count(cpu.streak), best: count(cpu.best) },
    trophies: p.trophies && typeof p.trophies === "object" && !Array.isArray(p.trophies) ? { ...p.trophies } : {},
    daily: { done: daily.done && typeof daily.done === "object" ? { ...daily.done } : {}, last: /^\d{4}-\d\d-\d\d$/.test(daily.last) ? daily.last : null, streak: count(daily.streak), best: count(daily.best) },
    counted: Array.isArray(p.counted) ? p.counted.slice(0, 20) : [],
    play: ["online", "cpu", "local"].includes(p.play) ? p.play : "online",
    level: LEVELS[p.level] ? p.level : "pro"
  };
}
function saveProfile() {
  store.set(PROFILE_KEY, app.profile);
}
// Two ids: one for this browser, one for this tab. The tab id lets two people share a browser window
// by window; the browser id gives you your seat back if you close the tab and reopen the link.
let ids = null;
function clientIds() {
  if (ids) return ids;
  let client = store.get(CLIENT_KEY);
  if (!client) {
    client = randomId();
    store.set(CLIENT_KEY, client);
  }
  let tab = session.get("nflad:tab");
  if (!tab) {
    tab = randomId();
    session.set("nflad:tab", tab);
  }
  ids = { client, tab };
  return ids;
}

// ---------- app state ----------
const app = {
  screen: "home",
  profile: loadProfile(),
  mode: null, // Current or All-Time: always the player's choice
  count: 2,
  names: ["", "", ""],
  seats: [{ cpu: false, level: "pro" }, { cpu: false, level: "pro" }, { cpu: false, level: "pro" }],
  cpuCount: 1,
  role: null, // local | host | guest
  me: 0,
  link: null,
  linkStatus: "",
  linkDetail: "",
  lostAt: 0,
  room: null,
  invite: null,
  game: null,
  peek: null, // what another player is doing right now
  clock: null, // { rev, endsAt, total } for the current turn (online)
  auto: [], // seats a computer is covering (online)
  cpuTimer: null,
  ui: freshUi()
};
function freshUi() {
  return {
    sel: null, bid: 1, raise: null, touched: false, spinning: false, shownSpin: 0, seenRev: 0, popKey: null, lockUntil: 0, holdUntil: 0,
    pending: false, war: 0, leader: null, stage: 0, mounted: null, show: null, done: null, wantsRematch: "", accepted: false
  };
}
let wheel = null;
let homeWheel = null;
let spinToken = 0;
let helloTimer = null;

// ---------- helpers ----------
const pname = (i) => (app.game ? app.game.players[i].name : "");
const local = () => app.role === "local";
// "Max", "Max and Jordan", "Max, Jordan and Sam"
function nameList(idxs) {
  const names = idxs.map((i) => esc(pname(i)));
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
const humans = (g) => g.players.map((_, i) => i).filter((i) => !(g.cpus && g.cpus[i]));
// The seat that is "you": your seat online, or the only person at this device.
function mySeat(g = app.game) {
  if (!g) return null;
  if (!local()) return app.me;
  if (g.seat != null) return g.seat;
  const h = humans(g);
  return h.length === 1 ? h[0] : null;
}
const isCpu = (i) => Boolean(local() && app.game?.cpus && app.game.cpus[i]);
const canAct = (i) => (local() ? !isCpu(i) : app.me === i);
// Say "You" only when there is exactly one person on this device.
const isYou = (i) => mySeat() === i;
function whoActs(g) {
  if (!g || g.phase !== "draft") return null;
  if (g.step === "bid") return g.auction.turn;
  if (g.step === "choose") return g.pick.player;
  if (g.step === "open") return openerOf(g);
  return g.starter;
}
const tutorialUi = () => ({ face: (e) => faceHtml(e), logo: (id) => logoImg(id) });
// Show the tutorial first when this player hasn't seen it (or hasn't seen the 3-4 player part).
async function withTutorial(n, finalLabel, then) {
  const which = tutorialNeeded(n);
  if (which) await openTutorial(modal, { n, which, ui: tutorialUi(), finalLabel });
  then();
}
let toastTimer = null;
function toast(text, ms = 2800) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}
// A short stamp across the table for the big moments. Never blocks a tap.
let calloutTimer = null;
function callout(text, tone = "") {
  const el = document.getElementById("callout");
  el.className = `callout ${tone}`;
  el.innerHTML = `<span>${esc(text)}</span>`;
  el.hidden = false;
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => (el.hidden = true), 1500);
}
const bubbleTimers = {};
function say(i, text) {
  const el = document.querySelector(`.seat[data-seat="${i}"] .bubble`);
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  clearTimeout(bubbleTimers[i]);
  bubbleTimers[i] = setTimeout(() => (el.hidden = true), 2600);
}
function openSheet(html, kind = "") {
  modal.innerHTML = `<div class="sheet stack" role="dialog" aria-modal="true" data-kind="${kind}">${html}</div>`;
  modal.hidden = false;
  modal.querySelector("[autofocus], .btn")?.focus({ preventScroll: true });
}
function closeSheet() {
  modal.hidden = true;
  modal.innerHTML = "";
}
const siteLink = () => `${location.origin}${BASE}`;
function needFaces() {
  wantFaces(null, null, () => fillFaces(getEntry));
}

// ---------- computer turns (on this device) ----------
function scheduleCpu() {
  clearTimeout(app.cpuTimer);
  const g = app.game;
  if (!g || g.phase !== "draft" || !local() || app.ui.spinning) return;
  const who = whoActs(g);
  if (who == null || !isCpu(who)) return;
  // Leave the last pick on screen long enough to enjoy it.
  const wait = Math.max(700 + Math.random() * 500, app.ui.holdUntil - Date.now());
  app.cpuTimer = setTimeout(() => cpuAct(g, who), wait);
}
function cpuAct(g, who) {
  const mine = () => g === app.game && g.phase === "draft" && whoActs(g) === who && !app.ui.spinning;
  if (!mine()) return;
  closePopup();
  let move = null;
  try {
    move = cpuDecide(g, who, g.cpus[who], g.init.wheel ? cpuRand(g) : Math.random);
  } catch (_e) {
    /* fall through to a safe move */
  }
  const play = () => {
    if (!mine()) return;
    if (!move || !commit(move.action, who)) commit(safeMove(g, who), who);
  };
  if (!move?.peek) return play();
  // Show what the computer is going for before it commits, like a live opponent would.
  app.peek = { from: who, rev: g.rev, sel: null, bid: null, raise: null, ...move.peek };
  paint(g);
  app.cpuTimer = setTimeout(play, move.action.type === "raise" ? 750 : 950);
}

// ---------- online: status ----------
function statusChip() {
  if (local() && app.game?.dare && app.game.phase === "draft") return `<span class="chip">Beat ${app.game.dare.avg.toFixed(1)}</span>`;
  if (!app.role || local()) return "";
  const s = app.linkStatus;
  let cls = "warn";
  let text = "Connecting";
  if (app.role === "host") {
    const guests = guestsOf();
    const online = guests.filter((x) => x.online);
    if (s === "error") { cls = "bad"; text = "Connection problem"; }
    else if (guests.length && online.length === guests.length) { cls = "ok"; text = guests.length === 1 ? `${guests[0].name} is here` : "Everyone is here"; }
    else if (guests.length) text = `${online.length} of ${guests.length} here`;
    else if (s === "waiting" || s === "connected") text = "Link is live";
  } else {
    const host = app.room?.host?.name || "Host";
    if (s === "connected") { cls = "ok"; text = `${host} is here`; }
    else if (s === "ended") { cls = "bad"; text = "Host left"; }
    else if (s === "error") { cls = "bad"; text = "Connection problem"; }
    else if (s === "waiting") text = "Reconnecting";
  }
  return `<span class="chip ${cls}" title="${esc(app.linkDetail)}"><span class="dot"></span>${esc(text)}</span>`;
}
function refreshStatus() {
  put(document.getElementById("net-status"), statusChip());
  const detail = document.getElementById("net-detail");
  if (detail) detail.textContent = ["error", "waiting", "ended"].includes(app.linkStatus) ? app.linkDetail : "";
}

// ---------- online: host ----------
function persistHost() {
  if (app.role !== "host") return;
  store.set(HOST_KEY, { room: app.room, game: app.game ? { init: app.game.init, history: app.game.history } : null, ts: Date.now() });
}
function connectHost() {
  app.link?.close();
  app.link = hostRoom(app.room.id)
    .on("status", (s, d) => {
      app.linkStatus = s;
      app.linkDetail = d || "";
      refreshStatus();
    })
    .on("message", onHostMessage);
}
// Guests in seat order (seat = index + 1).
function guestsOf() {
  const r = app.room;
  if (!r) return [];
  if (!Array.isArray(r.guests)) r.guests = [];
  return r.guests;
}
function seatOfSender(cid) {
  const i = guestsOf().findIndex((x) => x.cid === cid);
  if (i < 0) return null;
  const seat = i + 1;
  return !app.game || seat < app.game.players.length ? seat : null;
}
const cardOf = (p) => ({ name: p.name, elo: p.elo, wins: p.wins, losses: p.losses, titles: p.titles });
function lobbyInfo() {
  return { id: app.room.id, mode: app.room.mode, clock: app.room.clock, host: cardOf(app.profile), guests: guestsOf().map((x) => ({ ...cardOf(x), online: Boolean(x.online) })), max: MAX_PLAYERS };
}
function broadcastLobby() {
  app.link?.send({ t: "lobby", room: lobbyInfo() });
}
function stateMessage(seat) {
  const c = app.clock;
  return { t: "state", init: app.game.init, history: app.game.history, you: seat, auto: app.auto, clock: c && c.total ? { left: Math.max(0, c.endsAt - Date.now()), total: c.total } : null };
}
function broadcastState() {
  if (!app.game) return;
  guestsOf().forEach((x, i) => {
    if (x.cid && i + 1 < app.game.players.length) app.link?.sendTo(x.cid, stateMessage(i + 1));
  });
}
// Everything from another browser is untrusted: coerce it before it is stored or shown.
function sanitizeCard(msg, fallbackName) {
  return { name: cleanName(msg?.name, fallbackName), elo: cleanElo(msg?.elo), wins: count(msg?.wins), losses: count(msg?.losses), titles: count(msg?.titles) };
}
function sanitizeGuest(msg) {
  return { ...sanitizeCard(msg, "Guest"), clientId: String(msg.clientId || "").slice(0, 40), tabId: String(msg.tabId || "").slice(0, 40) };
}
function onHostMessage(msg, cid) {
  if (!msg || typeof msg !== "object" || app.role !== "host") return;
  const guests = guestsOf();
  const sender = guests.find((x) => x.cid === cid);
  if (msg.t === "_new") {
    if (!sender) app.link.sendTo(cid, { t: "who" });
  } else if (msg.t === "hello") {
    const guest = sanitizeGuest(msg);
    // Same tab coming back, or the same browser reopening the link after its tab closed.
    if (!app.game && guests.length >= MAX_PLAYERS - 1) app.room.guests = guests.filter((x) => x.online || x.tabId === guest.tabId);
    if (guestsOf() !== guests) return onHostMessage(msg, cid);
    const known = guests.find((x) => x.tabId && x.tabId === guest.tabId) || guests.find((x) => x.clientId === guest.clientId && (app.game || !x.online));
    if (known) {
      const back = !known.online;
      Object.assign(known, { ...guest, elo: app.game ? known.elo : guest.elo, name: app.game ? known.name : guest.name, cid, online: true });
      if (back && app.game) toast(`${known.name} is back`);
    } else if (app.game || guests.length >= MAX_PLAYERS - 1) {
      app.link.sendTo(cid, { t: "full", started: Boolean(app.game) });
      return;
    } else {
      guests.push({ ...guest, cid, online: true });
      toast(`${guest.name} joined`);
      sfx.reveal(true);
    }
    broadcastLobby();
    updateAuto();
    const seat = app.game ? seatOfSender(cid) : null;
    if (seat) app.link.sendTo(cid, stateMessage(seat));
    persistHost();
    if (app.screen === "lobby") renderLobby();
    else refreshStatus();
  } else if (msg.t === "action") {
    const seat = seatOfSender(cid);
    if (!app.game || !msg.action || !seat) return;
    const result = applyAction(app.game, msg.action, seat);
    if (!result.ok) {
      app.link.sendTo(cid, { t: "error", error: result.error });
      app.link.sendTo(cid, stateMessage(seat)); // put them back in step
    } else {
      sender.misses = 0;
      gameChanged();
    }
  } else if (msg.t === "peek") {
    const seat = seatOfSender(cid);
    if (!seat) return;
    receivePeek(msg, seat);
    app.link.send({ ...msg, from: seat }); // everyone else sees it too; the sender ignores its own
  } else if (msg.t === "say") {
    const seat = seatOfSender(cid);
    if (!seat || !LINES[msg.i] || Date.now() - (sender.saidAt || 0) < 1200) return;
    sender.saidAt = Date.now();
    say(seat, LINES[msg.i]);
    app.link.send({ t: "say", i: msg.i, from: seat });
  } else if (msg.t === "rematch") {
    if (!sender || app.game?.phase !== "results") return;
    app.ui.wantsRematch = sender.name;
    toast(`${sender.name} wants a rematch`);
  } else if (msg.t === "_back") {
    if (sender) onHostMessage({ t: "hello", ...cardOf(sender), clientId: sender.clientId, tabId: sender.tabId }, cid);
  } else if (msg.t === "bye" || msg.t === "_gone") {
    if (!sender || (!sender.online && msg.t === "_gone")) return;
    sender.online = false;
    sender.offAt = msg.t === "bye" ? Date.now() - AWAY_MS : Date.now();
    if (!app.game) {
      // Before the draft, a guest who leaves gives up their seat.
      if (msg.t === "bye") guests.splice(guests.indexOf(sender), 1);
      toast(`${sender.name} left`);
    } else if (app.game.phase === "draft") toast(msg.t === "bye" ? `${sender.name} left. A computer takes over their seat.` : `${sender.name} lost connection`);
    broadcastLobby();
    persistHost();
    if (app.screen === "lobby") renderLobby();
    else refreshStatus();
  }
}

// The host keeps the table moving: a computer covers players who are gone, and the shot clock
// moves on from players who are there but not answering.
function awaySeats() {
  if (app.role !== "host" || !app.game) return [];
  return guestsOf().map((x, i) => (!x.online && Date.now() - (x.offAt || 0) >= AWAY_MS ? i + 1 : 0)).filter((s) => s && s < app.game.players.length);
}
function updateAuto() {
  const now = awaySeats();
  if (now.join() === app.auto.join()) return;
  app.auto = now;
  broadcastState();
  if (app.game?.phase === "draft") paint(app.game);
}
function startClock() {
  const g = app.game;
  if (app.role !== "host" || !g || g.phase !== "draft") {
    if (app.role === "host") app.clock = null;
    return;
  }
  const last = g.history[g.history.length - 1]?.type;
  const pad = last === "spin" || last === "respin" ? 4200 : 1500; // the wheel and the popups take a moment
  const who = whoActs(g);
  const seat = who ? guestsOf()[who - 1] : app.room;
  // Someone who keeps running out of time gets ten seconds a turn until they play one themselves.
  const total = Math.min(seat?.misses >= 2 ? 10 : 60, app.room.clock || 0) * 1000;
  app.clock = { rev: g.rev, seed: g.seed, startedAt: Date.now() + pad, endsAt: Date.now() + pad + total, total };
}
function hostTick() {
  const g = app.game;
  if (app.role !== "host" || !g || g.phase !== "draft") return;
  updateAuto();
  if (!app.clock || app.clock.rev !== g.rev || app.clock.seed !== g.seed) startClock();
  const who = whoActs(g);
  const now = Date.now();
  if (app.auto.includes(who)) {
    if (now < app.clock.startedAt) return;
    const move = cpuDecide(g, who, "pro");
    if (!move || !commit(move.action, who)) commit(safeMove(g, who), who);
    return;
  }
  // Guests get a little longer than their clock shows, to allow for a slow connection.
  if (!app.clock.total || now < app.clock.endsAt + (who ? 1500 : 0)) return;
  const seat = who ? guestsOf()[who - 1] : app.room;
  seat.misses = (seat.misses || 0) + 1;
  toast(`${pname(who)} ran out of time`);
  // Miss twice in a row and the computer starts making real picks for you, so the draft can finish.
  const move = seat.misses > 1 ? cpuDecide(g, who, "pro")?.action : safeMove(g, who);
  if (!commit(move, who)) commit(safeMove(g, who), who);
}

// ---------- online: guest ----------
function sendHello() {
  const { client, tab } = clientIds();
  app.link?.send({ t: "hello", ...cardOf(app.profile), clientId: client, tabId: tab });
}
function onGuestMessage(msg) {
  if (!msg || typeof msg !== "object" || app.role !== "guest") return;
  if (msg.t === "who") sendHello();
  else if (msg.t === "lobby") {
    clearInterval(helloTimer);
    const r = msg.room || {};
    const others = Array.isArray(r.guests) ? r.guests.slice(0, MAX_PLAYERS - 1).map((x) => ({ ...sanitizeCard(x, "Player"), online: Boolean(x?.online) })) : [];
    app.room = { id: app.invite?.room, mode: MODES[r.mode] ? r.mode : null, clock: CLOCKS.includes(r.clock) ? r.clock : 0, host: sanitizeCard(r.host, "Host"), guests: others };
    if (!app.game) render();
    else refreshStatus();
  } else if (msg.t === "state") {
    clearInterval(helloTimer);
    // Rebuild the game from its moves rather than trusting the host's copy.
    const result = replayGame(msg.init, msg.history);
    const you = Number(msg.you);
    if (!result.ok || !Number.isInteger(you) || you < 1 || you >= result.state.players.length) {
      app.linkStatus = "error";
      app.linkDetail = "This game got out of step. Reopen the link to catch up.";
      toast(app.linkDetail, 5000);
      refreshStatus();
      return;
    }
    app.me = you;
    app.auto = Array.isArray(msg.auto) ? msg.auto.filter((x) => Number.isInteger(x)) : [];
    const left = Number(msg.clock?.left);
    const total = Number(msg.clock?.total);
    app.clock = Number.isFinite(left) && total > 0 && total <= 120000 ? { rev: result.state.rev, endsAt: Date.now() + left, total } : null;
    settle();
    setGame(result.state);
    // First 3-4 player game for this guest: show what's different (once).
    const n = result.state.players.length;
    if (n > 2 && tutorialNeeded(n) && !modal.querySelector(".tut")) openTutorial(modal, { n, which: tutorialNeeded(n), ui: tutorialUi(), finalLabel: "Got it" });
  } else if (msg.t === "bye") {
    app.linkStatus = "ended";
    app.linkDetail = `${app.room?.host?.name || "The host"} left the game.`;
    const ended = app.link;
    app.link = null;
    ended?.close();
    refreshStatus();
    if (app.game?.phase !== "results") hostGone();
    if (!app.game) render();
  } else if (msg.t === "peek") {
    const from = Number(msg.from ?? 0);
    if (Number.isInteger(from) && from !== app.me && app.game && from >= 0 && from < app.game.players.length) receivePeek(msg, from);
  } else if (msg.t === "say") {
    const from = Number(msg.from);
    if (Number.isInteger(from) && from !== app.me && LINES[msg.i]) say(from, LINES[msg.i]);
  } else if (msg.t === "error") {
    settle();
    toast(String(msg.error || "That move wasn't allowed.").slice(0, 120));
  } else if (msg.t === "full") {
    clearInterval(helloTimer);
    app.linkStatus = "error";
    app.linkDetail = msg.started ? "This draft already started without you. Ask the host for a new link." : `This game is full (${MAX_PLAYERS} players).`;
    render();
  }
}
// The host's page runs the game. If it goes away, the guest can wait or play it out alone.
function hostGone() {
  if (modal.querySelector('[data-kind="hostgone"]') || !app.game) return;
  const host = esc(app.room?.host?.name || "The host");
  const ended = app.linkStatus === "ended";
  closePopup();
  openSheet(
    `<h2>${ended ? `${host} left the game` : `Lost touch with ${host}`}</h2>
     <p class="muted">${ended ? "You can finish this draft against the computer. It won't count toward your legacy." : "Trying to reconnect. You can wait, or finish this draft against the computer. That won't count toward your legacy."}</p>
     <button class="btn primary block" data-act="takeover">Finish against the computer</button>
     ${ended ? "" : `<button class="btn block" data-act="close-modal">Keep waiting</button>`}
     <button class="btn ghost block" data-act="confirm-leave">Leave the draft</button>`,
    "hostgone"
  );
}
function guestTick() {
  if (app.role !== "guest" || app.linkStatus === "ended") return;
  if (app.linkStatus === "connected") {
    if (app.lostAt) {
      app.lostAt = 0;
      if (modal.querySelector('[data-kind="hostgone"]')) closeSheet();
    }
    return;
  }
  if (!app.lostAt) app.lostAt = Date.now();
  if (app.game?.phase === "draft" && Date.now() - app.lostAt > 15000 && app.lostAt !== app.askedAt) {
    app.askedAt = app.lostAt;
    hostGone();
  }
}
function takeOver() {
  const g = app.game;
  closeSheet();
  const link = app.link;
  app.link = null;
  link?.close();
  session.set("nflad:accepted", null);
  g.cpus = Object.fromEntries(g.players.map((_, i) => [i, i === app.me ? null : "pro"]).filter(([, v]) => v));
  g.ranked = false;
  g.takeover = true;
  app.role = "local";
  app.room = null;
  app.clock = null;
  app.auto = [];
  app.ui.pending = false;
  history.replaceState(null, "", homeUrl("#local"));
  toast("A computer is playing the other seats now");
  persistLocal();
  renderGame();
}

// ---------- live presence ----------
let peekTimer = null;
function sendPeek() {
  if (!app.link || local() || app.game?.phase !== "draft") return;
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => {
    const g = app.game;
    if (!g || !app.link) return;
    app.link.send({
      t: "peek",
      from: app.role === "host" ? 0 : undefined,
      rev: g.rev,
      sel: g.step === "choose" ? app.ui.sel : null,
      bid: g.step === "open" && app.ui.touched ? app.ui.bid : null,
      raise: g.step === "bid" && app.ui.touched ? app.ui.raise : null
    });
  }, 80);
}
function receivePeek(msg, from) {
  const g = app.game;
  if (!g || g.phase !== "draft") return;
  const money = (v) => (Number.isInteger(v) && v >= 1 && v <= 99 ? v : null);
  app.peek = { from, rev: Number(msg.rev), sel: getEntry(msg.sel) ? msg.sel : null, bid: money(msg.bid), raise: money(msg.raise) };
  if (!app.ui.spinning) paint(g);
}
// A peek only counts for the turn it was made in.
function livePeek(g, player) {
  const p = app.peek;
  return p && p.from === player && p.rev === g.rev && !canAct(player) ? p : null;
}

// ---------- flows ----------
const homeUrl = (hash = "") => `${BASE}${TEST_TRANSPORT ? "?transport=bc" : ""}${hash}`;
// Today's draft is kept apart from the ordinary one, so starting either never wipes the other.
const saveKey = (g) => (g.daily ? `${DAILY_KEY}:${g.mode}` : LOCAL_KEY);
function persistLocal() {
  const g = app.game;
  if (!local() || !g || g.faceoff) return;
  if (g.phase !== "draft") return store.del(saveKey(g));
  store.set(saveKey(g), { daily: g.daily || null, dare: g.dare ? { code: g.dare.code, from: g.dare.from } : null, init: g.init, history: g.history, cpus: g.cpus || {}, takeover: Boolean(g.takeover), ts: Date.now() });
}
// An unfinished draft on this device, or null.
function savedLocal(key = LOCAL_KEY) {
  const s = store.get(key);
  if (!s || !s.init || Date.now() - s.ts > 14 * DAY) return null;
  const r = replayGame(s.init, s.history);
  if (!r.ok || r.state.phase !== "draft" || (!r.state.rev && !s.dare && !s.daily)) return null;
  const n = r.state.players.length;
  const cpus = Object.fromEntries(Object.entries(s.cpus || {}).filter(([i, l]) => Number(i) >= 0 && Number(i) < n && LEVELS[l]));
  const dare = s.dare ? loadDare(s.dare.code, s.dare.from) : null;
  if (s.dare && dare.error) return null;
  return Object.assign(r.state, { cpus, takeover: Boolean(s.takeover), ...(dare ? { dare } : {}), ...(s.daily ? { daily: s.daily } : {}) });
}
function resumeLocal(key = LOCAL_KEY) {
  const g = savedLocal(key);
  if (!g) {
    store.del(key);
    return false;
  }
  app.role = "local";
  app.me = 0;
  app.mode = g.mode;
  app.ui = freshUi();
  openAt(g);
  history.replaceState(null, "", homeUrl(g.daily ? `#daily-${g.mode}` : "#local"));
  return true;
}
// Put a game on screen mid-way: don't replay the last spin or its sounds.
function openAt(g) {
  app.game = g;
  app.ui.shownSpin = g.spin.id;
  app.ui.seenRev = g.rev;
  app.screen = "game";
}

function startLocal() {
  const vsCpu = app.profile.play === "cpu";
  const n = vsCpu ? 1 + app.cpuCount : Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, app.count));
  const seats = vsCpu ? Array.from({ length: app.cpuCount }, () => ({ cpu: true, level: app.profile.level })) : app.seats.slice(0, n - 1);
  const used = {};
  const names = [
    app.profile.name.trim() || "Player 1",
    ...seats.map((s, i) => (s.cpu ? CPU_NAMES[s.level][(used[s.level] = (used[s.level] ?? -1) + 1)] : app.names[i].trim() || `Player ${i + 2}`))
  ];
  const mode = app.mode;
  withTutorial(n, "Start the draft", () => {
    app.role = "local";
    app.me = 0;
    app.room = null;
    const game = createGame({ mode, players: names.map((name) => ({ name })), ranked: false, wheel: true });
    game.cpus = Object.fromEntries(seats.map((s, i) => [i + 1, s.cpu ? s.level : null]).filter(([, v]) => v));
    history.replaceState(null, "", homeUrl("#local"));
    newGame(game);
  });
}

// ---------- today's draft and dares ----------
// Ask for a name only when there isn't one yet.
function needName(then) {
  if (app.profile.name.trim()) return then();
  app.afterName = then;
  openSheet(`<h2>What should we call you?</h2><label class="field"><span class="label">Your name</span><input class="text" id="name-ask" maxlength="20" autocomplete="nickname" placeholder="Name" /></label>
    <button class="btn primary block" data-act="name-done" disabled>Continue</button><button class="btn ghost block" data-act="close-modal">Cancel</button>`);
  document.getElementById("name-ask").focus();
}
// One person against a computer on a known wheel.
function startSolo({ mode, seed, hash, extra }) {
  needName(() =>
    withTutorial(2, "Start the draft", () => {
      app.role = "local";
      app.me = 0;
      app.room = null;
      app.invite = null;
      app.mode = mode;
      const game = createGame({ mode, seed, wheel: true, players: [{ name: app.profile.name }, { name: CPU_NAMES.pro[0] }] });
      Object.assign(game, { cpus: { 1: "pro" } }, extra);
      history.replaceState(null, "", homeUrl(hash));
      newGame(game);
    })
  );
}
function startDaily(mode) {
  const day = dayKey();
  const key = `${DAILY_KEY}:${mode}`;
  if (store.get(key)?.daily === day && resumeLocal(key)) return render();
  startSolo({ mode, seed: dailySeed(day, mode), hash: `#daily-${mode}`, extra: { daily: day } });
}
function loadDare(code, from) {
  const t = decodeTeam(code);
  return t.error ? t : { ...t, code, from: cleanName(from, "A friend") };
}
const startDare = (dare) => startSolo({ mode: dare.mode, seed: dare.seed, hash: "#local", extra: { dare } });
// Your draft is done: your team against the one in the link. You always sit in the first seat, so
// the link you send back rebuilds exactly the same games.
const isToday = (dare) => dare.seed === dailySeed(dayKey(), dare.mode) && !app.profile.daily.done[`${dayKey()}:${dare.mode}`];
const dailyResult = (g) => ({ ...seasonLine(g.results.seasons[0]), avg: avgOf(g.players[0]), code: teamCode(g, 0) });
function settleDare(g) {
  // A dare on today's wheel is also your draft for today.
  if (isToday(g.dare)) recordDaily(app.profile.daily, dayKey(), g.mode, dailyResult(g));
  const mine = { name: g.players[0].name, picks: picksOf(g.players[0]) };
  const f = faceOff({ mode: g.mode, seed: g.seed, teams: [mine, { name: g.dare.from, picks: g.dare.picks }] });
  return Object.assign(f, { seat: 0, faceoff: "answer", dare: g.dare });
}
function watchReply(inv) {
  const { dare, reply } = inv;
  const f = faceOff({ mode: dare.mode, seed: dare.seed, teams: [{ name: reply.from, picks: reply.picks }, { name: dare.from, picks: dare.picks }] });
  // The person who sent the dare sees "You". Anyone else sees names.
  Object.assign(f, { faceoff: "reply", dare: reply }, dare.from === cleanName(app.profile.name, "") ? { seat: 1 } : {});
  app.role = "local";
  app.me = 0;
  app.invite = null;
  app.mode = dare.mode;
  history.replaceState(null, "", homeUrl());
  newGame(f);
}

function startHosting() {
  const id = makeRoomId();
  app.role = "host";
  app.me = 0;
  app.room = { id, mode: app.mode, guests: [], clock: 60 };
  const qs = new URLSearchParams({ join: id, from: app.profile.name.trim(), lr: String(app.profile.elo), mode: app.mode });
  if (TEST_TRANSPORT) qs.set("transport", "bc");
  app.room.url = `${siteLink()}?${qs.toString()}`;
  history.replaceState(null, "", homeUrl(`#host=${id}`));
  connectHost();
  app.screen = "lobby";
  persistHost();
  render();
}
function resumeHost(id) {
  const saved = store.get(HOST_KEY);
  if (!saved || saved.room?.id !== id || Date.now() - saved.ts > DAY) return false;
  app.role = "host";
  app.me = 0;
  app.room = saved.room;
  app.mode = saved.room.mode;
  if (!CLOCKS.includes(app.room.clock)) app.room.clock = 60;
  // Nobody is connected to a page that just loaded. Give them a moment to find it again.
  for (const x of guestsOf()) Object.assign(x, { online: false, cid: null, offAt: Date.now() + 12000 });
  const rebuilt = saved.game ? replayGame(saved.game.init, saved.game.history) : null;
  if (rebuilt?.ok) openAt(rebuilt.state);
  else app.screen = "lobby";
  startClock();
  connectHost();
  return true;
}
function hostStartDraft(mode = app.room.mode) {
  if (!guestsOf().some((x) => x.online)) {
    toast("Nobody else is here right now");
    return;
  }
  withTutorial(1 + guestsOf().filter((x) => x.online).length, "Start the draft", () => {
    // Seats are whoever is here now (someone may have left during the tutorial), in the order they joined.
    const guests = guestsOf().filter((x) => x.online);
    if (!guests.length || !app.room) {
      toast("Everyone left before the draft started");
      return;
    }
    for (const x of guests) x.misses = 0;
    app.room.misses = 0;
    app.room.guests = guests;
    app.room.mode = mode;
    newGame(createGame({ mode, players: [cardOf(app.profile), ...guests.map(cardOf)], ranked: true, wheel: true }));
    broadcastLobby();
  });
}

function acceptInvite() {
  if (!app.profile.name.trim()) {
    toast("Enter your name first");
    return;
  }
  saveProfile();
  session.set("nflad:accepted", app.invite.room);
  app.role = "guest";
  app.me = 1;
  app.ui.accepted = true;
  app.link?.close();
  app.link = joinRoom(app.invite.room)
    .on("status", (s, d) => {
      app.linkStatus = s;
      app.linkDetail = d || "";
      if (s === "open") sendHello();
      refreshStatus();
    })
    .on("message", onGuestMessage);
  clearInterval(helloTimer);
  helloTimer = setInterval(sendHello, 2500);
  render();
  if (tutorialNeeded(2)) openTutorial(modal, { n: 2, which: "full", ui: tutorialUi(), finalLabel: "Got it" });
}

function newGame(game) {
  clearTimeout(app.cpuTimer);
  spinToken += 1;
  app.ui.show?.stop();
  app.ui = Object.assign(freshUi(), { accepted: app.ui.accepted });
  app.peek = null;
  app.auto = [];
  app.game = game;
  app.screen = "game";
  window.scrollTo(0, 0);
  gameChanged();
}
// Guest: a new copy of the game arrived.
function setGame(game) {
  if (!app.game || app.game.seed !== game.seed) {
    spinToken += 1;
    app.ui.show?.stop();
    const joining = !app.game;
    app.ui = Object.assign(freshUi(), { accepted: true });
    if (joining && game.rev > 1) openAt(game);
  }
  app.game = game;
  app.screen = "game";
  renderGame();
}
function gameChanged() {
  if (local() && app.game.dare && app.game.phase === "results" && !app.game.faceoff) {
    store.del(LOCAL_KEY);
    app.game = settleDare(app.game);
  }
  if (app.role === "host") {
    startClock();
    broadcastState();
    persistHost();
  }
  persistLocal();
  renderGame();
}
// Apply a move on the device that runs the game. Returns whether it was allowed.
function commit(action, actor) {
  if (!action || !app.game) return false;
  const result = applyAction(app.game, action, actor);
  if (!result.ok) return false;
  gameChanged();
  return true;
}
// A move from a person on this device.
let pendingTimer = null;
function settle() {
  app.ui.pending = false;
  clearTimeout(pendingTimer);
  document.body.classList.remove("sending");
}
function dispatch(action) {
  const g = app.game;
  const who = whoActs(g);
  if (who == null || !canAct(who) || app.ui.spinning || app.ui.pending) return;
  closePopup();
  if (app.role === "guest") {
    if (!app.link?.send({ t: "action", action })) {
      toast("You're offline. Your move wasn't sent. Reconnecting…");
      return;
    }
    app.ui.pending = true;
    document.body.classList.add("sending");
    clearTimeout(pendingTimer);
    // No answer: ask for the current state and let them try again.
    pendingTimer = setTimeout(() => {
      settle();
      sendHello();
      toast("No answer from the host. Try that again.");
    }, 6000);
    return;
  }
  if (app.role === "host") app.room.misses = 0;
  const result = applyAction(g, action, who);
  if (!result.ok) return toast(result.error);
  gameChanged();
}

function leaveGame() {
  clearTimeout(app.cpuTimer);
  spinToken += 1;
  settle();
  app.ui.show?.stop();
  const link = app.link;
  app.link = null;
  try {
    link?.send({ t: "bye" });
  } catch (_e) {
    /* ignore */
  }
  setTimeout(() => link?.close(), 200);
  wheel?.destroy();
  wheel = null;
  clearInterval(helloTimer);
  if (app.role === "host") store.del(HOST_KEY);
  session.set("nflad:accepted", null);
  Object.assign(app, { role: null, room: null, invite: null, game: null, linkStatus: "", linkDetail: "", lostAt: 0, clock: null, auto: [], peek: null, ui: freshUi(), screen: "home" });
  closePopup();
  closeSheet();
  history.replaceState(null, "", homeUrl());
  render();
  window.scrollTo(0, 0);
}

// ---------- screens ----------
function topbar(extra = "") {
  return `<header class="topbar">
    <button class="brand" data-act="home" aria-label="NFL Auction Draft home">${ICON.ball}<span>Auction Draft</span></button>
    <div class="top-right">${extra}<span id="net-status"></span>
      <button class="icon-btn" data-act="sound" aria-label="Sound" aria-pressed="${soundOn()}">${soundOn() ? ICON.soundOn : ICON.soundOff}</button></div>
  </header>`;
}
function render() {
  document.title = app.screen === "dare" ? "Beat this team | NFL Auction Draft" : "NFL Auction Draft";
  if (app.screen !== "home") {
    homeWheel?.destroy();
    homeWheel = null;
  }
  if (app.screen === "game" && app.game) return renderGame();
  if (app.screen === "lobby") return renderLobby();
  if (app.screen === "join") return renderJoin();
  if (app.screen === "dare") return renderDare();
  renderHome();
}
const seg = (act, options, current, label, cls = "") =>
  `<div class="seg ${cls}" role="group" aria-label="${esc(label)}">${options.map(([v, text]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${String(current) === String(v)}">${text}</button>`).join("")}</div>`;
const rims = `<span class="rim" aria-hidden="true">${Array.from({ length: 40 }, (_, i) => `<i style="--a:${i * 9}deg"></i>`).join("")}</span>`;
const wheelHtml = (id, inner = "") => `<div class="wheel" id="${id}"><canvas class="disc" aria-hidden="true"></canvas>${rims}<span class="flap" aria-hidden="true"></span>${inner}</div>`;

// ---------- home ----------
function dailyCard() {
  const day = dayKey();
  const d = app.profile.daily;
  const streak = liveStreak(d, day);
  const tile = ([mode, m]) => {
    const r = d.done[`${day}:${mode}`];
    if (r) return `<div class="daily-done"><strong>${m.label}</strong><span class="d-rec">${esc(r.rec)}</span><span class="small muted">${esc(r.finish)}</span><button class="btn block" data-act="share-daily" data-v="${mode}">Share</button></div>`;
    const going = store.get(`${DAILY_KEY}:${mode}`)?.daily === day;
    return `<button class="daily-go" data-act="daily" data-v="${mode}"><strong>${m.label}</strong><span>${going ? "Finish your draft" : "Play now"}</span></button>`;
  };
  return `<section class="card daily"><div class="daily-head"><h2>Today's draft</h2><span class="muted">${dayLabel(day)}</span></div>
    <p class="muted">Everyone gets the same wheel today. One try with each roster.${streak > 1 ? ` <b class="streak">${streak} days in a row.</b>` : ""}</p>
    <div class="daily-tiles">${Object.entries(MODES).map(tile).join("")}</div></section>`;
}
function seatRow(s, i) {
  return `<div class="seat-row"><div class="seat-head"><span class="label">Player ${i + 2}</span>
      <div class="seg seg-sm" role="group" aria-label="Player ${i + 2} is">${[["person", "Person"], ["cpu", "Computer"]].map(([v, t]) => `<button data-act="seat-kind" data-i="${i}" data-v="${v}" aria-pressed="${s.cpu === (v === "cpu")}">${t}</button>`).join("")}</div></div>
    ${s.cpu
      ? `<div class="seg seg-sm wide" role="group" aria-label="Computer level for player ${i + 2}">${Object.entries(LEVELS).map(([k, l]) => `<button data-act="seat-level" data-i="${i}" data-v="${k}" aria-pressed="${s.level === k}">${l.label}</button>`).join("")}</div>`
      : `<input class="text" data-pname="${i}" maxlength="20" autocomplete="off" aria-label="Player ${i + 2} name" placeholder="Player ${i + 2} name" value="${esc(app.names[i])}" />`}</div>`;
}
function playSetup() {
  const p = app.profile;
  if (p.play === "cpu")
    return `<div><div class="label">Opponents</div>${seg("cpu-count", [[1, "1"], [2, "2"], [3, "3"]], app.cpuCount, "Computer opponents", "wide")}</div>
      <div><div class="label">Level</div>${seg("cpu-level", Object.entries(LEVELS).map(([k, l]) => [k, l.label]), p.level, "Computer level", "wide")}<p class="hint">${esc(LEVELS[p.level].blurb)}.</p></div>`;
  if (p.play === "local")
    return `<div><div class="label">Players</div>${seg("count", [[2, "2"], [3, "3"], [4, "4"]], app.count, "Players", "wide")}</div>${app.seats.slice(0, app.count - 1).map(seatRow).join("")}`;
  return `<p class="hint">You get a link to send to up to ${MAX_PLAYERS - 1} friends. Online drafts are ranked.</p>`;
}
function startLabel() {
  return { online: "Get a challenge link", cpu: "Start the draft", local: "Start the draft" }[app.profile.play];
}
function renderHome() {
  const p = app.profile;
  const ready = Boolean(app.mode && p.name.trim());
  const saved = savedLocal();
  const earned = TROPHIES.filter((t) => p.trophies[t.id]).length;
  if (!root.querySelector(".home")) {
    root.innerHTML = `<div class="home">${topbar()}
      <section class="hero"><div class="hero-wheel" aria-hidden="true">${wheelHtml("home-wheel")}</div>
        <div class="hero-text"><h1>NFL Auction Draft</h1><p>Spin a team, outbid your friends, and build the best nine for $${STARTING_BUDGET}.</p></div></section>
      <div class="home-grid"><div class="stack" id="home-main"></div><aside class="stack" id="home-side"></aside></div></div>`;
    homeWheel?.destroy();
    homeWheel = new Wheel(document.getElementById("home-wheel"));
  }
  const missing = !p.name.trim() ? "Enter your name to start." : !app.mode ? "Choose Current or All-Time to start." : "";
  put(
    document.getElementById("home-main"),
    `${saved ? `<section class="card resume"><div><h3>Draft in progress</h3><p class="muted small">${esc(saved.players.map((x) => x.name).join(", "))} · ${TOTAL_SLOTS * saved.players.length - saved.players.reduce((n, x) => n + totalOpen(x), 0)} of ${TOTAL_SLOTS * saved.players.length} picks made</p></div><div class="row"><button class="btn" data-act="resume">Resume</button><button class="btn ghost" data-act="discard">Discard</button></div></section>` : ""}
    ${dailyCard()}
    <section class="card stack">
      <h2>Your own draft</h2>
      <label class="field"><span class="label">Your name</span><input class="text" id="name1" maxlength="20" autocomplete="nickname" placeholder="Name" value="${esc(p.name)}" /></label>
      <div><div class="label">Players from</div><div class="era" role="group" aria-label="Roster era">${Object.entries(MODES)
        .map(([k, m]) => `<button data-act="mode" data-v="${k}" aria-pressed="${app.mode === k}"><strong>${m.label}</strong><span>${m.blurb}</span></button>`)
        .join("")}</div></div>
      <div><div class="label">Play against</div>${seg("play", [["online", "Friends"], ["cpu", "Computer"], ["local", "This device"]], p.play, "Play against", "wide")}</div>
      <div class="stack" id="setup">${playSetup()}</div>
      <button class="btn primary big block" data-act="${p.play === "online" ? "host" : "local"}" id="start-btn" ${ready ? "" : "disabled"}>${startLabel()}</button>
      <p class="hint center" id="start-hint">${missing}</p>
      <button class="btn ghost block" data-act="tutorial">How to play</button>
    </section>`
  );
  put(
    document.getElementById("home-side"),
    `<section class="card stack"><h3>Your legacy</h3>
      <div class="legacy"><div class="num">${p.elo}</div><div><div class="tier">${legacyTier(p.elo)}</div><div class="small muted">Best ${p.best}. Moves when you play online, like a chess rating.</div></div></div>
      <dl class="stats"><div><dt>Online</dt><dd>${p.wins}-${p.losses}</dd></div><div><dt>Titles</dt><dd>${p.titles}</dd></div><div><dt>Vs computer</dt><dd>${p.cpu.w}-${p.cpu.l}</dd></div><div><dt>Best streak</dt><dd>${p.cpu.best}</dd></div></dl></section>
    <section class="card"><h3>Trophies <span class="muted">${earned} of ${TROPHIES.length}</span></h3>
      <ul class="trophies">${TROPHIES.map((t) => `<li class="${p.trophies[t.id] ? "got" : ""}"><b>${esc(t.name)}</b><span>${esc(t.how)}</span></li>`).join("")}</ul></section>`
  );
}

// ---------- lobby and join ----------
function tableSeats(list) {
  const card = (x, i) =>
    `<li class="tseat p${i} ${x.online === false ? "off" : ""}"><b>${esc(x.name)}</b><span class="num">${x.elo}</span><span class="small muted">${x.you ? "You" : x.online === false ? "Offline" : legacyTier(x.elo)}</span></li>`;
  return `<ul class="table-seats">${list.map(card).join("")}${Array.from({ length: Math.max(0, MAX_PLAYERS - list.length) }, () => `<li class="tseat open"><span class="muted">Open seat</span></li>`).join("")}</ul>`;
}
function renderLobby() {
  const r = app.room;
  const here = guestsOf().filter((x) => x.online).length;
  if (!root.querySelector(".lobby"))
    root.innerHTML = `<div class="lobby">${topbar(`<span class="chip">${MODES[r.mode].label}</span>`)}<div class="center-col stack">
      <section class="card stack"><h2>Send the link</h2>
        <p class="muted">Up to ${MAX_PLAYERS - 1} friends can join. Keep this page open: the draft runs from it.</p>
        <div class="linkbox"><input class="text" id="invite-link" readonly value="${esc(r.url)}" aria-label="Challenge link" /><button class="btn" data-act="copy-link">Copy</button></div>
        ${typeof navigator.share === "function" ? `<button class="btn block" data-act="share-link">Share link</button>` : ""}</section>
      <section class="card stack" id="lobby-table"></section></div></div>`;
  put(
    document.getElementById("lobby-table"),
    `${tableSeats([{ ...cardOf(app.profile), you: true }, ...guestsOf()])}
      <div><div class="label">Shot clock</div>${seg("clock", [[30, "30 sec"], [60, "60 sec"], [0, "Off"]], r.clock, "Shot clock", "wide")}<p class="hint">${r.clock ? "Run out and your turn passes on its own." : "No time limit. If someone walks away, the draft waits for them."}</p></div>
      <p class="hint" id="net-detail"></p>
      <button class="btn primary big block" data-act="start-draft" ${here ? "" : "disabled"}>${here ? `Start with ${here + 1} players` : "Waiting for a friend"}</button>
      <button class="btn ghost block" data-act="leave">Cancel</button>`
  );
  refreshStatus();
}
// A dare (someone's team to beat) or a reply (how a friend's team did against it).
function renderDare() {
  const { dare, reply } = app.invite;
  if (dare.error || reply?.error) {
    const old = dare.error === "old" || reply?.error === "old";
    root.innerHTML = `<div class="lobby">${topbar()}<div class="center-col"><section class="card stack"><h1>${old ? "That team has changed" : "That link didn't work"}</h1>
      <p class="muted">${old ? "NFL rosters were updated after this link was made, so the team in it can't be loaded." : "Part of it may be missing. Ask for it again, or play today's draft."}</p>
      <button class="btn primary big block" data-act="leave">Go to today's draft</button></section></div></div>`;
    return;
  }
  const label = MODES[dare.mode].label;
  if (reply) {
    const yours = dare.from === cleanName(app.profile.name, "");
    root.innerHTML = `<div class="lobby">${topbar(`<span class="chip">${label}</span>`)}<div class="center-col"><section class="card stack">
      <h1>${esc(reply.from)} took on ${yours ? "your" : `${esc(dare.from)}'s`} team</h1>
      <div class="versus felt"><div class="p0"><span class="pname">${esc(reply.from)}</span><b>${reply.avg.toFixed(1)}</b></div><span class="muted">vs</span><div class="p1"><span class="pname">${esc(dare.from)}</span><b>${dare.avg.toFixed(1)}</b></div></div>
      <p class="muted">Average overall. The games decide it: head to head, a 17-game season and the playoffs.</p>
      <button class="btn primary big block" data-act="watch">Watch what happened</button><button class="btn ghost block" data-act="leave">Go to the home page</button></section></div></div>`;
    return;
  }
  const slots = dare.picks.map((p) => getEntry(p.id));
  root.innerHTML = `<div class="lobby">${topbar(`<span class="chip">${label}</span>`)}<div class="center-col"><section class="card stack">
    <h1>${esc(dare.from)} dares you to beat this team</h1>
    <div class="felt target"><b class="t-avg">${dare.avg.toFixed(1)}</b><span>average overall</span>
      <div class="pips">${slots.map((e) => `<i class="full ${tierOf(e.ovr)}"><span>${e.pos}</span><b>${e.ovr}</b></i>`).join("")}</div></div>
    <p class="muted">You get the same wheel and the same $${STARTING_BUDGET}. Outbid a computer for your nine, then your team plays ${esc(dare.from)}'s. You'll see the names at the end.${isToday(dare) ? " This is today's wheel, so it counts as your draft for today too." : ""}</p>
    <button class="btn primary big block" data-act="take-dare">Draft my team</button><button class="btn ghost block" data-act="leave">Go to the home page</button></section></div></div>`;
}
function renderJoin() {
  const inv = app.invite;
  const p = app.profile;
  const host = app.room?.host || { name: inv.from, elo: inv.lr };
  const mode = MODES[app.room?.mode || inv.mode]?.label || "";
  const joined = app.ui.accepted;
  const guests = app.room?.guests || [];
  root.innerHTML = `<div class="lobby">${topbar(mode ? `<span class="chip">${mode}</span>` : "")}<div class="center-col stack">
    <section class="card stack"><h1>${esc(host.name)} challenged you</h1>
      <p class="muted">An auction draft${mode ? ` with ${mode === "Current" ? "current" : "all-time"} players` : ""}. $${STARTING_BUDGET} each, nine slots, then the season decides it.</p>
      ${tableSeats([host, ...guests])}</section>
    <section class="card stack">${
      joined
        ? `<p class="waiting" role="status"><span class="spinner-dot"></span>${app.linkStatus === "ended" ? `${esc(host.name)} left.` : app.room ? `You're in. Waiting for ${esc(host.name)} to start.` : `Connecting to ${esc(host.name)}`}</p><p class="hint" id="net-detail"></p><button class="btn ghost block" data-act="leave">Leave</button>`
        : `<label class="field"><span class="label">Your name</span><input class="text" id="name1" maxlength="20" autocomplete="nickname" placeholder="Name" value="${esc(p.name)}" /></label>
           <button class="btn primary big block" data-act="accept" ${p.name.trim() ? "" : "disabled"}>Accept the challenge</button>`
    }</section></div></div>`;
  refreshStatus();
}

// ---------- the draft ----------
function renderGame() {
  const g = app.game;
  if (!g) return render();
  homeWheel?.destroy();
  homeWheel = null;
  if (!document.getElementById("game-root")) {
    root.innerHTML = `<div id="game-root">${topbar(`<span class="chip">${MODES[g.mode].label}</span>`)}
      <section class="seats" id="seats" aria-label="Players"></section><div id="view"></div></div>`;
    wheel?.destroy();
    wheel = null;
  }
  refreshStatus();
  if (g.phase === "draft") renderDraft(g);
  else renderResults(g);
  scheduleCpu();
}
function ensureTable(g) {
  const view = document.getElementById("view");
  document.getElementById("seats").hidden = false;
  if (view.querySelector(".draft")) return;
  view.innerHTML = `<div class="turn" id="turn" role="status"></div>
    <div class="draft">
      <section class="felt spin-stage" id="spin-stage">${wheelHtml("wheel", '<div class="hub" id="hub"></div>')}</section>
      <section class="lot" id="lot"><div id="lot-head"></div><div class="card" id="controls"></div><div class="grid-cards" id="cards"></div><div id="lot-foot"></div></section>
      <section class="boards" id="boards" aria-label="Lineups"></section>
    </div>
    <details class="log"><summary>Draft log</summary><div id="log"></div></details>`;
  const el = document.getElementById("wheel");
  wheel?.destroy();
  wheel = new Wheel(el, {
    onTick: (p) => {
      sfx.tick();
      if (p > 0.6) buzz(6);
      const flap = el.querySelector(".flap");
      if (!reducedMotion()) flap.animate([{ transform: "translateX(-50%) rotate(-16deg)" }, { transform: "translateX(-50%) rotate(0)" }], { duration: 90, easing: "ease-out" });
    }
  });
  if (g.spin.team && app.ui.shownSpin === g.spin.id) wheel.setTo(g.spin.team);
}
function renderDraft(g) {
  ensureTable(g);
  if (g.spin.id > app.ui.shownSpin && !app.ui.spinning) startSpin(g);
  paint(g);
  if (app.ui.spinning) return;
  react(g);
  updatePopup(g);
}
async function startSpin(g) {
  app.ui.shownSpin = g.spin.id;
  app.ui.spinning = true;
  app.ui.sel = null;
  closePopup();
  const token = ++spinToken;
  const el = document.getElementById("wheel");
  el.classList.remove("landed");
  el.classList.add("spinning");
  window.scrollTo({ top: 0, behavior: "smooth" });
  const landed = await wheel.spinTo(g.spin.team);
  if (!landed || token !== spinToken) return;
  el.classList.remove("spinning");
  el.classList.add("landed");
  wheel.setState({ live: [g.spin.team], landed: g.spin.team });
  put(document.getElementById("hub"), `<span class="hub-face landed">${logoImg(g.spin.team, true)}</span>`);
  put(document.getElementById("turn"), `<b>${esc(getTeam(g.spin.team).city)} ${esc(getTeam(g.spin.team).name)}</b>`);
  sfx.land();
  buzz(50);
  await new Promise((r) => setTimeout(r, reducedMotion() ? 150 : 750));
  if (token !== spinToken) return;
  app.ui.spinning = false;
  if (app.game?.phase) renderGame();
}

// Everything on the table that can change. Each part only touches the page when its content changed.
function paint(g) {
  if (g.phase !== "draft" || !document.getElementById("lot")) return;
  const ui = app.ui;
  const step = ui.spinning ? "spinning" : g.step;
  document.querySelector(".draft").dataset.step = step;
  if (g.step === "choose" && ui.pickOf !== g.spin.id) {
    ui.pickOf = g.spin.id;
    ui.sel = null;
  }
  paintSeats(g);
  if (ui.spinning) {
    put(document.getElementById("turn"), `<b>Spinning</b>`);
    put(document.getElementById("hub"), `<button class="hub-face quiet" data-act="hurry" aria-label="Stop the wheel sooner">${ICON.ball}</button>`);
    wheel.setState({ live: spinPool(g) });
    return;
  }
  // Each new phase starts at the top of the table, so the thing to do next is never off screen.
  const phase = g.step === "spin" ? "spin" : "lot";
  if (ui.phase !== phase) {
    if (ui.phase && window.scrollY > 60) window.scrollTo({ top: 0, behavior: "smooth" });
    ui.phase = phase;
  }
  const s = g.starter;
  if (put(document.getElementById("turn"), turnHtml(g))) clockTick();
  put(
    document.getElementById("hub"),
    g.step !== "spin" ? `<span class="hub-face landed">${logoImg(g.team, true)}</span>` : canAct(s) ? `<button class="hub-face go" data-act="spin">Spin</button>` : `<span class="hub-face quiet">${ICON.ball}</span>`
  );
  wheel.setState({ live: g.step === "spin" ? spinnableTeams(g) : [g.team], landed: g.team });
  document.getElementById("wheel").classList.toggle("landed", g.step !== "spin");
  if (g.step !== "spin") {
    put(document.getElementById("lot-head"), lotHead(g));
    put(document.getElementById("controls"), g.step === "bid" ? bidControls(g) : g.step === "choose" ? chooseControls(g) : openControls(g));
    paintCards(g);
  }
  put(document.getElementById("boards"), g.step === "spin" ? g.players.map((_, i) => boardHtml(g, i)).join("") : "");
  put(document.getElementById("log"), g.log.slice().reverse().map((l) => `<p>${esc(l)}</p>`).join(""));
}
// Teams that were in play when this spin started (the one it lands on included).
function spinPool(g) {
  const before = { ...g, usedTeams: g.usedTeams.slice(0, -1) };
  return spinnableTeams(before);
}

// ----- seats -----
const avgOf = (p) => lineupAverage(p);
function leaderOf(g) {
  const v = g.players.map(avgOf);
  if (v.some((x) => x == null)) return null;
  const top = Math.max(...v);
  return v.filter((x) => x === top).length === 1 ? v.indexOf(top) : null;
}
function slotsOf(p) {
  const at = { WR: 0 };
  return SLOT_ORDER.map((pos) => ({ pos, slot: p.lineup[pos][pos === "WR" ? at.WR++ : 0] || null }));
}
function paintSeats(g) {
  const box = document.getElementById("seats");
  box.className = `seats n${g.players.length}`;
  if (box.children.length !== g.players.length || box.dataset.seed !== String(g.seed)) {
    box.dataset.seed = g.seed;
    box.innerHTML = g.players.map((_, i) => `<button class="seat p${i}" data-act="lineup" data-seat="${i}"><span class="s-main"></span><span class="pips"></span><span class="bubble" hidden></span></button>`).join("");
  }
  const acting = app.ui.spinning ? null : whoActs(g);
  const lead = leaderOf(g);
  g.players.forEach((p, i) => {
    const el = box.children[i];
    el.classList.toggle("active", acting === i);
    const tag = isYou(i) && g.players.length > 1 ? "You" : isCpu(i) ? LEVELS[g.cpus[i]].label : app.auto.includes(i) ? "Computer filling in" : "";
    const avg = avgOf(p);
    put(
      el.querySelector(".s-main"),
      `<span class="s-name"><span class="nm">${esc(p.name)}</span>${tag ? `<span class="tag">${tag}</span>` : ""}</span>
       <span class="s-nums"><span class="money">$${p.budget}</span><span class="avg ${lead === i ? "lead" : ""}"><b>${avg == null ? "–" : avg.toFixed(1)}</b> avg</span></span>
       <span class="small muted s-sub">${totalOpen(p) ? `Max bid $${maxBid(p)}` : "Lineup full"}</span>`
    );
    put(el.querySelector(".pips"), slotsOf(p).map(({ pos, slot }) => {
      const e = slot && getEntry(slot.id);
      return `<i class="${e ? `full ${tierOf(e.ovr)}` : ""}"><span>${pos}</span>${e ? `<b>${e.ovr}</b>` : ""}</i>`;
    }).join(""));
    el.setAttribute("aria-label", `${p.name}: $${p.budget} left, average overall ${avg == null ? "none yet" : avg.toFixed(1)}, ${TOTAL_SLOTS - totalOpen(p)} of ${TOTAL_SLOTS} slots filled. Show lineup`);
  });
}
function boardHtml(g, i) {
  const p = g.players[i];
  const avg = avgOf(p);
  const need = Object.entries(slotsOf(p).filter((x) => !x.slot).reduce((n, x) => ({ ...n, [x.pos]: (n[x.pos] || 0) + 1 }), {}));
  return `<section class="card board p${i}"><h3><span class="pname p${i}">${esc(p.name)}</span><span class="muted">${avg == null ? "No picks yet" : `${avg.toFixed(1)} avg overall`}</span></h3>
    <ul>${slotsOf(p)
      .filter((x) => x.slot)
      .map(({ pos, slot }) => {
        const e = getEntry(slot.id);
        return `<li class="${tierOf(e.ovr)}">${faceHtml(e)}<span class="b-who"><b>${esc(e.name)}</b><span>${pos} · $${slot.price}</span></span><span class="b-ovr">${e.ovr}</span></li>`;
      })
      .join("")}</ul>
    ${need.length ? `<p class="hint">Still needs ${need.map(([pos, n]) => (n > 1 ? `${n} ${pos}` : pos)).join(", ")}</p>` : ""}</section>`;
}

// ----- whose turn, and the clock -----
function turnHtml(g) {
  const who = whoActs(g);
  const you = isYou(who);
  const n = esc(pname(who));
  const verb = { spin: ["Your spin", `${n} spins`], open: ["Open the bidding or pass", `${n}: open or pass?`], bid: ["Raise or pass", `${n}: raise or pass?`], choose: ["Choose your player", `${n} is choosing`] }[g.step];
  const total = TOTAL_SLOTS * g.players.length;
  const made = total - g.players.reduce((k, p) => k + totalOpen(p), 0);
  return `<b class="${you ? "me" : ""}">${verb[you ? 0 : 1]}</b><span class="muted">Pick ${made + 1} of ${total}</span>${app.clock?.total && !app.auto.includes(who) ? `<span class="clock" id="clock"></span>` : ""}`;
}
let lastSecond = null;
function clockTick() {
  const el = document.getElementById("clock");
  const c = app.clock;
  if (!el || !c || !c.total || app.game?.rev !== c.rev) return;
  const left = Math.max(0, Math.min(c.total, c.endsAt - Date.now()));
  const sec = Math.ceil(left / 1000);
  el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  el.classList.toggle("low", sec <= 10);
  if (sec !== lastSecond && sec <= 5 && sec > 0 && canAct(whoActs(app.game))) sfx.warn();
  lastSecond = sec;
}

// ----- the lot: team, price, controls -----
function lotHead(g) {
  const t = getTeam(g.team);
  const a = g.auction;
  const right = a
    ? `<div class="price"><b data-price="${a.high}">$${a.high}</b><span class="pname p${a.leader}">${isYou(a.leader) ? "You lead" : `${esc(pname(a.leader))} leads`}</span></div>`
    : g.step === "choose"
      ? `<div class="price"><b>$${g.pick.price}</b><span class="pname p${g.pick.player}">${isYou(g.pick.player) ? "You won it" : `${esc(pname(g.pick.player))} won it`}</span></div>`
      : `<div class="price none"><span>No bids yet</span></div>`;
  const line = a ? `<ol class="bids" aria-label="Bids so far">${a.history.map((h) => `<li class="p${h.p} ${h.pass ? "out" : ""}">${esc(pname(h.p))} ${h.pass ? "out" : `<b>$${h.bid}</b>`}</li>`).join("")}</ol>` : "";
  return `<div class="felt lot-head"><span class="lot-logo">${logoImg(g.team, true)}</span><div class="lot-team"><span class="small">${esc(t.city)}</span><h2>${esc(t.name)}</h2></div>${right}${line}</div>`;
}
const chipBtn = (act, v, text, cls = "") => `<button class="chip-btn ${cls}" data-act="${act}" data-v="${v}">${text}</button>`;
// The amount, the chips that add to it, and all in. `floor` is the lowest legal bid.
function betting(kind, amount, floor, max) {
  const adds = [1, 2, 5].filter((d) => amount + d < max || (d === 1 && amount + d <= max));
  return `<div class="bet"><button class="step" data-act="${kind}-by" data-v="-1" aria-label="$1 less" ${amount <= floor ? "disabled" : ""}>−</button><output class="amount">$${amount}</output><button class="step" data-act="${kind}-by" data-v="1" aria-label="$1 more" ${amount >= max ? "disabled" : ""}>+</button></div>
    <div class="chips">${adds.filter((d) => d > 1).map((d) => chipBtn(`${kind}-by`, d, `+$${d}`, `c${d}`)).join("")}${max > floor ? chipBtn(`${kind}-max`, max, "All in", "cmax") : ""}</div>`;
}
const watching = (g, who, text) => {
  const pk = livePeek(g, who);
  const amount = pk && (pk.bid || pk.raise);
  return `<p class="waiting"><span class="live-dot p${who}"></span>${amount ? `${esc(pname(who))} is reaching for <b class="gold">$${amount}</b>` : text}</p>`;
};
function openControls(g) {
  const o = openerOf(g);
  const handed = o !== g.starter;
  const team = esc(getTeam(g.team).name);
  if (!canAct(o)) return watching(g, o, handed ? `${nameList(g.declined)} passed. ${esc(pname(o))} can open` : `${esc(pname(o))} is sizing up the ${team}`);
  const max = maxBid(g.players[o]);
  app.ui.bid = Math.max(1, Math.min(max, app.ui.bid || 1));
  const rivals = g.players.map((_, i) => i).filter((i) => i !== o && !(g.declined || []).includes(i) && teamUseful(g, i, g.team) && maxBid(g.players[i]) >= 2);
  const outcome = declineOutcome(g);
  const left = g.players[g.starter].respins;
  const who = isYou(o) ? "" : `${esc(pname(o))}: `;
  return `${handed ? `<p class="center">${nameList(g.declined)} passed. The ${team} pick is open to ${isYou(o) ? "you" : esc(pname(o))}.</p>` : ""}
    ${betting("bid", app.ui.bid, 1, max)}
    <button class="btn primary big block" data-act="open-bid">${who}Open at $${app.ui.bid}</button>
    <div class="row even"><button class="btn" data-act="decline">Pass</button>${!handed ? `<button class="btn" data-act="respin" ${left ? "" : "disabled"}>Spin again (${left})</button>` : ""}</div>
    <p class="hint center">${!rivals.length ? "Nobody else can bid on this one, so your opening price wins it." : outcome === "skip" ? "Pass, and nobody takes this pick." : `Win the bid, then take any player below. Pass, and ${esc(pname(nextOpener(g)))} can open.`}</p>`;
}
function bidControls(g) {
  const a = g.auction;
  const t = a.turn;
  if (!canAct(t)) return watching(g, t, `${esc(pname(t))} is thinking it over`);
  const max = maxBid(g.players[t]);
  app.ui.raise = Math.max(a.high + 1, Math.min(max, app.ui.raise || a.high + 1));
  const who = isYou(t) ? "" : `${esc(pname(t))}: `;
  return `${betting("raise", app.ui.raise, a.high + 1, max)}
    <button class="btn primary big block" data-act="raise">${who}Raise to $${app.ui.raise}</button>
    <button class="btn block" data-act="pass">Pass, ${lastBidder(g) ? `${isYou(a.leader) ? "you get" : `${esc(pname(a.leader))} gets`} it for $${a.high}` : `drop out at $${a.high}`}</button>
    <p class="hint center">You can go to $${max}. The rest is held back for your empty slots.</p>`;
}
const lastBidder = (g) => auctionRivals(g).length <= 1;
function chooseControls(g) {
  const c = g.pick.player;
  if (!canAct(c)) {
    const pk = livePeek(g, c);
    const e = pk?.sel ? getEntry(pk.sel) : null;
    return `<p class="waiting"><span class="live-dot p${c}"></span>${e && e.team === g.team ? `${esc(pname(c))} is looking at <b>${esc(e.name)}</b>` : `${esc(pname(c))} is picking a player`}</p>`;
  }
  const e = app.ui.sel ? getEntry(app.ui.sel) : null;
  return `<button class="btn primary big block" data-act="choose" ${e ? "" : "disabled"}>${e ? `Take ${esc(e.name)}` : "Tap a card to choose"}</button>`;
}

// ----- player cards -----
function cardNote(g, e, chooser) {
  const owner = g.taken[e.id];
  if (owner) {
    const slot = g.players[owner - 1].lineup[e.pos].find((s) => s.id === e.id);
    return { taken: true, html: `<span class="pname p${owner - 1}">${esc(pname(owner - 1))} $${slot?.price ?? ""}</span>` };
  }
  if (isTaken(g, e)) return { taken: true, html: "Drafted" };
  if (chooser != null) return { html: openSlots(g.players[chooser], e.pos) ? "" : `${e.pos} is full` };
  const need = g.players.map((p, i) => i).filter((i) => openSlots(g.players[i], e.pos) > 0);
  return { html: need.length ? `<span class="need" title="Still needs ${POS_LABEL[e.pos]}: ${esc(need.map(pname).join(", "))}">${need.map((i) => `<i class="p${i}"></i>`).join("")}</span>` : "Nobody needs" };
}
function paintCards(g) {
  const box = document.getElementById("cards");
  needFaces();
  const list = teamEntries(g.mode, g.team);
  const key = `${g.seed}:${g.spin.id}`;
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = list.map((e, i) => `<button class="pc deal ${tierOf(e.ovr)}" data-act="select" data-v="${e.id}" style="--i:${i}"></button>`).join("");
  }
  const chooser = g.step === "choose" ? g.pick.player : null;
  const mine = chooser != null && canAct(chooser);
  const pk = chooser != null ? livePeek(g, chooser) : null;
  list.forEach((e, i) => {
    const el = box.children[i];
    const note = cardNote(g, e, mine ? chooser : null);
    const can = mine && canTake(g, chooser, e);
    el.disabled = !can;
    el.classList.toggle("can", can);
    el.classList.toggle("dim", Boolean(note.taken || (mine && !can)));
    el.classList.toggle("sel", mine && app.ui.sel === e.id);
    el.className = el.className.replace(/ ?eyed( p\d)?/, "") + (pk?.sel === e.id ? ` eyed p${chooser}` : "");
    el.setAttribute("aria-pressed", String(mine && app.ui.sel === e.id));
    el.setAttribute("aria-label", `${e.name}, ${POS_LABEL[e.pos]}, ${e.ovr} overall`);
    put(el, cardInner(e, note.html));
  });
  put(document.getElementById("lot-foot"), chooser == null ? `<p class="hint legend">Dots show who still needs that position: ${g.players.map((_, i) => `<span class="need"><i class="p${i}"></i></span>${esc(pname(i))}`).join(" ")}</p>` : "");
}

// ---------- reactions: sound, callouts and table talk after each move ----------
function react(g) {
  const ui = app.ui;
  if (g.rev === ui.seenRev) return;
  const fresh = g.rev === ui.seenRev + 1;
  ui.seenRev = g.rev;
  const last = g.history[g.history.length - 1];
  const lead = leaderOf(g);
  const newLead = lead != null && ui.leader != null && lead !== ui.leader ? lead : null;
  if (lead != null) ui.leader = lead;
  if (!last) return;
  ui.bid = 1;
  ui.raise = null;
  ui.touched = false;
  // The next person's buttons can land right where you just tapped. Ignore the second half of a double tap.
  ui.lockUntil = Date.now() + 380;
  if (!fresh) return;
  const by = last.by;
  if (last.type === "open" || last.type === "raise") {
    const all = last.bid >= maxBid(g.players[by]) && last.bid >= 5;
    if (all) { sfx.allIn(); buzz([20, 30, 20, 30, 60]); } else { sfx.chip(); buzz(15); }
    popPrice();
    const bids = g.auction ? g.auction.history.filter((h) => !h.pass).length : 0;
    if (all) callout(`${pname(by)} ${isYou(by) ? "go" : "goes"} all in`.replace(`${pname(by)} go `, "You go "), "gold");
    else if (bids >= 5 && ui.war !== g.spin.id) { ui.war = g.spin.id; callout("Bidding war", "red"); }
  } else if (last.type === "pass" || last.type === "decline") {
    sfx.pass();
    if (isCpu(by) && last.type === "pass" && Math.random() < 0.5) say(by, anyOf(CPU_LINES.pass));
  }
  if (g.step === "choose") {
    sfx.gavel();
    buzz([40, 60, 80]);
    const w = g.pick.player;
    if (isCpu(w) && Math.random() < 0.45) say(w, anyOf(CPU_LINES.won));
  }
  if (last.type === "choose" && g.lastAward) {
    const e = getEntry(g.lastAward.entryId);
    const v = pickVerdict(e, g.lastAward.price);
    sfx.reveal(e.ovr >= 92 || v.diff >= 3);
    const cpus = g.players.map((_, i) => i).filter((i) => i !== by && isCpu(i));
    if (cpus.length && !isCpu(by) && Math.random() < 0.7) {
      if (v.tone === "bad") say(anyOf(cpus), anyOf(CPU_LINES.over));
      else if (v.diff >= 3) say(anyOf(cpus), anyOf(CPU_LINES.steal));
    }
    if (newLead != null) setTimeout(() => { callout(`${isYou(newLead) ? "You take" : `${pname(newLead)} takes`} the lead`, "gold"); sfx.lead(); }, 900);
  }
}
function popPrice() {
  const el = document.querySelector(".lot-head .price b");
  if (el && !reducedMotion()) el.animate([{ transform: "scale(1.35)" }, { transform: "scale(1)" }], { duration: 220, easing: "ease-out" });
}

// ---------- popups ----------
// One popup at a time for the moment that just happened, with the real buttons on it.
function popupFor(g) {
  const team = g.team ? esc(getTeam(g.team).name) : "";
  const last = g.history[g.history.length - 1];
  const by = last ? last.by : null;
  const solo = mySeat(g) != null;
  const logo = g.team ? `<span class="pop-logo">${logoImg(g.team)}</span>` : "";
  if (g.step === "bid") {
    const a = g.auction;
    const t = a.turn;
    if (!canAct(t) || by === t) return null;
    const max = maxBid(g.players[t]);
    const steps = [...new Set([1, 2, 5].map((d) => a.high + d).filter((v) => v <= max))];
    const out = last.type === "pass";
    const title = out ? `${esc(pname(by))} dropped out` : last.type === "open" ? `${esc(pname(by))} opens at $${a.high}` : `${esc(pname(by))} outbid ${solo ? "you" : esc(pname(t))}`;
    return {
      key: `bid:${g.rev}`,
      html: `${logo}<h2>${title}</h2><p>${solo ? "Want" : `${esc(pname(t))}, want`} to go up? ${out ? `${isYou(a.leader) ? "You lead" : `${esc(pname(a.leader))} leads`} at $${a.high}. ` : ""}You have up to $${max}.</p>
        <button class="btn primary big block" data-act="raise" data-v="${steps[0]}">Raise to $${steps[0]}</button>
        ${steps.length > 1 ? `<div class="row even">${steps.slice(1).map((v) => `<button class="btn" data-act="raise" data-v="${v}">$${v}</button>`).join("")}<button class="btn" data-act="pop-close">Other</button></div>` : ""}
        <button class="btn block" data-act="pass">${lastBidder(g) ? `Pass, ${esc(pname(a.leader))} gets it for $${a.high}` : `Pass, drop out at $${a.high}`}</button>`
    };
  }
  if (g.step === "open") {
    const o = openerOf(g);
    if (!canAct(o) || o === g.starter) return null;
    const outcome = declineOutcome(g);
    return {
      key: `handoff:${g.rev}`,
      html: `${logo}<h2>${nameList(g.declined)} passed</h2><p>${solo ? "You" : esc(pname(o))} can open the ${team} pick. ${outcome === "handoff" ? "" : "If you pass too, nobody takes it."}</p>
        <button class="btn primary big block" data-act="open-bid" data-v="1">Open at $1</button>
        <div class="row even"><button class="btn" data-act="pop-close">Pick an amount</button><button class="btn" data-act="decline">Pass too</button></div>`
    };
  }
  if (g.step === "choose") {
    const c = g.pick.player;
    const mine = canAct(c);
    return {
      key: `sold:${g.spin.id}:${g.rev}`,
      auto: 1900,
      tone: "sold",
      html: `${logo}<b class="stamp">Sold</b><h2>${isYou(c) ? "You win" : `${esc(pname(c))} wins`} the ${team} for $${g.pick.price}</h2>
        ${mine ? `<button class="btn primary big block" data-act="pop-close">Choose ${solo ? "your" : "a"} player</button>` : `<button class="btn block" data-act="pop-close">Okay</button>`}`
    };
  }
  if (g.step === "spin") {
    const s = g.starter;
    const skipped = last?.type === "decline" ? g.lastSkip : null;
    const aw = last?.type === "choose" ? g.lastAward : null;
    if (!skipped && !aw) return null;
    const mine = canAct(s);
    const p = g.players[s];
    let head = "";
    if (aw) {
      const e = getEntry(aw.entryId);
      const v = pickVerdict(e, aw.price);
      const before = lineupBefore(g.players[aw.player], aw.entryId);
      const now = avgOf(g.players[aw.player]);
      head = `<div class="reveal">${bigCard(e)}<div><span class="verdict ${v.tone}">${v.label}</span><h2>${isYou(aw.player) ? "You take" : `${esc(pname(aw.player))} takes`} ${esc(e.name)}</h2>
        <p>Paid <b class="gold">$${aw.price}</b>, worth about $${v.fair}.</p><p>Team average <b class="gold" data-roll="${before ?? now}" data-to="${now}">${now.toFixed(1)}</b>${before == null ? "" : now >= before ? `, up ${(now - before).toFixed(1)}` : `, down ${(before - now).toFixed(1)}`}</p></div></div>`;
    } else head = `<h2>Everyone passed</h2><p>Nobody takes the ${esc(getTeam(skipped.team).name)}.</p>`;
    return {
      key: `spin:${g.rev}`,
      auto: mine ? 0 : 2800,
      tone: "reveal-pop",
      html: `${head}${mine
        ? `<p class="center">${solo ? "You have" : `${esc(pname(s))} is up with`} $${p.budget} and ${totalOpen(p)} open slot${totalOpen(p) === 1 ? "" : "s"}.</p><button class="btn primary big block" data-act="spin">${solo ? "Spin" : `${esc(pname(s))}: Spin`}</button><button class="btn ghost block" data-act="pop-close">Look at the lineups first</button>`
        : `<button class="btn block" data-act="pop-close">${esc(pname(s))} spins next</button>`}`
    };
  }
  return null;
}
// A lineup's average before its newest player joined.
function lineupBefore(p, entryId) {
  const rest = lineupEntries(p).filter((e) => e.id !== entryId);
  return rest.length ? Math.round((rest.reduce((n, e) => n + e.ovr, 0) / rest.length) * 10) / 10 : null;
}
let popTimer = null;
function updatePopup(g) {
  const want = popupFor(g);
  if (!want) {
    if (app.ui.popKey && !app.ui.popKey.endsWith(`:${g.rev}`)) closePopup();
    return;
  }
  if (want.key === app.ui.popKey || !modal.hidden) return; // already shown (or closed) for this moment
  app.ui.popKey = want.key;
  const el = document.getElementById("popup");
  el.className = `popup ${want.tone || ""}`;
  el.dataset.auto = want.auto ? "1" : "";
  el.innerHTML = `<div class="pop-card" role="dialog" aria-live="assertive">${want.html}</div>`;
  el.hidden = false;
  app.ui.lockUntil = Date.now() + 380;
  el.querySelector(".btn")?.focus({ preventScroll: true });
  const roll = el.querySelector("[data-roll]");
  if (roll) rollNumber(roll, Number(roll.dataset.roll), Number(roll.dataset.to), 700, (v) => v.toFixed(1));
  clearTimeout(popTimer);
  if (want.auto) {
    app.ui.holdUntil = Date.now() + want.auto;
    popTimer = setTimeout(() => closePopup(want.key), want.auto);
  }
}
function closePopup(key = null) {
  if (key && app.ui.popKey !== key) return;
  clearTimeout(popTimer);
  const el = document.getElementById("popup");
  el.hidden = true;
  el.innerHTML = "";
}

// ---------- results ----------
function applyLegacy(g) {
  if (!g.ranked || local()) return null;
  const me = app.me;
  const key = `${g.seed}:${g.players.map((p) => p.name).join("|")}`;
  const res = g.results;
  const won = res.winner === me;
  const elos = g.players.map((p) => p.elo);
  const after = eloUpdateMulti(elos, res.places);
  const others = g.players.map((p, i) => ({ i, name: p.name, before: elos[i], after: after[i] })).filter((x) => x.i !== me);
  const prof = app.profile;
  let entry = prof.history.find((h) => h.key === key);
  if (!entry) {
    const before = prof.elo;
    prof.elo = Math.max(100, before + after[me] - elos[me]);
    prof.best = Math.max(prof.best, prof.elo);
    prof.played += 1;
    if (won) prof.wins += 1;
    else prof.losses += 1;
    const season = res.seasons[me];
    if (season.finishLevel > 0) prof.playoffs += 1;
    if (season.finishLevel === 5) prof.titles += 1;
    entry = { key, date: new Date().toISOString(), opp: others.map((x) => x.name).join(", "), oppElo: others[0].before, mode: g.mode, result: won ? "W" : "L", place: res.places.indexOf(me) + 1, players: g.players.length, before, after: prof.elo, delta: prof.elo - before };
    prof.history.unshift(entry);
    prof.history = prof.history.slice(0, 50);
  }
  return { before: entry.before, after: entry.after, tier: legacyTier(entry.after), oppBefore: others[0].before, oppAfter: others[0].after, others };
}
// ---------- sending your team ----------
// The team worth sending from this game: yours, or the winner's when several people share the device.
const senderSeat = (g) => mySeat(g) ?? g.results.winner;
function dareUrl(code, from, reply = null) {
  const qs = new URLSearchParams({ t: code, n: from });
  if (reply) {
    qs.set("a", reply.code);
    qs.set("b", reply.from);
  }
  return `${siteLink()}dare/?${qs.toString()}`;
}
const teamCode = (g, i) => encodeTeam(g.mode, g.seed, g.players[i].lineup);
function dareMessage(g) {
  const i = senderSeat(g);
  const p = g.players[i];
  return { text: `I drafted a ${avgOf(p).toFixed(1)} overall NFL team for $${STARTING_BUDGET - p.budget}. Same wheel, same money. Beat it:`, url: dareUrl(teamCode(g, i), p.name) };
}
function replyMessage(g) {
  const s = seasonLine(g.results.seasons[0]);
  const won = g.results.winner === 0;
  return {
    text: won ? `My team just beat yours. We went ${s.rec}. Watch it, then take your revenge:` : `Your team survived. Mine went ${s.rec}. Watch it:`,
    url: dareUrl(g.dare.code, g.dare.from, { code: teamCode(g, 0), from: g.players[0].name })
  };
}
function dailyMessage(mode, day = dayKey()) {
  const d = app.profile.daily;
  const r = d.done[`${day}:${mode}`];
  return r ? { text: dailyText(day, MODES[mode].label, r, liveStreak(d, day)), url: dareUrl(r.code, app.profile.name) } : null;
}
// Phones get the system share sheet. Elsewhere: the message, a copy button and two places to post it.
async function send(msg, title) {
  if (!msg) return;
  if (typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches) {
    try {
      return await navigator.share(msg);
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  }
  const full = `${msg.text}\n${msg.url}`;
  app.ui.message = full;
  const q = encodeURIComponent(full);
  openSheet(`<h2>${esc(title)}</h2><p class="message">${esc(msg.text)}<br /><span class="muted">${esc(msg.url.replace(/^https?:\/\//, "").replace(/\?.*/, ""))}</span></p>
    <button class="btn primary block" data-act="copy-message">Copy message and link</button>
    <div class="row even"><a class="btn linkbtn" target="_blank" rel="noopener" href="https://wa.me/?text=${q}">WhatsApp</a><a class="btn linkbtn" target="_blank" rel="noopener" href="https://x.com/intent/post?text=${q}">Post on X</a></div>
    <button class="btn ghost block" data-act="close-modal">Close</button>`);
}

// Record what this draft did for you, once: legacy online, the computer record, trophies.
function settleUp(g) {
  const me = mySeat(g);
  const prof = app.profile;
  const done = { me, legacy: applyLegacy(g), cpuRecord: null, trophies: [] };
  if (g.faceoff === "reply") return done;
  if (g.daily) recordDaily(prof.daily, g.daily, g.mode, dailyResult(g));
  const cpuOnly = local() && me != null && Object.keys(g.cpus || {}).length === g.players.length - 1;
  const key = `${g.faceoff ? "dare" : ""}${g.seed}`;
  if (me != null && !prof.counted.includes(key)) {
    prof.counted = [key, ...prof.counted].slice(0, 20);
    if (cpuOnly && !g.takeover) {
      const won = g.results.winner === me;
      prof.cpu[won ? "w" : "l"] += 1;
      prof.cpu.streak = won ? prof.cpu.streak + 1 : 0;
      prof.cpu.best = Math.max(prof.cpu.best, prof.cpu.streak);
    }
    if (!g.takeover) done.trophies = earnTrophies(prof, g, me);
  }
  if (cpuOnly && !g.takeover) done.cpuRecord = { ...prof.cpu };
  saveProfile();
  return done;
}
function renderResults(g) {
  const ui = app.ui;
  const key = `${g.seed}:${ui.stage}`;
  if (ui.mounted === key) return;
  ui.mounted = key;
  closePopup();
  wheel?.destroy();
  wheel = null;
  needFaces();
  if (!ui.done) {
    ui.done = settleUp(g);
    app.clock = null;
  }
  ui.show?.stop();
  document.getElementById("seats").hidden = true;
  ui.show = mountResults(document.getElementById("view"), ui.stage, { g, role: app.role, wantsRematch: ui.wantsRematch, boards: g.faceoff ? g.players.map((_, i) => boardHtml(g, i)).join("") : "", otherDaily: g.daily ? Object.keys(MODES).find((m) => !app.profile.daily.done[`${g.daily}:${m}`]) : null, ...ui.done });
  window.scrollTo({ top: 0 });
}

async function openShare() {
  const g = app.game;
  openSheet(`<p class="waiting"><span class="spinner-dot"></span>Building your graphic</p>`);
  let canvas;
  try {
    canvas = await renderShareCard(g, { legacy: app.ui.done?.legacy, siteUrl: siteLink().replace(/^https?:\/\//, "") });
  } catch (_e) {
    openSheet(`<p>That graphic didn't work. Try again.</p><button class="btn block" data-act="close-modal">Close</button>`);
    return;
  }
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png")).catch(() => null);
  if (!blob) return openSheet(`<p>That graphic didn't work. Try again.</p><button class="btn block" data-act="close-modal">Close</button>`);
  app.ui.shareBlob = blob;
  if (app.ui.shareUrl) URL.revokeObjectURL(app.ui.shareUrl);
  app.ui.shareUrl = URL.createObjectURL(blob);
  const file = new File([blob], "auction-draft-result.png", { type: "image/png" });
  const native = Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
  openSheet(`<img class="preview" src="${app.ui.shareUrl}" alt="Result graphic" />
    ${native ? `<button class="btn primary block" data-act="share-file">Share</button>` : ""}
    <a class="btn ${native ? "" : "primary"} block linkbtn" href="${app.ui.shareUrl}" download="auction-draft-result.png">Download image</a>
    <button class="btn ghost block" data-act="close-modal">Close</button>`);
}

// ---------- events ----------
function refreshStart() {
  const p = app.profile;
  const ready = Boolean(p.name.trim() && app.mode);
  const b = document.getElementById("start-btn");
  if (b) b.disabled = !ready;
  const h = document.getElementById("start-hint");
  if (h) h.textContent = !p.name.trim() ? "Enter your name to start." : !app.mode ? "Choose Current or All-Time to start." : "";
}
modal.addEventListener("input", (e) => {
  if (e.target.id !== "name-ask") return;
  app.profile.name = e.target.value.slice(0, 20);
  modal.querySelector('[data-act="name-done"]').disabled = !app.profile.name.trim();
});
modal.addEventListener("keydown", (e) => {
  if (e.target.id === "name-ask" && e.key === "Enter" && app.profile.name.trim()) ACTS["name-done"]();
});
root.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "name1") {
    app.profile.name = el.value.slice(0, 20);
    saveProfile();
    refreshStart();
    const acc = root.querySelector('[data-act="accept"]');
    if (acc) acc.disabled = !app.profile.name.trim();
  }
  if (el.dataset.pname != null) app.names[Number(el.dataset.pname)] = el.value.slice(0, 20);
});

const MOVES = new Set(["spin", "respin", "open-bid", "decline", "raise", "pass", "choose"]);
const homeAct = (fn) => (btn, g, v) => {
  fn(btn, v);
  sfx.tap();
  saveProfile();
  renderHome();
  // The form keeps what was typed: redraw reads it back from app state.
};
const setBet = (field, floor, max, v) => {
  const next = Math.max(floor, Math.min(max, v));
  if (next !== app.ui[field]) (v > app.ui[field] ? sfx.chip : sfx.tap)();
  app.ui[field] = next;
  app.ui.touched = true;
  paint(app.game);
  sendPeek();
};
const ACTS = {
  home: (_b, g) => {
    if (app.screen === "home") return;
    if (app.screen === "game" && g?.phase === "draft") {
      return openSheet(`<h2>Leave this draft?</h2><p class="muted">${local() ? "It's saved on this device, so you can pick it up from the home page." : app.role === "host" ? "The draft runs from your page, so it ends for everyone else too." : "A computer takes over your seat. Reopen the link to come back."}</p>
        <button class="btn primary block" data-act="close-modal" autofocus>Keep drafting</button><button class="btn block" data-act="confirm-leave">Leave</button>`);
    }
    leaveGame();
  },
  "confirm-leave": () => leaveGame(),
  leave: () => leaveGame(),
  sound: (b) => {
    setSound(!soundOn());
    b.setAttribute("aria-pressed", String(soundOn()));
    b.innerHTML = soundOn() ? ICON.soundOn : ICON.soundOff;
    sfx.chip();
  },
  resume: () => (resumeLocal() ? render() : renderHome()),
  discard: () => { store.del(LOCAL_KEY); renderHome(); },
  mode: homeAct((_b, v) => (app.mode = v)),
  play: homeAct((_b, v) => (app.profile.play = v)),
  count: homeAct((_b, v) => (app.count = Number(v))),
  "cpu-count": homeAct((_b, v) => (app.cpuCount = Number(v))),
  "cpu-level": homeAct((_b, v) => (app.profile.level = v)),
  "seat-kind": homeAct((b, v) => (app.seats[Number(b.dataset.i)].cpu = v === "cpu")),
  "seat-level": homeAct((b, v) => (app.seats[Number(b.dataset.i)].level = v)),
  daily: (_b, _g, v) => startDaily(v),
  "share-daily": (_b, _g, v) => send(dailyMessage(v), "Share today's draft"),
  "name-done": () => {
    saveProfile();
    closeSheet();
    app.afterName?.();
    app.afterName = null;
  },
  "take-dare": () => startDare(app.invite.dare),
  watch: () => watchReply(app.invite),
  "dare-friend": (_b, g) => send(dareMessage(g), "Dare a friend"),
  "send-reply": (_b, g) => send(replyMessage(g), `Tell ${g.dare.from}`),
  "dare-again": (_b, g) => startDare(g.dare),
  "copy-message": async () => {
    try {
      await navigator.clipboard.writeText(app.ui.message);
      closeSheet();
      toast("Copied. Paste it to a friend.");
    } catch (_e) {
      toast("Copying is blocked here. Select the message instead.");
    }
  },
  tutorial: () => openTutorial(modal, { n: app.profile.play === "cpu" ? app.cpuCount + 1 : app.profile.play === "local" ? app.count : 2, which: "full", ui: tutorialUi(), finalLabel: "Done" }),
  host: () => { saveProfile(); startHosting(); },
  local: () => { saveProfile(); startLocal(); },
  clock: (_b, _g, v) => { app.room.clock = Number(v); persistHost(); broadcastLobby(); renderLobby(); },
  "copy-link": async () => {
    try {
      await navigator.clipboard.writeText(app.room.url);
      toast("Link copied");
    } catch (_e) {
      document.getElementById("invite-link")?.select();
      toast("Select and copy the link");
    }
  },
  "share-link": () => navigator.share({ title: "NFL Auction Draft", text: `${app.profile.name} challenged you to an NFL auction draft.`, url: app.room.url }).catch(() => {}),
  "start-draft": () => hostStartDraft(),
  accept: () => acceptInvite(),
  takeover: () => takeOver(),
  lineup: (b, g) => {
    if (g?.phase !== "draft") return;
    openSheet(`${boardHtml(g, Number(b.dataset.seat))}${!local() && isYou(Number(b.dataset.seat)) ? `<div class="says">${LINES.map((t, i) => `<button class="btn" data-act="say" data-v="${i}">${t}</button>`).join("")}</div>` : ""}<button class="btn block" data-act="close-modal" autofocus>Close</button>`);
    fillFaces(getEntry);
  },
  say: (_b, _g, v) => {
    closeSheet();
    say(app.me, LINES[v]);
    app.link?.send({ t: "say", i: Number(v), from: app.role === "host" ? 0 : undefined });
  },
  // moves
  spin: () => dispatch({ type: "spin" }),
  respin: () => dispatch({ type: "respin" }),
  "open-bid": (_b, _g, v) => dispatch({ type: "open", bid: v ? Number(v) : app.ui.bid }),
  decline: () => dispatch({ type: "decline" }),
  raise: (_b, _g, v) => dispatch({ type: "raise", bid: v ? Number(v) : app.ui.raise }),
  pass: () => dispatch({ type: "pass" }),
  choose: () => app.ui.sel && dispatch({ type: "choose", entryId: app.ui.sel }),
  hurry: () => wheel?.spinning?.hurry(),
  select: (_b, g, v) => { app.ui.sel = v; sfx.tap(); paint(g); sendPeek(); },
  "bid-by": (_b, g, v) => g?.step === "open" && setBet("bid", 1, maxBid(g.players[openerOf(g)]), app.ui.bid + Number(v)),
  "bid-max": (_b, g, v) => g?.step === "open" && setBet("bid", 1, maxBid(g.players[openerOf(g)]), Number(v)),
  "raise-by": (_b, g, v) => g?.step === "bid" && setBet("raise", g.auction.high + 1, maxBid(g.players[g.auction.turn]), app.ui.raise + Number(v)),
  "raise-max": (_b, g, v) => g?.step === "bid" && setBet("raise", g.auction.high + 1, maxBid(g.players[g.auction.turn]), Number(v)),
  "pop-close": () => {
    closePopup();
    app.ui.holdUntil = 0;
    scheduleCpu();
  },
  // results
  "skip-show": () => app.ui.show?.skip(),
  stage: (_b, g, v) => { app.ui.stage = Number(v); renderResults(g); },
  share: () => openShare(),
  "share-file": () => navigator.share({ files: [new File([app.ui.shareBlob], "auction-draft-result.png", { type: "image/png" })], title: "NFL Auction Draft", text: `${pname(app.game.results.winner)} won our NFL auction draft. Play: ${siteLink()}` }).catch(() => {}),
  "close-modal": () => { closeSheet(); if (app.game?.phase === "draft" && !app.ui.spinning) updatePopup(app.game); },
  rematch: (b, g) => {
    const mode = b.dataset.mode;
    if (local()) {
      app.mode = mode;
      const next = createGame({ mode, players: g.players.map((p) => ({ name: p.name })), ranked: false, wheel: true });
      next.cpus = g.cpus;
      newGame(next);
    } else if (app.role === "host") {
      for (const o of app.ui.done?.legacy?.others || []) if (guestsOf()[o.i - 1]) guestsOf()[o.i - 1].elo = o.after;
      hostStartDraft(mode);
    }
  },
  "ask-rematch": (b) => {
    if (!app.link?.send({ t: "rematch" })) return toast("The host isn't connected right now");
    b.disabled = true;
    b.textContent = "Rematch requested";
  }
};
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  // Tapping beside a heads-up closes it; tapping beside a sheet closes the sheet.
  if (!btn) {
    if (e.target.id === "popup" && e.target.dataset.auto) ACTS["pop-close"]();
    if (e.target.id === "modal" && !modal.querySelector('.tut, [data-kind="hostgone"]')) ACTS["close-modal"]();
    return;
  }
  if (btn.disabled) return;
  const act = btn.dataset.act;
  if ((MOVES.has(act) || act === "pop-close") && Date.now() < app.ui.lockUntil) return;
  ACTS[act]?.(btn, app.game, btn.dataset.v);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!modal.hidden && !modal.querySelector('.tut, [data-kind="hostgone"]')) ACTS["close-modal"]();
  else if (!document.getElementById("popup").hidden) ACTS["pop-close"]();
});
// Coming back to the tab: catch up right away instead of waiting for the next timer.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  hostTick();
  if (app.role === "guest" && app.game) sendHello();
  if (app.game?.phase === "draft" && !app.ui.spinning) renderGame();
});
setInterval(() => {
  hostTick();
  guestTick();
  clockTick();
}, 500);

// ---------- boot ----------
function boot() {
  const params = new URLSearchParams(location.search);
  if (params.has("practice")) app.profile.play = "cpu";
  const join = params.get("join");
  if (join && /^[a-z0-9]{6,16}$/.test(join)) {
    const mode = params.get("mode");
    app.invite = { room: join, from: cleanName(params.get("from"), "A friend"), lr: cleanElo(params.get("lr") ?? LEGACY_START), mode: MODES[mode] ? mode : null };
    app.screen = "join";
    render();
    if (session.get("nflad:accepted") === join && app.profile.name.trim()) acceptInvite();
    return;
  }
  if (params.has("t")) {
    const dare = loadDare(params.get("t"), params.get("n"));
    const reply = params.has("a") ? loadDare(params.get("a"), params.get("b")) : null;
    // Both teams in a reply have to come from the same draft.
    if (reply && !reply.error && !dare.error && (reply.mode !== dare.mode || reply.seed !== dare.seed)) reply.error = "bad";
    app.invite = { dare, reply };
    app.screen = "dare";
    return render();
  }
  const daily = location.hash.match(/^#daily-(current|alltime)$/);
  if (daily && resumeLocal(`${DAILY_KEY}:${daily[1]}`)) return render();
  const hostMatch = location.hash.match(/^#host=([a-z0-9]{6,16})$/);
  if (hostMatch && resumeHost(hostMatch[1])) return render();
  if (location.hash === "#local" && resumeLocal()) return render();
  render();
}
boot();
