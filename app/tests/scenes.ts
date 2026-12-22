import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Solids, type Solid } from '../src/ride/solids';
import { Simulation } from '../src/sim';
import type { OsmArea } from '../src/world/geo';
import { nearest, reversed, type RoadPath } from '../src/world/road';
import { walls } from '../src/world/walls';
/** The built-in bends with everything that can stand in the way of a camera, saved by tools/scenes.ts. */
interface Raw { name: string; lat: number; lon: number; surface: Conditions['surface']; at: number; road: any; ground: { x0: number; y0: number; step: number; nx: number; ny: number; rows: number[][] }; trees: number[][]; rails: number[][]; houses: OsmArea[] }
const F = (a: number[]) => Float64Array.from(a);
export const SCENES = (JSON.parse(gunzipSync(readFileSync(new URL('./data/scenes.json.gz', import.meta.url))).toString()) as Raw[]).map((q) => {
  const road: RoadPath = { ...q.road, n: q.road.x.length, x: F(q.road.x), y: F(q.road.y), z: F(q.road.z), hdg: F(q.road.hdg), k: F(q.road.k), bank: F(q.road.bank), hw: F(q.road.hw) }, g = q.ground, Z = new Float32Array(g.nx * g.ny).fill(NaN);
  for (const [j, i, ...d] of g.rows) { let z = 0; d.forEach((v, k) => { z += v; Z[j * g.nx + i + k] = z / 20; }); }
  const o = { i: 0, t: 0, d: 0, dist: 0 }, base = (x: number, y: number) => { const u = (x - g.x0) / g.step, v = (y - g.y0) / g.step, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, at = (p: number, r: number) => (p < 0 || r < 0 || p >= g.nx || r >= g.ny ? NaN : Z[r * g.nx + p]), z = (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; if (z === z) return z; const n = nearest(road, x, y, -1, o); return road.z[n.i]; };
  return { name: q.name, surface: q.surface, at: q.at, road, base, trees: q.trees.map(([x, y, r, h, k]) => ({ x, y, r, h, kind: ['conifer', 'broadleaf', 'bush'][k] })), rails: q.rails, houses: q.houses, inside: walls({ osm: { ways: [], trees: [], areas: q.houses }, dem: { height: base } as any }) };
});
export type Scene = (typeof SCENES)[number];
/** Rails, stones and trunks, the way view.ts sets them up. */
function solids(q: Scene) {
  const S = new Solids(), o = { i: 0, t: 0, d: 0, dist: 0 }; for (const [x0, y0, x1, y1, z, top] of q.rails) { const rail = top > 0.7, n = nearest(q.road, x0, y0, -1, o), sd = Math.sign(n.d), h = q.road.hdg[n.i]; S.add({ x0, y0, x1, y1, z, top, r: rail ? 0.04 : 0.21, nx: rail ? sd * Math.sin(h) : 0, ny: rail ? -sd * Math.cos(h) : 0, what: rail ? 'guardrail' : 'stone' } as Solid); }
  for (const t of q.trees) if (t.h > 3.2) S.add({ x0: t.x, y0: t.y, x1: t.x, y1: t.y, z: q.base(t.x, t.y), top: 6, r: 0.2, nx: 0, ny: 0, what: 'tree' }); return S;
}
/** A ride through one of them, with the few seconds afterwards that the app plays too. */
export function ride(q: Scene, back = false, o: Partial<Conditions> = {}) { const road = back ? reversed(q.road) : q.road, s = new Simulation(road, q.base, { ...defaults(), surface: q.surface, ...o }, back ? road.n - 1 - q.at : q.at); s.solids = solids(q); s.reset(); let tail = 0; while (s.down ? s.settledAt < 0 : s.time < 60 && tail < 2.5) { s.tick(0.001); if (s.finished) tail += 0.001; } return s; }
