import { headingsAndCurvature, movingAverage, nearest, smooth, type Nearest, type RoadPath } from '../world/road';
import { G, type Bike, type Controls } from './bike';
import { roughness } from '../world/surface';
import { gripOf, tyreFactor, type Conditions } from './conditions';
import { LeanController, leanFor } from './rider';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export interface Line { n: number; x: Float64Array; y: Float64Array; hdg: Float64Array; k: Float64Array; off: Float64Array; v: Float64Array; /** Metres along the line to the next sample: more than along the road where the line runs round the outside of a bend, less on the inside */ step: Float64Array; /** grip the rider expects from this surface */ mu: number }

interface Way { o: Float64Array; x: Float64Array; y: Float64Array; hdg: Float64Array; k: Float64Array; step: Float64Array; /** The road's height without its bumps */ zs: Float64Array }
const ways = new WeakMap<RoadPath, Map<string, Way>>();
/** Where in the lane the rider aims: wide on the way in, close at the apex, wide on the way out. Every start of a ride asks for it several times over, so it is worked out once for each road. */
function wayAlong(road: RoadPath, traffic: string): Way {
  let known = ways.get(road); if (!known) ways.set(road, (known = new Map())); const had = known.get(traffic); if (had) return had;
  const n = road.n, side = traffic === 'right' ? -1 : 1;
  const a = movingAverage(movingAverage(road.k, 7), 5), b = movingAverage(movingAverage(road.k, 26), 16), off = new Float64Array(n);
  for (let i = 0; i < n; i++) { const h = road.hw[i], two = h > 2.3 && !road.oneway, lane = two ? h / 2 : 0, room = Math.min(2, Math.max(0, (two ? h / 2 : h) - 0.75)); off[i] = side * lane + clamp((a[i] - b[i]) * 34, -1, 1) * room * 0.85; }
  // On the tightest hairpins the inside lane is tighter than a bike can comfortably turn, so riders run wide.
  const RMIN = 6.3; for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.max(0, i - 7); j <= Math.min(n - 1, i + 7); j++) if (Math.abs(road.k[j]) > Math.abs(m)) m = road.k[j]; const sg = Math.sign(m), r = 1 / Math.max(1e-4, Math.abs(m)), edge = Math.max(0, road.hw[i] - 0.95); off[i] = clamp(sg * Math.min(sg * off[i], r - RMIN), -edge, edge); }
  const o = smooth(off, 700, 2), x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = road.x[i] - Math.sin(road.hdg[i]) * o[i]; y[i] = road.y[i] + Math.cos(road.hdg[i]) * o[i]; }
  const g = headingsAndCurvature(x, y), k = movingAverage(movingAverage(g.k, 2), 2);
  const step = Float64Array.from({ length: n }, (_, i) => (i < n - 1 ? Math.max(0.1, Math.hypot(x[i + 1] - x[i], y[i + 1] - y[i])) : road.ds));
  const way = { o, x, y, hdg: g.hdg, k, step, zs: smooth(road.z, 200, 2) }; known.set(traffic, way); return way;
}

/** The line through the lane, and how fast the rider means to go on it. */
export function planLine(road: RoadPath, c: Conditions, corner: { start: number; end: number }): Line {
  const n = road.n, { o, x, y, hdg, k, step, zs } = wayAlong(road, c.traffic), v = new Float64Array(n);
  // speed: hold the lean limit through bends, then make the approach and exit physically possible
  // The lean a rider uses is capped by what the surface can hold, with a margin, and by how tight the bend is:
  // at walking pace nobody leans as far as at 50 km/h.
  const lim = (c.maxLean * Math.PI) / 180, wet = Math.min(1, c.water / 0.4), mu = gripOf(c.surface, c, 10, tyreFactor(c, wet), wet)[0], hold = 0.55 * mu, leanAt = (k: number) => Math.min(Math.tan(lim * 0.87) * (0.62 + 0.38 * clamp((1 / Math.max(1e-4, Math.abs(k)) - 4) / 9, 0, 1)), hold) * G;
  // On a rough surface the wheels skip long before the tyres run out of grip. The bounce grows with speed, so the rider goes slower there.
  const cruise = Math.min(22, Math.max(31 / Math.max(0.1, roughness(c)), c.cornerSpeed / 3.6));
  for (let i = 0; i < n; i++) v[i] = Math.min(cruise, Math.sqrt(leanAt(k[i]) / Math.max(1e-4, Math.abs(k[i]))));
  // over a crest the tyres go light: slow down so they keep most of their load
  const hop = Math.max(2, Math.round(3 / road.ds)); for (let i = hop; i < n - hop; i++) { const kz = (2 * zs[i] - zs[i - hop] - zs[i + hop]) / (hop * road.ds) ** 2; if (kz > 1e-3) v[i] = Math.min(v[i], Math.max(4, Math.sqrt((0.32 * G) / kz))); }
  // quick left-right changes: leave time to roll the bike over, more of it when the road is slippery
  const w = Math.max(1, Math.round(6 / road.ds)), roll = 0.75 * Math.min(1, mu / 1.1); for (let i = w; i < n - w; i++) { const dk = Math.abs(k[i + w] - k[i - w]); if (dk > 1e-4) v[i] = Math.max(3.6, Math.min(v[i], Math.cbrt((roll * G * 2 * w * road.ds) / dk))); else v[i] = Math.max(3.6, v[i]); }
  if (c.cornerSpeed > 0) for (let i = Math.max(0, corner.start - 3); i <= Math.min(n - 1, corner.end); i++) v[i] = c.cornerSpeed / 3.6;
  // braking gets only the grip that cornering and a downhill leave over
  const acc = 2.6; for (let i = n - 2; i >= 0; i--) { const A = 0.6 * mu * G, lat = Math.min(A * 0.95, v[i + 1] ** 2 * Math.abs(k[i + 1])), up = (road.z[i + 1] - road.z[i]) / road.ds, dec = Math.max(0.25, Math.min(3.6 + Math.min(0, up) * G * 0.85, Math.sqrt(A * A - lat * lat) + Math.min(0, up) * G)); v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * dec * road.ds)); }
  for (let i = 1; i < n; i++) { const A = 0.62 * mu * G, lat = Math.min(A, v[i - 1] ** 2 * Math.abs(k[i])), up = (road.z[i] - road.z[i - 1]) / road.ds, a = Math.max(0.35, Math.min(acc, 0.6 * Math.sqrt(A * A - lat * lat) - Math.max(0, up) * G)); v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * a * road.ds)); }
  if (c.cornerSpeed > 0) for (let i = Math.max(0, corner.start - 3); i <= Math.min(n - 1, corner.end); i++) v[i] = c.cornerSpeed / 3.6;
  return { n, x: x.slice(), y: y.slice(), hdg: hdg.slice(), k: k.slice(), off: o.slice(), v, step: step.slice(), mu }; // copies, so that no ride can change the line of the next
}

/** Follows a line with lean and holds a speed plan. Everything goes through the real controls. */
export class Autopilot {
  lean = new LeanController(); near: Nearest = { i: 0, t: 0, d: 0, dist: 0 }; private hint = -1; private ie = 0; private thr = 0.03; private br = 0; private iv = 0; target = 0; wn = 1.5; tp = 0.28; /** Metres to the left of the planned line the rider wants to be, how fast that is changing [m/s], and how fast that is changing in turn [m/s2] */ shift = 0; shiftRate = 0; shiftPush = 0;
  constructor(public line: Line, public c: Conditions) {}
  reset(b: Bike) { this.hint = -1; this.ie = 0; this.iv = 0; this.thr = 0.03; this.br = 0; this.shift = this.shiftRate = this.shiftPush = 0; this.lean.reset(b.lean); }

  /** Where on the road the ride starts, for roads that pass the same spot twice. */
  at(i: number) { this.hint = i; }
  /** Curvature of the way actually ridden, which may run beside the planned line. */
  private bent(i: number) { const k = this.line.k[i]; return k / (1 - clamp(k * this.shift, -0.5, 0.5)); }
  /** Lean target that brings the bike onto the line. */
  steerTarget(b: Bike, dt: number): number {
    const l = this.line, v = Math.max(4, b.speed), x = (b.front.contact[0] + b.rear.contact[0]) / 2, y = (b.front.contact[1] + b.rear.contact[1]) / 2;
    const n = nearest(l, x, y, this.hint, this.near); this.hint = n.i;
    const tp = this.tp, ia = Math.min(l.n - 1, Math.round(n.i + n.t + (v * tp) / 1)), k = this.bent(ia), off = n.d - this.shift, e = clamp(off, -2.5, 2.5);
    let he = Math.atan2(b.u[1], b.u[0]) - (l.hdg[n.i] + (l.hdg[n.i + 1] - l.hdg[n.i]) * n.t); he = Math.atan2(Math.sin(he), Math.cos(he)) - this.shiftRate / v;
    // Offset, heading and lean form a third-order loop with lean lagging by T. Place all three
    // poles at -wn; the lean state is the reference, which is free of road noise.
    const T = 0.3, w = this.wn * (1 - 0.2 * clamp((7 - v) / 3, 0, 1)) * (1 - 0.2 * clamp((b.R[6] - 0.06) / 0.14, 0, 1)), /* a steep climb takes weight off the front, so the bike answers less and gets a gentler hand */ k1 = w * w * w * T, k2 = 3 * w * w * T, k3 = Math.max(0, 3 * w * T - 1);
    const aff = v * v * k, aNow = -G * Math.tan(this.lean.ref * 0.87);
    this.ie = clamp(this.ie + off * dt, -1.5, 1.5);
    const cap = Math.max(0.8 * this.line.mu * G, Math.abs(aff)), want = aff + this.shiftPush - k1 * (e + 0.25 * this.ie) - k2 * v * Math.sin(clamp(he, -0.7, 0.7)) - k3 * (aNow - v * v * l.k[n.i] - this.shiftPush), a = clamp(want, -cap, cap);
    // hanging off to the inside lets the bike stay more upright
    const hangHelp = ((b.p.m.rider + 0.75 * b.p.riderLowerMass) * b.hang) / (b.totalMass * b.cgHeight);
    return clamp(-leanFor(a, b.cgHeight) + hangHelp, -1.05, 1.05);
  }

  speedControls(b: Bike, dt: number, vTarget: number, aff: number): { throttle: number; brakeF: number; brakeR: number } {
    const p = b.p, v = b.speed, m = b.totalMass, e = vTarget - v;
    this.iv = clamp(this.iv + e * dt * 0.4, -0.6, 1.2);
    const drag = 0.5 * p.aero.rho * p.aero.area * p.aero.cd * v * v + 0.015 * m * G + m * G * b.R[6];
    // Grip the bend takes, from the line and not from how the bike swings just now: easing the throttle on every swing slows the bike on a climb, and that makes it swing more.
    const lat = v * v * Math.abs(this.bent(this.near.i)), room = Math.sqrt(Math.max(0.6, (0.85 * Math.min(b.front.peak, b.rear.peak) * G) ** 2 - lat * lat));
    const a = clamp(aff + 1.6 * e + this.iv, -Math.min(7.5, room), Math.min(3.2 - Math.max(0, G * b.R[6]), room * 0.6)) /* the hill takes its part of the push, or the front would go light */;
    // the rear tyre carries both cornering and drive: a rider rolls on only as far as it will hold
    const mu = b.rear.peak, upright = 1 - Math.min(1, lat / (0.3 * mu * G)), share = Math.sqrt(Math.max(0.01, ((0.7 + 0.2 * upright) * mu) ** 2 - (lat / G) ** 2)), F = Math.min(m * a + drag, share * 0.58 * m * G);
    const [lo, hi] = b.driveRange(v); let thr = 0, br = 0;
    if (F > lo - 60) thr = clamp((F - lo) / (hi - lo), p.shaft ? 0 : 0.022, 1); else br = lo - F;
    this.thr += clamp(thr - this.thr, -5 * dt, 2.2 * dt); if (br > 0) this.thr = Math.max(0, this.thr - 8 * dt);
    this.br += clamp(br - this.br, -9000 * dt, 6000 * dt);
    // the engine already slows the rear wheel, so the rear brake only makes up its share
    const eng = this.br > 1 ? Math.max(0, -lo) : 0, rear = Math.max(0, 0.3 * (this.br + eng) - eng), front = this.br - rear;
    return { throttle: this.br > 1 ? 0 : this.thr, brakeF: clamp((front * p.p.fAxle[1]) / p.brakes.frontMax, 0, 1), brakeR: clamp((rear * p.p.rAxle[1]) / p.brakes.rearMax, 0, 1) };
  }

  update(b: Bike, dt: number, out: Controls) {
    this.target = this.steerTarget(b, dt);
    out.steer = this.lean.update(b, this.target, dt);
    const l = this.line, i = Math.min(l.n - 2, this.near.i + Math.round(b.speed * 0.25)), s = this.speedControls(b, dt, Math.min(l.v[i], l.v[this.near.i] + 0.25), (l.v[i + 1] ** 2 - l.v[i] ** 2) / (2 * l.step[i]));
    out.throttle = s.throttle; out.brakeF = s.brakeF; out.brakeR = s.brakeR;
    const kk = l.k[Math.min(l.n - 1, this.near.i + Math.round(b.speed * 0.6))];
    out.hang = clamp(kk * 25, -1, 1) * this.c.hang;
  }
}
