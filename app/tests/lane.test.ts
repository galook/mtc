import { describe, expect, it } from 'vitest';
import { planLine } from '../src/physics/autopilot';
import { defaults } from '../src/physics/conditions';
import { wayThrough } from '../src/physics/lane';
import { findCorner, reversed, type RoadPath } from '../src/world/road';
import { bend } from './bend';
import { WHOLE } from './roads';

const each = (f: (r: RoadPath, name: string) => void) => { for (const q of WHOLE()) { f(q.road, q.name); f(reversed(q.road), `${q.name} back`); } };
/** How often a value turns round, not counting swings smaller than `least`. */
const swings = (a: ArrayLike<number>, least: number) => { let n = 0, up = 0, hi = a[0], lo = a[0]; for (let i = 0; i < a.length; i++) { hi = Math.max(hi, a[i]); lo = Math.min(lo, a[i]); if (up >= 0 && a[i] < hi - least) { n++; up = -1; lo = a[i]; } else if (up <= 0 && a[i] > lo + least) { n++; up = 1; hi = a[i]; } } return n; };

describe('the way the computer rides through its lane', () => {
  it('goes in wide, comes close to the inside past the middle of the bend, and runs wide again', () => {
    for (const R of [30, 60]) for (const left of [true, false]) {
      const { road, at } = bend(R, 90, left, 0, 3.4), o = wayThrough(road, 'right'), c = findCorner(road, at), into = left ? 1 : -1, inside = (i: number) => into * o[i], name = `${R} m ${left ? 'left' : 'right'}`; let apex = c.start; for (let i = c.start; i <= c.end; i++) if (inside(i) > inside(apex)) apex = i;
      expect.soft(inside(apex) - inside(c.start - 4), `${name}, way in`).toBeGreaterThan(0.6); expect.soft(inside(apex) - inside(c.end + 6), `${name}, way out`).toBeGreaterThan(0.4); expect.soft((apex - c.start) / (c.end - c.start), `${name}, apex`).toBeGreaterThan(0.45);
    }
  });
  it('keeps to its own side, except where a lane is tighter than a bike can turn', () => {
    each((r, name) => { const o = wayThrough(r, 'right'); for (let i = 20; i < r.n - 20; i++) { expect(Math.abs(o[i]), `${name} at ${i}, room to the edge`).toBeLessThanOrEqual(Math.max(0, r.hw[i] - 0.84)); let k = 0; for (let j = Math.max(0, i - 25); j < Math.min(r.n, i + 25); j++) k = Math.max(k, -r.k[j]); if (k < 0.08 && r.hw[i] > 2.3) expect(o[i], `${name} at ${i}, over the middle`).toBeLessThan(-0.4); } });
  });
  it('does not swerve where the width of the road wavers', () => {
    // a road counted as one with two lanes from 4.6 m on, and the bike jumped from the middle of the lane to the middle of the road and back
    const { road } = bend(200, 0.3, true, 0, 2.3); for (let i = 0; i < road.n; i++) road.hw[i] = 2.3 + 0.12 * Math.sin(i / 15); const o = wayThrough(road, 'right').slice(20, road.n - 20); expect(Math.max(...o) - Math.min(...o)).toBeLessThan(0.45);
  });
  it('changes direction less often than the road does', () => {
    let ours = 0, theirs = 0; each((r) => { const o = wayThrough(r, 'right'), l = planLine(r, defaults(), { start: 0, end: 0 }); expect(o.every(Number.isFinite)).toBe(true); ours += swings(l.k.map((k) => k * 169).slice(20, r.n - 20), 1.5); theirs += swings(r.k.map((k) => k * 169).slice(20, r.n - 20), 1.5); }); console.log('changes of direction', ours, 'on roads with', theirs); expect(ours).toBeLessThan(theirs * 0.85);
  });
  it('is the same on the left in countries that drive there', () => {
    const { road } = bend(25, 120, true, 0, 3.2), { road: twin } = bend(25, 120, false, 0, 3.2), a = wayThrough(road, 'right'), b = wayThrough(twin, 'left'); for (let i = 0; i < Math.min(road.n, twin.n); i++) expect(a[i] + b[i]).toBeCloseTo(0, 2);
  });
  it('takes a tight hairpin rounder on a slippery road', () => { const { road, at } = bend(5, 180, false, 0, 3), top = (slippery: boolean) => { const o = wayThrough(road, 'right', slippery); return Math.max(...o.slice(at - 25, at + 25)); }; expect(top(true)).toBeGreaterThan(top(false) + 0.1); });
  it('is found quickly', () => { const roads = WHOLE().slice(0, 8).map((q) => reversed(q.road)), t = performance.now(); for (const r of roads) wayThrough(r, 'right'); const ms = (performance.now() - t) / roads.length; console.log(`${ms.toFixed(0)} ms a road`); expect(ms).toBeLessThan(250); });
});
