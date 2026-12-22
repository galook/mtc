import { gripOf, tyreFactor, type Conditions, type Material } from '../physics/conditions';
import type { Surface, SurfaceSample } from '../physics/surface';
import { nearest, type Nearest, type RoadPath } from './road';

export type HeightFn = (x: number, y: number) => number;
const N = 8192, STEP = 0.12;
/** How bumpy the road is, 1 for an ordinary worn road. Cobbles double it. */
export const roughness = (c: Conditions) => c.roughness * (c.surface === 'sett' ? 2 : 1);

/** Road plus the ground beside it, with bumps, patches and speed-dependent grip. */
export class RoadSurface implements Surface {
  private near: Nearest = { i: 0, t: 0, d: 0, dist: 0 }; private hint = -1;
  private bumps: Float32Array[]; private tf = 1; private wet = 0; private cache = new Map<Material, [number, number, number]>();
  constructor(public road: RoadPath, public ground: HeightFn, public c: Conditions) {
    // Rolling-road noise: amplitude falls with frequency roughly as in ISO 8608.
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    this.bumps = [0, 1].map(() => { const a = new Float32Array(N); for (let w = 0; w < 46; w++) { const lam = 0.6 * Math.pow(28 / 0.6, w / 45), cyc = Math.max(1, Math.round((N * STEP) / lam)), ph = rnd() * 6.283, amp = 0.00042 * Math.pow(lam, 0.85); for (let i = 0; i < N; i++) a[i] += amp * Math.sin((6.283185 * cyc * i) / N + ph); } return a; });
    this.refresh();
  }
  refresh() { this.wet = Math.min(1, this.c.water / 0.4); this.tf = tyreFactor(this.c, this.wet); this.cache.clear(); this.hint = -1; }
  bump(s: number, d: number): number { const f = (s / STEP) % N, i = f | 0, t = f - i, j = (i + 1) % N, m = Math.max(0, Math.min(1, d / 5 + 0.5)); const a = this.bumps[0], b = this.bumps[1]; return ((a[i] + (a[j] - a[i]) * t) * (1 - m) + (b[i] + (b[j] - b[i]) * t) * m) * roughness(this.c); }
  at(i: number) { this.hint = i; }
  /** Height on the road plane, without bumps. */
  roadZ(i: number, t: number, d: number): number { const r = this.road; return r.z[i] + (r.z[i + 1] - r.z[i]) * t + d * (r.bank[i] + (r.bank[i + 1] - r.bank[i]) * t) * this.c.bankScale; }
  height(x: number, y: number, hint = -1): number {
    const r = this.road, n = nearest(r, x, y, hint, this.near), a = Math.abs(n.d), h = r.hw[n.i];
    if (n.dist > h + 8) return this.ground(x, y);
    const d = Math.max(-h - 0.6, Math.min(h + 0.6, n.d)), zr = this.roadZ(n.i, n.t, d);
    if (a <= h) return zr + this.bump((n.i + n.t) * r.ds, n.d);
    const e = Math.max(0, n.dist - h), k = Math.max(0, Math.min(1, (e - 0.8) / 5)), g = this.ground(x, y);
    return zr - Math.min(0.06, e * 0.12) + (g - zr) * k * k * (3 - 2 * k);
  }
  private grip(m: Material, v: number): [number, number] {
    const c = this.cache.get(m); if (c && Math.abs(c[2] - v) < 0.3) return [c[0], c[1]];
    const g = gripOf(m, this.c, v, this.tf, this.wet); this.cache.set(m, [g[0], g[1], v]); return g;
  }
  onRoad(x: number, y: number): boolean { const n = nearest(this.road, x, y, -1, { i: 0, t: 0, d: 0, dist: 0 }); return n.dist <= this.road.hw[n.i] + 0.1; }
  materialAt(s: number, d: number): Material {
    const h = this.road.hw[Math.max(0, Math.min(this.road.n - 1, Math.round(s / this.road.ds)))], a = Math.abs(d);
    if (a > h) return a < h + 0.7 ? 'gravel' : 'grass';
    for (const p of this.c.patches) { const u = (s - p.s) / (p.length / 2), w = (d - p.d) / (p.width / 2); if (u * u + w * w < 1) return p.material; }
    if (this.c.surface !== 'gravel' && this.c.surface !== 'sett' && ((this.road.centre !== false && a < 0.06 && h > 2.4 && s % 9 < 3) || (this.road.edge !== false && Math.abs(a - (h - 0.22)) < 0.06))) return 'paint';
    return this.c.surface;
  }
  sample(x: number, y: number, v: number, o: SurfaceSample): SurfaceSample {
    const r = this.road; let n = nearest(r, x, y, this.hint, this.near); if (n.dist > 14) n = nearest(r, x, y, -1, this.near); this.hint = n.i;
    const e = 0.18, z = this.height(x, y, n.i), i = n.i, s = (i + n.t) * r.ds, d = n.d;
    const zx = this.height(x + e, y, i) - this.height(x - e, y, i), zy = this.height(x, y + e, i) - this.height(x, y - e, i);
    const nx = -zx / (2 * e), ny = -zy / (2 * e), l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
    o.z = z; o.nx = nx * l; o.ny = ny * l; o.nz = l; const [p, q] = this.grip(this.materialAt(s, d), v); o.peak = p; o.slide = q; o.onRoad = Math.abs(d) <= r.hw[i]; return o;
  }
}
