import { describe, expect, it } from 'vitest';
import { SCENES, ride } from './scenes';
import { watch, type Look } from './seen';
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
describe('cameras on the built-in bends', () => {
  const rides = SCENES.map((q) => ({ q, s: ride(q) }));
  it('keeps the bike in sight from the roadside', () => {
    const all = rides.map(({ q, s }) => { const r = watch(q, s, 'roadside'); expect.soft(r.bend, q.name).toBeGreaterThan(0.95); expect.soft(r.bad, `${q.name} ${r.log}`).toBe(0); expect.soft(r.cuts, `${q.name} moves about`).toBeLessThan(4); return r.ride; }); console.log('roadside', mean(all).toFixed(2)); expect(mean(all)).toBeGreaterThan(0.92);
  }, 60000);
  it('has the cockpit in the picture from the helmet', () => { for (const { q, s } of rides) { const r = watch(q, s, 'rider'); for (const k of ['dash', 'screen']) expect.soft(r.parts[k], `${q.name} ${k}`).toBeGreaterThan(0.95); expect.soft(r.parts.mirrors, `${q.name} mirrors`).toBeGreaterThan(0.6); } }, 60000);
  it('never cuts the replay to a hidden bike', () => {
    for (const { q, s } of rides) { const r = watch(q, s, 'replay'); expect.soft(r.bad, `${q.name} ${r.log}`).toBe(0); expect.soft(r.ride, q.name).toBeGreaterThan(0.95); expect.soft(r.cuts, `${q.name} cuts`).toBeGreaterThan(1); }
  }, 60000);
  it('shows the same replay picture however you get to a moment', () => {
    const { q, s } = rides[0], see = (rate: number) => { const m = new Map<string, Look>(); watch(q, s, 'replay', { rate, each: (l) => { if (l.from !== 'helmet') m.set(l.t.toFixed(5), l); } }); return m; }, a = see(1), b = see(0.25); let n = 0, off = 0;
    for (const [t, l] of a) { const o = b.get(t); if (!o) continue; n++; if (l.from !== o.from || l.eye.distanceTo(o.eye) > 0.05) off++; } expect(off).toBe(0); expect(n).toBeGreaterThan(30);
  }, 60000);
  it('stands still and cuts rarely for people who asked for less movement', () => { for (const { q, s } of rides.filter((_, i) => i % 3 === 0)) { const kinds = new Set<string>(), r = watch(q, s, 'replay', { calm: true, each: (l) => kinds.add(l.from) }); expect.soft(r.cuts, q.name).toBeLessThan(5); expect.soft(r.bad, q.name).toBe(0); expect.soft([...kinds].filter((k) => !/tripod|crane|above/.test(k)), q.name).toEqual([]); } }, 60000);
});
