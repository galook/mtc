import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Shade } from '../src/render/shade';
const HIGH = new THREE.Vector3(0.4, 0.8, 0.2).normalize(), LOW = new THREE.Vector3(1, 0.05, 0).normalize();
/** Draws `n` frames and returns, for each, which of the three maps were drawn again. The camera looks along -z with the bike `gap` metres ahead. */
function film(n: number, move: (cam: THREE.PerspectiveCamera, i: number) => void, gap = 5, sun = (_i: number) => HIGH) {
  const s = new Shade(), cam = new THREE.PerspectiveCamera(), maps = [0, 1, 2].map(() => ({ shadow: { autoUpdate: true } as THREE.LightShadow })), out: boolean[][] = [];
  for (let i = 0; i < n; i++) { move(cam, i); cam.updateMatrixWorld(); const bike = new THREE.Vector3(0, 0, -gap).applyMatrix4(cam.matrixWorld); s.choose(maps, cam, sun(i), bike); out.push(maps.map((m) => m.shadow.autoUpdate)); } return out;
}
const share = (l: boolean[][], k: number) => l.filter((f) => f[k]).length / l.length;
describe('sun shadow maps', () => {
  it('draws all three at first, then the near one always and the wider ones in turns', () => { const l = film(300, () => {}); expect(l[0]).toEqual([true, true, true]); expect(share(l, 0)).toBe(1); expect(share(l, 1)).toBeCloseTo(1 / 3, 1); expect(share(l, 2)).toBeCloseTo(0.09, 1); expect(l.slice(1).some((f) => f[1] && f[2])).toBe(false); });
  it('never keeps a map for long, also while riding', () => { const l = film(400, (c) => { c.position.z -= 22 / 60; c.rotation.y += 0.004; }); for (const [k, most] of [[1, 6], [2, 14]]) { let run = 0; for (const f of l) { run = f[k] ? 0 : run + 1; expect(run).toBeLessThan(most); } } });
  it('draws them again at once when the camera jumps, turns round or the sun moves', () => { expect(film(6, (c, i) => { if (i === 5) c.position.x = 80; })[5]).toEqual([true, true, true]); expect(film(6, (c, i) => { if (i === 5) c.rotation.y = 2; })[5]).toEqual([true, true, true]); expect(film(6, () => {}, 5, (i) => (i === 5 ? LOW : HIGH))[5]).toEqual([true, true, true]); });
  it('follows the bike in whichever map its shadow falls', () => { expect(share(film(60, () => {}, 30), 1)).toBe(1); expect(share(film(60, () => {}, 120), 2)).toBe(1); expect(share(film(60, () => {}, 5, () => LOW), 1)).toBe(1); });
});
