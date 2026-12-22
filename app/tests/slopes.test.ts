import { describe, expect, it } from 'vitest';
import type { Canopy } from '../src/world/canopy';
import type { OsmArea } from '../src/world/geo';
import { farTrees, PATCH, type FarSite } from '../src/world/slopes';
import { density } from '../src/world/stands';

const half = 1500, n = 750, box = (x: number, y: number, w: number): [number, number][] => [[x - w, y - w], [x + w, y - w], [x + w, y + w], [x - w, y + w], [x - w, y - w]];
const survey = (h: number, green: number | null = 0.3): Canopy => ({ credit: 'test', source: 'cz', half, n, h: new Float32Array(n * n).fill(h), green: green === null ? null : new Float32Array(n * n).fill(green) });
const plant = (o: Partial<FarSite> = {}) => [...farTrees({ survey: survey(24), areas: [], lat: 50, altitude: 1000, from: 420, reach: 1500, most: 550, ...o })].flat();
const area = (tags: Record<string, string>, x: number, y: number, w: number): OsmArea => ({ tags, outer: [box(x, y, w)], inner: [] });

describe('trees on the slopes further out', () => {
  it('stands as many on a hectare as a real wood of that height has', () => { const t = plant().filter((p) => p.x > 500 && p.x < 900 && Math.abs(p.y) < 200); expect(t.length / 16 / density(24)).toBeGreaterThan(0.85); expect(t.length / 16 / density(24)).toBeLessThan(1.15); });
  it('never draws more than asked for, however young the wood', () => { const t = plant({ survey: survey(6), most: 180 }).filter((p) => p.x > 500 && p.x < 900 && Math.abs(p.y) < 200); expect(t.length / 16).toBeLessThan(200); });
  it('leaves the detailed square and everything past the edge alone', () => { for (const p of plant()) { expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeGreaterThanOrEqual(420); expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1500); } });
  it('gets lower and thinner towards the edge', () => { const t = plant(), tall = (a: number, b: number) => { const l = t.filter((p) => { const d = Math.hypot(p.x, p.y); return d > a && d < b; }); return l.reduce((q, p) => q + p.h, 0) / l.length; }; expect(tall(1400, 1500)).toBeLessThan(tall(900, 1100) * 0.6); const ring = (a: number, b: number) => t.filter((p) => { const d = Math.hypot(p.x, p.y); return d > a && d < b; }).length / (b * b - a * a); expect(ring(1400, 1500)).toBeLessThan(ring(900, 1100) * 0.6); });
  it('plants nothing on roofs, bare rock, mown ground or where the photo shows nothing green', () => {
    const inside = (p: { x: number; y: number }) => Math.abs(p.x - 800) < 60 && Math.abs(p.y) < 60; expect(plant().some(inside)).toBe(true);
    expect(plant({ areas: [area({ building: 'yes' }, 800, 0, 60)] }).some(inside)).toBe(false); expect(plant({ areas: [area({ natural: 'scree' }, 800, 0, 60)] }).some(inside)).toBe(false);
    expect(plant({ survey: survey(1) })).toHaveLength(0); expect(plant({ survey: survey(24, -0.2) })).toHaveLength(0); expect(plant({ survey: survey(24, null) }).length).toBeGreaterThan(1000);
  });
  it('takes the kind of tree from the map', () => { const share = (leaf_type: string) => { const t = plant({ areas: [area({ natural: 'wood', leaf_type }, 0, 0, 1500)] }); return t.filter((p) => p.cone).length / t.length; }; expect(share('needleleaved')).toBeGreaterThan(0.9); expect(share('broadleaved')).toBeLessThan(0.1); });
  it('comes in squares, so the work can be spread out, and the same each time', () => { const a = [...farTrees({ survey: survey(24), areas: [], lat: 50, altitude: 1000, from: 420, reach: 1500, most: 550 })]; expect(a.length).toBeGreaterThan(60); for (const s of a) { const x = s.map((p) => p.x), y = s.map((p) => p.y); expect(Math.max(...x) - Math.min(...x)).toBeLessThanOrEqual(PATCH); expect(Math.max(...y) - Math.min(...y)).toBeLessThanOrEqual(PATCH); } expect(plant()).toEqual(a.flat()); });
});
