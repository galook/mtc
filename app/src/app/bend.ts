import type { Material } from '../physics/conditions';
import { findCorner, type RoadPath } from '../world/road';
import type { Hint } from '../world/turns';
import { s } from './dom';

/** A turn as the start screen knows it: where it is, its numbers and its outline. */
export interface Bend {
  lat: number; lon: number; /** Which way through the turn, for one picked on the map */ hint?: Hint; name: string;
  /** [degrees] */ angle: number; left: boolean; /** [m] */ radius: number; /** Climb in percent, minus when it goes down */ grade?: number; surface?: Material;
  /** Middle of the road in metres east and north of lat and lon: x, y, x, y and so on */ line: number[];
  /** Points of the line where the turn starts and ends */ from: number; to: number; /** Road width [m] */ width: number;
}
export type Outline = Pick<Bend, 'angle' | 'left' | 'radius' | 'grade' | 'line' | 'from' | 'to' | 'width'>;

const one = (v: number) => Math.round(v * 10) / 10;

/** Leave out points that a straight line between their neighbours passes within `tol` metres of. */
function thin(x: ArrayLike<number>, y: ArrayLike<number>, a: number, b: number, tol = 0.15): number[] {
  if (b - a < 2) return [a, b];
  const ex = x[b] - x[a], ey = y[b] - y[a], l2 = ex * ex + ey * ey || 1; let far = 0, at = a;
  for (let i = a + 1; i < b; i++) {
    const t = Math.max(0, Math.min(1, ((x[i] - x[a]) * ex + (y[i] - y[a]) * ey) / l2)), d = Math.hypot(x[i] - x[a] - ex * t, y[i] - y[a] - ey * t);
    if (d > far) { far = d; at = i; }
  }
  return far < tol ? [a, b] : [...thin(x, y, a, at, tol), ...thin(x, y, at, b, tol).slice(1)];
}

/** The turn nearest sample `at` of a road, with up to `reach` metres of road either side. Same numbers as the ride panel shows. */
export function outline(r: RoadPath, at: number, reach = 240): Outline {
  const c = findCorner(r, at, 12), more = Math.round(reach / r.ds), a = Math.max(0, c.start - more), b = Math.min(r.n - 1, c.end + more);
  const before = thin(r.x, r.y, a, c.start), turn = thin(r.x, r.y, c.start, c.end), after = thin(r.x, r.y, c.end, b), keep = [...before, ...turn.slice(1), ...after.slice(1)];
  return {
    angle: Math.round((c.angle * 180) / Math.PI), left: c.left, radius: Math.round(c.radius), grade: one(((r.z[c.end] - r.z[c.start]) / Math.max(1, (c.end - c.start) * r.ds)) * 100),
    line: keep.flatMap((i) => [one(r.x[i]), one(r.y[i])]), from: before.length - 1, to: before.length + turn.length - 2, width: one(r.half * 2),
  };
}

const SURFACE: Record<Material, string> = { sma: 'asphalt', hra: 'asphalt', concrete: 'concrete', sett: 'cobbles', gravel: 'gravel', grass: 'grass', paint: 'paint', oil: 'oil' };
/** The numbers of a bend in words. Slope and surface are missing while a turn has only been seen on the map. */
export const words = (b: Pick<Bend, 'angle' | 'left' | 'radius' | 'grade' | 'surface'>) => ({
  turn: `${b.angle}° ${b.left ? 'left' : 'right'}`, radius: `${b.radius} m`, surface: b.surface && SURFACE[b.surface],
  slope: b.grade === undefined ? undefined : Math.abs(b.grade) < 0.5 ? 'level' : `${Math.abs(b.grade).toFixed(1)}% ${b.grade > 0 ? 'uphill' : 'downhill'}`,
});
export const sentence = (b: Bend) => { const w = words(b); return [w.turn, `${w.radius} radius`, w.slope, w.surface].filter(Boolean).join(', '); };

const M = (Math.PI * 6378137) / 180;
/** Middle of the turn on the map: latitude and longitude. */
export function middle(b: Bend): [number, number] { const i = Math.round((b.from + b.to) / 2) * 2; return toMap(b, b.line[i], b.line[i + 1]); }
const toMap = (b: Bend, x: number, y: number): [number, number] => [b.lat + y / M, b.lon + x / (M * Math.cos((b.lat * Math.PI) / 180))];
/** The turn and `reach` metres of road either side as longitude and latitude, the order map lines use. */
export function onMap(b: Bend, reach = 60): [number, number][] {
  const at = (i: number) => [b.line[i * 2], b.line[i * 2 + 1]], n = b.line.length / 2, pts: number[][] = [];
  // points are far apart on a straight road, so the last piece is cut to length
  const more = (i: number, step: number) => { const out: number[][] = []; for (let l = 0; l < reach && i + step >= 0 && i + step < n; i += step) { const p = at(i), q = at(i + step), d = Math.hypot(q[0] - p[0], q[1] - p[1]), t = Math.min(1, (reach - l) / (d || 1)); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); l += d; } return out; };
  pts.push(...more(b.from, -1).reverse()); for (let i = b.from; i <= b.to; i++) pts.push(at(i)); pts.push(...more(b.to, 1));
  return pts.map(([x, y]) => { const [la, lo] = toMap(b, x, y); return [lo, la]; });
}
/** Whether an entry is the turn at this place, picked this way. Addresses round the place to five digits and the headings to a degree. */
export const isAt = (b: Bend, lat: number, lon: number, hint?: Hint) => Math.abs(b.lat - lat) < 1e-5 && Math.abs(b.lon - lon) < 1e-5 && (!b.hint || !hint ? !b.hint && !hint : Math.cos(b.hint.from - hint.from) > 0.999 && Math.cos(b.hint.to - hint.to) > 0.999);
/** Whether two entries mean the same turn ridden the same way, even when they were picked a little apart. */
export function same(a: Bend, b: Bend): boolean {
  const [la, lo] = middle(a), [lb, lp] = middle(b), d = Math.hypot(la - lb, (lo - lp) * Math.cos((la * Math.PI) / 180)) * M;
  return a.left === b.left && Math.abs(a.angle - b.angle) < 30 && d < 20;
}

/**
 * The bend seen from above, north up, as on the map. Every shape is drawn `metres` across, so a
 * tight bend looks tight next to a wide one.
 */
export function shape(b: Bend, metres: number): SVGElement {
  const p = (i: number): [number, number] => [b.line[i * 2], -b.line[i * 2 + 1]], half = (i: number) => { const [x, y] = p(i), [u, v] = p(i + 1); return `${one((x + u) / 2)} ${one((y + v) / 2)}`; };
  // curves from the middle of one piece to the middle of the next, or the few points kept would show as corners
  const path = (a: number, z: number) => { let d = `M${p(a).join(' ')}`; for (let i = a + 1; i < z; i++) d += `Q${p(i).join(' ')} ${half(i)}`; return `${d}L${p(z).join(' ')}`; };
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = b.from; i <= b.to; i++) { const [x, y] = p(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  // the stretch through the turn that fills up while the bend is built: what fits in the picture, without the bends before and after
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, n = b.line.length / 2;
  const reach = (i: number, step: number) => { for (let l = 0; i + step >= 0 && i + step < n && l < metres * 0.6; i += step) { const [x, y] = p(i), [u, v] = p(i + step); if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) > metres / 2) break; l += Math.hypot(u - x, v - y); } return i; }, a = reach(b.from, -1), z = reach(b.to, 1);
  const all = path(0, n - 1), [sx, sy] = p(a);
  return s('svg', { class: 'shape', viewBox: `${one(cx - metres / 2)} ${one(cy - metres / 2)} ${metres} ${metres}`, 'aria-hidden': 'true', style: `--w: ${b.width}` },
    s('path', { class: 'edge', d: all }), s('path', { class: 'road', d: all }), s('path', { class: 'turn', d: path(b.from, b.to), pathLength: 1 }), s('path', { class: 'done', d: path(a, z), pathLength: 1 }), s('circle', { class: 'bike', cx: sx, cy: sy, r: 2.2 }));
}
