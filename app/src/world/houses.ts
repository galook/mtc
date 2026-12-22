import type { Canopy } from './canopy';
import { fillRings, type Grid } from './crowns';
import { inside, type OsmArea, type OsmPoint } from './geo';
import { boxOf, fitRoof, on, peel, roofAt, type Box, type P2, type Roof, type Samples } from './roofs';

export type Style = 'block' | 'paris' | 'house' | 'alpine' | 'south' | 'brick' | 'modern' | 'hall' | 'church' | 'shed' | 'canopy';
export interface House {
  /** Outline and courtyards, first point not repeated; the outline runs anticlockwise and the holes clockwise, so the open air is always on the right */
  rings: P2[][]; holes: P2[][]; tags: Record<string, string>; box: Box; area: number; roof: Roof;
  /** Ground under the walls, lowest and highest, and the height where the walls end, all on the terrain's scale */ foot: number; ground: number; eaves: number; top: number;
  source: 'measured' | 'mapped' | 'estimated'; style: Style; /** Wall and roof colour, 0 to 1, as light and not as screen values */ wall: [number, number, number]; tile: [number, number, number]; /** Walls that touch another house have no windows */ party(x: number, y: number): boolean;
  shops: P2[]; doors: P2[]; through: boolean; id: number;
}
export interface HouseSite { half: number; lat: number; lon: number; altitude: number; areas: OsmArea[]; points?: OsmPoint[]; survey: Canopy | null; /** Height of the bare ground */ bare(x: number, y: number): number; /** Aerial photo colour, 0 to 255 */ photo?(x: number, y: number): [number, number, number]; /** Leave out buildings whose middle is nearer the origin than this, for the ring further out */ from?: number }

const lin = (v: number) => Math.pow(v / 255, 2.2), hex = (s: string): [number, number, number] => [1, 3, 5].map((i) => lin(parseInt(s.slice(i, i + 2), 16))) as [number, number, number];
const PLASTER: Record<string, string[]> = {
  block: ['#e6dcc3', '#dccfae', '#e9e2d2', '#cfc6b4', '#e2c9a4', '#d8d5cc', '#c9b99a', '#dbbf9f', '#cfd2c4'], paris: ['#e3d9c4', '#dcd0b8', '#e8dfcd', '#d6c9ae'], house: ['#efeade', '#e8dcc0', '#f2efe8', '#e5cfa5', '#dcd9d0', '#d9c4a0', '#c9cfc0'], alpine: ['#f1ede2', '#efe6d0', '#e9e4da'], south: ['#e3c49a', '#dba982', '#ead9b8', '#d9b48c', '#e6d2b0', '#cf9d78'], brick: ['#9a5a43', '#8a4f3c', '#a8674c', '#7d4a3a'],
  modern: ['#dedcd6', '#cfcdc6', '#e6e2d8', '#c4c6c8', '#d8cdb8'], hall: ['#c9cdd0', '#b4babf', '#d8d9d6', '#a8b0b4'], church: ['#d9cfba', '#c9c0ae', '#e4dcc9'], shed: ['#b8ab98', '#c9c2b4', '#a89a86'], canopy: ['#d5d5d2'],
};
const NAMED: Record<string, string> = { white: '#efeeea', grey: '#a5a5a3', gray: '#a5a5a3', black: '#33343a', red: '#a04a3a', brown: '#7d5c45', yellow: '#e6cd86', green: '#93a585', blue: '#8fa6b8', beige: '#ddd0b2', orange: '#d29a62', pink: '#dcb0a4' };
const colour = (t?: string) => (t && /^#[0-9a-f]{6}$/i.test(t) ? hex(t) : t && NAMED[t.toLowerCase()] ? hex(NAMED[t.toLowerCase()]) : null);

/** The usual look of plain houses in this part of the world. Broad strokes: it only decides what the map leaves out. */
export function region(lat: number, lon: number, altitude: number): 'paris' | 'alpine' | 'south' | 'brick' | 'middle' {
  if (lat > 49.5 && lat < 60.5 && lon > -11 && lon < 2) return 'brick'; if (lat > 50.7 && lat < 53.7 && lon > 3.2 && lon < 7.2) return 'brick'; if (lat > 48.6 && lat < 49.1 && lon > 2 && lon < 2.7) return 'paris'; if (altitude > 650 && lat > 44 && lat < 48.5 && lon > 5 && lon < 16) return 'alpine'; if (lat > 30 && lat < (lon > 6 && lon < 14 ? 46.4 : 44.6) && lon > -10 && lon < 30) return 'south'; return 'middle';
}
function styleOf(t: Record<string, string>, area: number, high: number, joined: number, place: ReturnType<typeof region>): Style {
  const b = t.building; if (/^(roof|carport|canopy)$/.test(b)) return 'canopy'; if (/^(church|chapel|cathedral|basilica|monastery|temple)$/.test(b) || t.amenity === 'place_of_worship') return 'church'; if (/^(garage|garages|shed|hut|barn|farm_auxiliary|greenhouse|stable|kiosk|service|transformer_tower|bunker|allotment_house)$/.test(b)) return 'shed'; if (/^(industrial|warehouse|supermarket|hangar|sports_hall|sports_centre|manufacture|depot|parking)$/.test(b)) return 'hall';
  if (/brick/.test(t['building:material'] ?? '')) return 'brick'; const year = parseInt(t.start_date ?? t['building:year'] ?? ''), lv = parseFloat(t['building:levels'] ?? ''); if (year >= 1955 || /^(office|hospital|hotel|dormitory)$/.test(b) || (lv >= 7 && joined < 0.25)) return high > 7 ? 'modern' : 'house';
  if (area < 45 && high < 4.6) return 'shed'; if (area > 1400 && high < 11 && joined < 0.2) return 'hall'; if (place === 'south' || place === 'brick') return place; if (/^(house|detached|semidetached_house|bungalow|cabin|villa|farm|terrace)$/.test(b) || (high < 10.5 && area < 420 && joined < 0.35)) return place === 'alpine' ? 'alpine' : 'house'; return place === 'paris' ? 'paris' : place === 'alpine' && high < 13 ? 'alpine' : 'block';
}
const ring = (r: P2[], ccw: boolean): P2[] => { const p = r.filter((q, i) => { const n = r[(i + 1) % r.length]; return Math.hypot(q[0] - n[0], q[1] - n[1]) > 0.05; }); let s = 0; p.forEach((q, i) => { const n = p[(i + 1) % p.length]; s += q[0] * n[1] - n[0] * q[1]; }); return s > 0 === ccw ? p : p.reverse(); };
const sizeOf = (r: P2[]) => Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2;
const mid = (v: number[]) => { v.sort((a, b) => a - b); return v[v.length >> 1]; };

/** A roof for a building nobody has measured, from the map's tags or, failing those, its size. Heights are above `ground`. */
export function guessRoof(t: Record<string, string>, b: Box, area: number, ground: number): { roof: Roof; known: boolean } {
  const tall = parseFloat(t.height ?? ''), lv = parseFloat(t['building:levels'] ?? ''), kind = t['roof:shape'] ?? '', flat = kind === 'flat' || (!kind && (area > 700 || area / (4 * b.U * b.V) < 0.62 || /^(garage|garages|roof|carport|industrial|supermarket|office)$/.test(t.building))), known = tall > 2 || lv > 0, low = /^(garage|garages|shed|carport|hut|kiosk)$/.test(t.building) || area < 40;
  const rise = flat ? 0 : Math.min(4.2, parseFloat(t['roof:height'] ?? '') || b.V * 0.66), walls = tall > 2 ? Math.max(2, tall - rise) : lv > 0 ? lv * 3.05 + 0.4 : low ? 2.6 : area < 400 ? 6 : 9, e = ground + walls; if (flat) return { roof: { shape: 'flat', planes: [[0, 0, e]] }, known };
  const k = rise / b.V, side = (s: number): [number, number, number] => { const a = -s * k * -b.uy, d = -s * k * b.ux; return [a, d, e + rise - a * b.cx - d * b.cy]; }, planes = [side(1), side(-1)]; if (/hip|pyramid/.test(kind)) for (const s of [1, -1]) { const a = -s * k * b.ux, d = -s * k * b.uy; planes.push([a, d, e + k * b.U - a * b.cx - d * b.cy]); } return { roof: { shape: planes.length > 2 ? 'hip' : 'gable', planes }, known };
}

/** Every building around the bend, as tall and as roofed as the survey saw it. */
export function layHouses(s: HouseSite): House[] {
  const { survey, half } = s, n = survey?.n ?? Math.round(half * 4), g: Grid = { n, half }, k = n / (2 * half), c = 1 / k, owner = new Int32Array(n * n).fill(-1), place = region(s.lat, s.lon, s.altitude), h = survey && survey.source !== 'world' ? survey.h : null, green = survey?.green ?? null, out: House[] = [];
  const list = s.areas.filter((a) => a.tags.building && !a.partial && a.outer.some((r) => r.length > 3)).map((a) => { const rings = a.outer.filter((r) => r.length > 3).map((r) => ring(r, true)).filter((r) => r.length > 2), holes = a.inner.filter((r) => r.length > 3).map((r) => ring(r, false)).filter((r) => r.length > 2); return { a, rings, holes, area: rings.reduce((q, r) => q + sizeOf(r), 0) - holes.reduce((q, r) => q + sizeOf(r), 0) }; }).filter((q) => { if (!q.rings.length || q.area < 6) return false; const b = boxOf(q.rings[0]), m = Math.max(Math.abs(b.cx), Math.abs(b.cy)); return m < half && m >= (s.from ?? 0); }).sort((p, q) => q.area - p.area);
  // the smaller of two overlapping outlines wins, so a block drawn twice keeps its courtyard
  list.forEach((q, i) => fillRings(g, owner, [...q.rings, ...q.holes], i)); const cell = (x: number, y: number) => { const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; }, who = (x: number, y: number) => { const q = cell(x, y); return q < 0 ? -1 : owner[q]; };
  const signs = new Map<number, { shops: P2[]; doors: P2[] }>(); for (const p of s.points ?? []) { const shop = !!p.tags.shop || /^(restaurant|cafe|bar|pub|fast_food|bank|pharmacy|ice_cream|post_office)$/.test(p.tags.amenity ?? ''), door = !!p.tags.entrance || !!p.tags.door; if (!shop && !door) continue; let i = who(p.x, p.y); if (i < 0) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (i < 0) i = who(p.x + a, p.y + b); if (i < 0) continue; const q = signs.get(i) ?? { shops: [], doors: [] }; (shop ? q.shops : q.doors).push([p.x, p.y]); signs.set(i, q); }

  list.forEach((q, id) => {
    const t = q.a.tags, box = boxOf(q.rings[0]), all = q.rings.flat(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of all) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const i0 = Math.max(0, Math.floor((x0 + half) * k)), i1 = Math.min(n - 1, Math.floor((x1 + half) * k)), j0 = Math.max(0, Math.floor((half - y1) * k)), j1 = Math.min(n - 1, Math.floor((half - y0) * k)), e = Math.max(1, Math.round(0.8 * k)); let own = 0, low = 0, high = 0, seen = 0;
    const S: Samples = { x: [], y: [], z: [] }, C: number[] = [], loose: Samples = { x: [], y: [], z: [] }, R: number[] = [], G: number[] = [], B: number[] = [], skip = Math.max(1, Math.round(Math.sqrt(((i1 - i0) * (j1 - j0)) / 5000)));
    const deep = (i: number, j: number) => i >= e && j >= e && i < n - e && j < n - e && owner[j * n + i - e] === id && owner[j * n + i + e] === id && owner[(j - e) * n + i] === id && owner[(j + e) * n + i] === id;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const m = j * n + i; if (owner[m] !== id) continue; own++; const x = -half + (i + 0.5) * c, y = half - (j + 0.5) * c, core = deep(i, j); if (s.photo && core && i % (2 * skip) === 0 && j % (2 * skip) === 0) { const [r, v, b] = s.photo(x, y); if (r + v + b > 110) { R.push(r); G.push(v); B.push(b); } } if (!h) continue; const v = h[m]; seen++; if (v < 1.8) low++; else high++; const z = s.bare(x, y) + v; if (core && !(green && green[m] > 0.12)) { S.x.push(x); S.y.push(y); S.z.push(z); C.push(m); } else { loose.x.push(x); loose.y.push(y); loose.z.push(z); } }
    if (own * c * c < Math.min(12, q.area * 0.45) && k > 1) return; if (own < q.area * k * k * 0.45) return;
    const under = all.map(([x, y]) => s.bare(x, y)), foot = Math.min(...under), ground = Math.max(...under), party = (x: number, y: number) => { const o = who(x, y); return o >= 0 && o !== id; };
    let roof: Roof | null = null, source: House['source'] = 'estimated';
    if (h && seen && high > seen * 0.15) {
      const few = S.z.length < Math.max(6, own * 0.12), T = few ? { x: [...S.x, ...loose.x], y: [...S.y, ...loose.y], z: [...S.z, ...loose.z] } : S, up = { x: [] as number[], y: [] as number[], z: [] as number[] }; for (let i = 0; i < T.z.length; i++) if (T.z[i] - s.bare(T.x[i], T.y[i]) > 1.8) { up.x.push(T.x[i]); up.y.push(T.y[i]); up.z.push(T.z[i]); }
      if (up.z.length > 3) { const f = fitRoof(up, box); roof = f.roof; source = 'measured'; const yard = low / seen;
        if (!few && c <= 0.75 && ((f.off > 0.62 && q.area > 70) || (f.missed * q.area > 14 && q.area > 70) || (yard > 0.12 && q.area > 150))) { const st = q.area > 2500 ? 1.5 : 1, X = x0 - st, Y = y0 - st, w = Math.ceil((x1 + st - X) / st), H = Math.ceil((y1 + st - Y) / st), sum = new Float32Array(w * H), cnt = new Uint8Array(w * H), ins = new Uint8Array(w * H); S.x.forEach((x, i) => { const m = Math.floor((S.y[i] - Y) / st) * w + Math.floor((x - X) / st); sum[m] += S.z[i]; cnt[m]++; }); const p = peel(X, Y, st, w, H, sum.map((v, i) => (cnt[i] ? v / cnt[i] : NaN)), ins); if (p) roof = p; } }
    }
    if (!roof) { const r = guessRoof(t, box, q.area, ground); roof = r.roof; source = r.known ? 'mapped' : 'estimated'; }
    // where the walls end: the usual roof height along the outline, so windows stay below the gutter
    const rim: number[] = []; let joined = 0, len = 0; for (const r of [...q.rings, ...q.holes]) r.forEach((p, i) => { const m = r[(i + 1) % r.length], L = Math.hypot(m[0] - p[0], m[1] - p[1]), ex = (m[0] - p[0]) / (L || 1), ey = (m[1] - p[1]) / (L || 1); for (let d = 1; d < L; d += 2) { const x = p[0] + ex * d, y = p[1] + ey * d; rim.push(roofAt(roof!, x - ey * 0.05, y + ex * 0.05)); len++; if (party(x + ey * 0.7, y - ex * 0.7)) joined++; } }); const sorted = rim.length ? [...rim].sort((a, b) => a - b) : [roofAt(roof, box.cx, box.cy)], eaves = Math.max(ground + 1.9, sorted[Math.floor(sorted.length * (roof.shape === 'gable' ? 0.3 : 0.45))]); let top = eaves; for (const v of rim) top = Math.max(top, v); top = Math.max(top, roofAt(roof, box.cx, box.cy));
    const style = styleOf(t, q.area, eaves - ground, len ? joined / len : 0, place), pal = PLASTER[style], pick = Math.abs(Math.sin(box.cx * 12.9898 + box.cy * 78.233) * 43758.5453) % 1, shade = 0.9 + ((pick * 97) % 1) * 0.16, wall = colour(t['building:colour']) ?? (hex(pal[Math.floor(pick * pal.length)]).map((v) => v * shade) as [number, number, number]);
    // the photo burns out in full sun, so pull bright roofs back to what tiles and gravel reflect
    const tile = colour(t['roof:colour']) ?? (R.length > 2 ? ([mid(R), mid(G), mid(B)].map(lin) as [number, number, number]) : roof.shape === 'flat' ? hex('#8d8b87') : hex('#9a5b45')), l = (tile[0] + tile[1] + tile[2]) / 3, calm = Math.min(1, 0.36 / Math.max(0.01, l)) * Math.max(1, 0.055 / Math.max(0.01, l)), sign = signs.get(id);
    out.push({ rings: q.rings, holes: q.holes, tags: t, box, area: q.area, roof, foot, ground, eaves, top, source, style, wall, tile: tile.map((v) => v * calm) as [number, number, number], party, shops: sign?.shops ?? [], doors: sign?.doors ?? [], through: !!q.a.through, id });
  }); return out;
}
export { inside, on };
