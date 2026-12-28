import { L, type Bike } from '../physics/bike';
import { depths, limit, LIMITS, soften, stir, tame } from './joints';
import { touching, type Solid, type Solids } from './solids';
import { RUB, type Rub } from './wreck';

/** Rider joints. Positions match tools/blender/rider.py, in the bike's nominal frame. */
export const J = { pelvis: 0, waist: 1, chest: 2, neck: 3, top: 4, shL: 5, elL: 6, wrL: 7, hipL: 8, knL: 9, anL: 10, shR: 11, elR: 12, wrR: 13, hipR: 14, knR: 15, anR: 16 } as const;
export const NJ = 17;
type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a: V3) => Math.sqrt(dot(a, a)), unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Middle joint of a two-bone limb whose ends are known; `pole` says which way it bends. */
export function bend(a: V3, c: V3, la: number, lb: number, pole: V3): V3 {
  const ac = sub(c, a), D = Math.min(len(ac), la + lb - 1e-3), d = unit(ac), t = (la * la - lb * lb + D * D) / (2 * D), k = dot(pole, d), q = unit([pole[0] - d[0] * k, pole[1] - d[1] * k, pole[2] - d[2] * k]);
  return add(add(a, d, t), q, Math.sqrt(Math.max(1e-6, la * la - t * t)));
}
export const LEN = { upper: 0.305, fore: 0.275, thigh: 0.435, shin: 0.425 };
const N = { pelvis: [0.415, 0, 0.925], waist: [0.425, 0, 1.075], chest: [0.475, 0, 1.255], neck: [0.535, 0, 1.415], top: [0.575, 0, 1.665], sh: [0.512, 0.19, 1.355], wr: [0.985, 0.378, 1.142], hip: [0.43, 0.095, 0.905], an: [0.425, 0.235, 0.405] } as Record<string, V3>;
const side = (p: V3, s: number): V3 => [p[0], p[1] * s, p[2]];
export const POLE = { elbow: [0, 0.55, -0.8] as V3, knee: [1, 0.05, 0.1] as V3 };
/** Joints in the modelled pose, before the bike moves at all. */
export const REST: V3[] = (() => { const o: V3[] = [N.pelvis, N.waist, N.chest, N.neck, N.top]; for (const s of [1, -1]) { const sh = side(N.sh, s), wr = side(N.wr, s), h = side(N.hip, s), an = side(N.an, s); o.push(sh, bend(sh, wr, LEN.upper, LEN.fore, side(POLE.elbow, s)), wr, h, bend(h, an, LEN.thigh, LEN.shin, side(POLE.knee, s)), an); } return o; })();

/** Where the rider's joints are while riding: hands on the bars, feet on the pegs, body following the rider link. */
export function ridingJoints(b: Bike, hang: number, out = new Float64Array(NJ * 3)): Float64Array {
  const q = b.q[12], hz = 0.87, put = (i: number, p: V3) => { out[i * 3] = p[0]; out[i * 3 + 1] = p[1]; out[i * 3 + 2] = p[2]; };
  // f says how far up the back a joint is: the seat stays put, the shoulders move the full amount
  const torso = (p: V3, f: number): V3 => { const c = Math.cos(q * f), s = Math.sin(q * f), z = p[2] - hz, y = p[1]; return b.point(L.main, [p[0] + Math.abs(hang) * 0.25 * f, y * c - z * s + hang * (0.8 + 0.5 * f), hz + y * s + z * c - Math.abs(hang) * 0.18 * f]) as V3; };
  const dir = (p: V3): V3 => { const o = b.point(L.main, [0, 0, 0]) as V3; return sub(b.point(L.main, p) as V3, o); };
  put(0, torso(N.pelvis, 0)); put(1, torso(N.waist, 0.4)); put(2, torso(N.chest, 1)); put(3, torso(N.neck, 1)); put(4, torso(N.top, 1));
  for (const s of [1, -1]) {
    const o = s > 0 ? 5 : 11, sh = torso(side(N.sh, s), 1), wr = b.point(L.steer, side(N.wr, s)) as V3, h = torso(side(N.hip, s), 0), an = b.point(L.main, side(N.an, s)) as V3, out_ = Math.max(0, hang * s) * 5;
    put(o, sh); put(o + 1, bend(sh, wr, LEN.upper, LEN.fore, dir([0, 0.55 * s, -0.8 + out_ * 0.3]))); put(o + 2, wr); put(o + 3, h); put(o + 4, bend(h, an, LEN.thigh, LEN.shin, dir([1, (0.05 + out_) * s, 0.1]))); put(o + 5, an);
  }
  return out;
}

type Stick = [number, number, number, number]; // joints a and b, rest length, 0 = fixed length, 1 = no shorter than
const D0 = (a: number, b: number) => len(sub(REST[a], REST[b]));
const STICKS: Stick[] = (() => {
  const s: Stick[] = [], fix = (a: number, b: number) => s.push([a, b, D0(a, b), 0]), min = (a: number, b: number, l: number) => s.push([a, b, l, 1]);
  fix(0, 1); fix(1, 2); fix(2, 3); fix(3, 4); min(0, 2, D0(0, 2) * 0.86); min(4, 2, D0(4, 2) * 0.86); min(4, 1, 0.42);
  for (const o of [5, 11]) { fix(2, o); fix(3, o); s.push([o, o + 1, LEN.upper, 0], [o + 1, o + 2, LEN.fore, 0], [o + 3, o + 4, LEN.thigh, 0], [o + 4, o + 5, LEN.shin, 0]); fix(0, o + 3); fix(1, o + 3); min(o, o + 2, 0.22); min(o + 3, o + 5, 0.36); min(2, o + 4, 0.36); min(4, o, D0(4, o) * 0.72); min(2, o + 2, 0.24); min(0, o + 5, 0.42); }
  fix(5, 11); fix(8, 14); min(5, 14, D0(5, 14) * 0.88); min(11, 8, D0(11, 8) * 0.88); min(9, 15, 0.16); min(10, 16, 0.14); return s;
})();
/** Pull every bone back to its length once. */
function bones(x: Float64Array) { for (const [a, c, l, kind] of STICKS) { const p = a * 3, q = c * 3, dx = x[q] - x[p], dy = x[q + 1] - x[p + 1], dz = x[q + 2] - x[p + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; if (kind && d >= l) continue; const k = ((d - l) / d) * 0.5; x[p] += dx * k; x[p + 1] += dy * k; x[p + 2] += dz * k; x[q] -= dx * k; x[q + 1] -= dy * k; x[q + 2] -= dz * k; } }
/** A fallen rider sliding down a slope slower than this counts as lying still [m/s]. */
const CREEP = 0.05;
const RAD = [0.14, 0.13, 0.14, 0.09, 0.13, 0.08, 0.06, 0.05, 0.11, 0.075, 0.07, 0.08, 0.06, 0.05, 0.11, 0.075, 0.07];

/** The rider after coming off: joints held by fixed-length bones, sliding on the road with cloth-on-asphalt friction. */
export class Ragdoll {
  /** Things by the road that stop the rider too */ solids: Solids | null = null; private near = new Set<Solid>(); private at = [1e9, 1e9];
  x: Float64Array; private o: Float64Array; private fix = new Float64Array(NJ * 3); private deep = new Float64Array(LIMITS); private acc = 0; /** Seconds since any part of the body last got anywhere: a tremble on the spot does not count, nor does creeping down a slope. */ still = 0; private spot = new Float64Array(NJ * 3).fill(1e9); private sag = new Float64Array(NJ * 3);
  constructor(x: Float64Array, b: Bike, private height: (x: number, y: number) => number, thrown: boolean, private mu: number) {
    this.x = x; this.o = new Float64Array(x.length); const h = 0.002, u = b.u;
    for (let i = 0; i < NJ; i++) { const rx = x[i * 3] - b.pos[0], ry = x[i * 3 + 1] - b.pos[1], rz = x[i * 3 + 2] - b.pos[2]; let vx = u[0] + u[4] * rz - u[5] * ry, vy = u[1] + u[5] * rx - u[3] * rz, vz = u[2] + u[3] * ry - u[4] * rx; if (thrown) vz += 1.6 + rz; this.o[i * 3] = x[i * 3] - vx * h; this.o[i * 3 + 1] = x[i * 3 + 1] - vy * h; this.o[i * 3 + 2] = x[i * 3 + 2] - vz * h; }
  }
  /** Joints sliding along the ground. */
  rubs(out: Rub[], soft: (x: number, y: number) => boolean) { const { x, o } = this; for (const i of [J.pelvis, J.chest, J.top, J.knL, J.knR, J.elL, J.elR]) { const p = i * 3, vx = (x[p] - o[p]) / 0.002, vy = (x[p + 1] - o[p + 1]) / 0.002; if (Math.hypot(vx, vy) < 1.5) continue; const z = this.height(x[p], x[p + 1]); if (x[p + 2] - z < RAD[i] + 0.03) out.push({ k: RUB.rider + i, x: x[p], y: x[p + 1], z, vx, vy, gx: 0, gy: 0, force: 150, soft: soft(x[p], x[p + 1]), metal: false, up: 0 }); } }
  tick(dt: number, b: Bike) {
    this.acc += dt; const h = 0.002; if (this.acc < h) return; this.acc -= h; const { x, o } = this, R = b.R;
    // A pose past a joint's limit is put right in the last step's position too, so that it never adds speed.
    if (depths(x, this.deep).some((d) => d > 1e-4)) { const y = this.fix; y.set(x); for (let it = 0; it < 4; it++) { limit(y, 0.3, 0.001); bones(y); } for (let i = 0; i < NJ * 3; i++) { const d = Math.max(-0.004, Math.min(0.004, y[i] - x[i])); x[i] += d; o[i] += d; } depths(x, this.deep); }
    for (let i = 0; i < NJ * 3; i++) { const v = (x[i] - o[i]) * 0.9996; o[i] = x[i]; x[i] += v + (i % 3 === 2 ? -9.81 * h * h : 0); }
    const e = stir(x, o); for (let it = 0; it < 7; it++) { if (it % 2 === 0) limit(x, 0.5, 0.01, this.deep); bones(x); }
    tame(x, o, e); soften(x, o, 0.03);
    if (this.solids) { if (Math.hypot(x[0] - this.at[0], x[1] - this.at[1]) > 1) { this.solids.near(x[0], x[1], this.near); this.at = [x[0], x[1]]; } if (this.near.size) for (let i = 0; i < NJ; i++) { const p = i * 3; touching(this.near, x[p], x[p + 1], x[p + 2], RAD[i], x[0], x[1], (_, q) => { const e = Math.min(q.pen, 0.02); x[p] += q.nx * e; x[p + 1] += q.ny * e; const vx = x[p] - o[p], vy = x[p + 1] - o[p + 1], vn = vx * q.nx + vy * q.ny; o[p] = x[p] - (vx - q.nx * vn) * 0.985 - q.nx * vn * 0.1; o[p + 1] = x[p + 1] - (vy - q.ny * vn) * 0.985 - q.ny * vn * 0.1; }); } }
    let lying = 0; for (let i = 0; i < NJ; i++) {
      const p = i * 3; // keep clear of the bike: treat it as a box around the engine and tank
      const rx = x[p] - b.pos[0], ry = x[p + 1] - b.pos[1], rz = x[p + 2] - b.pos[2], lx = R[0] * rx + R[3] * ry + R[6] * rz, ly = R[1] * rx + R[4] * ry + R[7] * rz, lz = R[2] * rx + R[5] * ry + R[8] * rz;
      if (lx > -0.95 && lx < 0.75 && Math.abs(ly) < 0.2 && lz > -0.4 && lz < 0.22) { const s = ly >= 0 ? 1 : -1, e = Math.min(0.006, 0.2 - Math.abs(ly)) * s; x[p] += R[1] * e; x[p + 1] += R[4] * e; x[p + 2] += R[7] * e; }
      const z = this.height(x[p], x[p + 1]) + RAD[i], pen = z - x[p + 2]; if (pen <= 0) continue; lying++;
      const g = 0.25, nx = -(this.height(x[p] + g, x[p + 1]) - this.height(x[p] - g, x[p + 1])) / (2 * g), ny = -(this.height(x[p], x[p + 1] + g) - this.height(x[p], x[p + 1] - g)) / (2 * g), n = Math.hypot(nx, ny, 1), push = pen / n; x[p] += (nx / n) * push; x[p + 1] += (ny / n) * push; x[p + 2] += push / n;
      const tx = x[p] - o[p], ty = x[p + 1] - o[p + 1], tz = x[p + 2] - o[p + 2], vn = (tx * nx + ty * ny + tz) / n, sx = tx - (vn * nx) / n, sy = ty - (vn * ny) / n, sz = tz - vn / n, sl = Math.hypot(sx, sy, sz); if (sl > 1e-9) { const f = Math.min(1, ((sl < 0.12 * h ? 4 : 1) /* what lies still on the ground sticks to it better, also on a slope */ * this.mu * push) / sl); x[p] -= sx * f; x[p + 1] -= sy * f; x[p + 2] -= sz * f; }
      if (vn > 0) { o[p] += (vn * nx) / n * 0.85; o[p + 1] += (vn * ny) / n * 0.85; o[p + 2] += (vn / n) * 0.85; } // little bounce
    }
    // A body lying down does not tremble: take out what is quicker than its slow sagging and sliding.
    let fast = 0, far = 0; for (let p = 0; p < NJ * 3; p += 3) { fast = Math.max(fast, Math.hypot(x[p] - o[p], x[p + 1] - o[p + 1], x[p + 2] - o[p + 2])); far = Math.max(far, Math.hypot(x[p] - this.spot[p], x[p + 1] - this.spot[p + 1], x[p + 2] - this.spot[p + 2])); }
    const calm = lying > 3 && fast < 1 * h, g = this.sag; for (let i = 0; i < NJ * 3; i++) { const v = x[i] - o[i]; g[i] += (v - g[i]) * 0.04; if (calm) o[i] += (v - g[i]) * 0.2; }
    if (far > 0.03 + CREEP * this.still) { this.spot.set(x); this.still = 0; } else this.still += h;
  }
}
