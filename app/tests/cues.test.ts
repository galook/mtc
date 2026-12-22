import { describe, expect, it } from 'vitest';
import { advise, Best, brakePoint, ownPlan, rideKey, timeAt, zonesOf } from '../src/app/cues';
import { defaults } from '../src/physics/conditions';
import { Shadow } from '../src/render/ghost';
import { follow } from './follow';
import { nearest } from '../src/world/road';
import { ROADS, sim } from './roads';
const told = (r: ReturnType<typeof follow>) => advise({ samples: r.s.samples, asked: r.asked, line: r.s.line, zones: r.cues.zones, ds: r.s.road.ds, outcome: r.s.outcome, cause: r.s.cause });

describe('cues for a player', () => {
  it('move with the conditions: a wet road asks for less speed and a longer braking distance', () => {
    for (const i of [0, 9, 15]) { const d = sim(i, false), w = sim(i, false, { water: 0.8, airT: 7, tyreT: 18 }), at = d.startIndex, slowest = (l: typeof d.line) => zonesOf(l, at, 1).filter((z) => z.at <= d.corner.end).sort((p, q) => p.v - q.v)[0], a = slowest(d.line), b = slowest(w.line); expect(b.v, ROADS[i].name).toBeLessThan(a.v); const far = (l: typeof d.line, z: typeof a) => z.at - brakePoint(l, z, 16, 1); expect(far(w.line, b), ROADS[i].name).toBeGreaterThan(far(d.line, a)); }
  });
  it('a faster bike has to brake sooner, a slower one later', () => { const s = sim(0, false), z = zonesOf(s.line, s.startIndex, 1)[0]; expect(brakePoint(s.line, z, z.v0, 1)).toBeCloseTo(z.from, 0); expect(brakePoint(s.line, z, z.v0 + 3, 1)).toBeLessThan(z.from - 5); expect(brakePoint(s.line, z, z.v0 - 6, 1)).toBeGreaterThan(z.from + 5); });
});

describe('with a speed set for the bend', () => {
  it('a player still hears the speed the bend needs, not the one that was set', () => { const free = sim(0, false), set = sim(0, false, { cornerSpeed: 75 }), need = (s: typeof free) => Math.min(...zonesOf(ownPlan(s), s.startIndex, 1).filter((z) => z.at <= s.corner.end).map((z) => z.v)); expect(ownPlan(free)).toBe(free.line); expect(need(set)).toBeCloseTo(need(free), 1); expect(set.line.v[set.corner.apex] * 3.6).toBeCloseTo(75, 0); });
  it('the ghost sets off beside the player', () => { for (const [i, back, v] of [[0, false, 75], [19, false, 15], [19, true, 15]] as const) { const s = sim(i, back, { cornerSpeed: v }), g = new Shadow(s); expect(g.sim.startIndex, ROADS[i].name).toBe(s.startIndex); expect(g.sim.bike.speed).toBeCloseTo(s.bike.speed, 6); expect(Array.from(g.sim.bike.pos)).toEqual(Array.from(s.bike.pos)); g.ride(1e9, 1e9); expect(g.sim.outcome, ROADS[i].name).toBe('made it'); } }, 60000);
});

describe('what to change after a ride', () => {
  it('names the metres the brakes came late', () => { let n = 0; for (const [i, late] of [[0, 18], [4, 18], [9, 16], [18, 18]] as const) { const r = follow(i, false, { late, delay: 0.05 }), m = told(r)[0].match(/^You braked (\d+) m late/); if (r.s.outcome === 'made it') continue; n++; expect(m, `${ROADS[i].name}: ${told(r).join(' ')}`).toBeTruthy(); expect(Math.abs(Number(m![1]) - late), told(r)[0]).toBeLessThan(4); } expect(n).toBeGreaterThan(1); }, 60000);
  it('says so when nobody braked, and never claims braking that was not there', () => { const r = follow(0, false, { late: 1e9 }); expect(r.s.outcome).not.toBe('made it'); expect(told(r)[0]).toMatch(/^You did not brake/); });
  it('does not blame the brakes when the bike fell before the braking point', () => { const r = follow(0, false, { late: 1e9 }), z = r.cues.zones[0], short = r.s.samples.filter((q) => q.s < z.from - 12); expect(short.length).toBeGreaterThan(60); const t = advise({ samples: short, asked: r.asked, line: r.s.line, zones: r.cues.zones, ds: 1, outcome: 'fell', cause: '' }).join(' '); expect(t).not.toMatch(/brake/i); });
  it('measures the distance to the line, on the side the rider really was', () => {
    let n = 0; for (const steer of [-1, 1]) for (const i of [0, 4, 9, 15, 18]) { const r = follow(i, false, { steer }), up = r.s.samples.filter((q) => !q.pose[15] && Math.abs(q.lean) < 0.8), q = up[Math.floor(up.length * 0.4)], cut = r.s.samples.filter((p) => p.t <= q.t), m = advise({ samples: cut, asked: [], line: r.s.line, zones: [], ds: 1, outcome: 'fell', cause: '' }).join(' ').match(/([\d.]+) m to the (left|right) of the line/);
      const o = nearest(r.s.line, q.pose[0], q.pose[1], -1, { i: 0, t: 0, d: 0, dist: 0 }); if (Math.abs(o.d) < 1.5) continue; n++; expect(m, `${ROADS[i].name} ${o.d.toFixed(1)}`).toBeTruthy(); expect(m![2]).toBe(o.d > 0 ? 'left' : 'right'); expect(Math.abs(Number(m![1]) - Math.abs(o.d))).toBeLessThan(0.6); }
    expect(n).toBeGreaterThan(2);
  }, 60000);
  it('says so when braking late went well', () => { for (const i of [3, 15, 18]) { const r = follow(i, false, { late: 10, delay: 0.05 }); expect(r.s.outcome, ROADS[i].name).toBe('made it'); expect(told(r).join(' '), ROADS[i].name).not.toMatch(/kept to the plan/); } /* the delay adds more than a metre to the ten */ expect(told(follow(3, false, { late: 10, delay: 0.05 }))[0]).toMatch(/^You braked (10|11|12) m late and it still held/); }, 60000);
  it('says at most two things', () => { for (const i of [1, 13, 20]) { const t = told(follow(i, false)); expect(t.length).toBeGreaterThan(0); expect(t.length).toBeLessThan(3); } }, 60000);
});

describe('best times', () => {
  const box = (max = 1e9) => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), setItem: (k: string, v: string) => { let n = v.length; for (const [q, x] of m) if (q !== k) n += x.length; if (n > max) throw new Error('full'); m.set(k, v); } }; };
  const ride = (T: number) => Array.from({ length: Math.round(T * 60) }, (_, i) => ({ t: i / 60, s: i, pose: Float32Array.from({ length: 16 }, (_, k) => i + k) })) as any[];
  it('keep the faster ride and give it back', () => { const b = new Best(box()); expect(b.offer('a', 12, ride(12))).toBe(true); expect(b.offer('a', 13, ride(13))).toBe(false); expect(b.time('a')).toBe(12); const k = b.ride('a')!; expect(k.length).toBeGreaterThan(200); expect(timeAt(k, 300)).toBeCloseTo(5, 1); expect(k[20].pose[3]).toBeCloseTo(k[20].s + 3, 3); });
  it('drop old rides, not times, when the storage is full', () => { const s = box(60000), b = new Best(s); for (let i = 0; i < 6; i++) expect(b.offer('k' + i, 10, ride(10))).toBe(true); for (let i = 0; i < 6; i++) expect(b.time('k' + i)).toBe(10); expect(b.ride('k5')).not.toBeNull(); expect(b.ride('k0')).toBeNull(); });
  it('survive storage that is missing or damaged', () => { expect(new Best(null).time('a')).toBeNull(); const s = box(); s.setItem('turn-sim.best', '{oops'); s.setItem('turn-sim.ride.a', '%%%'); const b = new Best(s); expect(b.time('a')).toBeNull(); expect(b.ride('a')).toBeNull(); });
  it('are kept apart by direction, help and anything that changes the ride, but not by the light', () => { const c = defaults(), k = rideKey('p', false, 'assist', c); expect(rideKey('p', false, 'assist', { ...c, hour: 20, fog: 0.4, month: 1 })).toBe(k); for (const o of [{ water: 1 }, { luggage: 20 }, { tyreT: 20 }]) expect(rideKey('p', false, 'assist', { ...c, ...o })).not.toBe(k); expect(rideKey('p', true, 'assist', c)).not.toBe(k); expect(rideKey('p', false, 'raw', c)).not.toBe(k); });
});
