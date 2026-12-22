import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defaults, type Conditions } from '../src/physics/conditions';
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
  return { name: q.name, surface: q.surface, at: q.at, road, base, trees: q.trees.map(([x, y, r, h, k]) => ({ x, y, r, h, kind: ['conifer', 'broadleaf', 'bush'][k] })), rails: q.rails, inside: walls({ osm: { ways: [], trees: [], areas: q.houses }, dem: { height: base } as any }) };
});
export type Scene = (typeof SCENES)[number];
/** A ride through one of them. */
export function ride(q: Scene, back = false, o: Partial<Conditions> = {}) { const road = back ? reversed(q.road) : q.road, s = new Simulation(road, q.base, { ...defaults(), surface: q.surface, ...o }, back ? road.n - 1 - q.at : q.at); let tail = 0; while (s.time < 60 && tail < (s.down ? 4.5 : 2.5)) { s.tick(0.001); if (s.finished) tail += 0.001; } return s; }
