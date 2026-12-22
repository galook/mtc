import { describe, expect, it } from 'vitest';
import { defaults } from '../src/physics/conditions';
import { NJ } from '../src/ride/body';
import { Solids, touching } from '../src/ride/solids';
import { Simulation } from '../src/sim';
import { facades } from '../src/world/facades';
import type { OsmArea } from '../src/world/geo';
import { layHouses } from '../src/world/houses';
import type { P2 } from '../src/world/roofs';
import { nearest, reversed } from '../src/world/road';
import { bend } from './bend';
import { SCENES } from './scenes';

const box = (x: number, y: number, u: number, v = u, a = 0): P2[] => [[-u, -v], [u, -v], [u, v], [-u, v], [-u, -v]].map(([p, q]) => [x + p * Math.cos(a) - q * Math.sin(a), y + p * Math.sin(a) + q * Math.cos(a)]);
const area = (outer: P2[], o: Partial<OsmArea> = {}): OsmArea => ({ tags: { building: 'yes', height: '9' }, outer: [outer], inner: [], ...o }), lay = (areas: OsmArea[], bare: (x: number, y: number) => number = () => 0) => layHouses({ half: 400, lat: 50, lon: 14, altitude: 250, areas, survey: null, bare });
const never = () => false, sum = (l: { x0: number; y0: number; x1: number; y1: number }[]) => l.reduce((a, s) => a + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0);
describe('walls of houses', () => {
  it('stand all round a house and face outwards', () => { const l = facades(lay([area(box(20, 5, 8, 5))]), () => 0, never); expect(sum(l)).toBeCloseTo(52, 3); for (const s of l) { const mx = (s.x0 + s.x1) / 2 - 20, my = (s.y0 + s.y1) / 2 - 5; expect(mx * s.nx + my * s.ny).toBeGreaterThan(4); expect(Math.hypot(s.nx, s.ny)).toBeCloseTo(1, 6); expect(s.top).toBeGreaterThan(3); expect(Math.hypot(s.x1 - s.x0, s.y1 - s.y0)).toBeLessThan(4); } });
  it('face into a courtyard too, and leave out the wall between two neighbours', () => { const yard = facades(lay([area(box(0, 0, 20), { inner: [box(0, 0, 6)] })]), () => 0, never); expect(sum(yard)).toBeCloseTo(160 + 48, 3); const inner = yard.filter((s) => Math.abs(s.x0) < 7 && Math.abs(s.y0) < 7); expect(inner.every((s) => s.x0 * s.nx + s.y0 * s.ny < 0)).toBe(true); const two = facades(lay([area(box(-8, 0, 8, 6)), area(box(8, 0, 8, 6))]), () => 0, never); expect(sum(two)).toBeCloseTo(4 * 16 + 2 * 12, 0); });
  it('leave an archway open and a canopy without walls', () => { const arch = facades(lay([area(box(0, 0, 10, 5), { through: true })]), () => 0, (_, x) => Math.abs(x) < 3); expect(arch.every((s) => Math.max(Math.abs(s.x0), Math.abs(s.x1)) >= 2.9)).toBe(true); expect(sum(arch)).toBeCloseTo(60 - 12, 0); expect(facades(lay([area(box(0, 0, 6), { tags: { building: 'roof' } })]), () => 0, never)).toHaveLength(0); });
  it('push out of a corner the way in, not through the other wall', () => { const S = new Solids(); for (const s of facades(lay([area(box(0, 0, 8, 5))]), () => 0, never)) S.add(s); const near = S.near(-7.9, 4.5, new Set()); let n = 0; touching(near, -7.9, 4.5, 0.5, 0.05, -8.2, 4.5, (_, q) => { n++; expect(q.nx).toBeCloseTo(-1, 6); expect(q.pen).toBeCloseTo(0.15, 6); }); expect(n).toBe(1); });
});
describe('riding past real houses', () => {
  const q = SCENES.find((s) => s.name === "Alpe d'Huez 2")!, o = { i: 0, t: 0, d: 0, dist: 0 }, off = (x: number, y: number) => { const n = nearest(q.road, x, y, -1, o); return n.dist - q.road.hw[n.i]; }, l = facades(layHouses({ half: 200, lat: 45.08, lon: 6.06, altitude: 1400, areas: q.houses, survey: null, bare: q.base }), q.base, never);
  it('changes nothing as long as nobody hits one', () => {
    expect(l.length).toBeGreaterThan(100); expect(Math.min(...l.map((s) => off(s.x0, s.y0)))).toBeLessThan(2); const S = new Solids(); for (const s of l) S.add(s);
    for (const back of [false, true]) { const [a, b] = [null, S].map((solids) => { const s = new Simulation(back ? reversed(q.road) : q.road, q.base, { ...defaults(), surface: q.surface }, back ? q.road.n - 1 - q.at : q.at); s.solids = solids; s.reset(); while (!s.finished && s.time < 60) s.tick(0.001); return s; }); expect(a.outcome).toBe('made it'); expect(b.outcome).toBe('made it'); expect(b.time).toBe(a.time); expect([...b.bike.pos]).toEqual([...a.bike.pos]); }
  });
});
describe('crashing into a house', () => {
  const { road, at } = bend(40, 90), c = { ...defaults(), maxLean: 60, tc: false }, input = { steer: 0.02, throttle: 1, brake: 0, rear: 0, hang: 0 };
  /** Full throttle straight on, with a house across the way `t` seconds after the start. */
  function run(side: number, a: number, walls = true) {
    const s = new Simulation(road, (x) => x * 0.03, c, at); s.mode = 'raw'; s.input = input; s.reset(); while (s.time < 2.6) s.tick(0.001); const h = Math.atan2(s.bike.u[1], s.bike.u[0]), x = s.bike.pos[0] + Math.cos(h) * 16 - Math.sin(h) * side, y = s.bike.pos[1] + Math.sin(h) * 16 + Math.cos(h) * side, g = (p: number, q: number) => s.surface.height(p, q);
    if (walls) { s.solids = new Solids(); for (const w of facades(lay([area(box(x, y, 5, 6, h + a))], g), g, never)) s.solids.add(w); } s.reset(); let v0 = 0, top = 0, deep = -9; const into = (p: number, q: number) => { const u = (p - x) * Math.cos(h + a) + (q - y) * Math.sin(h + a), v = -(p - x) * Math.sin(h + a) + (q - y) * Math.cos(h + a); return Math.min(5 - Math.abs(u), 6 - Math.abs(v)); };
    const parts = () => (s.wreck as unknown as { bodies: { off: boolean; p: number[] }[] }).bodies.filter((b) => b.off); while (s.down ? s.settledAt < 0 : s.time < 6) { s.tick(0.001); if (!s.down) { v0 = s.bike.speed; continue; } top = Math.max(top, s.bike.speed); deep = Math.max(deep, into(s.bike.pos[0], s.bike.pos[1]), ...parts().map((b) => into(b.p[0], b.p[1]))); for (let j = 0; j < NJ; j++) deep = Math.max(deep, into(s.doll!.x[j * 3], s.doll!.x[j * 3 + 1])); } return { s, v0, top, deep };
  }
  it.each([[0, 0], [2, 0.5], [-5.5, 0], [0, 0.785], [6, 0.3]])('stops bike, rider and parts at the wall: %f m aside, turned by %f', (side, a) => { const { s, v0, top, deep } = run(side, a); expect(s.cause).toMatch(/^Hit a house at \d+ km\/h\.$/); expect(v0).toBeGreaterThan(20); expect(top).toBeLessThan(v0 * 1.05); expect(deep).toBeLessThan(0.25); });
  it('goes straight through without the walls', () => { expect(run(0, 0, false).s.cause).not.toMatch(/house/); });
});
