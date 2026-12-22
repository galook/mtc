import { describe, expect, it } from 'vitest';
import { fullTime } from '../src/app/layout';
import { figures, toRun, verdict } from '../src/app/telemetry';
import { defaults } from '../src/physics/conditions';
import { Simulation } from '../src/sim';
import { bend } from './bend';

/** A computer ride worked out to the end, tail included, the way begin() in main.ts does it. */
function ride(cornerSpeed: number) {
  const { road, at } = bend(14, 170), sim = new Simulation(road, (x) => x * 0.06, { ...defaults(), cornerSpeed }, at); let tail = 0;
  while (sim.time < 60 && tail < (sim.down ? 4.5 : 2.5)) { sim.tick(0.001); if (sim.finished) tail += 0.001; }
  const run = (n = sim.samples.length) => toRun(sim.samples.slice(0, n), sim.corner.start, sim.corner.end, road.ds, sim.outcome, sim.cause, true, ''); return { sim, end: sim.samples.at(-1)!.t, run };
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
});
