import { L, type Bike } from '../physics/bike';
import { inside, type Knock, type Solid, type Solids } from './solids';

type V3 = [number, number, number];
/** A part of the bike that can snap off: which link carries it, its box in the bike's nominal frame, and how much abuse it takes. */
export interface Piece { name: string; link: number; c: V3; h: V3; mass: number; hold: number; /** Hard points whose knocks reach it */ near: number[]; made: ShardKind }
export type ShardKind = 'plastic' | 'paint' | 'glass' | 'amber' | 'stone' | 'dirt';

// Hard points of r1200gs(): 0 peg, 1-2 cylinder, 3 bar end, 4 tank side, 5 tail side on the left, 6-11 the same on the right, 12 nose, 13 tail
const pair = (name: string, link: number, c: V3, h: V3, mass: number, hold: number, near: number[], made: ShardKind): Piece[] => [1, -1].map((s) => ({ name: name + (s > 0 ? 'L' : 'R'), link, c: [c[0], c[1] * s, c[2]], h, mass, hold, near: near.map((k) => (s > 0 ? k : k + 6)), made }));
export const PIECES: Piece[] = [
  ...pair('mirror', L.steer, [1.095, 0.38, 1.22], [0.03, 0.1, 0.1], 0.35, 0.4, [3], 'glass'),
  ...pair('lever', L.steer, [1.11, 0.37, 1.105], [0.02, 0.07, 0.015], 0.12, 1.5, [3], 'plastic'),
  ...pair('blinker', L.main, [1.23, 0.205, 0.875], [0.03, 0.045, 0.015], 0.08, 0.7, [4], 'amber'),
  ...pair('panel', L.main, [0.975, 0.15, 0.915], [0.325, 0.07, 0.095], 1.1, 1.9, [4], 'paint'),
  ...pair('flank', L.main, [0.975, 0.16, 0.81], [0.325, 0.06, 0.09], 0.9, 2.4, [4], 'plastic'),
  { name: 'screen', link: L.main, c: [1.285, 0, 1.19], h: [0.105, 0.15, 0.18], mass: 0.9, hold: 2.1, near: [3, 9, 12], made: 'glass' },
  { name: 'beak', link: L.main, c: [1.495, 0, 0.865], h: [0.225, 0.11, 0.065], mass: 0.8, hold: 2.2, near: [4, 10, 12], made: 'paint' },
  { name: 'plate', link: L.main, c: [-0.395, 0, 0.68], h: [0.11, 0.09, 0.13], mass: 0.5, hold: 1.7, near: [5, 11, 13], made: 'plastic' },
  { name: 'fender', link: L.fork, c: [1.51, 0, 0.575], h: [0.3, 0.07, 0.1], mass: 0.7, hold: 3, near: [12], made: 'plastic' },
];
/** Numbers kept per piece and moment: position, rotation, and 1 once it is off. */
export const PN = 8;

/** A chip of something, thrown and bouncing. Its whole flight is worked out when it is made, so any moment can be looked up. */
export interface Shard { t: number; kind: ShardKind; size: number; spin: V3; rate: number; /** t, position and velocity at the start of each hop; the last one is the slide to rest */ path: number[] }
/** One hard knock against the ground. */
export interface Burst { t: number; x: number; y: number; z: number; vx: number; vy: number; /** 0..1 */ power: number; soft: boolean; metal: boolean; up?: number }
/** Something rubbing along the ground at one moment. `k`: 0-19 hard point, 20 front tyre, 21 rear tyre, 30 and up rider joint, 50 and up loose piece. */
export interface Rub { k: number; x: number; y: number; z: number; vx: number; vy: number; /** Slope of the ground */ gx: number; gy: number; force: number; soft: boolean; metal: boolean; /** Height above the ground */ up: number }
/** Contacts with things beside the road use 14 to 19. */
export const RUB = { wall: 14, tyre: 20, rider: 30, piece: 50 } as const;

const G = 9.81, STEP = 0.002, MAX = 460, SLIDE = 0.12;
interface Body { off: boolean; p: V3; q: [number, number, number, number]; v: V3; w: V3; hurt: number; hold: number; still: number; touch: boolean }
const turn = (q: number[], a: ArrayLike<number>): V3 => { const [w, x, y, z] = q, tx = 2 * (y * a[2] - z * a[1]), ty = 2 * (z * a[0] - x * a[2]), tz = 2 * (x * a[1] - y * a[0]); return [a[0] + w * tx + y * tz - z * ty, a[1] + w * ty + z * tx - x * tz, a[2] + w * tz + x * ty - y * tx]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Rotation matrix (row by row, nine numbers from `o`) to a quaternion. */
function quat(R: ArrayLike<number>, o: number): [number, number, number, number] {
  const m = (i: number) => R[o + i], t = m(0) + m(4) + m(8); let q: [number, number, number, number];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [s / 4, (m(7) - m(5)) / s, (m(2) - m(6)) / s, (m(3) - m(1)) / s]; }
  else if (m(0) > m(4) && m(0) > m(8)) { const s = Math.sqrt(1 + m(0) - m(4) - m(8)) * 2; q = [(m(7) - m(5)) / s, s / 4, (m(1) + m(3)) / s, (m(2) + m(6)) / s]; }
  else if (m(4) > m(8)) { const s = Math.sqrt(1 + m(4) - m(0) - m(8)) * 2; q = [(m(2) - m(6)) / s, (m(1) + m(3)) / s, s / 4, (m(5) + m(7)) / s]; }
  else { const s = Math.sqrt(1 + m(8) - m(0) - m(4)) * 2; q = [(m(3) - m(1)) / s, (m(2) + m(6)) / s, (m(5) + m(7)) / s, s / 4]; }
  return q;
}

/** What a fall does to the bike: knocks add up until parts let go, then they tumble on their own. The bike's own motion is not changed by it. */
export class Wreck {
  solids: Solids | null = null; private near = new Set<Solid>(); private wall = -9;
  shards: Shard[] = []; bursts: Burst[] = []; bodies: Body[]; private acc = 0; private last = new Float64Array(20).fill(-9); private clod = 0; private seed: number;
  constructor(private ground: (x: number, y: number) => number, private soft: (x: number, y: number) => boolean, seed: number) {
    this.seed = 1 + (Math.abs(Math.round(seed * 1000)) % 2147483000); for (let i = 0; i < 4; i++) this.rnd();
    this.bodies = PIECES.map((p) => ({ off: false, p: [0, 0, 0], q: [1, 0, 0, 0], v: [0, 0, 0], w: [0, 0, 0], hurt: 0, hold: p.hold * (0.75 + 0.5 * this.rnd()), still: 0, touch: false }));
  }
  get lost() { return this.bodies.reduce((a, b) => a + (b.off ? 1 : 0), 0); }
  private rnd() { return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647; }
  private pm(k: number) { return (this.rnd() * 2 - 1) * k; }
  private slope(x: number, y: number): [number, number] { const e = 0.2; return [(this.ground(x + e, y) - this.ground(x - e, y)) / (2 * e), (this.ground(x, y + e) - this.ground(x, y - e)) / (2 * e)]; }

  tick(h: number, t: number, b: Bike, walls: Knock[] = []) {
    this.acc += h; if (this.acc < STEP - 1e-9) return; const dt = this.acc; this.acc = 0;
    // knocks and scraping on the bike's hard points
    const T = b.touch; let shock = 0; const bite: number[] = [];
    for (let k = 0; k < b.p.hard.length; k++) {
      const o = k * 8, N = T[o]; bite.push(0); if (N < 60) continue; const down = Math.max(0, -T[o + 1]), vx = T[o + 2], vy = T[o + 3], sl = Math.hypot(vx, vy), soft = !T[o + 7], first = t - this.last[k] > 0.12; this.last[k] = t;
      bite[k] = dt * Math.min(3, N / 2200) * Math.min(1.6, sl / 9);
      if (first && down > 0.7) {
        const x = b.point(b.p.hard[k].link, b.p.hard[k].p), power = Math.min(1, down / 6 + sl / 70), metal = b.p.hard[k].kind !== 'body'; bite[k] += down * (0.08 + sl * 0.009); shock = Math.max(shock, down * Math.min(1.5, 0.3 + sl / 20));
        if (!this.bursts.some((q) => t - q.t < 0.05 && Math.hypot(q.x - x[0], q.y - x[1]) < 0.4)) { this.bursts.push({ t, x: x[0], y: x[1], z: x[2], vx, vy, power, soft, metal }); this.spray(t, x, vx, vy, soft ? 'dirt' : 'stone', Math.round((soft ? 16 : 7) * (0.4 + power)), 1 + down * 0.5); }
      }
      if (soft && sl > 3 && (this.clod += dt * Math.min(70, sl * 5)) > 1) { this.clod = 0; const x = b.point(b.p.hard[k].link, b.p.hard[k].p); if (this.shards.length < MAX - 180) this.spray(t, x, vx * 0.8, vy * 0.8, 'dirt', 1, 1.6); }
    }
    // running into a rail, a stone or a tree
    for (const w of walls) {
      const first = t - this.wall > 0.15, sl = Math.hypot(w.vx, w.vy); this.wall = t; for (let k = 0; k < bite.length; k++) { const x = b.point(b.p.hard[k].link, b.p.hard[k].p); if (Math.hypot(x[0] - w.x, x[1] - w.y) < 0.5) bite[k] += dt * Math.min(5, w.force / 2500) * (0.5 + Math.min(1.5, sl / 9)); }
      if (first && w.into > 1.5) { shock = Math.max(shock, w.into * 1.5); this.bursts.push({ t, x: w.x, y: w.y, z: w.z, vx: w.vx, vy: w.vy, power: Math.min(1, 0.25 + w.into / 9), soft: w.what === 'tree', metal: w.what === 'guardrail', up: w.up }); this.spray(t, [w.x, w.y, w.z], w.vx * 0.6, w.vy * 0.6, w.what === 'stone' ? 'stone' : w.what === 'tree' ? 'dirt' : 'plastic', 14, 2); }
    }
    PIECES.forEach((d, i) => {
      const q = this.bodies[i]; if (q.off) return this.move(q, d, dt);
      for (const k of d.near) q.hurt += bite[k] ?? 0; q.hurt += Math.max(0, shock - 1.6) * 0.1;
      const c = b.point(d.link, d.c) as V3, z = this.ground(c[0], c[1]); if (c[2] - z < 0.42) { // low enough for the part itself to reach the road
        const r = d.link * 9, R = b.R, reach = Math.abs(R[r + 6]) * d.h[0] + Math.abs(R[r + 7]) * d.h[1] + Math.abs(R[r + 8]) * d.h[2], v = this.speed(b, d.link, c), sl = Math.hypot(v[0], v[1]); if (c[2] - reach < z && sl > 1) q.hurt += dt * Math.max(0, sl - 2) * 0.32; }
      if (q.hurt > q.hold) this.snap(i, t, b, c);
    });
  }
  /** Velocity of a point carried by one of the bike's links. */
  private speed(b: Bike, l: number, x: V3): V3 { const o = l * 3, W = b.W, r: V3 = [x[0] - b.P[o], x[1] - b.P[o + 1], x[2] - b.P[o + 2]], c = cross([W[o], W[o + 1], W[o + 2]], r); return [b.V[o] + c[0], b.V[o + 1] + c[1], b.V[o + 2] + c[2]]; }
  private snap(i: number, t: number, b: Bike, c: V3) {
    const d = PIECES[i], q = this.bodies[i], o = d.link * 3, v = this.speed(b, d.link, c), sl = Math.hypot(v[0], v[1]), out = turn(quat(b.R, d.link * 9), [d.c[0] > 1.2 ? 0.7 : d.c[0] < 0 ? -0.7 : 0, Math.sign(d.c[1]), 0.4]); q.off = true; q.p = c; q.q = quat(b.R, d.link * 9);
    // flung away from the bike and upwards, harder when it was going faster
    const kick = 0.6 + sl * 0.07 + this.rnd() * 0.8, f = 0.72 + this.rnd() * 0.36; q.v = [v[0] * f + out[0] * kick + this.pm(0.5), v[1] * f + out[1] * kick + this.pm(0.5), Math.max(0, v[2]) + Math.max(0, out[2]) * kick + 0.9 + this.rnd() * (0.8 + sl * 0.09)];
    const spin = 4 + sl * 0.7; q.w = [b.W[o] + this.pm(spin), b.W[o + 1] + this.pm(spin), b.W[o + 2] + this.pm(spin)];
    this.spray(t, c, v[0], v[1], d.made, d.made === 'glass' ? 18 : d.mass > 0.6 ? 12 : 6, 1.8);
  }
  private spray(t: number, x: ArrayLike<number>, vx: number, vy: number, kind: ShardKind, n: number, lift: number) {
    for (let i = 0; i < n && this.shards.length < MAX; i++) { const f = 0.25 + this.rnd() * 0.75, s = kind === 'dirt' ? 0.02 + this.rnd() ** 2 * 0.055 : kind === 'stone' ? 0.008 + this.rnd() * 0.014 : 0.012 + this.rnd() ** 2 * 0.04; this.shard(t, x[0] + this.pm(0.08), x[1] + this.pm(0.08), x[2] + 0.02 + this.rnd() * 0.06, vx * f + this.pm(1.5), vy * f + this.pm(1.5), 0.4 + this.rnd() * 1.5 * lift, kind, s); }
  }
  /** Nothing that broke off is still moving near any of these places. A mirror bouncing on down a mountainside is out of the picture. */
  calm(near: ArrayLike<number>[]) { return this.bodies.every((q) => !q.off || q.still > 0.25 || near.every((c) => Math.hypot(q.p[0] - c[0], q.p[1] - c[1]) > 25)); }
  /** Follow one chip through its hops until it lies still. */
  private shard(t0: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, kind: ShardKind, size: number) {
    const path: number[] = [], rest = size * 0.35, soft = this.soft(x, y); let t = t0, g = this.ground(x, y) + rest; if (z < g) z = g;
    for (let hop = 0; hop < 4; hop++) {
      let s = 0.02; for (let i = 0; i < 4; i++) { s = Math.max(0.02, (vz + Math.sqrt(Math.max(0, vz * vz + 2 * G * (z - g)))) / G); g = this.ground(x + vx * s, y + vy * s) + rest; }
      path.push(t, x, y, z, vx, vy, vz); t += s; x += vx * s; y += vy * s; z = g; vz = (G * s - vz) * (soft || kind === 'dirt' ? 0.12 : 0.2 + this.rnd() * 0.2); const f = soft || kind === 'dirt' ? 0.35 : 0.62; vx *= f; vy *= f; if (vz < 0.35) break;
    }
    const ex = x + vx * SLIDE, ey = y + vy * SLIDE; path.push(t, x, y, z, vx, vy, (this.ground(ex, ey) + rest - z) / SLIDE);
    this.shards.push({ t: t0, kind, size, spin: [this.pm(1), this.pm(1), this.pm(1)], rate: 6 + this.rnd() * 26, path });
  }

  /** One step of a loose piece: a box falling, bouncing and sliding on the ground under it. */
  private move(q: Body, d: Piece, dt: number) {
    if (q.still > 0.25) return; const { p, v, w } = q, m = d.mass, [a, b, c] = d.h, I: V3 = [(m * (b * b + c * c)) / 3, (m * (a * a + c * c)) / 3, (m * (a * a + b * b)) / 3].map((x) => Math.max(x, m * 0.0012)) as V3;
    v[2] -= G * dt; for (let k = 0; k < 3; k++) { v[k] *= 1 - 0.12 * dt; w[k] *= 1 - 0.8 * dt; }
    const back = [q.q[0], -q.q[1], -q.q[2], -q.q[3]], spun = (x: V3): V3 => { const l = turn(back, x); return turn(q.q, [l[0] / I[0], l[1] / I[1], l[2] / I[2]]); };
    const far = Math.hypot(a, b, c), gz = this.ground(p[0], p[1]); q.touch = false;
    if (p[2] - gz < far + 0.1) {
      const [gx, gy] = this.slope(p[0], p[1]), l = 1 / Math.hypot(gx, gy, 1), n: V3 = [-gx * l, -gy * l, l], mu = this.soft(p[0], p[1]) ? 0.8 : 0.5, bounce = mu > 0.6 ? 0.1 : 0.32; let deep = 0;
      for (let i = 0; i < 8; i++) {
        const r = turn(q.q, [i & 1 ? a : -a, i & 2 ? b : -b, i & 4 ? c : -c]), pen = -((p[0] + r[0] - p[0]) * n[0] + (p[1] + r[1] - p[1]) * n[1] + (p[2] + r[2] - gz) * n[2]); if (pen <= 0) continue; deep = Math.max(deep, pen); q.touch = true;
        const at = (): V3 => { const s = cross(w, r); return [v[0] + s[0], v[1] + s[1], v[2] + s[2]]; }, push = (j: number, e: V3) => { const s = spun(cross(r, e)); for (let k = 0; k < 3; k++) { v[k] += (e[k] * j) / m; w[k] += s[k] * j; } }, ease = (e: V3) => 1 / m + dot(cross(spun(cross(r, e)), r), e);
        const vn = dot(at(), n); if (vn >= 0) continue; const j = (-(1 + (vn < -0.7 ? bounce : 0)) * vn) / ease(n); push(j, n);
        const u = at(), un = dot(u, n), s: V3 = [u[0] - un * n[0], u[1] - un * n[1], u[2] - un * n[2]], sl = Math.hypot(...s); if (sl > 1e-4) { const e: V3 = [-s[0] / sl, -s[1] / sl, -s[2] / sl]; push(Math.min(mu * j, sl / ease(e)), e); }
      }
      if (deep > 0.002) for (let k = 0; k < 3; k++) p[k] += n[k] * (deep - 0.002) * 0.25;
    }
    if (this.solids) for (const s of this.solids.near(p[0], p[1], this.near)) { const o = inside(s, p[0], p[1], p[2], Math.min(b, c) + 0.02, p[0], p[1]); if (!o) continue; const vn = v[0] * o.nx + v[1] * o.ny; if (vn < 0) { v[0] -= o.nx * vn * 1.3; v[1] -= o.ny * vn * 1.3; } p[0] += o.nx * Math.min(0.02, o.pen); p[1] += o.ny * Math.min(0.02, o.pen); }
    for (let k = 0; k < 3; k++) p[k] += v[k] * dt; const [A, B, C, D] = q.q, x = w[0] * dt * 0.5, y = w[1] * dt * 0.5, z = w[2] * dt * 0.5; q.q = [A - x * B - y * C - z * D, B + x * A + y * D - z * C, C + y * A + z * B - x * D, D + z * A + x * C - y * B]; const u = 1 / Math.hypot(...q.q); for (let k = 0; k < 4; k++) q.q[k] *= u;
    if (q.touch) for (let k = 0; k < 3; k++) w[k] *= 1 - 3 * dt; // loose bits flex and rattle to rest instead of rocking for ever
    // Real parts are bent and catch on the ground when they are slow, where a straight box would roll on like a pencil. How far a part still turns counts by its size: a thin lever's spin moves next to nothing.
    const l = turn([q.q[0], -q.q[1], -q.q[2], -q.q[3]], w), slow = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] + (l[0] * l[0] * I[0] + l[1] * l[1] * I[1] + l[2] * l[2] * I[2]) / m; if (q.touch && slow < 0.25) for (let k = 0; k < 3; k++) { v[k] *= 1 - 10 * dt; w[k] *= 1 - 10 * dt; }
    q.still = q.touch && slow < 0.0225 ? q.still + dt : 0;
  }

  /** Where every piece is now, for the recording. */
  state(): Float32Array { const o = new Float32Array(PIECES.length * PN); this.bodies.forEach((q, i) => q.off && o.set([...q.p, ...q.q, 1], i * PN)); return o; }
  /** Loose pieces sliding fast enough to leave a scratch. */
  rubs(out: Rub[]) { this.bodies.forEach((q, i) => { const s = Math.hypot(q.v[0], q.v[1]); if (q.off && q.touch && s > 1.2) { const [gx, gy] = this.slope(q.p[0], q.p[1]); out.push({ k: RUB.piece + i, x: q.p[0], y: q.p[1], z: this.ground(q.p[0], q.p[1]), vx: q.v[0], vy: q.v[1], gx, gy, force: 60, soft: this.soft(q.p[0], q.p[1]), metal: false, up: 0 }); } }); }
}
/** Position of a chip at time `t`, into `o`. Returns how long it has been turning, or -1 before it exists. */
export function shardAt(s: Shard, t: number, o: number[]): number {
  if (t < s.t) return -1; const p = s.path, n = p.length / 7; let i = n - 1; while (i > 0 && p[i * 7] > t) i--; const k = i * 7, d = t - p[k];
  if (i === n - 1) { const f = SLIDE * (1 - Math.exp(-d / SLIDE)); o[0] = p[k + 1] + p[k + 4] * f; o[1] = p[k + 2] + p[k + 5] * f; o[2] = p[k + 3] + p[k + 6] * f; return p[k] - s.t + f; }
  o[0] = p[k + 1] + p[k + 4] * d; o[1] = p[k + 2] + p[k + 5] * d; o[2] = p[k + 3] + p[k + 6] * d - 0.5 * G * d * d; return t - s.t;
}
/** How hard the picture should shake at time `t`: every knock rings for a moment. */
export const shakeAt = (b: Burst[], t: number) => { let a = 0; for (const q of b) if (t >= q.t && t - q.t < 1) a += q.power * Math.exp(-(t - q.t) * 7); return Math.min(1, a); };
