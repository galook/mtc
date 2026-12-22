import { describe, expect, it } from 'vitest';
import type { Bike } from '../src/physics/bike';
import { defaults, type Conditions } from '../src/physics/conditions';
import { J, NJ, Ragdoll, REST } from '../src/ride/body';
import { limit, stir, strain } from '../src/ride/joints';
import { rideThrough } from '../src/ride/ride';
import { Simulation } from '../src/sim';
import { bend } from './bend';

const rest = () => Float64Array.from(REST.flat());
/** A body tumbling freely, far above the ground and away from the bike. Returns how much its energy of motion about its own middle ever rose above the lowest it had been, and the worst joint. Nothing pushes it, so that should be 1. */
function tumble(turn: number[]) {
  const bike = { pos: [0.45, 0, 1], u: [0, 0, 0, ...turn], R: [1, 0, 0, 0, 1, 0, 0, 0, 1] } as unknown as Bike, d = new Ragdoll(rest(), bike, () => -1e4, false, 0.6), was = (d as unknown as { o: Float64Array }).o; bike.pos = [500, 0, 0] as any;
  let low = stir(d.x, was), gain = 1, worst = 0; for (let i = 0; i < 750; i++) { d.tick(0.002, bike); const e = stir(d.x, was); gain = Math.max(gain, e / low); low = Math.min(low, e); worst = Math.max(worst, strain(d.x)); } return { gain, worst };
}
function crash(R: number, deg: number, o: Partial<Conditions>, slope = 0.06) {
  const { road, at } = bend(R, deg), s = new Simulation(road, (x) => x * slope, { ...defaults(), maxLean: 60, ...o }, at); s.reset(); while (s.time < 60 && s.settledAt < 0) s.tick(0.001); return s;
}
describe('the rider coming off', () => {
  it('sits on the bike with every joint inside its limits', () => { expect(strain(rest())).toBeLessThan(0.1); });
  it('knows a knee and an elbow bent the wrong way', () => {
    const knee = rest(); knee[J.anL * 3] += 0.75; knee[J.anL * 3 + 2] += 0.3; expect(strain(knee)).toBeGreaterThan(25);
    const elbow = rest(), up = [0, 1, 2].map((q) => elbow[J.elL * 3 + q] - elbow[J.shL * 3 + q]), low = [0, 1, 2].map((q) => elbow[J.wrL * 3 + q] - elbow[J.elL * 3 + q]), k = up.reduce((a, u, q) => a + u * low[q], 0) / up.reduce((a, u) => a + u * u, 0); for (let q = 0; q < 3; q++) elbow[J.wrL * 3 + q] = elbow[J.elL * 3 + q] + 2 * k * up[q] - low[q]; expect(strain(elbow)).toBeGreaterThan(25);
  });
  it('does not let the legs go into splits', () => { const x = rest(); for (const [k, a, s] of [[J.knL, J.anL, 1], [J.knR, J.anR, -1]]) { const h = k - 1; for (const [j, l] of [[k, 0.435], [a, 0.86]]) { x[j * 3] = x[h * 3] + s * 0.4 * l; x[j * 3 + 1] = x[h * 3 + 1] + s * 0.9 * l; x[j * 3 + 2] = x[h * 3 + 2]; } } expect(strain(x)).toBeGreaterThan(25); });
  it('never gains speed from its own joints, however it tumbles', () => {
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    for (let n = 0; n < 40; n++) { const k = 20 + (n % 3) * 12, w = [rnd() * k, rnd() * k, rnd() * k], { gain, worst } = tumble(w), name = `turning ${w.map((a) => a.toFixed(1))} rad/s`; expect(gain, name).toBeLessThan(1.001); expect(worst, name).toBeLessThan(25); }
  });
  it('cannot move or turn itself as a whole by bending a joint', () => {
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    for (let n = 0; n < 40; n++) {
      const x = rest(); for (let q = 0; q < x.length; q++) x[q] += rnd() * 0.35; const was = x.slice(); limit(x, 0.5, 1e-4); const go = [0, 0, 0], turn = [0, 0, 0]; let much = 0; // a small step in a pose with many joints past their limits
      for (let j = 0; j < NJ; j++) { const r = [0, 1, 2].map((q) => was[j * 3 + q] - was[q]), d = [0, 1, 2].map((q) => x[j * 3 + q] - was[j * 3 + q]); much += Math.hypot(...d); for (let q = 0; q < 3; q++) { go[q] += d[q]; turn[q] += r[(q + 1) % 3] * d[(q + 2) % 3] - r[(q + 2) % 3] * d[(q + 1) % 3]; } }
      expect(much).toBeGreaterThan(1e-5); expect(Math.hypot(...go) / much).toBeLessThan(1e-6); expect(Math.hypot(...turn) / much).toBeLessThan(0.01);
    }
  });
  it.each([['a dry slide', 40, 90, { cornerSpeed: 90 }], ['a wet one', 40, 90, { cornerSpeed: 75, water: 1 }], ['gravel', 14, 170, { cornerSpeed: 60, surface: 'gravel' }]] as [string, number, number, Partial<Conditions>][])('bends only as people do: %s', (_, R, deg, o) => {
    const s = crash(R, deg, o), all = s.samples.filter((q) => q.body).map((q) => strain(q.body!)); expect(s.down).toBe(true); expect(all.filter((a) => a > 15).length / all.length).toBeLessThan(0.02); expect(all.at(-1)).toBeLessThan(5);
  });
});
describe('recording a fall', () => {
  it('goes on until rider, bike and loose parts lie still', () => {
    const s = crash(80, 60, { cornerSpeed: 119, surface: 'gravel' }, 0.02); expect(s.settledAt - s.crashAt).toBeGreaterThan(4.5); expect(s.settledAt - s.crashAt).toBeLessThan(20);
    const end = s.samples.at(-1)!; for (let i = 0; i < 2000; i++) s.tick(0.001); const later = s.samples.at(-1)!; for (let q = 0; q < 3; q++) expect(Math.abs(later.pose[q] - end.pose[q])).toBeLessThan(0.1); for (let q = 0; q < NJ * 3; q++) expect(Math.abs(later.body![q] - end.body![q])).toBeLessThan(0.1);
  });
  it('does not wait for a part that bounces on down a mountainside', () => {
    const s = crash(40, 90, { cornerSpeed: 90 }), w = s.wreck!, far = (w as unknown as { bodies: { off: boolean; p: number[]; still: number }[] }).bodies.find((q) => q.off)!, by = [s.bike.pos, s.doll!.x]; expect(w.calm(by)).toBe(true);
    far.still = 0; far.p = [s.bike.pos[0] + 3, s.bike.pos[1], 0]; expect(w.calm(by)).toBe(false); far.p = [s.bike.pos[0] + 300, s.bike.pos[1], 0]; expect(w.calm(by)).toBe(true);
  });
  it('goes on as long for a ride worked out beside the page', () => {
    const c = { ...defaults(), maxLean: 60, cornerSpeed: 119, surface: 'gravel' as const }, { road, at } = bend(80, 60), r = rideThrough(new Simulation(road, (x) => x * 0.02, c, at), { c, extent: 'bend' }); expect(r.down).toBe(true); expect(r.settledAt - r.crashAt).toBeGreaterThan(5); expect(r.samples.at(-1)!.v).toBeLessThan(0.2);
    const s = new Simulation(road, (x) => x * 0.02, c, at); s.adopt(r); expect(s.settledAt).toBe(r.settledAt);
  });
  it('starts afresh with the next ride', () => { const s = crash(40, 90, { cornerSpeed: 90 }); expect(s.settledAt).toBeGreaterThan(0); s.reset(); expect(s.settledAt).toBe(-1); });
});
