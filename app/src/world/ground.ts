import type { Conditions } from '../physics/conditions';
import type { Dem } from './geo';
import { nearest, type Nearest, type RoadPath } from './road';
import { RoadSurface } from './surface';

/** Terrain height on a regular grid, smoothed with a cubic B-spline so the lidar pixels do not show. */
export class Raster {
  data: Float32Array; n: number;
  constructor(public half: number, public step: number, f: (x: number, y: number) => number) { this.n = Math.round((2 * half) / step) + 1; this.data = new Float32Array(this.n * this.n); for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) this.data[j * this.n + i] = f(-half + i * step, -half + j * step); }
  blur() { const { n, data } = this, t = new Float32Array(n); for (const [a, b] of [[1, n], [n, 1]]) for (let k = 0; k < n; k++) { for (let i = 0; i < n; i++) t[i] = data[k * b + i * a]; for (let i = 0; i < n; i++) data[k * b + i * a] = (t[Math.max(0, i - 1)] + 4 * t[i] + t[Math.min(n - 1, i + 1)]) / 6; } return this; }
  at(x: number, y: number): number { const n = this.n, u = Math.max(0, Math.min(n - 1.001, (x + this.half) / this.step)), v = Math.max(0, Math.min(n - 1.001, (y + this.half) / this.step)), i = u | 0, j = v | 0, a = u - i, b = v - j, d = this.data, k = j * n + i; return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + n] * (1 - a) + d[k + n + 1] * a) * b; }
}
/** For each cell, the closest sample of any of the given roads within `reach` metres. */
export class RoadIndex {
  readonly n: number; road: Int16Array; at: Int32Array; dist: Float32Array;
  constructor(public roads: RoadPath[], public half: number, public step: number, reach: number) {
    const n = (this.n = Math.ceil((2 * half) / step)); this.road = new Int16Array(n * n).fill(-1); this.at = new Int32Array(n * n); this.dist = new Float32Array(n * n).fill(1e9);
    roads.forEach((r, k) => { for (let i = 0; i < r.n; i++) { const R = reach + r.hw[i], a0 = Math.max(0, Math.floor((r.x[i] - R + half) / step)), a1 = Math.min(n - 1, Math.floor((r.x[i] + R + half) / step)), b0 = Math.max(0, Math.floor((r.y[i] - R + half) / step)), b1 = Math.min(n - 1, Math.floor((r.y[i] + R + half) / step)); for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const d = Math.hypot(-half + (a + 0.5) * step - r.x[i], -half + (b + 0.5) * step - r.y[i]), q = b * n + a; if (d - r.hw[i] < R - r.hw[i] && d < this.dist[q]) { this.dist[q] = d; this.road[q] = k; this.at[q] = i; } } } });
  }
  cell(x: number, y: number): number { const a = Math.floor((x + this.half) / this.step), b = Math.floor((y + this.half) / this.step); return a < 0 || b < 0 || a >= this.n || b >= this.n ? -1 : b * this.n + a; }
}

/** The ground the bike and the scenery share: measured terrain, shaped to meet the roads. */
export class Ground {
  raster: Raster; main: RoadIndex; sides: RoadIndex; surface!: RoadSurface; private nr: Nearest = { i: 0, t: 0, d: 0, dist: 0 };
  constructor(public dem: Dem, public road: RoadPath, side: RoadPath[], public half: number) {
    const step = dem.bestRes < 1.3 ? 0.75 : 1.5; this.raster = new Raster(half, step, dem.height).blur(); if (dem.bestRes > 1.3) this.raster.blur().blur();
    this.main = new RoadIndex([road], half, 1.5, 9); this.sides = new RoadIndex(side, half, 1.5, 6);
  }
  bind(c: Conditions) { this.surface = new RoadSurface(this.road, this.base, c); return this; }
  /** Terrain with side roads levelled into it, before the main road is laid. */
  base = (x: number, y: number): number => {
    const g = this.raster.at(x, y), q = this.sides.cell(x, y); if (q < 0 || this.sides.road[q] < 0) return g;
    const r = this.sides.roads[this.sides.road[q]], n = nearest(r, x, y, this.sides.at[q], this.nr), h = r.hw[n.i]; if (n.dist > h + 4) return g;
    const d = Math.max(-h - 0.4, Math.min(h + 0.4, n.d)), zr = r.z[n.i] + (r.z[n.i + 1] - r.z[n.i]) * n.t + d * r.bank[n.i] * 0.4, k = Math.max(0, Math.min(1, (n.dist - h - 0.5) / 3.2)); return zr + (g - zr) * k * k * (3 - 2 * k);
  };
  /** Finished ground level. `sink` lowers the ground beneath the paving so the road mesh covers it. */
  height(x: number, y: number, sink = 0): number {
    const q = this.main.cell(x, y); if (q >= 0 && this.main.road[q] >= 0) { const i = this.main.at[q], n = nearest(this.road, x, y, i, this.nr), h = this.road.hw[n.i]; if (n.dist < h + 8) { const over = !sink ? 0 : n.dist < h + sink * 0.4 ? sink : this.sideEdge(x, y) < 0.1 ? sink * 0.8 : 0; return this.surface.height(x, y, i) - over; } }
    if (sink) { const s = this.sides.cell(x, y); if (s >= 0 && this.sides.road[s] >= 0) { const r = this.sides.roads[this.sides.road[s]], n = nearest(r, x, y, this.sides.at[s], this.nr); if (n.dist < r.hw[n.i] + 0.1) return this.base(x, y) - sink * 0.8; } }
    return this.base(x, y);
  }
  /** Distance to the main road's edge in metres (negative on it), and the station. */
  edge(x: number, y: number): { e: number; i: number; d: number } | null { const q = this.main.cell(x, y); if (q < 0 || this.main.road[q] < 0) return null; const n = nearest(this.road, x, y, this.main.at[q], this.nr); return { e: n.dist - this.road.hw[n.i], i: n.i, d: n.d }; }
  sideEdge(x: number, y: number): number { const q = this.sides.cell(x, y); if (q < 0 || this.sides.road[q] < 0) return 99; const r = this.sides.roads[this.sides.road[q]], n = nearest(r, x, y, this.sides.at[q], this.nr); return n.dist - r.hw[n.i]; }
}
