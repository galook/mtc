import { describe, expect, it } from 'vitest';
import { defaults } from '../src/physics/conditions';
import { rideThrough } from '../src/ride/ride';
import { Simulation } from '../src/sim';
import { bend } from './bend';
/** A hairpin on a steady slope, level across. */
function hairpin(R: number, slope: number, left: boolean) {
  const { road, at } = bend(R, 180, left, 0, 2.3); for (let i = 0; i < road.n; i++) road.z[i] = i * slope; const s: Simulation = new Simulation(road, () => 0, defaults(), at); s.surface.ground = () => s.surface.roadZ(s.auto.near.i, 0, 0);
  const r = rideThrough(s, { c: s.c, extent: 'bend' }), lean = r.samples.filter((q) => q.s > s.corner.start + 6 && q.s < s.corner.end - 4).map((q) => Math.abs(q.lean) * 57.3); return { r, sway: Math.max(...lean) - Math.min(...lean) };
}
describe('hairpins on a slope', () => {
  for (const slope of [-0.2, 0, 0.1, 0.16, 0.2]) it(`${slope * 100}%: holds a steady lean and does not weave`, () => { for (const R of [6, 8, 12]) for (const left of [true, false]) { const { r, sway } = hairpin(R, slope, left), name = `${R} m ${left ? 'left' : 'right'}`; expect.soft(r.outcome, name).toBe('made it'); expect.soft(sway, name).toBeLessThan(16); } });
});
