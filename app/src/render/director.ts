import type { Sample } from '../sim';
import type { RoadPath } from '../world/road';
import type { P3, Sight } from './sight';
import { fallen, LAST, type Moment } from './tripods';

/**
 * Cuts a finished ride like a film. Every shot is a plain function of the ride's own clock, so
 * scrubbing, slow motion and playing all show the same picture at the same moment. A shot is only
 * used where nothing hides the bike from its first picture to its last.
 */
export type Kind = 'behind' | 'low' | 'front' | 'wheel' | 'beside' | 'above' | 'crane' | 'tripod' | 'helmet' | 'fallen' | 'circle';
export interface Shot { kind: Kind; from: number; to: number; /** Place of a camera that stands still, or the middle of what a circling one looks at */ at?: P3; /** Which side of the bike, 1 for its left; for a circle the angle it begins at */ side?: number }
export interface Frame { eye: P3; at: P3; fov: number; roll: number }
export interface Ride { samples: Sample[]; road: RoadPath; corner: { start: number; end: number; apex: number; left: boolean }; crashAt: number }

const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)), DEG = 180 / Math.PI;
/** How wide the lens has to be to fit `r` metres either side at a distance. */
const lens = (r: number, d: number, lo = 6, hi = 58) => cl(2 * Math.atan(r / Math.max(2, d)) * DEG, lo, hi);

/** The ride as a camera operator would follow it: no bumps, no twitches, and a heading that turns into the direction of sliding once the bike is down. */
export class Track {
  n: number; end: number; private f: Float64Array[]; constructor(public ride: Ride, private s: Sight) {
    const sm = ride.samples, n = (this.n = sm.length), down = sm.findIndex((q) => q.pose[15] > 0), raw = Array.from({ length: 6 }, () => new Float64Array(n)); this.end = sm[n - 1].t; let h = 0;
    for (let i = 0; i < n; i++) {
      const P = sm[i].pose, fell = down >= 0 && i >= down; let a = Math.atan2(2 * (P[3] * P[6] + P[4] * P[5]), 1 - 2 * (P[5] * P[5] + P[6] * P[6])); if (fell) { const q = sm[Math.min(n - 1, i + 4)].pose, p = sm[Math.max(down, i - 4)].pose, d = Math.hypot(q[0] - p[0], q[1] - p[1]); a = d > 0.16 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : h; }
      h = i ? h + Math.atan2(Math.sin(a - h), Math.cos(a - h)) : a; raw[0][i] = P[0]; raw[1][i] = P[1]; raw[2][i] = P[2]; raw[3][i] = h; raw[4][i] = fell ? 0 : sm[i].lean; raw[5][i] = sm[i].v;
    }
    const soft = (a: Float64Array, w: number) => { let o = a; for (let p = 0; p < 2; p++) { const c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + o[i]; const q = new Float64Array(n); for (let i = 0; i < n; i++) { const r = Math.min(w, i, n - 1 - i); q[i] = (c[i + r + 1] - c[i - r]) / (2 * r + 1); } o = q; } return o; };
    // Samples are up to a millisecond late, by a different bit each time, and at 80 km/h that is 2 cm. Averaged as if they were even, the camera would tremble 20 times a second.
    const late = Float64Array.from(sm, (q) => q.t), even = (a: Float64Array, w: number) => { const o = soft(a, w), u = soft(late, w); for (let i = 1; i < n - 1; i++) o[i] += ((a[i + 1] - a[i - 1]) / (late[i + 1] - late[i - 1] || 1)) * (late[i] - u[i]); return o; };
    this.f = [even(raw[0], 3), even(raw[1], 3), even(raw[2], 9), even(raw[3], 16), even(raw[4], 8), even(raw[5], 12), raw[0], raw[1], raw[2]];
  }
  /** Where time `t` falls among the samples. */
  private k(t: number) { const sm = this.ride.samples; let a = 0, b = sm.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (sm[m].t <= t) a = m; else b = m; } return a + cl((t - sm[a].t) / (sm[b].t - sm[a].t || 1), 0, 1); }
  private v(c: number, k: number) { const i = Math.min(this.n - 1, Math.floor(k)), j = Math.min(this.n - 1, i + 1), a = this.f[c]; return a[i] + (a[j] - a[i]) * (k - i); }
  /** Smoothed position, heading, lean and speed. */
  on(t: number) { const k = this.k(t); return { x: this.v(0, k), y: this.v(1, k), z: this.v(2, k), h: this.v(3, k), lean: this.v(4, k), v: this.v(5, k), k }; }
  /** The place on the ridden line `d` metres on from time `t`, or null past the end of the ride. */
  further(t: number, d: number): { x: number; y: number; z: number; h: number } | null { const k = this.k(t), X = this.f[0], Y = this.f[1]; let left = d, i = Math.floor(k), u = k - i; /* from the moment itself, not from the sample before it, or the camera goes in steps */ for (; i < this.n - 1; i++, u = 0) { const l = Math.hypot(X[i + 1] - X[i], Y[i + 1] - Y[i]), have = l * (1 - u); if (have >= left) { const at = i + u + left / (l || 1); return { x: this.v(0, at), y: this.v(1, at), z: this.v(2, at), h: this.v(3, at) }; } left -= have; } return null; }
  /** Points that have to be in view: the bike's middle, both ends and the rider. */
  marks(t: number): P3[] { const k = Math.round(this.k(t)), q = this.ride.samples[k], P = q.pose, [w, x, y, z] = [P[3], P[4], P[5], P[6]], R = (a: number, b: number, c: number): P3 => [P[0] + (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - w * z) * b + 2 * (x * z + w * y) * c, P[1] + 2 * (x * y + w * z) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - w * x) * c, P[2] + 2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b + (1 - 2 * (x * x + y * y)) * c]; const o = [R(0, 0, 0.1), R(0.65, 0, -0.1), R(-0.7, 0, 0)]; if (q.body) o.push([q.body[0], q.body[1], q.body[2] + 0.15], [q.body[6], q.body[7], q.body[8] + 0.15]); else o.push(R(-0.2, 0, 0.72), R(-0.15, 0, 0.98)); return o; }

  /** A stretch of the ride in steps of a fifth of a second, for finding a place to film it from. */
  moments(a: number, b: number): Moment[] { const o: Moment[] = []; for (let t = a; t < b + 0.1; t += 0.2) { const u = Math.min(b, t); o.push({ t: u, v: this.on(u).v, marks: this.marks(u) }); } return o; }

  /** The picture a shot gives at one moment, or null where it has nowhere to stand. Helmet shots are filmed from the bike itself. */
  frame(q: Shot, t: number): Frame | null {
    const o = this.on(t), g = (x: number, y: number) => this.s.ground(x, y), cos = Math.cos(o.h), sin = Math.sin(o.h), sd = q.side ?? 1, off = (f: number, l: number, up: number, low = 0.35): P3 => { const x = o.x + cos * f - sin * l, y = o.y + sin * f + cos * l; return [x, y, Math.max(o.z + up, g(x, y) + low)]; }, roll = -o.lean * 0.12;
    switch (q.kind) {
      case 'behind': return { eye: off(-(4.4 + o.v * 0.03), 0, 1.0, 0.6), at: off(1.2, 0, 0.36), fov: 50, roll: -roll };
      case 'low': return { eye: off(-3.3, sd * 0.9, -0.12, 0.42), at: off(0.9, 0, 0.18), fov: 48, roll: -roll * 1.4 };
      case 'front': { const f = this.further(t, 6.2 + o.v * 0.12); if (!f) return null; const x = f.x - Math.sin(f.h) * sd * 0.9, y = f.y + Math.cos(f.h) * sd * 0.9; return { eye: [x, y, g(x, y) + 0.85], at: [o.x, o.y, o.z + 0.22], fov: 34, roll: 0 }; }
      case 'wheel': return { eye: off(-2.15, sd * 1.5, -0.16, 0.38), at: off(0.3, 0, 0, 0), fov: 50, roll: -roll * 0.8 };
      case 'beside': return { eye: off(0.7, sd * 5.4, 0.25, 0.7), at: off(0.1, 0, 0.18, 0), fov: 36, roll: 0 };
      case 'above': { const a = (q.at ? q.at[0] : o.h) + 0.35; return { eye: [o.x - Math.cos(a) * 12, o.y - Math.sin(a) * 12, Math.max(o.z + 9, g(o.x - Math.cos(a) * 12, o.y - Math.sin(a) * 12) + 3)], at: q.at ? [o.x, o.y, o.z] : off(3, 0, 0, 0), fov: 46, roll: 0 }; }
      case 'crane': case 'tripod': case 'fallen': { const p = q.at!, m = this.mid(t, p), d = Math.hypot(p[0] - m[0], p[1] - m[1], p[2] - m[2]); return { eye: p, at: [m[0], m[1], m[2] + 0.18], fov: lens((q.kind === 'crane' ? 4.4 : 2.5) + m[3], d, 5, q.kind === 'fallen' ? 70 : 58), roll: 0 }; }
      case 'circle': { const p = q.at!, a = sd + (t - q.from) * 0.16, x = p[0] + Math.cos(a) * 7.5, y = p[1] + Math.sin(a) * 7.5; return { eye: [x, y, Math.max(p[2] + 2.3, g(x, y) + 0.8)], at: p, fov: 46, roll: 0 }; }
      default: return null;
    }
  }
  private lost = new Map<P3, Float64Array>();
  /** 1 where a place should follow the rider instead of the bike, eased over a second or so. While they lie close together both fit in the picture; after that it keeps to one of them for as long as it can. */
  private alone(at: P3): Float64Array {
    let a = this.lost.get(at); if (a) return a; const n = this.n, raw = new Float64Array(n), sm = this.ride.samples, J = Math.ceil(n / 8), back = new Uint8Array(J * 2); let B = 0, R = -1e9;
    for (let j = 0; j < J; j++) { // the best way through, where every change of mind costs as much as losing sight for half a second
      const q = sm[j * 8], m = q.body ? this.marks(q.t) : null; let b = 1, r = -9; if (m) { const see = (l: P3[]) => { const v = l.reduce((v, p) => v + this.s.clear(at, p), 0) / l.length; return (v < 0.55 ? v * 0.4 : v) * (1 - cl((Math.hypot(l[0][0] - at[0], l[0][1] - at[1]) - 12) / 60, 0, 0.5)); }; b = see(m.slice(0, 3)); r = see(m.slice(3)); if (Math.hypot(m[3][0] - m[0][0], m[3][1] - m[0][1]) < 6) b = Math.max(b, r); b += 0.05; }
      const w = j === J - 1 ? LAST : 1, b0 = B, r0 = R; back[j * 2] = r0 - 4 > b0 ? 1 : 0; back[j * 2 + 1] = b0 - 4 > r0 ? 0 : 1; B = Math.max(b0, r0 - 4) + b * w; R = Math.max(r0, b0 - 4) + r * w;
    }
    for (let j = J - 1, on = R > B ? 1 : 0; j >= 0; j--) { raw.fill(on, j * 8, j * 8 + 8); on = back[j * 2 + on]; }
    const c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + raw[i]; a = new Float64Array(n); for (let i = 0; i < n; i++) { const p = Math.max(0, i - 30), q = Math.min(n - 1, i + 30), x = (c[q + 1] - c[p]) / (q - p + 1); a[i] = x * x * (3 - 2 * x); } this.lost.set(at, a); return a;
  }
  /** Middle of the bike and its rider, and how far apart they are, so both stay in the picture after a fall. */
  private mid(t: number, eye: P3): [number, number, number, number] { const o = this.on(t), W = 14, i = Math.floor(o.k), f = o.k - i; if (!this.ride.samples[Math.min(this.n - 1, i + 1 + W)].body) return [o.x, o.y, o.z, 0]; const a = this.around(i, eye, W), b = this.around(Math.min(this.n - 1, i + 1), eye, W); return a.map((v, k) => v + (b[k] - v) * f) as [number, number, number, number]; }
  private around(k: number, eye: P3, W: number): [number, number, number, number] { let x = 0, y = 0, z = 0, gap = 0, n = 0; const lone = this.alone(eye)[k]; for (let i = Math.max(0, k - W); i <= Math.min(this.n - 1, k + W); i++) { const q = this.ride.samples[i], P = q.pose, B = q.body, d = B ? Math.hypot(B[0] - P[0], B[1] - P[1]) : 0, both = B ? 0.45 * cl(1.8 - d / 14, 0, 1) : 0, u = B ? both + (0.96 - both) * lone : 0; x += P[0] + (B ? (B[0] - P[0]) * u : 0); y += P[1] + (B ? (B[1] - P[1]) * u : 0); z += P[2] + (B ? (B[2] - P[2]) * u : 0); gap += Math.min(d, 14) * 0.5 * (1 - lone); n++; } return [x / n, y / n, z / n, gap / n]; }

  /** How much of the bike a shot shows at one moment, 0 to 1. */
  seen(q: Shot, t: number): number {
    if (q.kind === 'helmet') return 1; const f = this.frame(q, t); if (!f) return 0; const [x, y, z] = f.eye; if (this.s.inside?.(x, y, z) || this.s.room(x, y, z) < 0.5 || this.s.ground(x, y) > z - 0.2) return 0;
    const m = this.marks(t); let v = 0; for (const p of m) v += this.s.clear(f.eye, p); return v / m.length;
  }
}

/** What suits each part of the ride, 0 to 1. */
const TASTE: Record<'approach' | 'turnIn' | 'apex' | 'exit' | 'after', Partial<Record<Kind, number>>> = {
  approach: { tripod: 0.95, crane: 0.8, front: 0.85, behind: 0.7, beside: 0.65, above: 0.6, low: 0.6, helmet: 0.35, wheel: 0.2 },
  turnIn: { helmet: 1, tripod: 0.8, front: 0.7, behind: 0.7, low: 0.65, wheel: 0.45, beside: 0.5, above: 0.5, crane: 0.5 },
  apex: { wheel: 0.95, tripod: 0.95, front: 0.9, crane: 0.7, low: 0.65, beside: 0.6, helmet: 0.55, above: 0.6, behind: 0.5 },
  exit: { above: 0.95, behind: 0.9, tripod: 0.85, low: 0.8, crane: 0.75, front: 0.7, beside: 0.6, helmet: 0.45, wheel: 0.4 },
  after: { tripod: 1, crane: 0.85, behind: 0.8, above: 0.8, low: 0.5, front: 0.5, beside: 0.4, helmet: 0.2 },
};
/** Seconds a shot lasts at least and at most. */
const SHORT = 1.3, LONG = 3.6, OK = 0.6;

/** Plans the whole film. `pods` are good places by the road, `calm` is for people who asked for less movement: few cuts, and cameras that stand still. */
export function direct(ride: Ride, s: Sight, pods: P3[], calm = false): Plan { const g = directing(ride, s, pods, calm); for (;;) { const r = g.next(); if (r.done) return r.value; } }
export interface Plan { shots: Shot[]; track: Track }
/** The same a little at a time, because it takes up to half a second. */
export function* directing(ride: Ride, s: Sight, pods: P3[], calm = false): Generator<void, Plan> {
  const T = new Track(ride, s), sm = ride.samples, { start, end, left } = ride.corner, ds = ride.road.ds, fell = ride.crashAt > 0 && sm.some((q) => q.pose[15] > 0), stop = fell ? ride.crashAt : T.end, when = (i: number) => sm.find((q) => q.s >= i * ds)?.t ?? T.end, shots: Shot[] = [];
  /** One bend of the ride: head turns in at t1, is in it by t2, stands the bike up at t3 and is through at t4. */
  interface Bend { t1: number; t2: number; t3: number; t4: number; inner: number; mid: number }
  const bends: Bend[] = [], bend = (a: number, b: number, lo: number, hi: number, inner: number) => { const t1 = Math.min(stop, Math.max(0, a - 0.45)), t3 = Math.min(stop, Math.max(t1, b)); bends.push({ t1, t2: Math.min(t3, t1 + Math.min(2.4, (t3 - t1) * 0.45)), t3, t4: Math.min(stop, hi + 1.2), inner, mid: (lo + hi) / 2 }); };
  for (let i = 0; i < sm.length; i++) { // every stretch leaned over to one side
    const q = T.on(sm[i].t), sg = Math.sign(q.lean); if (sm[i].t > stop || Math.abs(q.lean) < 0.24) continue; let j = i, top = 0; while (j < sm.length - 1 && sm[j].t <= stop && T.on(sm[j].t).lean * sg > 0.2) top = Math.max(top, T.on(sm[j++].t).lean * sg);
    if (top > 0.3 && sm[j].t - sm[i].t > 0.8) { let a = i, b = j; while (T.on(sm[a].t).lean * sg < top * 0.35 && a < j) a++; while (T.on(sm[b].t).lean * sg < top * 0.6 && b > a) b--; bend(sm[a].t, sm[b].t, sm[i].t, sm[j].t, -sg); } i = j;
  }
  const near = when((start + end) / 2); if (!bends.some((b) => near > b.t1 && near < b.t4)) { bend(when(start), Math.max(when(start), when(end) - 0.8), when(start), when(end), left ? 1 : -1); bends.sort((a, b) => a.t1 - b.t1); }
  const at = (t: number) => bends.findLast((b) => t >= b.t1), beat = (t: number) => { const b = at(t), more = b !== bends.at(-1); return !b ? 'approach' : t < b.t2 ? 'turnIn' : t < b.t3 ? 'apex' : t < b.t4 ? 'exit' : more ? 'approach' : 'after'; }, inside = (t: number) => (at(t) ?? bends[0]).inner, long = T.end > 25 ? LONG + 0.8 : LONG;
  // everything there is to choose from
  const pick: Omit<Shot, 'from' | 'to'>[] = pods.map((at) => ({ kind: 'tripod' as Kind, at })), r = ride.road, high = (mid: number, f: number, l: number, up: number) => { const x = r.x[mid] + Math.cos(r.hdg[mid]) * f - Math.sin(r.hdg[mid]) * l, y = r.y[mid] + Math.sin(r.hdg[mid]) * f + Math.cos(r.hdg[mid]) * l; pick.push({ kind: 'crane', at: [x, y, Math.max(r.z[mid], s.ground(x, y)) + up] }); };
  for (const b of bends) { const q = T.on(b.mid), mid = cl(Math.round(sm[Math.round(q.k)].s / ds), 0, r.n - 1); for (const [f, l, up] of [[-24, -9, 13], [20, -9, 13], [0, 20, 16], [0, -14, 18]]) high(mid, f, l * b.inner, up); }
  if (!calm) pick.push({ kind: 'behind' }, ...(['low', 'front', 'wheel', 'beside'] as Kind[]).flatMap((kind) => [1, -1].map((side) => ({ kind, side }))), { kind: 'above' }, { kind: 'helmet' }); else pick.push({ kind: 'above', at: [T.on(at(near)?.t2 ?? near).h, 0, 0] });
  /** How long from `t` a choice stays clear, up to `max` seconds. The very first picture has to be good. */
  const holds = function* (q: Omit<Shot, 'from' | 'to'>, t: number, max: number): Generator<void, number> { const c = { ...q, from: t, to: t + max }; if (T.seen(c, t) < 0.85) return 0; let bad = 0; for (let u = 0.1; u <= max + 1e-6; u += 0.1) { yield; bad = T.seen(c, Math.min(T.end, t + u)) < OK ? bad + 0.1 : 0; if (bad > 0.15) return u - bad; } return max; };
  const angle = (q: Omit<Shot, 'from' | 'to'>, t: number): [number, number] => { const o = T.on(t); if (q.kind === 'helmet') return [o.h, 0.5]; const f = T.frame({ ...q, from: t, to: t }, t); return f ? [Math.atan2(o.y - f.eye[1], o.x - f.eye[0]), Math.hypot(o.x - f.eye[0], o.y - f.eye[1]) * Math.tan(f.fov / 2 / DEG)] : [0, 0]; };
  const film = function* (from: number, to: number): Generator<void> {
    let t = from; while (t < to - 0.05) {
      // cut where something new begins, and never leave a scrap at the end
      const next = [...bends.flatMap((b) => [b.t1, b.t2, b.t3]), to].filter((b) => b > t + SHORT && b <= to).sort((a, b) => a - b)[0] ?? to, most_ = calm ? 7 : long, span = next - t, parts = Math.max(1, Math.ceil(span / most_)); let len = calm ? Math.min(to - t, most_) : span / parts; if (to - t - len < SHORT) len = to - t;
      const b = beat(t + Math.min(0.5, len / 2)), inner = inside(t + 0.5), here = T.on(t), last = shots.at(-1); let best: { q: (typeof pick)[number]; hold: number } | null = null, bs = -1e9;
      for (const q of pick) {
        const taste = (TASTE[b][q.kind] ?? 0) + (q.side ? (q.side === (q.kind === 'front' ? -inner : inner) ? 0.03 : 0) : 0); if (!TASTE[b][q.kind] && !calm) continue; if ((q.kind === 'tripod' || q.kind === 'crane') && Math.hypot(q.at![0] - here.x, q.at![1] - here.y) > 150) continue; const hold = yield* holds(q, t, len); if (hold < Math.min(len, 0.9)) continue;
        let w = taste * (0.35 + 0.65 * Math.min(1, hold / Math.min(len, calm ? 4 : 2.4))); shots.slice(-4).reverse().forEach((p, k) => { if (p.kind === q.kind) w -= [0.6, 0.3, 0.18, 0.1][k] * (q.kind === 'tripod' && p.at !== q.at ? 0.55 : 1) * (calm ? 0.2 : 1); });
        if (last) { const [a0, z0] = angle(last, t), [a1, z1] = angle(q, t), turn = Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0))); if (turn < 0.5 && Math.max(z0, z1) < 1.7 * Math.min(z0, z1)) w -= 0.35; } // too alike: it would look like a jump
        if (q.kind === 'tripod' || q.kind === 'crane') { const f = T.frame({ ...q, from: t, to: t }, t + hold / 2)!, d = Math.hypot(f.eye[0] - f.at[0], f.eye[1] - f.at[1], f.eye[2] - f.at[2]); w -= cl((d - 45) / 90, 0, 0.5) + (d < 6 ? 0.25 : 0); }
        if (w > bs) { bs = w; best = { q, hold }; }
      }
      // close to the bike there is always room, so this only happens in the oddest places
      const use = best ?? { q: { kind: 'low' as Kind, side: inner }, hold: 1 }, till = to - (t + use.hold) < 0.5 && use.hold >= len - 0.05 ? to : Math.min(to, t + use.hold); shots.push({ ...use.q, from: t, to: till }); t = till;
    }
  };
  if (!fell) yield* film(0, T.end); else {
    // the fall itself begins a moment early, and has the bike and the rider in it until they lie still
    const lead = Math.max(0, stop - 1.1), legs = fallen(T.moments(lead, T.end), s), from = lead > SHORT ? lead : 0; yield; if (from) yield* film(0, from);
    legs.forEach((l, i) => shots.push({ kind: 'fallen', at: l.at, from: i ? l.from : from, to: legs[i + 1]?.from ?? T.end }));
    // end on a slow turn around the wreck, if there is a side from which it can be seen all the way
    const last = shots[shots.length - 1], still = sm.find((q, i) => q.t > stop + 0.8 && i + 20 < sm.length && Math.hypot(sm[i + 20].pose[0] - q.pose[0], sm[i + 20].pose[1] - q.pose[1]) < 0.25)?.t ?? T.end, turn = Math.max(stop + 1.6, still + 0.3, last.from + SHORT);
    if (!calm && T.end - turn > 1.4) { const m = T.marks(T.end)[0], a0 = Math.atan2(last.at![1] - m[1], last.at![0] - m[0]); let bs = 0.8, best: Shot | null = null; for (let k = 0; k < 16; k++) { const q: Shot = { kind: 'circle', at: [m[0], m[1], m[2] + 0.1], side: (k * Math.PI) / 8, from: turn, to: T.end }; let low = 1; for (let t = turn; t <= T.end; t += 0.2) low = Math.min(low, T.seen(q, t)); yield; const d = Math.abs(Math.atan2(Math.sin(q.side! - a0), Math.cos(q.side! - a0))); low -= d < 0.6 ? 0.15 : 0; if (low > bs) { bs = low; best = q; } } if (best) { last.to = turn; shots.push(best); } }
  }
  return { shots, track: T };
}
/** The shot running at time `t`. */
export const shotAt = (shots: Shot[], t: number) => { let k = 0; while (k < shots.length - 1 && t >= shots[k].to) k++; return shots[k]; };
