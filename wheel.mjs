// The team wheel. It is drawn once to a canvas and turned with a CSS transform, so spinning stays smooth
// on phones. A timer backs up the animation: a spin always finishes, even if the tab was in the background.
import { TEAMS, logoSmall } from "./data.mjs";
import { reducedMotion } from "./fx.mjs";

const ORDER = Array.from({ length: 32 }, (_, i) => TEAMS[(i * 13) % 32]);
const SEG = 360 / 32;
const logos = {};
const waiting = new Set();
function loadLogos() {
  for (const t of TEAMS) {
    if (logos[t.id]) continue;
    const img = new Image();
    img.onload = () => waiting.forEach((w) => w.queueDraw());
    img.src = logoSmall(t.id);
    logos[t.id] = img;
  }
}

export class Wheel {
  // `el` is a .wheel element containing a canvas.disc. onTick fires as each segment passes the pointer.
  constructor(el, { onTick = () => {} } = {}) {
    this.el = el;
    this.canvas = el.querySelector("canvas.disc");
    this.onTick = onTick;
    this.angle = -SEG / 2;
    this.live = null; // teams still in play (null: all)
    this.landed = null;
    this.spinning = null;
    loadLogos();
    waiting.add(this);
    this.draw();
    this.turn();
  }
  destroy() {
    waiting.delete(this);
    this.spinning?.cancel();
  }
  queueDraw() {
    clearTimeout(this.drawTimer);
    this.drawTimer = setTimeout(() => this.draw(), 60);
  }
  setState({ live = null, landed = null }) {
    const key = `${live ? live.join() : "all"}|${landed || ""}`;
    if (key === this.key) return;
    this.key = key;
    this.live = live ? new Set(live) : null;
    this.landed = landed;
    this.draw();
  }
  turn() {
    this.canvas.style.transform = `rotate(${this.angle}deg)`;
  }
  // Rotation that puts the middle of this team's segment under the pointer at the top.
  angleFor(teamId) {
    return -(ORDER.findIndex((t) => t.id === teamId) + 0.5) * SEG;
  }
  setTo(teamId) {
    this.angle = this.angleFor(teamId);
    this.turn();
  }
  spinTo(teamId) {
    this.spinning?.cancel();
    return new Promise((resolve) => {
      const jitter = (Math.random() - 0.5) * SEG * 0.7;
      let target = this.angleFor(teamId) + jitter;
      while (target < this.angle + 360 * 4) target += 360;
      let start = this.angle;
      let dur = reducedMotion() ? 200 : 3400;
      let power = 4;
      let t0 = performance.now();
      let timer = null;
      let last = Math.floor(start / SEG);
      let over = false;
      const finish = () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        this.angle = target % 360;
        this.turn();
        this.spinning = null;
        resolve(true);
      };
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(finish, dur + 500);
      };
      const step = (now) => {
        if (over) return;
        const p = Math.min(1, Math.max(0, now - t0) / dur);
        this.angle = start + (target - start) * (1 - Math.pow(1 - p, power));
        this.turn();
        const seg = Math.floor(this.angle / SEG);
        if (seg !== last) {
          last = seg;
          this.onTick(p);
        }
        if (p < 1) requestAnimationFrame(step);
        else finish();
      };
      this.spinning = {
        // Tap the wheel to bring it in early.
        hurry: () => {
          if (over || performance.now() - t0 < 300 || power === 2) return;
          start = this.angle;
          while (target - 360 > start + 90) target -= 360;
          t0 = performance.now();
          dur = 600;
          power = 2;
          arm();
        },
        cancel: () => {
          over = true;
          clearTimeout(timer);
          this.spinning = null;
          resolve(false);
        }
      };
      arm();
      requestAnimationFrame(step);
    });
  }
  draw() {
    const c = this.canvas;
    const css = getComputedStyle(document.documentElement);
    const token = (n) => css.getPropertyValue(n).trim();
    const size = 1200;
    if (c.width !== size) c.width = c.height = size;
    const x = c.getContext("2d");
    const R = size / 2;
    const s = (Math.PI * 2) / 32;
    x.clearRect(0, 0, size, size);
    x.save();
    x.translate(R, R);
    ORDER.forEach((t, i) => {
      const a0 = -Math.PI / 2 + i * s;
      const out = this.live && !this.live.has(t.id) && t.id !== this.landed;
      x.beginPath();
      x.moveTo(0, 0);
      x.arc(0, 0, R, a0, a0 + s);
      x.closePath();
      x.fillStyle = out ? token("--bg2") : t.colors[0] === "#000000" ? token("--card2") : t.colors[0];
      x.fill();
      x.strokeStyle = token("--bg");
      x.lineWidth = 4;
      x.stroke();
      const px = 104;
      x.save();
      x.rotate(a0 + s / 2);
      x.translate(R * 0.86, 0);
      x.rotate(Math.PI / 2);
      x.globalAlpha = out ? 0.22 : 1;
      const img = logos[t.id];
      if (img?.complete && img.naturalWidth) x.drawImage(img, -px / 2, -px / 2, px, px);
      else {
        x.fillStyle = token("--text");
        x.font = "700 44px Oswald, Impact, sans-serif";
        x.textAlign = "center";
        x.textBaseline = "middle";
        x.fillText(t.id, 0, 0);
      }
      x.restore();
    });
    x.restore();
  }
}
