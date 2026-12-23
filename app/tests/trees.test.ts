import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Sight } from '../src/render/sight';
import { choose, edges, readTrees, TREES, type TreeName } from '../src/render/trees';
import { usual } from '../src/world/crowns';

const file = readFileSync('public/scans/trees.bin'), trees = readTrees(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), wide = (n: TreeName) => trees[n].wide;
describe('grown trees', () => {
  it('are all in the file, one high, with their feet on the ground and pictures inside the sheet', () => {
    expect(Object.keys(trees).sort()).toEqual([...TREES].sort());
    for (const n of TREES) {
      const { leaves, wood, frame } = trees[n]; leaves.computeBoundingBox(); wood.computeBoundingBox(); const a = leaves.boundingBox!, b = wood.boundingBox!; expect(a.max.z, n).toBeGreaterThan(0.9); expect(a.max.z, n).toBeLessThan(n.startsWith('bush') ? 1.25 : 1.06); expect(b.min.z, n).toBeLessThan(0.005); expect(b.min.z, n).toBeGreaterThan(-0.02);
      for (const k of ['position', 'normal', 'uv', 'open'] as const) for (const v of leaves.attributes[k].array) expect(Number.isFinite(v)).toBe(true); for (const v of leaves.attributes.uv.array) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      expect(Math.max(...leaves.index!.array)).toBeLessThan(leaves.attributes.position.count); expect(Math.max(...wood.index!.array)).toBeLessThan(wood.attributes.position.count); expect(frame[0], n).toBeGreaterThan(wide(n) * 0.95); expect(leaves.index!.count / 3, n).toBeLessThan(7000);
    }
  });
  it('look like their kind: a spruce tapers to a point and a wood\'s trees have bare trunks', () => { const p = (n: TreeName) => trees[n].profile; expect(p('spruceB')[14]).toBeLessThan(p('spruceB')[4] * 0.45); expect(p('beechB')[13]).toBeGreaterThan(p('beechB')[8] * 0.5); expect(p('spruceA')[2]).toBe(0); expect(p('beechA')[2]).toBe(0); expect(p('spruceB')[2]).toBeGreaterThan(0.08); expect(p('beechB')[2]).toBeGreaterThan(0.05); });
  it('stand in for every plant without being stretched out of shape', () => {
    for (const kind of ['conifer', 'broadleaf', 'bush'] as const) for (let h = kind === 'bush' ? 1 : 3; h < 45; h += 1.7) for (const f of [0.6, 1, 1.6]) for (const open of [false, true]) { const c = choose({ kind, h, r: usual(h) * f }, wide, open, 0.5, 0.4); expect(trees[c.name].conifer).toBe(kind === 'conifer'); expect(c.name.startsWith('bush')).toBe(kind === 'bush'); expect(c.w / c.h).toBeGreaterThan(0.4); expect(c.w / c.h).toBeLessThan(1.65); expect(c.h / h).toBeCloseTo(kind === 'bush' ? 1.1 : 1, 5); }
    expect(choose({ kind: 'conifer', h: 25, r: 3 }, wide, false, 0, 0).name).toBe('spruceA'); expect(choose({ kind: 'conifer', h: 25, r: 3 }, wide, true, 0, 0).name).toBe('spruceB'); expect(choose({ kind: 'broadleaf', h: 25, r: 4 }, wide, true, 0, 0).name).toBe('beechB'); expect(choose({ kind: 'broadleaf', h: 25, r: 4 }, wide, false, 0, 0).name).toBe('beechA');
  });
  it('keep their leaves down to the ground only at the edge of a wood or alone', () => {
    const wood = Array.from({ length: 121 }, (_, i) => ({ x: (i % 11) * 4.5 + 0.3, y: Math.floor(i / 11) * 4.5 - 0.2, h: 20 })), e = edges([...wood, { x: 200, y: 0, h: 20 }, { x: 24, y: 24, h: 5 }]); expect(e[0]).toBe(1); expect(e[5]).toBe(1); expect(e[60]).toBe(0); expect(e[49]).toBe(0); expect(e[121]).toBe(1); expect(e[122]).toBe(0);
  });
  it('hide the bike from a camera where they are drawn, and not under a bare trunk', () => {
    const at = (n: TreeName) => new Sight(() => 0, [{ x: 0, y: 0, r: 2.5, h: 20, kind: 'conifer', crown: trees[n].profile.map((v) => v * 20) }]), see = (s: Sight, z: number) => s.clear([-12, 1, z], [12, 1, z]); expect(see(at('spruceB'), 3)).toBe(0); expect(see(at('spruceA'), 3)).toBe(1); expect(see(at('spruceA'), 10)).toBeLessThan(0.2);
  });
});
