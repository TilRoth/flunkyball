// Grab-and-throw gesture, in screen pixels and milliseconds. No DOM, no three.js.
import { BALL_M, MAGNUS_K } from './config.js';

const WIND_FULL = 0.85 * 2 * Math.PI; // one hand-drawn circle, with a little slack, winds the ball up
const WIND_HOLD_MS = 500; // the wind-up is lost after this long without circling

export class Gesture {
  constructor(screenH) {
    this.h = screenH;
    this.samples = [];
    this.wind = 0; // signed heading change while circling, radians, + = clockwise on screen
    this.lastCircle = -1e9;
    this.lastDir = null;
    this.anchor = null;
    this.hist = [];
  }

  add(x, y, t) {
    this.samples.push({ x, y, t });
    if (!this.anchor) { this.anchor = { x, y }; return; }
    if (Math.hypot(x - this.anchor.x, y - this.anchor.y) < 6) return; // heading from 6 px steps, not jitter
    const dir = Math.atan2(y - this.anchor.y, x - this.anchor.x);
    this.anchor = { x, y };
    this.wind = decayed(t, this.wind, this.lastCircle);
    if (this.lastDir !== null) {
      const d = Math.atan2(Math.sin(dir - this.lastDir), Math.cos(dir - this.lastDir));
      if (Math.abs(d) < 1.2) { // smooth turning only; a sharp reversal is not circling
        this.wind += d;
        if (Math.abs(d) > 0.03 && Math.sign(d) === Math.sign(this.wind)) this.lastCircle = t;
      }
    }
    this.lastDir = dir;
    this.wind = Math.max(-WIND_FULL, Math.min(WIND_FULL, this.wind));
    this.hist.push({ t, w: this.wind, lc: this.lastCircle });
  }

  // Circling progress at time t: -1..1 of one circle. ±1 means wound up.
  windAt(t) {
    let e = { w: 0, lc: -1e9 };
    for (const h of this.hist) { if (h.t > t) break; e = h; }
    return decayed(t, e.w, e.lc) / WIND_FULL;
  }

  // Finger velocity over the last `ms`, in screen heights per second.
  velocity(ms) {
    const s = this.samples, last = s[s.length - 1];
    let i = s.length - 1;
    while (i > 0 && last.t - s[i - 1].t <= ms) i--;
    if (i === s.length - 1 && i > 0) i--;
    const a = s[i], dt = Math.max(1, last.t - a.t) / 1000;
    return { vx: (last.x - a.x) / this.h / dt, vy: (last.y - a.y) / this.h / dt };
  }

  // The throw is only the final upward stroke: back from the newest sample while the finger still
  // moved up (≥ 0.3 screen/s over 20 ms), at most 400 ms. Circles and wiggles before it don't count.
  stroke() {
    const s = this.samples, end = s[s.length - 1].t;
    let i = s.length - 1;
    while (i > 0) {
      let j = i - 1;
      while (j > 0 && s[i].t - s[j].t < 20) j--;
      const up = (s[j].y - s[i].y) / this.h / (Math.max(1, s[i].t - s[j].t) / 1000);
      if (up < 0.3 || end - s[j].t > 400) break;
      i = j;
    }
    return s.slice(i);
  }

  // What letting go now throws: speed in m/s, yaw off straight (+ = right), curve direction.
  release(P) {
    if (this.samples.length < 2) return { ok: false, reason: 'none' };
    const { vx, vy } = this.velocity(80); // speed from a steady 80 ms
    if (-vy < 0.5) return { ok: false, reason: 'weak' };
    const swipe = Math.hypot(vx, vy);
    const d = this.velocity(P.dirMs), dl = Math.hypot(d.vx, d.vy) || 1; // direction from the moment of release
    if (d.vy / dl > -0.3) return { ok: false, reason: 'sideways' };
    const w = this.windAt(this.stroke()[0].t);
    return { ok: true, swipe, speed: Math.min(22, swipe * P.gain), yaw: Math.atan2(d.vx, -d.vy), curve: Math.abs(w) >= 1 ? Math.sign(w) : 0 };
  }
}

const decayed = (t, w, lastCircle) => (t - lastCircle > WIND_HOLD_MS ? 0 : w);

// Launch velocity and spin in the thrower's frame (bottle straight ahead along -z).
// A wound ball (curve ±1) gets the Magnus spin that turns its heading by curveDeg by the bottle.
export function launchVelocity({ speed, yaw, curve }, runToBottle, P) {
  const el = (P.elevation * Math.PI) / 180;
  const vel = { x: Math.sin(yaw) * Math.cos(el) * speed, y: Math.sin(el) * speed, z: -Math.cos(yaw) * Math.cos(el) * speed };
  const vh = Math.hypot(vel.x, vel.z);
  const D = runToBottle / Math.cos(yaw);
  const turn = (curve * P.curveDeg * Math.PI) / 180;
  const lateralAcc = (turn * vh * vh) / D;
  return { vel, spinY: (-lateralAcc * BALL_M) / (MAGNUS_K * vh) };
}
