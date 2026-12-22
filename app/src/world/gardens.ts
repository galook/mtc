/** What stands between a road and the houses along it: hedges, which a height survey takes for rows of trees, and fences, which it does not see at all. No graphics, so it runs in tests. */
import type { Canopy } from './canopy';
import { fillRings, grow, type Crown, type Grid } from './crowns';
import type { OsmArea } from './geo';
import type { region } from './houses';
import type { P2 } from './roofs';
import type { RoadPath } from './road';
import type { Line, Look, Pavement } from './street';

type Tags = Record<string, string>;
/** How far a garden reaches from the walls of its house, and how far a big building keeps gardens away [m] */
const REACH = 26, CROWD = 14;
/** A house has a garden of the kind meant here if this many others stand within so many metres, and twice as many houses as big buildings: neither a hut on a pass nor a low house in a city has one */
const OTHERS = 2, WITHIN = 70;
const HOME = /^(yes|house|detached|semidetached_house|semi|terrace|bungalow|villa|cabin|farm|residential)$/;
/** Ground that belongs to nobody's house */
const SHARED = (t: Tags) => /^(park|pitch|playground|golf_course|sports_centre|stadium)$/.test(t.leisure ?? '') || /^(forest|farmland|meadow|cemetery|railway|industrial|commercial|retail|recreation_ground|village_green|vineyard|orchard)$/.test(t.landuse ?? '') || /^(wood|scrub|heath|water|wetland)$/.test(t.natural ?? '') || /^(school|kindergarten|hospital|university|parking|grave_yard)$/.test(t.amenity ?? '');
const sizeOf = (a: OsmArea) => a.outer.reduce((q, r) => q + Math.abs(r.reduce((s, p, i) => { const n = r[(i + 1) % r.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2, 0);

export interface Home { x: number; y: number }
/** Houses with a garden, and the ground around them. A block of flats is none, however small the map cuts it up: it is too tall. */
export function gardens(g: Grid, areas: OsmArea[], survey: Canopy | null): { on: Uint8Array; homes: Home[] } {
  const { n, half } = g, k = n / (2 * half), near = new Uint8Array(n * n), big = new Uint8Array(n * n), homes: Home[] = [], walls: P2[][][] = [], blocks: Home[] = [], h = survey && survey.source !== 'world' && survey.n === n ? survey.h : null;
  for (const a of areas) {
    const t = a.tags; if (!t.building || !a.outer[0]?.length) continue; const size = sizeOf(a), lv = parseFloat(t['building:levels'] ?? ''), r = a.outer[0]; let x = 0, y = 0; for (const p of r) { x += p[0] / r.length; y += p[1] / r.length; }
    // the upper part of the roof, read where the building stands
    let tall = 0; if (h && size > 55) { const v: number[] = [], R = Math.min(8, Math.sqrt(size) / 3); for (let b = -R; b <= R; b += 1) for (let c = -R; c <= R; c += 1) { const i = Math.floor((x + c + half) * k), j = Math.floor((half - y - b) * k); if (i >= 0 && j >= 0 && i < n && j < n) v.push(h[j * n + i]); } v.sort((p, q) => p - q); tall = v[Math.floor(v.length * 0.7)] ?? 0; }
    if (size > 500 || lv >= 4 || tall > 11.5) { fillRings(g, big, a.outer, 1); blocks.push({ x, y }); } else if (size > 55 && size < 350 && HOME.test(t.building) && !(lv > 3)) { homes.push({ x, y }); walls.push(a.outer); }
  }
  const by = (l: Home[], q: Home) => l.reduce((m, o) => m + (Math.abs(o.x - q.x) < WITHIN && Math.abs(o.y - q.y) < WITHIN && Math.hypot(o.x - q.x, o.y - q.y) < WITHIN ? 1 : 0), 0), lived = homes.filter((q, i) => { const m = by(homes, q); if (m <= OTHERS || m < 2 * by(blocks, q)) return false; fillRings(g, near, walls[i], 1); return true; });
  const on = grow(g, near, REACH), crowd = grow(g, big, CROWD), shared = new Uint8Array(n * n); for (const a of areas) if (!a.tags.building && !a.partial && SHARED(a.tags)) fillRings(g, shared, [...a.outer, ...a.inner], 1);
  for (let c = 0; c < on.length; c++) if (crowd[c] || shared[c]) on[c] = 0; return { on, homes: lived };
}

/** Taller than TREE it is a tree, whatever grows around it; below ROW a thin hedge is told by its neighbours on both sides [m] */
const TREE = 7, ROW = 5;
/** Share of the way round a crown, two metres outside it, where something else grows. In Brno's register half of the shrubs have more than 0.75 and half of the trees less than 0.31. */
const CLOSED = 0.45;
/**
 * Low growth that runs on into its neighbours is a hedge or a shrubbery, with leaves down to the ground; a low tree on a lawn has open ground around it.
 * Of the plants Brno has registered this catches four shrubs in five below ROW and three in four above it, and one tree in eight and one in five.
 * That is too many trees for a street, so ask only where there are gardens. `grows` tells where leaves are.
 */
export function shrubby(c: Pick<Crown, 'x' | 'y' | 'h' | 'r'>, grows: (x: number, y: number) => boolean): boolean {
  if (c.h >= TREE) return false; const look = (d: number) => Array.from({ length: 16 }, (_, a) => grows(c.x + Math.cos(a * 0.3927) * (c.r + d), c.y + Math.sin(a * 0.3927) * (c.r + d))); if (look(2).filter(Boolean).length / 16 >= CLOSED) return true;
  if (c.h >= ROW) return false; const near = look(1); return near.some((on, a) => on && a < 8 && (near[a + 8] || near[a + 7] || near[(a + 9) % 16]));
}

/** Roads that people live on, not driveways, tracks or motorways */
export const FRONT = /^(residential|living_street|unclassified|tertiary|secondary|primary)$/;
/** Where a fence along the street is the rule: Europe without the north, where gardens stay open */
export const fronted = (lat: number, lon: number) => lat > 35.5 && lat < 56 && lon > -10.8 && lon < 32;

/** What people put up in front of a house: the look, its height [m] and how common it is. Broad strokes, like region() itself. */
const USUAL: Record<ReturnType<typeof region>, [Look | null, number, number][]> = {
  middle: [['planks', 1.5, 0.28], ['pales', 1.35, 0.36], ['mesh', 1.45, 0.24], ['plaster', 1.5, 0.12]], alpine: [['pales', 1, 0.45], [null, 0, 0.55]], south: [['plaster', 1.6, 0.5], ['pales', 1.6, 0.4], ['mesh', 1.5, 0.1]], brick: [['brick', 0.85, 0.55], ['planks', 1.2, 0.1], [null, 0, 0.35]], paris: [['pales', 1.6, 0.6], ['plaster', 1.8, 0.4]],
};
const luck = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
/** Grass strip between a road without a pavement and the first fence; gap between a pavement and the fence behind it [m] */
const VERGE = 1.8, BEHIND = 0.3;
/** A gap for a car is at least this wide, anything narrower is a hole in the data; and no fence is shorter than this [m] */
const GATE = 2.2, SHORT = 8;
export interface FrontSite {
  /** Roads that gardens open onto */ roads: RoadPath[]; pavements: Pavement[]; land: { on(x: number, y: number): boolean; homes: Home[] }; where: ReturnType<typeof region>;
  /** Metres to the edge of the nearest road other than this one */ other(r: RoadPath, x: number, y: number): number;
  /** Something is built, paved or flowing here, so no fence can cross it */ open(x: number, y: number): boolean;
  /** The map has a fence, wall or hedge close by and knows better */ mapped(x: number, y: number): boolean;
}
/** Garden fences along the roads, where the map has none. Where exactly they stand and what they look like is a guess; one house has one kind. */
export function frontFences(s: FrontSite): Line[] {
  const C = 40, by = new Map<string, number[]>(), out: Line[] = []; s.land.homes.forEach((q, i) => { const k = `${Math.floor(q.x / C)}/${Math.floor(q.y / C)}`; (by.get(k) ?? by.set(k, []).get(k)!).push(i); });
  const owner = (x: number, y: number) => { let b = -1, d = C; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const i of by.get(`${Math.floor(x / C) + u}/${Math.floor(y / C) + v}`) ?? []) { const q = s.land.homes[i], e = Math.hypot(q.x - x, q.y - y); if (e < d) { d = e; b = i; } } return b; };
  const kinds = USUAL[s.where], pick = (i: number): [Look | null, number] => { const q = s.land.homes[i], id = Math.round(q.x * 3 + q.y * 7); let v = luck(id, 1); for (const [look, h, w] of kinds) if ((v -= w) <= 0) return [look, h * (0.85 + 0.3 * luck(id, 2))]; return [kinds[0][0], kinds[0][1]]; };
  for (const r of s.roads) for (const side of [1, -1] as const) {
    const walk = s.pavements.find((p) => p.road === r && p.side === side)?.width, n = r.n, off = new Float32Array(n), m = Math.max(1, Math.round(5 / r.ds)), want = (i: number) => (walk?.[i] ? walk[i] + BEHIND : VERGE);
    // the line of the fence does not follow every step of the pavement, but never stands on it
    for (let i = 0; i < n; i++) { let t = 0, c = 0; for (let j = Math.max(0, i - m); j <= Math.min(n - 1, i + m); j++) { t += want(j); c++; } off[i] = Math.max(walk?.[i] ? walk[i] + BEHIND : 1, t / c); }
    const at = (i: number, d: number): P2 => [r.x[i] - Math.sin(r.hdg[i]) * side * (r.hw[i] + d), r.y[i] + Math.cos(r.hdg[i]) * side * (r.hw[i] + d)];
    const whose = new Int32Array(n).fill(-1); for (let i = 0; i < n; i++) { const p = at(i, off[i]), q = at(i, off[i] + 3); if (!s.land.on(...q) || s.other(r, ...p) < 1.6 || s.open(...p) || s.open(...at(i, off[i] + 1.2)) || s.mapped(...p)) continue; whose[i] = owner(...q); }
    const gap = Math.round(GATE / r.ds); for (let i = 1; i < n; i++) if (whose[i] < 0 && whose[i - 1] >= 0) { let j = i; while (j < n && whose[j] < 0) j++; if (j < n && j - i < gap) for (let k = i; k < j; k++) whose[k] = whose[i - 1]; i = j; }
    for (let i = 0; i < n; i++) { if (whose[i] < 0) continue; let e = i; while (e + 1 < n && whose[e + 1] >= 0) e++; if ((e - i) * r.ds >= SHORT) for (let a = i; a < e; ) { let b = a; while (b < e && whose[b + 1] === whose[a]) b++; /* the next house begins where this one ends */ const to = Math.min(e, b + 1), [look, h] = pick(whose[a]); if (look && to > a) { const pts: P2[] = []; for (let k = a; k <= to; k++) pts.push(at(k, off[k])); out.push({ kind: 'fence', pts, h, look }); } a = to; } i = e; }
  } return out;
}

/** The garden fences close enough to the ridden road for a bike to reach them, in pieces a few metres long. One that touches the road is left out, a rider leaning over it would be caught. */
export function firm(lines: Line[], r: RoadPath): { x0: number; y0: number; x1: number; y1: number; top: number; r: number }[] {
  const out: { x0: number; y0: number; x1: number; y1: number; top: number; r: number }[] = [], gap = (x: number, y: number) => { let b = 1e9; for (let i = 0; i < r.n; i += 2) b = Math.min(b, Math.hypot(r.x[i] - x, r.y[i] - y) - r.hw[i]); return b; };
  for (const l of lines) if (l.look) for (let i = 0; i + 1 < l.pts.length; ) { let j = i + 1; while (j + 1 < l.pts.length && Math.hypot(l.pts[j + 1][0] - l.pts[i][0], l.pts[j + 1][1] - l.pts[i][1]) < 3.6) j++; const [x0, y0] = l.pts[i], [x1, y1] = l.pts[j], g = gap((x0 + x1) / 2, (y0 + y1) / 2); if (g > 0.9 && g < 40) out.push({ x0, y0, x1, y1, top: l.h, r: 0.1 }); i = j; } return out;
}
