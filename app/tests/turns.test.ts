import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaults } from '../src/physics/conditions';
import { Simulation } from '../src/sim';
import type { OsmWay } from '../src/world/geo';
import { buildPath, findCorner, nearest, reversed, tightest } from '../src/world/road';
import { otherWay, pickTurn, RMIN, roadLine, widen } from '../src/world/turns';
interface Spot { name: string; side: 'left' | 'right'; kind: string; angle: number; left: boolean; from: number; to: number; ways: OsmWay[] }
const SPOTS = JSON.parse(readFileSync(new URL('./data/turns.json', import.meta.url), 'utf8')) as Spot[], off = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** The road of a clicked turn on evenly sloping ground. */
function road(s: Spot, slope: number) {
  const t = pickTurn(s.ways, 0, 0, 25, { side: s.side })!, hill = (x: number, y: number) => slope * (x * 0.83 + y * 0.56), l = roadLine(t, 408, t.at), r = buildPath(l.x, l.y, 2.6, hill, 1, 12, undefined, RMIN); widen(r);
  return { t, r, hill, at: findCorner(r, nearest(r, t.at[0], t.at[1], -1, { i: 0, t: 0, d: 0, dist: 0 }).i, 12).apex };
}
describe('turns clicked on the map', () => {
  it('finds the turn under the pointer', () => { for (const s of SPOTS) { const t = pickTurn(s.ways, 0, 0, 25, { side: s.side })!; expect.soft(t.kind, s.name).toBe(s.kind); expect.soft(t.left, s.name).toBe(s.left); expect.soft(Math.abs(t.angle - s.angle), s.name).toBeLessThan(0.1); } });
  it('finds the same turn again from its headings, and the other way round when asked', () => {
    for (const s of SPOTS) {
      const t = pickTurn(s.ways, 6, -5, 30, { side: s.side, hint: s })!; expect.soft(off(t.from, s.from) + off(t.to, s.to), s.name).toBeLessThan(0.4); expect.soft(otherWay(s, t.left), s.name).toBe(false);
      const b = pickTurn(s.ways, 0, 0, 25, { side: s.side, hint: { from: s.to + Math.PI, to: s.from + Math.PI } })!; expect.soft(b.left, `${s.name} back`).toBe(!s.left);
    }
  });
  it('says so when there is no road', () => { expect(pickTurn([], 0, 0, 25)).toBeNull(); expect(pickTurn(SPOTS[4].ways, 5000, 5000, 25)).toBeNull(); });
  it('shows the ride the turn that was picked', () => { for (const s of SPOTS) { const { t, r, at } = road(s, 0), c = findCorner(r, at, 12); expect.soft(c.left, s.name).toBe(t.left); expect.soft(Math.abs(c.angle - t.angle), s.name).toBeLessThan(0.35); } });
  it('never builds a road tighter than a vehicle can turn', () => { for (const s of SPOTS) { const { r } = road(s, 0); let k = 0; for (let i = 5; i < r.n - 5; i++) k = Math.max(k, Math.abs(r.k[i])); expect.soft(1 / k, s.name).toBeGreaterThan(RMIN * 0.85); } });
  for (const slope of [0, 0.12]) it(`rides them both ways on ${slope ? 'a 12% slope' : 'level ground'}`, () => {
    for (const s of SPOTS) { const { r, hill, at } = road(s, slope); for (const back of [false, true]) { const q = new Simulation(back ? reversed(r) : r, hill, { ...defaults(), roughness: 0.5, traffic: s.side }, back ? r.n - 1 - at : at); while (!q.finished && q.time < 60) q.tick(0.001); expect.soft(q.outcome, `${s.name}${back ? ' back' : ''}`).toBe('made it'); } }
  }, 120000);
  it('joins two headings by the shortest curve a vehicle can drive', () => { const p = tightest(0, 0, 0, 0, 6, Math.PI, 5)!; expect(p.len).toBeGreaterThan(5 * Math.PI); expect(Math.hypot(p.pts.at(-1)![0], p.pts.at(-1)![1] - 6)).toBeLessThan(0.01); const s = tightest(0, 0, 0, 20, 0, 0, 5)!; expect(Math.abs(s.len - 20)).toBeLessThan(0.01); });
});
