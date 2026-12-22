import { describe, expect, it } from 'vitest';
import { fullTime } from '../src/app/layout';
import { overRoad } from '../src/app/results';
import { figures, toRun, verdict } from '../src/app/telemetry';
import { defaults } from '../src/physics/conditions';
import { rideThrough } from '../src/ride/ride';
import { Simulation, type Extent } from '../src/sim';
import { bend } from './bend';

/** A computer ride worked out to the end, tail included, the way begin() in main.ts does it. */
function ride(cornerSpeed: number, extent: Extent = 'bend') {
  const { road, at } = bend(14, 170), sim = new Simulation(road, (x) => x * 0.06, { ...defaults(), cornerSpeed }, at); rideThrough(sim, { c: sim.c, extent });
  const run = (n = sim.samples.length) => { const r = toRun(sim.samples.slice(0, n), sim.corner.start, sim.corner.end, road.ds, sim.outcome, sim.cause, true, ''); if (extent === 'road') r.road = overRoad(r, sim); return r; }; return { sim, end: sim.samples.at(-1)!.t, run };
}
describe('what the screen says about a ride', () => {
  const good = ride(0), bad = ride(70);
  it('shows a timeline that does not give a fall away', () => {
    expect(good.sim.outcome).toBe('made it'); expect(bad.sim.down).toBe(true);
    expect(Math.abs(fullTime(good.sim) - good.end)).toBeLessThan(1); // what a ride that works out looks like
    expect(fullTime(bad.sim)).toBeGreaterThan(bad.sim.crashAt + 1); // the bike goes down well before the timeline is over
  });
  it('gives the outcome and its cause once a ride is over', () => {
    expect(verdict(good.run())).toMatchObject({ title: 'Made it round', bad: false }); expect(verdict(good.run()).cause).toMatch(/grip/);
    const v = verdict(bad.run()); expect(v.bad).toBe(true); expect(v.title).not.toMatch(/made it/i); expect(v.cause).not.toBe('');
  });
  it('keeps the figures neutral while a ride is being watched', () => {
    const before = figures(bad.run(30), false), after = figures(bad.run()); expect(before.map((f) => f[1])).toContain('–');
    expect(before.map((f) => f[1])).not.toContain('did not finish'); expect(after.map((f) => f[1])).toContain('did not finish');
  });
  it('does the same for a ride over the whole road', () => {
    const far = ride(0, 'road'), fall = ride(70, 'road'); expect(far.sim.finishIndex).toBeGreaterThan(good.sim.finishIndex);
    expect(verdict(far.run())).toMatchObject({ title: 'Made it to the end', bad: false }); expect(Math.abs(fullTime(far.sim) - far.end)).toBeLessThan(1.5);
    expect(fall.sim.down).toBe(true); expect(fullTime(fall.sim)).toBeGreaterThan(fall.sim.crashAt + 1); expect(verdict(fall.run()).cause).toMatch(/This was /);
    // before it has come to the bend, a watched ride has no numbers, and a finished one says that it never got there
    expect(new Set(figures(fall.run(30), false).map((f) => f[1]))).toEqual(new Set(['–'])); expect(figures(fall.run(30)).map((f) => f[1])).toContain('not reached');
  });
});
