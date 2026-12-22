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
  it('copes with a fall that is still happening', () => { for (const { q, s } of rides.slice(0, 4)) for (const v of ['roadside', 'replay'] as const) expect.soft(watch(q, s, v, { live: true }).crash, `${q.name} ${v}`).toBeGreaterThan(0.5); }, 60000);
});
