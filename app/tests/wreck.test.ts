import { describe, expect, it } from 'vitest';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Solids } from '../src/ride/solids';
import { PIECES, PN, shardAt } from '../src/ride/wreck';
import { Simulation } from '../src/sim';
import { bend } from './bend';

const GRADE = 0.06, ground = (x: number) => x * GRADE;
/** Ride until everything has come to rest. `rail` puts a guardrail along both edges, or a fence. */
function ride(R: number, deg: number, o: Partial<Conditions> = {}, rail: boolean | 'fence' = false, push?: Partial<Simulation['input']>) {
  const { road, at } = bend(R, deg), s = new Simulation(road, ground, { ...defaults(), maxLean: 60, ...o }, at);
  if (rail) { const S = new Solids(); for (const sd of [1, -1]) for (let i = 1; i < road.n - 2; i++) { const p = (j: number) => { const d = sd * (road.hw[j] + 0.62); return [road.x[j] - Math.sin(road.hdg[j]) * d, road.y[j] + Math.cos(road.hdg[j]) * d]; }, [x0, y0] = p(i), [x1, y1] = p(i + 1); S.add({ x0, y0, x1, y1, z: s.surface.height(x0, y0), ...(rail === 'fence' ? { top: 1.4, r: 0.1, nx: 0, ny: 0, what: 'fence' } : { top: 0.78, r: 0.04, nx: sd * Math.sin(road.hdg[i]), ny: -sd * Math.cos(road.hdg[i]), what: 'guardrail' }) }); } s.solids = S; }
  if (push) { s.mode = 'raw'; s.input = { steer: 0, throttle: 0, brake: 0, rear: 0, hang: 0, ...push }; } s.reset();
  let tail = 0, top = 0, v0 = 0; while (s.time < 40 && tail < 5) { s.tick(0.001); if (s.finished) tail += 0.001; if (s.down) { const v = Math.hypot(s.bike.u[0], s.bike.u[1], s.bike.u[2]); v0 ||= v; top = Math.max(top, v); } } return { s, v0, top };
}
describe('coming apart in a crash', () => {
  it('keeps the bike whole on a clean ride', () => { const { s } = ride(40, 90, { maxLean: 36 }, true); expect(s.outcome).toBe('made it'); expect(s.wreck).toBeNull(); expect(s.samples.every((q) => !q.bits)).toBe(true); });
  it('loses more parts in a faster crash', () => { const slow = ride(14, 170, { cornerSpeed: 42, surface: 'oil' }).s, fast = ride(40, 90, { tc: false }, true, { throttle: 1, steer: 0.02 }).s; console.log('lost', slow.wreck!.lost, 'and', fast.wreck!.lost); expect(slow.wreck!.lost).toBeGreaterThan(0); expect(slow.wreck!.lost).toBeLessThan(9); expect(fast.wreck!.lost).toBeGreaterThan(slow.wreck!.lost); });
  it('comes apart the same way every time, so the ride can be replayed', () => { const a = ride(40, 90, { cornerSpeed: 90 }).s, b = ride(40, 90, { cornerSpeed: 90 }).s; expect(a.wreck!.lost).toBeGreaterThan(2); expect(a.samples.at(-1)!.bits).toEqual(b.samples.at(-1)!.bits); expect(a.wreck!.shards).toEqual(b.wreck!.shards); });
  it('leaves every part and chip lying on the ground', () => {
    const { s } = ride(40, 90, { cornerSpeed: 90 }), last = s.samples.at(-1)!, h = (x: number, y: number) => s.surface.height(x, y);
    PIECES.forEach((p, i) => { const o = i * PN, b = last.bits!; if (!b[o + 7]) return; const up = b[o + 2] - h(b[o], b[o + 1]); expect(up, p.name).toBeGreaterThan(-0.1); expect(up, p.name).toBeLessThan(Math.max(...p.h) + 0.1); });
    const o = [0, 0, 0]; for (const c of s.wreck!.shards) { shardAt(c, last.t + 9, o); expect(Math.abs(o[2] - h(o[0], o[1]))).toBeLessThan(0.15); }
  });
  it('is stopped by a guardrail without gaining speed', () => {
    const { s, v0, top } = ride(40, 90, { cornerSpeed: 90 }, true), b = s.bike.pos; let past = 1e9; for (let i = 0; i < s.road.n; i++) past = Math.min(past, Math.hypot(s.road.x[i] - b[0], s.road.y[i] - b[1]) - s.road.hw[i]);
    console.log('rest', past.toFixed(2), 'm past the edge'); expect(top).toBeLessThan(v0 * 1.05); expect(past).toBeLessThan(0.8);
  });
  it('counts riding into a garden fence as a crash, whichever side it faces', () => { const { s } = ride(40, 90, { tc: false }, 'fence', { throttle: 1, steer: 0.02 }); expect(s.cause).toMatch(/^Hit a fence at \d+ km\/h\.$/); });
  it('a player can lean on a guardrail, but not get past it', () => { const { road, at } = bend(200, 40), s = new Simulation(road, ground, defaults(), at), S = new Solids(); for (const sd of [1, -1]) for (let i = 1; i < road.n - 2; i++) { const p = (j: number) => { const d = sd * (road.hw[j] + 0.62); return [road.x[j] - Math.sin(road.hdg[j]) * d, road.y[j] + Math.cos(road.hdg[j]) * d]; }, [x0, y0] = p(i), [x1, y1] = p(i + 1); S.add({ x0, y0, x1, y1, z: s.surface.height(x0, y0), top: 0.78, r: 0.04, nx: sd * Math.sin(road.hdg[i]), ny: -sd * Math.cos(road.hdg[i]), what: 'guardrail' }); } s.solids = S;
    for (const steer of [0.12, -0.12]) { s.mode = 'raw'; s.input = { steer, throttle: 0.25, brake: 0, rear: 0, hang: 0 }; s.reset(); let past = -9, touched = 0; while (s.time < 8 && !s.finished) { s.tick(0.001); past = Math.max(past, (s as any).astray()); touched += Number((s as any).barrier.shove > 0); } expect(s.cause, `${steer}`).toBe(''); expect(touched, `${steer}`).toBeGreaterThan(1000); expect(past, `${steer}`).toBeLessThan(0.62); } });
  it('counts riding into a guardrail as a crash', () => { const { s } = ride(40, 90, { tc: false }, true, { throttle: 1, steer: 0.02 }); expect(s.cause).toMatch(/^Hit a guardrail at \d+ km\/h\.$/); });
});
