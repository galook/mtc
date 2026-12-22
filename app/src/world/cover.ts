import type { Canopy } from './canopy';
import { fillRings, type Grid } from './crowns';
import type { Osm, OsmArea } from './geo';
import { roadWidth } from './place';

/** What the ground is made of, half a metre at a time. */
export const OPEN = 0, GREEN = 1, PAVED = 2, ROAD = 3, BUILT = 4, WATER = 5, RAIL = 6, LOOSE = 7, FIELD = 8;
export interface Cover extends Grid { kind: Uint8Array; /** Cells inside a town, where unknown ground is paving rather than meadow */ town: Uint8Array; at(x: number, y: number): number; inTown(x: number, y: number): boolean }
export interface CoverSite { half: number; osm: Osm; survey: Canopy | null; /** Aerial photo colour, 0 to 255 */ photo?(x: number, y: number): [number, number, number] }

/** Infrared greenness above which something grows. Known lawns and known paving part here in Brno, Prague and Paris. */
const ALIVE = 0.05;
type Tags = Record<string, string>;
const HARD = /^(asphalt|concrete|paved|paving_stones|sett|cobblestone|metal|wood|bricks?|concrete:plates|unhewn_cobblestone)$/, SOFT = /^(gravel|fine_gravel|compacted|dirt|earth|ground|unpaved|sand|pebblestone|mud|rock|woodchips)$/;
/** Ground a mapped area stands for, or -1 if its tags say nothing about the ground. */
export function groundOf(t: Tags): number {
  if (t.building) return t.building === 'roof' || t.building === 'carport' ? -1 : BUILT; if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'basin' || t.landuse === 'reservoir' || t.leisure === 'swimming_pool' || (t.amenity === 'fountain' && t.natural !== 'tree')) return WATER;
  if (HARD.test(t.surface ?? '')) return PAVED; if (t.surface === 'grass') return GREEN; if (SOFT.test(t.surface ?? '')) return LOOSE;
  if (t['area:highway']) return /footway|pedestrian|cycleway|traffic_island/.test(t['area:highway']) ? PAVED : t['area:highway'] === 'emergency' ? -1 : ROAD; if (t.highway) return PAVED; if (t.railway === 'platform' || t.place === 'square') return PAVED; if (/^(parking|fuel|marketplace|bus_station|bicycle_parking|motorcycle_parking)$/.test(t.amenity ?? '')) return PAVED;
  if (/^(grass|village_green|meadow|recreation_ground|greenery|flowerbed|cemetery|orchard|vineyard|allotments|plant_nursery|forest)$/.test(t.landuse ?? '') || /^(grassland|wood|scrub|heath|wetland|fell|shrubbery)$/.test(t.natural ?? '')) return GREEN;
  if (/^(park|garden|golf_course|common)$/.test(t.leisure ?? '')) return GREEN; if (t.leisure === 'playground' || t.leisure === 'track') return LOOSE; if (t.leisure === 'pitch') return /tennis|basketball|skateboard|multi/.test(t.sport ?? '') ? PAVED : GREEN;
  if (t.landuse === 'farmland') return FIELD; if (t.landuse === 'railway') return RAIL; if (/^(sand|beach|scree|shingle|bare_rock|rock|glacier|mud)$/.test(t.natural ?? '') || /^(quarry|construction|brownfield|landfill)$/.test(t.landuse ?? '')) return LOOSE; return -1;
}
/** Half the width of a mapped line on the ground and what it is made of. */
function lineOf(t: Tags): [number, number] | null {
  if (t.tunnel === 'yes' || t.tunnel === 'culvert' || +(t.layer ?? 0) < 0 || t.area === 'yes') return null; const w = parseFloat(t.width ?? ''), half = (v: number) => (w > 0.4 && w < 30 ? w : v) / 2;
  if (/^(footway|cycleway|steps|path|bridleway|corridor)$/.test(t.highway ?? '')) return [half(t.highway === 'cycleway' ? 2.6 : t.highway === 'path' ? 1.2 : 2), HARD.test(t.surface ?? '') ? PAVED : SOFT.test(t.surface ?? '') || t.highway === 'path' ? LOOSE : PAVED]; if (t.highway === 'pedestrian') return [half(6), PAVED];
  if (t.highway && !/^(proposed|construction|platform|elevator|razed|abandoned)$/.test(t.highway)) return [roadWidth(t)[0] / 2, t.highway === 'track' ? LOOSE : ROAD]; if (/^(rail|light_rail|narrow_gauge)$/.test(t.railway ?? '')) return [2.1, RAIL]; if (/^(river|canal)$/.test(t.waterway ?? '')) return [half(t.waterway === 'river' ? 6 : 5), WATER]; if (t.waterway === 'stream') return [half(1.4), WATER]; return null;
}
const size = (a: OsmArea) => a.outer.reduce((q, r) => q + Math.abs(r.reduce((s, p, i) => { const n = r[(i + 1) % r.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2, 0);

/**
 * Measured first, mapped second. The infrared photo shows what grows and what does not, a street
 * tree's shade included; the map says what kind of bare ground it is, and fills in where there is
 * no such photo. Only then does it matter whether the place is a town.
 */
export function readCover(s: CoverSite): Cover {
  const n = s.survey?.n ?? Math.round(s.half * 4), g: Grid = { n, half: s.half }, k = n / (2 * s.half), kind = new Uint8Array(n * n), said = new Uint8Array(n * n).fill(255), town = new Uint8Array(n * n), green = s.survey?.green ?? null, h = s.survey?.h ?? null, built = new Uint8Array(n * n);
  // small areas lie on top of big ones: the lawn on the square in the park
  const mapped = s.osm.areas.map((a) => ({ a, to: groundOf(a.tags), big: size(a) })).sort((p, q) => q.big - p.big);
  for (const { a, to } of mapped) if (to === BUILT) fillRings(g, built, [...a.outer, ...a.inner], 1); else if (to >= 0 && !a.partial) fillRings(g, said, [...a.outer, ...a.inner], to);
  // a town: where a good part of the surroundings is built on, or the map calls it one
  const T = 60, m = Math.ceil((2 * s.half) / T), share = new Float32Array(m * m); for (let j = 0; j < n; j += 4) for (let i = 0; i < n; i += 4) if (built[j * n + i]) share[Math.min(m - 1, Math.floor(j / k / T)) * m + Math.min(m - 1, Math.floor(i / k / T))] += 16 / (k * k * T * T);
  for (let j = 0; j < n; j++) { const v = Math.min(m - 1, Math.floor(j / k / T)); for (let i = 0; i < n; i++) { const u = Math.min(m - 1, Math.floor(i / k / T)); let t = 0, c = 0; for (let b = Math.max(0, v - 1); b <= Math.min(m - 1, v + 1); b++) for (let a = Math.max(0, u - 1); a <= Math.min(m - 1, u + 1); a++) { t += share[b * m + a]; c++; } if (t / c > 0.12) town[j * n + i] = 1; } }
  for (const { a } of mapped) if (/^(commercial|retail|industrial|residential)$/.test(a.tags.landuse ?? '')) fillRings(g, town, [...a.outer, ...a.inner], 1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i; if (built[c]) { kind[c] = BUILT; continue; } const q = said[c]; if (q === WATER) { kind[c] = WATER; continue; }
    let live: boolean | null = green ? green[c] > ALIVE : null; if (live === null && s.photo && (q === 255 || q === GREEN)) { const [r, v, b] = s.photo(-s.half + (i + 0.5) / k, s.half - (j + 0.5) / k), l = r + v + b; live = l < 120 ? null : 2 * v - r - b > 0.035 * l; }
    // under a tall crown the photo shows leaves, not the ground, so there the map decides
    if (live && h && h[c] > 2.5) live = q === 255 ? (town[c] ? null : true) : q === GREEN;
    if (q === RAIL) kind[c] = live ? GREEN : LOOSE; else if (q === FIELD) kind[c] = FIELD; else if (live) kind[c] = GREEN; else if (q === 255) kind[c] = town[c] ? PAVED : live === false && green ? LOOSE : OPEN; else if (q === GREEN) kind[c] = live === null ? GREEN : town[c] ? PAVED : LOOSE; else kind[c] = q;
  }
  const line = (pts: [number, number][], r: number, to: number) => { for (let q = 1; q < pts.length; q++) { const [ax, ay] = pts[q - 1], [bx, by] = pts[q], ex = bx - ax, ey = by - ay, L = ex * ex + ey * ey || 1, i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r + s.half) * k)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + r + s.half) * k)), j0 = Math.max(0, Math.floor((s.half - Math.max(ay, by) - r) * k)), j1 = Math.min(n - 1, Math.ceil((s.half - Math.min(ay, by) + r) * k)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = -s.half + (i + 0.5) / k, y = s.half - (j + 0.5) / k, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / L)), c = j * n + i; if ((x - ax - ex * t) ** 2 + (y - ay - ey * t) ** 2 <= r * r && kind[c] !== BUILT) kind[c] = to; } } };
  // water under bridges first, then rails, then paths, and roads over everything
  for (const want of [WATER, RAIL, LOOSE, PAVED, ROAD]) for (const w of s.osm.ways) { const q = lineOf(w.tags); if (q && q[1] === want) line(w.pts, q[0], want); }
  const cell = (x: number, y: number) => { const i = Math.floor((x + s.half) * k), j = Math.floor((s.half - y) * k); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  return { n, half: s.half, kind, town, at: (x, y) => { const c = cell(x, y); return c < 0 ? OPEN : kind[c]; }, inTown: (x, y) => { const c = cell(x, y); return c >= 0 && !!town[c]; } };
}
