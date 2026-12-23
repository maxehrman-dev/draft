// First-run tutorial. Shown before a player's first draft, and again (only the new parts) the first
// time they play with 3 or 4 players. Anyone can reopen it from "How to play".
// Each step shows a small, non-interactive picture built from the game's real pieces.
import { getEntry, getTeam } from "./data.mjs";
import { STARTING_BUDGET, TOTAL_SLOTS } from "./engine.mjs";
import { esc, cardInner, tierOf, SLOT_ORDER } from "./bits.mjs";

const SEEN_KEY = "nflad:tutorial:v1";

function readSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY)) || {};
  } catch (_e) {
    return {};
  }
}
function markSeen(parts) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify({ ...readSeen(), ...parts }));
  } catch (_e) {
    /* private mode: the tutorial just shows again next time */
  }
}

// Which tutorial this player still needs before a game with n players: "full", "multi" or null.
export function tutorialNeeded(n) {
  const seen = readSeen();
  if (!seen.basic) return "full";
  if (n > 2 && !seen.multi) return "multi";
  return null;
}


// The pictures. `ui` supplies the page's own logo renderer, and the cards are the game's real cards.
function pics(ui) {
  const GB = getTeam("GB");
  const cards = [getEntry("current:GB:QB:0"), getEntry("current:GB:RB:0"), getEntry("current:GB:DST:0")];
  const lot = (right) => `<div class="lot-head"><span class="lot-logo">${ui.logo("GB")}</span><div class="lot-team"><span class="small">${esc(GB.city)}</span><h2>${esc(GB.name)}</h2></div>${right}</div>`;
  return {
    spin: lot(`<div class="price none"><span>No bids yet</span></div>`),
    open: `<div class="bet"><span class="amount">$1</span></div><div class="tut-btn primary">Open at $1</div><div class="tut-btn">Pass</div>`,
    bid: (n) =>
      `${lot(`<div class="price"><b>$4</b><span class="pname p1">Player 2 leads</span></div>`)}
       <ul class="bids"><li class="p0">Player 1 <b>$1</b></li><li class="p1">Player 2 <b>$4</b></li>${n > 2 ? `<li class="p2 out">Player 3 out</li>` : ""}</ul>
       <div class="tut-btn primary">Raise to $5</div>`,
    choose: `<div class="grid-cards">${cards.map((e, i) => `<div class="pc ${tierOf(e.ovr)} ${i === 0 ? "sel" : ""}">${cardInner(e)}</div>`).join("")}</div>`,
    budget: `<div class="bet"><span class="amount">$${STARTING_BUDGET}</span></div><div class="pips tut-pips">${SLOT_ORDER.map((p) => `<i><span>${p}</span></i>`).join("")}</div>`,
    season: (n) =>
      `<ol class="tut-flow"><li><b>${n > 2 ? "Round robin" : "Head to head"}</b><span>${n > 2 ? "Every drafted team plays every other once" : "Your two teams play each other"}</span></li>
       <li><b>17-game season</b><span>Against the real NFL</span></li><li><b>Playoffs</b><span>Top 7 in each conference</span></li></ol>`,
    table: (n) =>
      `<div class="tut-table">${Array.from({ length: n }, (_, i) => `<span class="p${i}">Player ${i + 1}</span>`).join('<span class="arrow" aria-hidden="true">→</span>')}</div>`
  };
}

// Steps for a game with n players. "multi" is just what's new with 3 or 4.
export function tutorialSteps(n, which, ui) {
  const P = pics(ui);
  const many = n > 2;
  const multiIntro = {
    title: `What changes with ${n} players`,
    body: `Spins go around the table in seat order. When a pick is opened, everyone after the opener gets a turn, also in seat order.`,
    pic: P.table(n)
  };
  const raise = {
    title: many ? "Raise or pass, around the table" : "Raise or pass",
    body: many
      ? "On your turn, raise to stay in or pass to drop out of that pick. Dropping out only counts for that pick. The last bidder left wins it."
      : "Your opponent raises or passes. Bidding goes back and forth until someone passes, and the other player wins the pick at the last price.",
    pic: P.bid(n)
  };
  const pass = {
    title: "Open the bidding, or pass",
    body: many
      ? "The spinner opens at any price up to their max bid, or passes it to the next player. If everyone passes, nobody takes that pick and the next player spins."
      : "The spinner opens at any price up to their max bid. Not interested? Pass, and the other player can open it instead. If you both pass, nobody takes that pick and the other player spins.",
    pic: P.open
  };
  const season = {
    title: "Then the season decides it",
    body: many
      ? "Every drafted team plays a round robin, a 17-game season against the real NFL, then the playoffs. Places go by playoff run, then record, then round-robin record."
      : "Your teams play each other, then a 17-game season against the real NFL, then the playoffs. The deeper playoff run wins. Tied? Better record, then the head-to-head.",
    pic: P.season(n)
  };
  if (which === "multi") return [multiIntro, raise, { ...pass, title: "Passing with more players" }, season];
  const steps = [
    { title: "Spin a team", body: "The wheel lands on one NFL team. Each team comes up once per draft, and teams with nobody left for you are skipped.", pic: P.spin },
    pass,
    raise,
    { title: "Choose your player", body: "Win the pick, then take any card on that team that fits an open slot. After each pick you see what the player was worth, so you know if you got a steal.", pic: P.choose },
    {
      title: `Fill ${TOTAL_SLOTS} slots with $${STARTING_BUDGET}`,
      body: "Every lineup needs a QB, RB, 3 WRs, TE, O-Line, K and Defense. You always keep $1 for each other empty slot, so your max bid drops as you spend.",
      pic: P.budget
    },
    season
  ];
  if (many) steps.splice(1, 0, multiIntro);
  return steps;
}

// Opens the tutorial in `el` (the page's modal). Resolves with true when finished, false when skipped.
export function openTutorial(el, { n, which = "full", ui, finalLabel = "Got it" }) {
  const steps = tutorialSteps(n, which, ui);
  let i = 0;
  const opener = document.activeElement;
  return new Promise((resolve) => {
    const close = (done) => {
      el.hidden = true;
      el.innerHTML = "";
      el.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey, true);
      markSeen(n > 2 || which === "multi" ? { basic: true, multi: true } : { basic: true });
      if (opener && opener.focus) opener.focus({ preventScroll: true });
      resolve(done);
    };
    const draw = () => {
      const s = steps[i];
      const lastStep = i === steps.length - 1;
      el.innerHTML = `<div class="sheet tut" role="dialog" aria-modal="true" aria-labelledby="tut-title" aria-describedby="tut-body">
        <div class="tut-top"><span class="small muted">Step ${i + 1} of ${steps.length}</span><button class="tut-skip" data-tut="skip">Skip</button></div>
        <div class="tut-pic" aria-hidden="true" inert>${s.pic}</div>
        <h2 id="tut-title">${esc(s.title)}</h2>
        <p id="tut-body" class="muted">${esc(s.body)}</p>
        <div class="tut-dots" aria-hidden="true">${steps.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("")}</div>
        <div class="tut-nav">${i > 0 ? `<button class="btn" data-tut="back">Back</button>` : "<span></span>"}<button class="btn primary" data-tut="next">${lastStep ? esc(finalLabel) : "Next"}</button></div>
      </div>`;
      el.hidden = false;
      el.querySelector('[data-tut="next"]').focus({ preventScroll: true });
    };
    const onClick = (e) => {
      if (e.target === el) return; // clicks on the backdrop do nothing; use Skip
      const b = e.target.closest("[data-tut]");
      if (!b) return;
      e.stopPropagation();
      const a = b.dataset.tut;
      if (a === "skip") return close(false);
      if (a === "back" && i > 0) i -= 1;
      else if (a === "next") {
        if (i === steps.length - 1) return close(true);
        i += 1;
      }
      draw();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      } else if (e.key === "ArrowRight" && i < steps.length - 1) {
        i += 1;
        draw();
      } else if (e.key === "ArrowLeft" && i > 0) {
        i -= 1;
        draw();
      } else if (e.key === "Tab") {
        // Keep focus inside the dialog.
        const f = [...el.querySelectorAll("button")];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    el.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey, true);
    draw();
  });
}
