import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isAt, middle, onMap, outline, same, sentence, words, type Bend } from '../src/app/bend';
import { LISTED } from '../src/app/pictures';
import { PASSES } from '../src/app/places';
import { OURS, told } from '../src/app/told';
import { reversed } from '../src/world/road';
import { bend } from './bend';
import { ROADS } from './roads';

const metres = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180)) * 111320;
describe('cards of the built-in bends', () => {
  it('has the shape of every bend in the list, near the place it is listed at', () => {
    const at = PASSES.flatMap((p) => p.bends); expect(LISTED.map((b) => [b.lat, b.lon])).toEqual(at);
    for (const b of LISTED) { expect.soft(metres(middle(b), [b.lat, b.lon]), b.name).toBeLessThan(60); expect.soft(b.line.length / 2, b.name).toBeGreaterThan(b.to); expect.soft(b.from, b.name).toBeLessThan(b.to); }
  });
  it('agrees with the saved roads, whichever way they run', () => {
    for (const b of LISTED) { const q = ROADS.find((r) => r.name === b.name)!, o = outline(q.road, q.at), far = Math.hypot(middle(b)[0] - middle({ ...b, ...o })[0], middle(b)[1] - middle({ ...b, ...o })[1]); if (far > 1e-4) continue; expect.soft(Math.abs(b.angle - o.angle), b.name).toBeLessThan(6); expect.soft(Math.abs(b.radius - o.radius), b.name).toBeLessThanOrEqual(2); expect.soft(Math.abs(Math.abs(b.grade!) - Math.abs(o.grade!)), b.name).toBeLessThan(1.5); }
  });
});
describe('the outline of a turn', () => {
  const { road, at } = bend(20, 90, true, 0.06), b: Bend = { lat: 46.5, lon: 8.4, name: 'Test', surface: 'sma', ...outline(road, at) };
  it('gives the numbers of the turn', () => { expect(b.left).toBe(true); expect(Math.abs(b.angle - 90)).toBeLessThan(8); expect(Math.abs(b.radius - 20)).toBeLessThan(3); expect(sentence(b)).toMatch(/^\d+° left, \d+ m radius, \d\.\d% uphill, asphalt$/); });
  it('says level instead of a tiny slope, and nothing about a slope it does not know', () => { expect(words({ ...b, grade: 0.3 }).slope).toBe('level'); expect(sentence({ ...b, grade: undefined, surface: undefined })).toMatch(/radius$/); });
  it('follows the road with few points', () => {
    expect(b.line.length / 2).toBeLessThan(60); let worst = 0;
    for (let i = 20; i < road.n - 20; i++) { let d = 1e9; for (let j = 2; j < b.line.length; j += 2) { const [ax, ay, bx, by] = b.line.slice(j - 2, j + 2), ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((road.x[i] - ax) * ex + (road.y[i] - ay) * ey) / (ex * ex + ey * ey || 1))); d = Math.min(d, Math.hypot(road.x[i] - ax - ex * t, road.y[i] - ay - ey * t)); } worst = Math.max(worst, d); } expect(worst).toBeLessThan(0.3);
  });
  it('tells the two ways round apart', () => { const back = { ...b, ...outline(reversed(road), road.n - 1 - at) }; expect(back.left).toBe(false); expect(back.grade).toBeCloseTo(-b.grade!, 0); expect(same(b, back)).toBe(false); expect(same(b, { ...b, lat: b.lat + 0.00003 })).toBe(true); });
  it('is found again from an address with rounded numbers', () => { const p = { ...b, lat: 46.5000012, hint: { from: 0.1234, to: 1.6789 } }; expect(isAt(p, 46.5, 8.4, { from: Math.round(0.1234 * 57.2958) / 57.2958, to: Math.round(1.6789 * 57.2958) / 57.2958 })).toBe(true); expect(isAt(p, 46.5, 8.4)).toBe(false); expect(isAt(b, 46.5, 8.4)).toBe(true); });
  it('lies on the map where the turn is', () => { const [la, lo] = middle(b), l = onMap(b, 40); expect(Math.min(...l.map(([x, y]) => metres([y, x], [la, lo])))).toBeLessThan(0.1); let L = 0; for (let i = 1; i < l.length; i++) L += metres([l[i][1], l[i][0]], [l[i - 1][1], l[i - 1][0]]); expect(L).toBeGreaterThan(80 + 25); expect(L).toBeLessThan(80 + 45); });
});
describe('what the user is told when a bend cannot be built', () => {
  // server/canopy.ts is left out: a bend without tree heights is still built, so what it says never gets here
  const code = ['src', 'server'].flatMap((d) => (readdirSync(new URL(`../${d}`, import.meta.url), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && f !== 'canopy.ts').map((f) => readFileSync(new URL(`../${d}/${f}`, import.meta.url), 'utf8')));
  it('passes on the messages the app wrote and nothing else', () => { for (const m of OURS) expect(told(new Error(m))).toBe(m); for (const e of [new DOMException('The source image could not be decoded.', 'InvalidStateError'), new TypeError('Failed to fetch.'), new Error('fetch failed'), 'oops.', null]) expect(told(e)).toBe('That bend could not be built. Try another one.'); });
  it('knows every message in the code that is written for people', () => { const thrown = new Set(code.flatMap((t) => [...t.matchAll(/new Error\([^'`]*'([A-Z][^']*\.)'\)/g)].map((m) => m[1]))); expect([...thrown].filter((m) => !OURS.has(m))).toEqual([]); for (const m of OURS) expect(code.filter((t) => t.includes(m)).length, m).toBeGreaterThan(1); });
});
describe('bends ridden lately', () => {
  const kept = new Map<string, string>(), place = (name: string, R: number, left = true) => { const { road, at } = bend(R, 120, left); return { name, surface: 'sma', road, cornerAt: at } as any; };
  beforeEach(() => { kept.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) }); vi.resetModules(); });
  const load = async () => (await import('../src/app/recent')).recent;
  it('come newest first, once each, and are there after a reload', async () => {
    const r = await load(); r.add(place('A', 20), 50, 14); r.add(place('B', 30), 50.1, 14); r.add(place('A', 20), 50, 14); expect(r.list.map((b) => b.name)).toEqual(['A', 'B']);
    vi.resetModules(); const again = await load(); expect(again.list.map((b) => [b.name, b.radius])).toEqual(r.list.map((b) => [b.name, b.radius])); again.clear(); expect(kept.get('turn-sim.ridden')).toBe('[]');
  });
  it('keep only the last twelve', async () => { const r = await load(); for (let i = 0; i < 20; i++) r.add(place(`R${i}`, 20), 50 + i / 10, 14); expect(r.list.length).toBe(12); expect(r.list[0].name).toBe('R19'); });
  it('start empty when what was kept is damaged', async () => { for (const bad of ['{', '7', '[null, {"line": 3}, {"lat": 1, "lon": 2, "line": [1, 2], "to": 9}]']) { kept.set('turn-sim.ridden', bad); vi.resetModules(); expect((await load()).list).toEqual([]); } });
  it('work without storage', async () => { vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } }); const r = await load(); r.add(place('A', 20), 50, 14); expect(r.list.length).toBe(1); });
});
