import { describe, expect, it } from 'vitest';
import { SCENES, ride } from './scenes';
import { watch } from './seen';
describe('cameras when the bike goes down', () => {
  const rides = SCENES.filter((_, i) => i % 2 === 0).map((q) => ({ q, s: ride(q, false, { cornerSpeed: 75 }) })).filter(({ s }) => s.crashAt > 0);
  it('finds the bike or the rider in the roadside view and the replay', () => {
    expect(rides.length).toBeGreaterThan(6); for (const v of ['roadside', 'replay'] as const) { let sum = 0; for (const { q, s } of rides) { const r = watch(q, s, v); expect.soft(r.bad, `${q.name} ${v} ${r.log}`).toBe(0); sum += r.crash; } console.log(v, 'after a fall', (sum / rides.length).toFixed(2)); expect(sum / rides.length).toBeGreaterThan(0.93); }
  }, 60000);
  it('swings the camera behind the bike round the trees', () => { let sum = 0; for (const { q, s } of rides) sum += watch(q, s, 'chase').crash; console.log('behind, after a fall', (sum / rides.length).toFixed(2)); expect(sum / rides.length).toBeGreaterThan(0.85); }, 60000);
  it('ends with one of bike and rider near the middle, or with both in the picture, however narrow it is', () => { for (const { q, s } of rides) for (const v of ['chase', 'drone', 'roadside'] as const) for (const aspect of [1.6, 0.5]) for (const live of [false, true]) { let off = [9, 9]; watch(q, s, v, { aspect, live, hold: 1, each: (l) => { off = l.off; } }); expect.soft(Math.min(...off) < 0.7 || Math.max(...off) < 0.8, `${q.name} ${v} ${aspect} ${live ? 'live ' : ''}${off.map((o) => o.toFixed(2))}`).toBe(true); } }, 60000);
  it('does not lose a bike that goes far down the slope, or else shows the rider', () => {
    const far = [...rides, ...SCENES.filter((_, i) => i % 4 === 0).map((q) => ({ q, s: ride(q, true, { cornerSpeed: 75 }) }))].filter(({ s }) => { const q = s.samples.at(-1)!; return Math.hypot(q.pose[0] - q.body![0], q.pose[1] - q.body![1]) > 25; }); expect(far.length).toBeGreaterThan(1);
    for (const { q, s } of far) for (const v of ['chase', 'drone', 'roadside'] as const) { let out = 0, worst = 0, last = 0; watch(q, s, v, { live: true, each: (l) => { if (l.t > s.crashAt + 1) { out = l.share < 0.5 ? out + l.t - last : 0; worst = Math.max(worst, out); } last = l.t; } }); expect.soft(worst, `${q.name} ${v}: seconds with neither in sight`).toBeLessThan(3); }
  }, 60000);
  it('stops recording soon after bike and rider have stopped, even with loose parts about', () => {
    for (const { q, s } of rides) { let last = s.crashAt; s.samples.forEach((a, i) => { const b = s.samples[i - 30]; if (!b?.body || !a.body) return; if (Math.hypot(a.pose[0] - b.pose[0], a.pose[1] - b.pose[1], a.pose[2] - b.pose[2]) > 0.1 || Math.hypot(a.body[0] - b.body[0], a.body[1] - b.body[1], a.body[2] - b.body[2]) > 0.05) last = a.t; }); expect.soft(s.settledAt - Math.max(last, s.crashAt + 3), `${q.name}: seconds of nothing at the end`).toBeLessThan(4); }
  });
  it('copes with a fall that is still happening', () => { for (const { q, s } of rides.slice(0, 4)) for (const v of ['roadside', 'replay'] as const) expect.soft(watch(q, s, v, { live: true }).crash, `${q.name} ${v}`).toBeGreaterThan(0.5); }, 60000);
});
