import { readFileSync } from 'node:fs';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Simulation } from '../src/sim';
import { nearest, reversed, type RoadPath } from '../src/world/road';
const F = (a: number[]) => Float64Array.from(a), read = (file: string) => (JSON.parse(readFileSync(new URL(`./data/${file}`, import.meta.url), 'utf8')) as any[]).map((q) => ({ name: q.name as string, surface: q.surface as Conditions['surface'], at: q.at as number, road: { n: q.x.length, ds: q.ds, half: q.half, centre: q.centre, edge: q.edge, x: F(q.x), y: F(q.y), z: F(q.z), hdg: F(q.hdg), k: F(q.k), bank: F(q.bank), hw: F(q.hw) } as RoadPath }));
/** 280 m either side of each built-in bend, and the same places at full length, as the page builds them. Both from src/bends-test.ts. */
export const ROADS = read('roads.json'), WHOLE = () => (whole ??= read('whole-roads.json')); let whole: typeof ROADS | undefined;
/** A real road without its surroundings: beside the road the ground just continues at the same slope. */
export function sim(i: number, back: boolean, o: Partial<Conditions> = {}, roads = ROADS) {
  const q = roads[i], road = back ? reversed(q.road) : q.road, out = { i: 0, t: 0, d: 0, dist: 0 }; let last = -1; const g = (x: number, y: number) => { let n = nearest(road, x, y, last, out, 40); if (last >= 0 && n.dist > 15) n = nearest(road, x, y, -1, out); if (roads !== ROADS) last = n.i; /* long roads: look near the last place first */ return road.z[n.i] + (road.z[n.i + 1] - road.z[n.i]) * n.t; };
  return new Simulation(road, g, { ...defaults(), surface: q.surface, ...o }, back ? road.n - 1 - q.at : q.at);
}
