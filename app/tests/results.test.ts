import { describe, expect, it } from 'vitest';
import { bendsFor, overRoad, stretch } from '../src/app/results';
import { reached, toRun } from '../src/app/telemetry';
import { gripOf, defaults } from '../src/physics/conditions';
import { rideThrough } from '../src/ride/ride';
import type { Simulation } from '../src/sim';
import { ROADS, sim } from './roads';
const at = (n: string) => ROADS.findIndex((q) => q.name === n), go = (s: Simulation, o: object = {}) => { const c = { ...s.c, ...o }, r = rideThrough(s, { c, extent: 'road' }), run = toRun(r.samples, s.corner.start, s.corner.end, s.road.ds, r.outcome, r.cause, true, ''); run.road = overRoad(run, s); return { r, run, road: run.road }; };
describe('results over several bends', () => {
  it('finds the same bends from both ends, the chosen one among them', () => { for (let i = 0; i < ROADS.length; i++) { const a = sim(i, false), b = sim(i, true), A = bendsFor(a).filter((q) => q.angle > 0.5), B = bendsFor(b).filter((q) => q.angle > 0.5); expect.soft(B.length, ROADS[i].name).toBe(A.length); B.reverse().forEach((q, k) => expect.soft(Math.abs(q.radius / A[k].radius - 1), `${ROADS[i].name}, bend ${k + 1}`).toBeLessThan(0.05)); expect(bendsFor(a)).toContain(a.corner); } });
  it('names the tightest bend and counts the ones ridden', () => {
    const f = go(sim(at('Furka Pass 1'), false)).road; expect([f.passed, f.bends]).toEqual([2, 2]); expect(f.tightest).toMatch(/^the chosen one, 14 m radius$/); expect(f.where).toBe('');
    const s = go(sim(at('Stelvio 3'), true)).road; expect(s.passed).toBe(s.bends); expect(s.tightest).toMatch(/^5 m radius, \d+ m after the chosen one$/); expect(s.hardest).toMatch(/^\d+%, /);
  });
  it('says where a fall happened, and shows that stretch in the charts', () => {
    const here = go(sim(at('Furka Pass 1'), false), { cornerSpeed: 75 }); expect(here.r.down).toBe(true); expect(here.road.where).toMatch(/^This was \d+ m into the chosen bend\.$/); expect(stretch(here.run)[0]).toBe(-80);
    // diesel all over a bend further on
    const s = sim(at('Stelvio 3'), true), b = bendsFor(s).filter((q) => q.start > s.corner.end).sort((p, q) => p.radius - q.radius)[0], mid = Math.round((b.start + b.end) / 2) * s.road.ds, far = go(s, { patches: [{ s: mid, d: 0, length: 26, width: 9, material: 'oil' }] });
    expect(far.r.down).toBe(true); expect(far.road.where).toMatch(/^This was (in|coming out of) a left bend of 5 m radius, \d+ m after the chosen one\.$/); const last = far.run.x[far.run.n - 1], [x0, x1] = stretch(far.run); expect(last).toBeGreaterThan(x0); expect(last).toBeLessThan(x1); expect(far.road.passed).toBeLessThan(far.road.bends); expect(gripOf('oil', defaults(), 8, 1, 0)[0]).toBeLessThan(0.4);
    // the numbers for the chosen bend do not include the fall further on
    expect(far.run.maxLean).toBeLessThan(45);
  });
  it('gives no numbers for the chosen bend before the ride has come to it', () => {
    const s = sim(at('Furka Pass 1'), false), { r } = go(s), part = (n: number) => { const run = toRun(r.samples.slice(0, n), s.corner.start, s.corner.end, s.road.ds, 'riding', '', false, ''); run.road = overRoad(run, s); return run; };
    expect(part(60).x[59]).toBeLessThan(-60); expect(reached(part(60), 0)).toBe('not reached'); expect(reached(part(60), -60)).toBe('not reached'); expect(reached(part(r.samples.length), 0)).toBeNull();
    const only = part(60); delete only.road; expect(reached(only, 0)).toBeNull();
  });
});
