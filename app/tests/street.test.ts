import { describe, expect, it } from 'vitest';
import { readCover } from '../src/world/cover';
import type { Osm, OsmPoint, OsmWay } from '../src/world/geo';
import type { RoadPath } from '../src/world/road';
import { layStreet, paving, type StreetSite } from '../src/world/street';
import type { P2 } from '../src/world/roofs';

const HALF = 60, box = (x: number, y: number, u: number, v = u): P2[] => [[x - u, y - v], [x + u, y - v], [x + u, y + v], [x - u, y + v], [x - u, y - v]], none: Osm = { ways: [], areas: [], trees: [], points: [] };
/** A straight road from west to east, 6 m wide */
const road = (() => { const n = 111, f = (g: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => g(i)); return { n, ds: 1, x: f((i) => i - 55), y: f(() => 0), z: f(() => 0), hdg: f(() => 0), hw: f(() => 3), k: f(() => 0), bank: f(() => 0), half: 3 } as unknown as RoadPath; })();
const houses = [[-40, 25], [0, 25], [40, 25], [-40, -25], [0, -25], [40, -25]].map(([x, y]) => ({ tags: { building: 'yes' }, outer: [box(x, y, 17, 16)], inner: [] })), way = (tags: Record<string, string>, pts: P2[], id = 1): OsmWay => ({ id, tags, pts, nodes: pts.map((_, i) => id * 100 + i) }), point = (id: number, x: number, y: number, tags: Record<string, string>): OsmPoint => ({ id, x, y, tags });
const lay = (o: Partial<Osm>, town = true, right = true) => { const osm: Osm = { ...none, ...o, areas: [...(town ? houses : []), ...(o.areas ?? [])], ways: [way({ highway: 'residential' }, [[-60, 0], [0, 0], [60, 0]]), ...(o.ways ?? [])] }, s: StreetSite = { half: HALF, osm, road, sides: [], cover: readCover({ half: HALF, osm, survey: null }), survey: null, right, edge: (_x, y) => Math.abs(y) - 3, sideEdge: () => 99 }; return layStreet(s); };

describe('street detail from the map', () => {
  it('lays pavements on both sides in town and none in the country', () => { const t = lay({}).pavements; expect(t.map((p) => p.side).sort()).toEqual([-1, 1]); for (const p of t) { expect(p.width[55]).toBeGreaterThan(1.5); expect(p.width[55]).toBeLessThanOrEqual(3.2); } expect(lay({}, false).pavements).toHaveLength(0); });
  it('lays no pavement over a lawn', () => { const p = lay({ areas: [{ tags: { landuse: 'grass' }, outer: [box(0, 6, 60, 3)], inner: [] }] }).pavements; expect(p.map((q) => q.side)).toEqual([-1]); });
  it('paints marked crossings only, and sinks the kerb there', () => { const s = lay({ points: [point(101, 0, 0, { highway: 'crossing', crossing: 'marked' }), point(7, 20, 0, { highway: 'crossing', crossing: 'unmarked' })] }); expect(s.zebras).toHaveLength(1); expect(s.pavements[0].low[55]).toBe(1); expect(s.pavements[0].low[75]).toBe(0); });
  it('moves a lamp off the carriageway and turns it to the road', () => { const [l] = lay({ points: [point(5, 10, 1, { highway: 'street_lamp' })] }).lamps; expect(l.y).toBeGreaterThan(3.2); expect(Math.sin(l.a)).toBeLessThan(-0.9); });
  it('stands a signal on the side the traffic drives on, facing it', () => { const p = [point(101, 0, 0, { highway: 'traffic_signals', 'traffic_signals:direction': 'forward' })], [r] = lay({ points: p }).signals, [l] = lay({ points: p }, true, false).signals; expect(r.y).toBeLessThan(-3); expect(l.y).toBeGreaterThan(3); expect(Math.cos(r.a)).toBeLessThan(-0.9); });
  it('leaves a gap where a wall meets the road, and hides tracks in tunnels', () => { const s = lay({ ways: [way({ barrier: 'wall' }, [[5, -9], [5, 9]], 2), way({ railway: 'tram', electrified: 'contact_line' }, [[-50, 0], [50, 0]], 3), way({ railway: 'rail', tunnel: 'yes' }, [[-50, 20], [50, 20]], 4)] }, false); expect(s.lines).toHaveLength(2); for (const l of s.lines) for (const [, y] of l.pts) expect(Math.abs(y)).toBeGreaterThan(3.2); expect(s.tracks).toHaveLength(1); expect(s.tracks[0]).toMatchObject({ street: true, wire: true }); });
  it('lays no pavement over tram rails beside the road', () => { const p = lay({ ways: [way({ railway: 'tram' }, [[-50, 4.6], [50, 4.6]], 3)] }).pavements; expect(p.map((q) => q.side)).toEqual([-1]); });
  it('knows what lies under a pavement', () => { const p = lay({}).pavements, on = paving(p, HALF), w = p[0].width[55]; expect(on(0, 3.5)).toBe(true); expect(on(0, -3.5)).toBe(true); expect(on(0, 0)).toBe(false); expect(on(0, 3 + w + 0.6)).toBe(false); });
  it('hangs wires only between mapped poles', () => { const w = way({ power: 'minor_line' }, [[-40, 30], [0, 30], [40, 30]], 6), s = lay({ ways: [w], points: [point(600, -40, 30, { power: 'pole' }), point(601, 0, 30, { power: 'pole' })] }, false); expect(s.poles).toHaveLength(2); expect(s.wires).toHaveLength(1); });
});
