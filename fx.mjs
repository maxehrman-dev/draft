// Sound, vibration, confetti and number roll-ups. Every sound is synthesised with Web Audio, so there
// is nothing to download. Nothing here affects the game: if audio or animation is unavailable, play goes on.
const SOUND_KEY = "nflad:sound:v1";
let ctx = null;
let on = true;
try {
  on = localStorage.getItem(SOUND_KEY) !== "off";
} catch (_e) {
  /* private mode: default on */
}

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const soundOn = () => on;
export function setSound(value) {
  on = value;
  try {
    localStorage.setItem(SOUND_KEY, value ? "on" : "off");
  } catch (_e) {
    /* ignore */
  }
  if (on) wake();
}

// Browsers only allow audio after a tap or key press.
function wake() {
  if (!on) return null;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
  } catch (_e) {
    ctx = null;
  }
  return ctx;
}
if (typeof document !== "undefined") {
  for (const evt of ["pointerdown", "keydown"]) document.addEventListener(evt, wake, { passive: true });
}

function tone(freq, { at = 0, dur = 0.12, type = "sine", gain = 0.12, to = null } = {}) {
  if (!on || !ctx || ctx.state !== "running") return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
let noiseBuffer = null;
function noise({ at = 0, dur = 0.1, gain = 0.1, freq = 1200, q = 0.8, swell = false } = {}) {
  if (!on || !ctx || ctx.state !== "running") return;
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + (swell ? dur * 0.35 : 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t, Math.random());
  src.stop(t + dur + 0.02);
}

const notes = (list, opts = {}) => list.forEach((f, i) => tone(f, { at: i * (opts.step || 0.09), dur: 0.22, type: "triangle", gain: 0.13, ...opts }));

export const sfx = {
  tick: () => noise({ dur: 0.025, gain: 0.16, freq: 2600, q: 3 }),
  land: () => { tone(196, { dur: 0.35, type: "triangle", gain: 0.2 }); tone(392, { at: 0.08, dur: 0.4, type: "triangle", gain: 0.14 }); },
  chip: () => { tone(2100, { dur: 0.05, gain: 0.06 }); noise({ at: 0.03, dur: 0.05, gain: 0.12, freq: 4200, q: 4 }); },
  tap: () => tone(880, { dur: 0.04, gain: 0.04 }),
  allIn: () => { for (let i = 0; i < 6; i += 1) noise({ at: i * 0.045, dur: 0.06, gain: 0.14, freq: 3600 + i * 200, q: 4 }); },
  pass: () => tone(300, { dur: 0.16, type: "triangle", gain: 0.08, to: 190 }),
  gavel: () => { for (const at of [0, 0.16]) { noise({ at, dur: 0.07, gain: 0.45, freq: 900, q: 0.7 }); tone(150, { at, dur: 0.12, type: "triangle", gain: 0.3, to: 80 }); } },
  reveal: (great) => notes(great ? [523, 659, 784, 1047] : [523, 659], { step: 0.07 }),
  lead: () => notes([659, 880], { step: 0.08 }),
  warn: () => tone(740, { dur: 0.07, type: "square", gain: 0.03 }),
  whistle: () => { tone(2300, { dur: 0.28, gain: 0.05 }); tone(2380, { dur: 0.28, gain: 0.05 }); },
  crowd: () => noise({ dur: 1.1, gain: 0.14, freq: 700, q: 0.5, swell: true }),
  win: () => tone(660, { dur: 0.05, gain: 0.05 }),
  loss: () => tone(240, { dur: 0.06, gain: 0.05 }),
  fanfare: () => { notes([523, 659, 784, 1047, 784, 1047], { step: 0.13, dur: 0.32, gain: 0.16 }); noise({ at: 0.4, dur: 1.8, gain: 0.16, freq: 800, q: 0.5, swell: true }); },
  sad: () => notes([392, 349, 311], { step: 0.18, dur: 0.3, gain: 0.1 })
};

export function buzz(pattern) {
  try {
    if (on && navigator.vibrate) navigator.vibrate(pattern);
  } catch (_e) {
    /* not supported */
  }
}

// One burst of confetti in the table's colours. Saved for winning, titles and trophies.
export function confetti() {
  if (reducedMotion()) return;
  const css = getComputedStyle(document.documentElement);
  const colors = ["--accent", "--gold", "--text"].map((v) => css.getPropertyValue(v).trim());
  const c = document.createElement("canvas");
  c.className = "confetti";
  c.setAttribute("aria-hidden", "true");
  document.body.append(c);
  const W = (c.width = innerWidth);
  const H = (c.height = innerHeight);
  const x = c.getContext("2d");
  const bits = Array.from({ length: 140 }, (_, i) => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.5, y: H * 0.32, vx: (Math.random() - 0.5) * 13, vy: -6 - Math.random() * 10,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[i % 3]
  }));
  const t0 = performance.now();
  const frame = (now) => {
    const age = now - t0;
    if (age > 2600 || !c.isConnected) return c.remove();
    x.clearRect(0, 0, W, H);
    x.globalAlpha = Math.min(1, (2600 - age) / 600);
    for (const b of bits) {
      b.vy += 0.34; b.vx *= 0.985; b.x += b.vx; b.y += b.vy; b.r += b.vr;
      x.save();
      x.translate(b.x, b.y);
      x.rotate(b.r);
      x.fillStyle = b.c;
      x.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      x.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  setTimeout(() => c.remove(), 4000); // in case the tab was in the background
}

// Roll a number from one value to another. Always ends on the exact final text.
export function rollNumber(el, from, to, ms = 700, format = (v) => String(Math.round(v))) {
  if (!el) return;
  if (reducedMotion() || from === to) {
    el.textContent = format(to);
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    if (!el.isConnected) return;
    const p = Math.min(1, (now - t0) / ms);
    el.textContent = format(from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  el.textContent = format(from);
  requestAnimationFrame(step);
  setTimeout(() => (el.textContent = format(to)), ms + 120);
}
