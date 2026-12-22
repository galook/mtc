import { describe, expect, it } from 'vitest';
import { ROADS, sim } from './roads';
import { WEATHER } from './weather';
import { nearest, spanGaps } from '../src/world/road';
const ride = (s: ReturnType<typeof sim>, max = 45) => { let off = 0, hop = 0; while (!s.finished && s.time < max) { s.tick(0.001); if (!s.down) { off = Math.max(off, Math.abs(s.auto.near.d)); if (s.bike.front.fz <= 0) hop += 0.001; } } return { off, hop }; };
describe('real bends from the place list', () => {
  for (const back of [false, true]) it(`rides all of them dry, ${back ? 'the other way' : 'as mapped'}`, () => {
    for (let i = 0; i < ROADS.length; i++) { const s = sim(i, back), r = ride(s); expect.soft(s.outcome, ROADS[i].name).toBe('made it'); expect.soft(r.off, ROADS[i].name).toBeLessThan(1.1); expect.soft(r.hop, `${ROADS[i].name} front wheel in the air`).toBeLessThan(0.3); }
  }, 60000);
  // a gale may blow the bike off the road, and a loaded bike touches down earlier: most rides, not all
  for (const [w, least] of [['rain', 42], ['fog', 42], ['twoup', 42], ['storm', 34]] as const) it(`copes with ${w}`, () => { let ok = 0; for (let i = 0; i < ROADS.length; i++) for (const back of [false, true]) { const s = sim(i, back, WEATHER[w]); ride(s); if (s.outcome === 'made it') ok++; } expect(ok).toBeGreaterThanOrEqual(least); }, 60000);
  it('still falls when asked for too much', () => {
    const i = ROADS.findIndex((q) => q.name === 'Furka Pass 1');
    for (const o of [{ cornerSpeed: 75 }, { cornerSpeed: 55, water: 1, tyreTemp: 5 }]) { const s = sim(i, false, o as object); ride(s); expect.soft(s.outcome, JSON.stringify(o)).not.toBe('made it'); }
  }, 30000);
  it('has no steps in the road surface inside a tight bend', () => {
    const r = ROADS.find((q) => q.name === 'Stelvio 2')!.road, o = { i: 0, t: 0, d: 0, dist: 0 }; let worst = 0;
    for (const off of [-2.5, 0, 2.5]) { let last = NaN; for (let s = 200; s < 360; s += 0.01) { const i = Math.floor(s), t = s - i, h = r.hdg[i] + (r.hdg[i + 1] - r.hdg[i]) * t, x = r.x[i] + (r.x[i + 1] - r.x[i]) * t - Math.sin(h) * off, y = r.y[i] + (r.y[i + 1] - r.y[i]) * t + Math.cos(h) * off; const n = nearest(r, x, y, i, o), z = r.z[n.i] + (r.z[n.i + 1] - r.z[n.i]) * n.t; if (last === last) worst = Math.max(worst, Math.abs(z - last)); last = z; } }
    expect(worst).toBeLessThan(0.006);
  });
  it('carries the road across a gully but keeps a steady steep climb', () => {
    const dip = Float64Array.from({ length: 200 }, (_, i) => i * 0.05 - 9 * Math.exp(-(((i - 100) / 9) ** 2))), d = spanGaps(dip, 1); expect(Math.max(...Array.from(d, (z, i) => Math.abs(z - i * 0.05)))).toBeLessThan(0.7);
    const hill = Float64Array.from({ length: 200 }, (_, i) => i * 0.2); expect(Array.from(spanGaps(hill, 1))).toEqual(Array.from(hill));
  });
});
