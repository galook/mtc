import { describe, expect, it } from 'vitest';
import type { Canopy } from '../src/world/canopy';
import { fillRings, findCrowns, grow } from '../src/world/crowns';
import { Frame, parseOsm, type Osm } from '../src/world/geo';
import { layPlants, type Site } from '../src/world/vegetation';

const half = 60, n = 240, none: Osm = { ways: [], areas: [], trees: [] }, box = (x: number, y: number, w: number): [number, number][] => [[x - w, y - w], [x + w, y - w], [x + w, y + w], [x - w, y + w], [x - w, y - w]];
/** Survey with round crowns, and optionally a roof the infrared photo shows as not green. */
function survey(trees: [number, number, number, number][], roof?: [number, number, number, number], source = 'cz'): Canopy {
  const h = new Float32Array(n * n), green = new Float32Array(n * n).fill(0.3); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -half + (i + 0.5) / 2, y = half - (j + 0.5) / 2, k = j * n + i; for (const [a, b, z, r] of trees) { const d = Math.hypot(x - a, y - b); if (d < r) h[k] = Math.max(h[k], z * (1 - 0.5 * (d / r) ** 2)); } if (roof && Math.abs(x - roof[0]) < roof[2] && Math.abs(y - roof[1]) < roof[2]) { h[k] = roof[3]; green[k] = -0.2; } }
  return { credit: 'test', source, half, n, h, green };
}
const site = (o: Partial<Site>): Site => ({ half, lat: 50, altitude: 250, osm: none, survey: null, clear: () => 99, away: () => 10, ...o });

describe('trees from the height survey', () => {
  it('finds a lone tree where it stands, with its height and width', () => { const p = layPlants(site({ survey: survey([[12, -20, 14, 4]]) })); expect(p).toHaveLength(1); expect(Math.hypot(p[0].x - 12, p[0].y + 20)).toBeLessThan(0.7); expect(p[0].h).toBeGreaterThan(12.5); expect(p[0].h).toBeLessThan(15); expect(p[0].r).toBeGreaterThan(3.2); expect(p[0].r).toBeLessThan(4.5); expect(p[0].source).toBe('measured'); });
  it('keeps a street row apart, tree by tree', () => { const at = [-40, -30, -20, -10, 0, 10, 20, 30, 40]; expect(layPlants(site({ survey: survey(at.map((x) => [x, 5, 10, 4.4])) }))).toHaveLength(at.length); });
  it('plants nothing on a roof the map does not know, nor on one it does', () => { const s = survey([], [0, 0, 10, 12]); expect(layPlants(site({ survey: s }))).toHaveLength(0); s.green!.fill(0.3); const osm = { ...none, areas: [{ tags: { building: 'yes' }, outer: [box(0, 0, 10)], inner: [] }] }; expect(layPlants(site({ survey: s, osm }))).toHaveLength(0); });
  it('plants nothing where the survey sees bare ground, however green the photo', () => expect(layPlants(site({ survey: survey([]), photo: () => [40, 60, 30] }))).toHaveLength(0));
  it('keeps the courtyard tree of a block', () => { const osm = { ...none, areas: [{ tags: { building: 'yes' }, outer: [box(0, 0, 25)], inner: [box(0, 0, 12)] }] }; expect(layPlants(site({ osm, survey: survey([[0, 0, 11, 4]]) }))).toHaveLength(1); });
  it('stands a trunk beside the road when the crown hangs over it', () => { const p = layPlants(site({ survey: survey([[1, 0, 12, 4]]), clear: (x) => Math.abs(x) - 3 })); expect(p).toHaveLength(1); expect(Math.abs(p[0].x)).toBeGreaterThanOrEqual(3.7); expect(Math.abs(p[0].x)).toBeLessThan(5.5); });
  it('draws mapped scrub as bushes even where it grows tall', () => { const osm = { ...none, areas: [{ tags: { natural: 'scrub' }, outer: [box(0, 0, 50)], inner: [] }] }, p = layPlants(site({ osm, altitude: 1850, survey: survey([[-10, 0, 5, 2.5], [10, 0, 5, 2.5], [0, 20, 16, 3]]) })); expect(p).toHaveLength(3); expect(p.filter((q) => q.kind === 'bush')).toHaveLength(2); });
  it('does not take an unmapped roof for trees where no infrared photo helps', () => { const v = survey([]); for (let j = 0; j < v.n; j++) for (let i = 0; i < v.n; i++) if (Math.abs(i - v.n / 2) < 24 && Math.abs(j - v.n / 2) < 40) v.h[j * v.n + i] = 14; const p = layPlants(site({ survey: { ...v, source: 'nl', green: null }, photo: () => [40, 44, 36], blurred: true })); expect(p.filter((q) => Math.abs(q.x) < 9 && Math.abs(q.y) < 17)).toHaveLength(0); });
  it('drops a crown that has no place to stand', () => expect(layPlants(site({ survey: survey([[0, 0, 12, 3]]), clear: (x) => Math.abs(x) - 30 }))).toHaveLength(0));
});
describe('trees from the map', () => {
  const tree = (x: number, y: number, tags: Record<string, string> = {}) => ({ x, y, tags });
  it('takes the kind and spot from the map and the height from the survey', () => { const p = layPlants(site({ osm: { ...none, trees: [tree(10.5, 0, { genus: 'Pinus' })] }, survey: survey([[10, 0, 16, 4]]) })); expect(p).toHaveLength(1); expect(p[0]).toMatchObject({ x: 10.5, y: 0, kind: 'conifer', source: 'measured' }); expect(p[0].h).toBeGreaterThan(14); });
  it('splits one merged crown between the trees mapped in it', () => expect(layPlants(site({ osm: { ...none, trees: [tree(-2, 0), tree(2, 0)] }, survey: survey([[0, 0, 12, 5]]) }))).toHaveLength(2));
  it('adds a mapped tree the survey is too old to show, kept small', () => { const p = layPlants(site({ osm: { ...none, trees: [tree(0, 0, { height: '20' })] }, survey: survey([]) })); expect(p).toHaveLength(1); expect(p[0].source).toBe('mapped'); expect(p[0].h).toBeLessThanOrEqual(5); });
  it('reads the tags of single trees', () => { const o = parseOsm(new Frame(50, 14), [{ type: 'node', id: 1, lat: 50, lon: 14, tags: { natural: 'tree', leaf_type: 'needleleaved' } }]); expect(o.trees[0].tags.leaf_type).toBe('needleleaved'); expect(Math.hypot(o.trees[0].x, o.trees[0].y)).toBeLessThan(0.01); });
});
describe('without a survey', () => {
  it('never guesses trees from dark spots in a town', () => { const dark = (): [number, number, number] => [30, 38, 28], houses = { ...none, areas: [-40, 0, 40].flatMap((x) => [-40, 0, 40].map((y) => ({ tags: { building: 'yes' }, outer: [box(x, y, 8)], inner: [] }))) }, quarter = { ...none, areas: [{ tags: { landuse: 'residential' }, outer: [box(0, 0, 60)], inner: [] }] }; for (const osm of [houses, quarter]) expect(layPlants(site({ osm, photo: dark }))).toHaveLength(0); expect(layPlants(site({ photo: dark })).length).toBeGreaterThan(20); });
  it('still fills a mapped wood', () => { const osm = { ...none, areas: [{ tags: { natural: 'wood' }, outer: [box(0, 0, 40)], inner: [] }] }, p = layPlants(site({ osm, photo: (x, y) => (Math.max(Math.abs(x), Math.abs(y)) < 40 ? [50, 60, 40] : [120, 120, 120]) })); expect(p.length).toBeGreaterThan(150); expect(p.every((q) => q.source === 'estimated' && Math.abs(q.x) < 41)).toBe(true); });
});
describe('grid helpers', () => {
  it('fills rings and leaves holes', () => { const g = { n, half }, o = new Uint8Array(n * n); fillRings(g, o, [box(0, 0, 10), box(0, 0, 5)], 1); expect(o.reduce((a, b) => a + b, 0) / 4).toBeCloseTo(300, -1); expect(o[(n / 2) * n + n / 2]).toBe(0); });
  it('grows a mark by whole metres', () => { const o = new Uint8Array(n * n); o[120 * n + 120] = 1; expect(grow({ n, half }, o, 1).reduce((a, b) => a + b, 0)).toBe(25); });
  it('is quick enough for a forest', () => { const N = 1680, h = new Float32Array(N * N).map((_, k) => 15 + 6 * Math.sin(k * 0.9) * Math.cos(k / N)), t = process.cpuUsage().user; findCrowns({ n: N, half: 420 }, h, new Uint8Array(N * N).fill(1)); /* processor time, so a busy machine does not fail it */ expect((process.cpuUsage().user - t) / 1000).toBeLessThan(6000); });
});
