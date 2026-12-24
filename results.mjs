// The finish: head-to-head (or round robin), the season, the playoffs and the final screen.
// Everything was already decided by the engine; this plays it back one moment at a time.
// Every act can be skipped, and with reduced motion it opens on the finished state.
import { MODES, getTeam } from "./data.mjs";
import { lineupEntries, legacyTier } from "./engine.mjs";
import { esc, miniLogo, faceHtml, cardInner, tierOf } from "./bits.mjs";
import { draftAwards } from "./trophies.mjs";
import { sfx, buzz, confetti, rollNumber, reducedMotion } from "./fx.mjs";

class Timeline {
  constructor() {
    this.steps = [];
    this.i = 0;
    this.timer = null;
  }
  add(wait, fn) {
    this.steps.push({ wait, fn });
  }
  play() {
    const s = this.steps[this.i];
    if (!s) return;
    this.timer = setTimeout(() => {
      this.i += 1;
      s.fn(false);
      this.play();
    }, s.wait);
  }
  skip() {
    clearTimeout(this.timer);
    while (this.i < this.steps.length) this.steps[this.i++].fn(true);
  }
  stop() {
    clearTimeout(this.timer);
    this.i = this.steps.length;
  }
}

const TITLES = (res) => [res.showdown ? "Head to head" : "Round robin", "The season", "The playoffs", "Final"];
const rec = (r) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;
const pop = (el) => {
  if (!el || reducedMotion()) return;
  el.classList.remove("pop");
  void el.offsetWidth;
  el.classList.add("pop");
};

// Draws one act into `view` and starts it. Returns the timeline (skip, stop).
export function mountResults(view, stage, ctx) {
  const { g } = ctx;
  const res = g.results;
  const tl = new Timeline();
  const acts = [res.showdown ? showdown : roundRobin, season, playoffs, final];
  view.innerHTML = `<div class="show" data-stage="${stage}">
    ${stage < 3 ? `<div class="show-head"><h1>${TITLES(res)[stage]}</h1><p class="muted">Part ${stage + 1} of 3</p></div>` : ""}
    <div class="show-body"></div>
    ${stage < 3 ? `<div class="dock"><button class="btn block" data-act="skip-show">Skip ahead</button></div>` : ""}
  </div>`;
  acts[stage](view.querySelector(".show-body"), tl, ctx, res);
  if (stage < 3) {
    const next = ["Play the season", "Go to the playoffs", "See who won the draft"][stage];
    tl.add(250, () => {
      view.querySelector(".dock").innerHTML = `<button class="btn primary big block" data-act="stage" data-v="${stage + 1}">${next}</button>`;
    });
  }
  if (reducedMotion()) tl.skip();
  else tl.play();
  return tl;
}

// ---------- 1. head to head ----------
const PLAY_LABEL = { TD: "Touchdown", defTD: "Defensive touchdown", FG: "Field goal", FGX: "No good", TO: "Turnover" };
function showdown(body, tl, { g }, res) {
  const sd = res.showdown;
  const side = (i) => `<div class="sb-side p${i}"><div class="nm">${esc(g.players[i].name)}</div><div class="pts" data-pts="${i}">0</div><div class="small muted">${res.ratings[i].avg.toFixed(1)} avg overall</div></div>`;
  body.innerHTML = `<section class="card felt scoreboard">${side(0)}<div class="sb-mid"><b id="sd-q">Q1</b></div>${side(1)}</section>
    <div class="big-play" id="sd-play" aria-live="polite"><b>Kickoff</b><span>${esc(g.players[0].name)} against ${esc(g.players[1].name)}</span></div>
    <ol class="feed" id="sd-feed"></ol>`;
  const pts = [0, 1].map((i) => body.querySelector(`[data-pts="${i}"]`));
  const shown = [0, 0];
  tl.add(300, (fast) => !fast && sfx.whistle());
  for (const p of sd.plays) {
    const big = p.kind === "TD" || p.kind === "defTD";
    tl.add(big ? 1250 : 950, (fast) => {
      body.querySelector("#sd-q").textContent = p.q === "OT" ? "OT" : `Q${p.q}`;
      p.score.forEach((v, i) => {
        if (v === shown[i]) return;
        shown[i] = v;
        pts[i].textContent = v;
        if (!fast) pop(pts[i]);
      });
      const play = body.querySelector("#sd-play");
      play.className = `big-play p${p.team} ${big ? "td" : ""}`;
      play.innerHTML = `<b>${PLAY_LABEL[p.kind] || "Play"}</b><span>${esc(p.text)}</span>`;
      if (!fast) {
        pop(play);
        if (big) { sfx.crowd(); sfx.land(); buzz(40); } else if (p.kind === "FG") sfx.win(); else sfx.loss();
      }
      body.querySelector("#sd-feed").insertAdjacentHTML("afterbegin", `<li class="p${p.team}"><span class="q">${p.q === "OT" ? "OT" : `Q${p.q}`}</span><span>${esc(p.text)}</span><b>${p.score[0]}-${p.score[1]}</b></li>`);
    });
  }
  tl.add(1200, (fast) => {
    sd.score.forEach((v, i) => (pts[i].textContent = v));
    body.querySelector("#sd-q").textContent = sd.ot ? "Final, OT" : "Final";
    body.querySelector(`.sb-side.p${sd.winner}`).classList.add("won");
    const play = body.querySelector("#sd-play");
    play.className = `big-play p${sd.winner} td`;
    play.innerHTML = `<b>${esc(g.players[sd.winner].name)} wins ${Math.max(...sd.score)}-${Math.min(...sd.score)}</b><span>This breaks the tie if both seasons end level.</span>`;
    if (!sd.plays.length) body.querySelector("#sd-feed").innerHTML = `<li><span></span><span>No scoring plays.</span><b></b></li>`;
    if (!fast) { pop(play); sfx.whistle(); sfx.crowd(); }
  });
}

function roundRobin(body, tl, { g }, res) {
  const rr = res.roundRobin;
  const table = g.players.map((_, p) => ({ p, w: 0, l: 0, t: 0, d: 0 }));
  const name = (i) => `<span class="pname p${i}">${esc(g.players[i].name)}</span>`;
  const draw = () => {
    const rows = table.slice().sort((a, b) => b.w + b.t / 2 - (a.w + a.t / 2) || b.d - a.d);
    body.querySelector("tbody").innerHTML = rows.map((r) => `<tr><td>${name(r.p)}</td><td>${rec(r)}</td><td>${r.d >= 0 ? "+" : ""}${r.d}</td><td>${res.ratings[r.p].avg.toFixed(1)}</td></tr>`).join("");
  };
  body.innerHTML = `<ol class="rr">${rr.games
    .map((x, k) => `<li class="card" data-k="${k}">${name(x.a)}<span class="rr-score"><b data-s="0">0</b><i>vs</i><b data-s="1">0</b></span>${name(x.b)}</li>`)
    .join("")}</ol>
    <section class="card"><table class="standings"><thead><tr><th>Team</th><th>W-L</th><th>Diff</th><th>Avg overall</th></tr></thead><tbody></tbody></table>
    <p class="hint">This record breaks ties at the end.</p></section>`;
  draw();
  rr.games.forEach((x, k) => {
    const li = body.querySelector(`[data-k="${k}"]`);
    tl.add(k ? 700 : 500, (fast) => {
      li.classList.add("live");
      li.querySelectorAll("[data-s]").forEach((el, s) => (fast ? (el.textContent = x.score[s]) : rollNumber(el, 0, x.score[s], 800)));
      if (!fast) sfx.crowd();
    });
    tl.add(950, (fast) => {
      li.classList.remove("live");
      li.classList.add("done", x.winner == null ? "tie" : x.winner === x.a ? "a" : "b");
      for (const [me, us, them] of [[x.a, x.score[0], x.score[1]], [x.b, x.score[1], x.score[0]]]) {
        const r = table[me];
        r.d += us - them;
        if (us > them) r.w += 1; else if (us < them) r.l += 1; else r.t += 1;
      }
      draw();
      if (!fast) sfx.win();
    });
  });
}

// ---------- 2. season ----------
function season(body, tl, { g }, res) {
  body.innerHTML = `<div class="grid-2">${g.players
    .map((p, i) => {
      const s = res.seasons[i];
      return `<section class="card season" data-i="${i}">
        <h3><span class="pname p${i}">${esc(p.name)}</span><span class="muted small">${s.conf}</span></h3>
        <div class="record" aria-live="off">0-0</div>
        <ol class="weeks">${s.games.map((w) => `<li data-w="${w.week}" title="Week ${w.week}: ${esc(w.oppName)}">${w.week}</li>`).join("")}</ol>
        <p class="finish">&nbsp;</p>
      </section>`;
    })
    .join("")}</div><div class="grid-2" id="tables"></div>`;
  const cards = g.players.map((_, i) => body.querySelector(`.season[data-i="${i}"]`));
  const run = g.players.map(() => ({ w: 0, l: 0, t: 0 }));
  for (let wk = 0; wk < 17; wk += 1) {
    tl.add(wk ? 260 : 500, (fast) => {
      g.players.forEach((_, i) => {
        const gm = res.seasons[i].games[wk];
        const r = run[i];
        r[gm.res.toLowerCase()] += 1;
        const li = cards[i].querySelector(`[data-w="${gm.week}"]`);
        li.className = gm.res;
        li.title = `Week ${gm.week}: ${gm.oppName} ${gm.us}-${gm.them}`;
        li.innerHTML = `${gm.opp.startsWith("U") ? `<span class="mini-logo dot p${gm.opp.slice(1)}"></span>` : miniLogo(gm.opp)}<b>${gm.res}</b>`;
        const el = cards[i].querySelector(".record");
        el.textContent = rec(r);
        if (!fast) pop(li);
      });
      if (!fast) (res.seasons.some((s) => s.games[wk].res === "W") ? sfx.win : sfx.loss)();
    });
  }
  g.players.forEach((_, i) => {
    tl.add(700, (fast) => {
      const s = res.seasons[i];
      const el = cards[i].querySelector(".finish");
      el.className = `finish ${s.seed ? "in" : "out"}`;
      el.textContent = s.seed ? `In: ${s.conf} number ${s.seed} seed` : `Out: ${s.conf} number ${s.rank}`;
      if (!fast) { pop(el); if (s.seed) { sfx.lead(); buzz(30); } else sfx.sad(); }
    });
  });
  tl.add(400, () => {
    const table = (conf) => `<section class="card"><h3>${conf}</h3><table class="standings"><tbody>${res.standings[conf]
      .slice(0, 9)
      .map((r, i) => {
        const u = r.id.startsWith("U") ? Number(r.id.slice(1)) : null;
        return `<tr class="${u != null ? "me" : ""} ${i === 6 ? "cut" : ""}"><td>${i + 1}</td><td><span class="team-cell">${u != null ? `<span class="mini-logo dot p${u}"></span>` : miniLogo(r.id)}${esc(u != null ? r.name : getTeam(r.id).name)}</span></td><td>${rec(r)}</td><td class="muted">${r.pf - r.pa >= 0 ? "+" : ""}${r.pf - r.pa}</td></tr>`;
      })
      .join("")}</tbody></table><p class="hint">The top 7 make the playoffs.</p></section>`;
    body.querySelector("#tables").innerHTML = table("AFC") + table("NFC");
  });
}

// ---------- 3. playoffs ----------
function playoffs(body, tl, { g }, res) {
  const rounds = ["Wild Card", "Divisional", "Conference Championship", "Super Bowl"];
  const inIt = res.seasons.map((s, i) => (s.seed ? i : -1)).filter((i) => i >= 0);
  body.innerHTML = `<div id="po"></div>`;
  const po = body.querySelector("#po");
  const out = g.players.map((_, i) => i).filter((i) => !inIt.includes(i));
  tl.add(300, () => {
    if (!inIt.length) po.innerHTML = `<div class="big-play"><b>Nobody made it</b><span>No drafted team reached the playoffs, so the better record wins.</span></div>`;
    else if (out.length) po.innerHTML = `<p class="muted center">${out.map((i) => esc(g.players[i].name)).join(" and ")} missed the playoffs.</p>`;
  });
  if (!inIt.length) return;
  rounds.forEach((label, r) => {
    const games = res.playoffGames.filter((x) => x.round === r && (x.home.startsWith("U") || x.away.startsWith("U")));
    const byes = r === 0 ? inIt.filter((i) => res.seasons[i].seed === 1) : [];
    if (!games.length && !byes.length) return;
    tl.add(700, (fast) => {
      po.insertAdjacentHTML("beforeend", `<section class="round" data-r="${r}"><h2>${label}</h2></section>`);
      if (!fast) { sfx.whistle(); po.lastElementChild.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    });
    for (const i of byes) tl.add(300, () => po.querySelector(`[data-r="${r}"]`).insertAdjacentHTML("beforeend", `<p class="card bye"><span class="pname p${i}">${esc(g.players[i].name)}</span> has the number 1 seed and gets a bye.</p>`));
    games.forEach((x, k) => {
      const team = (id, nm) => (id.startsWith("U") ? `<span class="pname p${id.slice(1)}">${esc(nm)}</span>` : `<span class="team-cell">${miniLogo(id)}${esc(getTeam(id).name)}</span>`);
      const sel = `[data-g="${r}-${k}"]`;
      tl.add(450, (fast) => {
        po.querySelector(`[data-r="${r}"]`).insertAdjacentHTML("beforeend", `<div class="card pgame ${r === 3 ? "felt" : ""}" data-g="${r}-${k}">${team(x.home, x.homeName)}<span class="rr-score"><b data-s="0">0</b><i>vs</i><b data-s="1">0</b></span>${team(x.away, x.awayName)}</div>`);
        const el = po.querySelector(sel);
        el.querySelectorAll("[data-s]").forEach((n, s) => (fast ? (n.textContent = x.score[s]) : rollNumber(n, 0, x.score[s], 1100)));
        if (!fast) { sfx.crowd(); el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
      });
      tl.add(1250, (fast) => {
        const el = po.querySelector(sel);
        el.classList.add("done", x.winner === x.home ? "a" : "b");
        const userWon = x.winner.startsWith("U");
        const names = [x.home, x.away].filter((id) => id.startsWith("U")).map((id) => ({ id, name: g.players[Number(id.slice(1))].name }));
        const line = userWon ? `${names.find((n) => n.id === x.winner).name} ${r === 3 ? "wins the Super Bowl" : "moves on"}` : `${names[0].name} is out`;
        el.insertAdjacentHTML("beforeend", `<p class="${userWon ? "up" : "muted"}">${esc(line)}${x.ot ? " in overtime" : ""}.</p>`);
        if (fast) return;
        pop(el);
        if (userWon) { r === 3 ? sfx.fanfare() : sfx.lead(); buzz(r === 3 ? [60, 40, 120] : 40); if (r === 3) confetti(); } else sfx.sad();
      });
    });
  });
}

// ---------- 4. final ----------
// One main button, whichever keeps the game going: answer the dare, send your team, or run it back.
// It stays pinned to the bottom of the screen; the rest sit at the end of the page.
function endButtons({ g, me, role, wantsRematch, otherDaily }, winner) {
  const btn = (act, label, attrs = "") => ({ act, label, attrs });
  const image = btn("share", "Share the result image");
  if (g.faceoff === "answer") return [btn("send-reply", `Send ${g.dare.from} the result`), btn("dare-again", `Try ${g.dare.from}'s team again`), btn("dare-friend", "Dare someone else with your team"), image];
  if (g.faceoff === "reply") return [btn("dare-again", `Take on ${g.dare.from}'s team`), image];
  if (g.daily) return [btn("share-daily", "Share today's draft", `data-v="${g.mode}"`), ...(otherDaily ? [btn("daily", `Play today's ${MODES[otherDaily].label} draft`, `data-v="${otherDaily}"`)] : []), image];
  const other = g.mode === "current" ? "alltime" : "current";
  const dare = btn("dare-friend", me == null ? `Dare a friend to beat ${g.players[winner].name}'s team` : "Dare a friend to beat your team");
  if (role === "guest") return [btn("ask-rematch", "Ask for a rematch"), dare, image];
  // After beating the computer, showing off comes first. After a loss, another go does.
  const again = btn("rematch", "Run it back", `data-mode="${g.mode}"`);
  const first = role === "local" && me === winner && !wantsRematch ? [dare, again] : [again, dare];
  return [...first, image, btn("rematch", `Rematch with ${MODES[other].label} rosters`, `data-mode="${other}"`)];
}
const button = (b, cls) => `<button class="btn ${cls} block" data-act="${b.act}" ${b.attrs}>${esc(b.label)}</button>`;
function final(body, tl, ctx, res) {
  const { g, me, legacy, cpuRecord, trophies, role } = ctx;
  const w = res.winner;
  const many = res.places.length > 2;
  const best = lineupEntries(g.players[w]).sort((a, b) => b.ovr - a.ovr).slice(0, 3);
  const [main, ...more] = endButtons(ctx, w);
  const celebrate = me == null || me === w;
  const place = (i, k) => {
    const s = res.seasons[i];
    return `<li class="${k === 0 ? "first" : ""}"><b>${k + 1}</b><div><span class="pname p${i}">${esc(g.players[i].name)}</span><span class="small muted">${rec(s)} · ${esc(s.finish)} · ${res.ratings[i].avg.toFixed(1)} avg overall</span></div></li>`;
  };
  const sb = res.playoffGames.find((p) => p.round === 3);
  const sbUser = sb.home.startsWith("U") || sb.away.startsWith("U");
  body.innerHTML = `
    <section class="winner felt">
      <h1>${g.faceoff ? (me === w ? `You beat ${esc(g.players[1 - w].name)}'s team` : `${esc(g.players[w].name)}'s team wins`) : `${esc(g.players[w].name)} wins the draft`}</h1>
      <p>${esc(res.reason)}${res.showdown ? `. Head to head: ${res.showdown.score[res.showdown.winner]}-${res.showdown.score[1 - res.showdown.winner]} ${esc(g.players[res.showdown.winner].name)}` : ""}.</p>
      <div class="fan">${best.map((e) => `<div class="pc ${tierOf(e.ovr)}">${cardInner(e)}</div>`).join("")}</div>
    </section>
    <section class="card"><ol class="places">${res.places.map(place).join("")}</ol>
      ${many ? `<p class="hint">${esc(g.players[res.places[0]].name)} finished ahead of ${esc(g.players[res.places[1]].name)}: ${esc(String(res.placeReasons[0]).toLowerCase())}.</p>` : ""}
      ${sbUser ? `<p class="sb-line">Super Bowl: <b>${esc(sb.homeName)} ${sb.score[0]}, ${esc(sb.awayName)} ${sb.score[1]}</b>${sb.ot ? " in overtime" : ""}</p>` : ""}
    </section>
    ${legacy ? `<section class="card legacy-move"><div><div class="small muted">Your legacy</div><div class="num" id="leg">${legacy.before}</div><div class="small muted">${legacyTier(legacy.after)}</div></div><b class="delta ${legacy.after >= legacy.before ? "up" : "down"}">${legacy.after >= legacy.before ? "+" : ""}${legacy.after - legacy.before}</b></section>` : ""}
    ${cpuRecord ? `<section class="card legacy-move"><div><div class="small muted">Against the computer</div><div class="record">${cpuRecord.w}-${cpuRecord.l}</div></div><b class="delta ${cpuRecord.streak ? "up" : ""}">${cpuRecord.streak > 1 ? `${cpuRecord.streak} wins in a row` : ""}</b></section>` : ""}
    ${trophies.length ? `<section class="card new-trophies"><h3>New ${trophies.length === 1 ? "trophy" : "trophies"}</h3><ul>${trophies.map((t) => `<li><b>${esc(t.name)}</b><span class="muted small">${esc(t.how)}</span></li>`).join("")}</ul></section>` : ""}
    ${ctx.boards || ""}
    <section class="card"><h3>Best of the draft</h3><ul class="awards">${draftAwards(g)
      .map((a) => `<li>${faceHtml(a.e)}<div><span class="small muted">${a.title}</span><b>${esc(a.e.name)}</b><span class="small"><span class="pname p${a.i}">${esc(g.players[a.i].name)}</span> · ${esc(a.note)}</span></div></li>`)
      .join("")}</ul></section>
    <section class="stack">${more.map((b) => button(b, "")).join("")}
      <button class="btn ghost block" data-act="leave">Back to home</button>
    </section>
    <div class="dock">${ctx.wantsRematch ? `<p class="center">${esc(ctx.wantsRematch)} wants a rematch.</p>` : ""}${button(main, "primary big")}</div>`;
  tl.add(200, () => {
    if (celebrate) { sfx.fanfare(); confetti(); buzz([60, 40, 60, 40, 140]); } else sfx.sad();
    if (legacy) rollNumber(body.querySelector("#leg"), legacy.before, legacy.after, 1100);
  });
}
