import type { RoadPath } from '../world/road';
import type { P3, Sight } from './sight';

/** A place to film from, and the stretch of road (sample numbers) it is used for. */
export interface Leg { from: number; to: number; at: P3 }
/** The spots worth using for a bend, best first, and how one or a few of them cover the ride. */
export interface Coverage { legs: Leg[]; pods: P3[] }

const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** Metres before and after the bend that belong to the ride. */
export const BEFORE = 110, AFTER = 45;
/** Heights above the road that stand for the bike: engine, tank, rider's head. */
const BODY = [0.45, 1, 1.55];
/** How good the bike looks from `d` metres: not so close that the camera has to whip round, not so far that the bike is a dot. */
const near = (d: number) => (d < 9 ? 0.45 + 0.55 * cl((d - 3) / 6, 0, 1) : d < 32 ? 1 : d < 85 ? 1 - (0.6 * (d - 32)) / 53 : 0.35);
/** Seeing half of the bike is worth little, and a hidden bike is worse than a dull picture. */
const worth = (seen: number, d: number) => (seen < 0.5 ? -0.7 + seen * 0.4 : seen * near(d));

/** Room for a camera: off the road, out of the leaves and outside houses. */
export function free(s: Sight, r: RoadPath, p: P3, gap = 1): boolean {
  if (s.inside?.(p[0], p[1], p[2]) || s.room(p[0], p[1], p[2]) < 1.1 || s.ground(p[0], p[1]) > p[2] - 0.4) return false;
  for (let i = 0; i < r.n; i += 2) if (Math.hypot(r.x[i] - p[0], r.y[i] - p[1]) < r.hw[i] + gap) return false; return true;
}

/** Finds where to stand so that the bike stays in view all the way through the bend, with a second or third place only where one cannot see it all. */
export function tripods(r: RoadPath, start: number, end: number, s: Sight): Coverage {
  const D = r.ds, i0 = Math.max(1, Math.round(start - BEFORE / D)), i1 = Math.min(r.n - 2, Math.round(end + AFTER / D)), step = Math.max(1, Math.round(5 / D)), road: { i: number; w: number }[] = [];
  for (let i = i0; i <= i1; i += step) road.push({ i, w: i > start - 10 / D && i < end + 10 / D ? 3 : i < start - 60 / D ? 0.5 : 1 });
  const see = (p: P3, i: number, tall: number[]) => { let v = 0; for (const h of tall) v += s.clear(p, [r.x[i], r.y[i], r.z[i] + h]); return v / tall.length; }, far = (p: P3, i: number) => Math.hypot(r.x[i] - p[0], r.y[i] - p[1], r.z[i] + 1 - p[2]);
  interface Spot { at: P3; low: number; row: number[]; sum: number }
  let spots: Spot[] = []; const total = road.reduce((a, q) => a + q.w, 0);
  const add = (x: number, y: number, z: number, low: number) => { const at: P3 = [x, y, z]; if (!free(s, r, at)) return; spots.push({ at, low, row: [], sum: 0 }); };
  for (let k = Math.max(1, Math.round(start - 70 / D)); k <= Math.min(r.n - 2, end + 45 / D); k += step) for (const sd of [1, -1]) for (const o of [1.7, 4, 7.5, 12, 18]) {
    const d = sd * (r.hw[k] + o), x = r.x[k] - Math.sin(r.hdg[k]) * d, y = r.y[k] + Math.cos(r.hdg[k]) * d, g = Math.max(s.ground(x, y), r.z[k] - 0.4); for (const h of [1.5, 3.2]) add(x, y, g + h, (h > 2 ? 0.05 : 0) + cl((Math.abs(g - r.z[k]) - 2) * 0.02, 0, 0.15));
  }
  // a quick look at every spot first, then a careful one at the most promising
  const rate = (p: Spot, every: number, tall: number[]) => { p.row = []; let a = 0, w = 0; road.forEach((q, j) => { if (j % every) return; const v = worth(see(p.at, q.i, tall), far(p.at, q.i)); p.row[j] = v; a += v * q.w; w += q.w; }); p.sum = a / w - p.low; };
  for (const p of spots) rate(p, 3, [1]); const keep = new Set([...spots].sort((a, b) => b.sum - a.sum).slice(0, 36)); road.forEach((_, j) => { if (j % 3 === 0) [...spots].sort((a, b) => b.row[j] - a.row[j] || b.sum - a.sum).slice(0, 2).forEach((p) => keep.add(p)); });
  // walls or trees everywhere: look down from where a street lamp would hang
  for (const f of [0, 0.5, 1]) for (const sd of [1, -1]) { const k = cl(Math.round(start + (end - start) * f), 1, r.n - 2), d = sd * (r.hw[k] - 0.4); keep.add({ at: [r.x[k] - Math.sin(r.hdg[k]) * d, r.y[k] + Math.cos(r.hdg[k]) * d, r.z[k] + 5.2], low: 0.2, row: [], sum: 0 }); }
  spots = [...keep]; for (const p of spots) rate(p, 1, BODY); spots.sort((a, b) => b.sum - a.sum);

  /** Best use of a few spots along the road. Moving costs as much as not seeing the bike for a few metres. */
  const MOVE = 0.055 * total, cover = (use: Spot[]) => { const n = road.length, back: number[][] = []; let f = use.map((p) => p.row[0] * road[0].w); for (let j = 1; j < n; j++) { let b = 0; for (let k = 1; k < use.length; k++) if (f[k] > f[b]) b = k; const from: number[] = []; f = use.map((p, k) => { const stay = f[k] >= f[b] - MOVE; from[k] = stay ? k : b; return (stay ? f[k] : f[b] - MOVE) + p.row[j] * road[j].w; }); back[j] = from; } let k = 0; f.forEach((v, q) => { if (v > f[k]) k = q; }); const sum = f[k] - use.reduce((a, p) => a + p.low, 0) * total * 0.5, way = [k]; for (let j = n - 1; j > 0; j--) way.unshift((k = back[j][k])); return { sum, way }; };
  let best = { use: [spots[0]], ...cover([spots[0]]) }; for (let a = 0; a < spots.length; a++) { const c = cover([spots[a]]); if (c.sum > best.sum) best = { use: [spots[a]], ...c }; }
  const one = best; for (let a = 0; a < spots.length; a++) for (let b = a + 1; b < spots.length; b++) { const c = cover([spots[a], spots[b]]); if (c.sum > best.sum) best = { use: [spots[a], spots[b]], ...c }; }
  if (best !== one) { const two = best; for (const p of spots) { const c = cover([...two.use, p]); if (c.sum > best.sum) best = { use: [...two.use, p], ...c }; } }
  const legs: Leg[] = []; best.way.forEach((k, j) => { const i = road[j].i, l = legs.at(-1), at = best.use[k].at; if (l && l.at === at) l.to = i + step; else legs.push({ from: i, to: i + step, at }); }); legs[0].from = -1; legs[legs.length - 1].to = r.n + 1;
  // a choice of places that look different, for the replay
  const pods = best.use.map((p) => p.at); for (const p of spots) if (pods.length < 9 && pods.every((q) => Math.hypot(q[0] - p.at[0], q[1] - p.at[1]) > 14)) pods.push(p.at); return { legs, pods };
}

/** A place close to where the bike and its rider slide and come to rest. `path` holds the points that must stay in view, the last ones matter most. */
export function byCrash(path: P3[], s: Sight, r: RoadPath): P3 {
  const e = path[path.length - 1]; let best: P3 = [e[0], e[1], e[2] + 7], bs = -1e9; const a0 = Math.atan2(path[0][1] - e[1], path[0][0] - e[0]);
  for (const d of [6, 8.5, 12, 17]) for (let k = 0; k < 24; k++) for (const h of [1.5, 3, 5.5]) {
    const a = a0 + (k * Math.PI) / 12, x = e[0] + Math.cos(a) * d, y = e[1] + Math.sin(a) * d, p: P3 = [x, y, Math.max(s.ground(x, y), e[2] - 1.5) + h]; if (s.inside?.(...p) || s.room(...p) < 0.9) continue;
    let v = 0, w = 0; path.forEach((q, i) => { const u = i > path.length * 0.7 ? 2 : 1, near = Math.hypot(q[0] - p[0], q[1] - p[1]); v += u * (near < 2.5 ? 0 : s.clear(p, [q[0], q[1], q[2] + 0.25])); w += u; }); const score = v / w - Math.abs(d - 8.5) * 0.012 - h * 0.02 - (free(s, r, p, 0) ? 0 : 0.03); if (score > bs) { bs = score; best = p; }
  }
  return best;
}
