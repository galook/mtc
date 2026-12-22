import { buildPath } from '../src/world/road';
/** Straight, bend of radius R through `deg`, straight, on a slope. */
export function bend(R: number, deg: number, left = true, grade = 0.06, half = 3) {
  const px: number[] = [], py: number[] = []; let x = 0, y = 0, h = 0; const go = (L: number, k: number) => { for (let i = 0; i < L; i++) { px.push(x); py.push(y); h += k; x += Math.cos(h); y += Math.sin(h); } };
  go(170, 0); go(Math.round((deg * Math.PI * R) / 180), (left ? 1 : -1) / R); go(170, 0);
  return { road: buildPath(px, py, half, (X) => X * grade, 1, 2), at: 170 + Math.round((deg * Math.PI * R) / 360) };
}
