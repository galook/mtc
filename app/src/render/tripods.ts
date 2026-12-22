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

interface Spot { at: P3; /** Handicap of a place that is not as nice */ low: number; /** What it is worth at every step */ row: number[]; sum: number }
/** Best use of up to three places, one step after another. `move` is what a cut costs. */
function choose(spots: Spot[], w: number[], move: number, dear: number): { use: Spot[]; way: number[]; sum: number } {
  const cover = (use: Spot[]) => { const n = w.length, back: number[][] = []; let f = use.map((p) => p.row[0] * w[0]); for (let j = 1; j < n; j++) { let b = 0; for (let k = 1; k < use.length; k++) if (f[k] > f[b]) b = k; const from: number[] = []; f = use.map((p, k) => { const stay = f[k] >= f[b] - move; from[k] = stay ? k : b; return (stay ? f[k] : f[b] - move) + p.row[j] * w[j]; }); back[j] = from; } let k = 0; f.forEach((v, q) => { if (v > f[k]) k = q; }); const way = [k], sum = f[k] - use.reduce((a, p) => a + p.low, 0) * dear; for (let j = n - 1; j > 0; j--) way.unshift((k = back[j][k])); return { use, way, sum }; };
  let best = cover([spots[0]]); const better = (use: Spot[]) => { const c = cover(use); if (c.sum > best.sum) best = c; }; for (const p of spots) better([p]); for (let a = 0; a < spots.length; a++) for (let b = a + 1; b < spots.length; b++) better([spots[a], spots[b]]); if (best.use.length > 1) { const two = best.use; for (const p of spots) if (!two.includes(p)) better([...two, p]); } return best;
}

/** Finds where to stand so that the bike stays in view all the way through the bend, with a second or third place only where one cannot see it all. */
export function tripods(r: RoadPath, start: number, end: number, s: Sight): Coverage {
  const D = r.ds, i0 = Math.max(1, Math.round(start - BEFORE / D)), i1 = Math.min(r.n - 2, Math.round(end + AFTER / D)), step = Math.max(1, Math.round(5 / D)), road: { i: number; w: number }[] = [];
  for (let i = i0; i <= i1; i += step) road.push({ i, w: i > start - 10 / D && i < end + 10 / D ? 3 : i < start - 60 / D ? 0.5 : 1 });
  const see = (p: P3, i: number, tall: number[]) => { let v = 0; for (const h of tall) v += s.clear(p, [r.x[i], r.y[i], r.z[i] + h]); return v / tall.length; }, far = (p: P3, i: number) => Math.hypot(r.x[i] - p[0], r.y[i] - p[1], r.z[i] + 1 - p[2]);
  let spots: Spot[] = []; const total = road.reduce((a, q) => a + q.w, 0);
  const add = (x: number, y: number, z: number, low: number) => { const at: P3 = [x, y, z]; if (!free(s, r, at)) return; spots.push({ at, low, row: [], sum: 0 }); };
  for (let k = Math.max(1, Math.round(start - 70 / D)); k <= Math.min(r.n - 2, end + 45 / D); k += step) for (const sd of [1, -1]) for (const o of [1.7, 4, 7.5, 12, 18]) {
    const d = sd * (r.hw[k] + o), x = r.x[k] - Math.sin(r.hdg[k]) * d, y = r.y[k] + Math.cos(r.hdg[k]) * d, g = Math.max(s.ground(x, y), r.z[k] - 0.4); for (const h of [1.5, 3.2]) add(x, y, g + h, (h > 2 ? 0.05 : 0) + cl((Math.abs(g - r.z[k]) - 2) * 0.02, 0, 0.15));
  }
  // a quick look at every spot first, then a careful one at the most promising
  const rate = (p: Spot, every: number, tall: number[]) => { p.row = []; let a = 0, w = 0; road.forEach((q, j) => { if (j % every) return; const v = worth(see(p.at, q.i, tall), far(p.at, q.i)); p.row[j] = v; a += v * q.w; w += q.w; }); p.sum = a / w - p.low; };
  for (const p of spots) rate(p, 4, [1]); const keep = new Set([...spots].sort((a, b) => b.sum - a.sum).slice(0, 36)); road.forEach((_, j) => { if (j % 4 === 0) [...spots].sort((a, b) => b.row[j] - a.row[j] || b.sum - a.sum).slice(0, 2).forEach((p) => keep.add(p)); });
  // walls or trees everywhere: look down from where a street lamp would hang
  for (const f of [0, 0.5, 1]) for (const sd of [1, -1]) { const k = cl(Math.round(start + (end - start) * f), 1, r.n - 2), d = sd * (r.hw[k] - 0.4); keep.add({ at: [r.x[k] - Math.sin(r.hdg[k]) * d, r.y[k] + Math.cos(r.hdg[k]) * d, r.z[k] + 5.2], low: 0.2, row: [], sum: 0 }); }
  spots = [...keep]; for (const p of spots) rate(p, 1, BODY); spots.sort((a, b) => b.sum - a.sum);

  const best = choose(spots, road.map((q) => q.w), 0.055 * total, total * 0.5);
  const legs: Leg[] = []; best.way.forEach((k, j) => { const i = road[j].i, l = legs.at(-1), at = best.use[k].at; if (l && (l.at === at || best.use[k].row[j] < 0.25)) l.to = i + step; else legs.push({ from: i, to: i + step, at }); }); legs[0].from = -1; legs[legs.length - 1].to = r.n + 1;
  // a choice of places that look different, for the replay
  const pods = best.use.map((p) => p.at); for (const p of spots) if (pods.length < 9 && pods.every((q) => Math.hypot(q[0] - p.at[0], q[1] - p.at[1]) > 14)) pods.push(p.at); return { legs, pods };
}

/** A moment of a fall: when, how fast the bike still is, and the points of bike and rider that should be in view. */
export interface Moment { t: number; v: number; marks: P3[] }
/**
 * Where to film a fall from: next to the slide while it lasts, closer once everything lies still,
 * which is often under a tree. `now` is where the camera already stands; it stays there if that is good enough.
 */
export function fallen(m: Moment[], s: Sight, now?: P3): { from: number; at: P3 }[] {
  const end = m[m.length - 1], half = m[m.length >> 1], centres = [end.marks[0], half.marks[0], ...(end.marks[3] ? [end.marks[3]] : [])], a0 = Math.atan2(m[0].marks[0][1] - end.marks[0][1], m[0].marks[0][0] - end.marks[0][0]), gap = Math.max(1, Math.floor(m.length / 6));
  const suits = (d: number, v: number) => (d < 1.6 ? -0.5 : d < 4 + v * 0.35 ? 0.55 + 0.3 * cl((d - 1.6) / 3, 0, 1) - cl(v * 0.03, 0, 0.4) : d < 14 ? 1 : 1 - cl((d - 14) / 50, 0, 0.6)), rate = (p: Spot, all: boolean) => { let a = 0, n = 0; p.row = m.map((q, j) => { if (!all && j % gap && j !== m.length - 1) return 0; const ps = all ? q.marks : q.marks.filter((_, i) => i % 3 === 0); let v = 0, d = 1e9; for (const u of ps) { v += s.clear(p.at, u) / ps.length; d = Math.min(d, Math.hypot(u[0] - p.at[0], u[1] - p.at[1], u[2] - p.at[2])); } const w = v < 0.5 ? v * 1.2 - 0.8 : v * suits(d, q.v); a += w; n++; return w; }); p.sum = a / n - p.low; };
  let spots: Spot[] = []; for (const c of centres) for (const d of [2.6, 4.2, 6.5, 9, 13]) for (let k = 0; k < 16; k++) for (const h of [0.8, 1.9, 4]) { const a = a0 + (k * Math.PI) / 8, x = c[0] + Math.cos(a) * d, y = c[1] + Math.sin(a) * d, at: P3 = [x, y, Math.max(s.ground(x, y), c[2] - 1.5) + h]; if (!s.inside?.(...at) && s.room(...at) > 0.45) spots.push({ at, low: h * 0.015, row: [], sum: 0 }); }
  for (const p of spots) rate(p, false); const keep = new Set([...spots].sort((a, b) => b.sum - a.sum).slice(0, 24)); m.forEach((_, j) => { if (j % gap === 0 || j === m.length - 1) [...spots].sort((a, b) => b.row[j] - a.row[j] || b.sum - a.sum).slice(0, 3).forEach((p) => keep.add(p)); });
  spots = [...keep]; if (now) spots.unshift({ at: now, low: -0.08, row: [], sum: 0 }); if (!spots.length) return [{ from: m[0].t, at: [end.marks[0][0], end.marks[0][1], end.marks[0][2] + 7] }]; for (const p of spots) rate(p, true);
  const step = m.length > 1 ? (end.t - m[0].t) / (m.length - 1) : 0.2, best = choose(spots, m.map((_, j) => (j ? 1 : 5)), 1.1 / Math.max(0.05, step), m.length), out: { from: number; at: P3 }[] = [];
  best.way.forEach((k, j) => { const p = best.use[k]; if (out.at(-1)?.at !== p.at && (!out.length || p.row[j] > 0.3)) out.push({ from: m[j].t, at: p.at }); }); return out; // never cut to a place before it has a view
}
