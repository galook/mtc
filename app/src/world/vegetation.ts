import { shown } from '../app/dom';
import type { Tell } from '../progress';
import { loadCanopy, type Canopy } from './canopy';
import { fillRings, findingCrowns, finish, grow, usual, widest, type Crown, type Grid } from './crowns';
import type { Ortho, Osm, OsmArea, OsmTree } from './geo';
import { gardens, shrubby } from './gardens';
import type { Ground } from './ground';
import { NEAR, type Place } from './place';
import { fillWood, room, tops, treeline, woodland } from './stands';

export interface Plant { x: number; y: number; /** Height and crown radius in metres */ h: number; r: number; kind: 'conifer' | 'broadleaf' | 'bush'; source: 'measured' | 'mapped' | 'estimated' }
export interface Vegetation { plants: Plant[]; /** Line for the picture credits, if a survey was used */ credit: string }
/** What the placing needs to know about a spot. No graphics, so tools and tests can use it. */
export interface Site {
  half: number; lat: number; altitude: number; osm: Osm; survey: Canopy | null;
  /** Metres to the nearest paving edge, negative on the paving */ clear(x: number, y: number): number;
  /** Metres to the road being ridden */ away(x: number, y: number): number;
  /** Aerial photo colour at a point, 0 to 255 */ photo?(x: number, y: number): [number, number, number]; /** The photo is too coarse to show single trees */ blurred?: boolean;
  /** Inside a town, where trees stand in parks and gardens and not in woods */ town?(x: number, y: number): boolean; /** Under a pavement */ paved?(x: number, y: number): boolean;
}

export const rng = (seed: number) => { let s = seed | 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519); s = Math.imul(s ^ (s >>> 13), 3266489917); s ^= s >>> 16; return (s >>> 0) / 4294967296; }; };
const NEEDLES = /^(abies|picea|pinus|larix|pseudotsuga|tsuga|taxus|thuja|juniperus|chamaecyparis|cupressus|cedrus|sequoia|metasequoia|cryptomeria|cephalotaxus)/i;
const needles = (t: Record<string, string>): boolean | null => (t.leaf_type === 'needleleaved' ? true : t.leaf_type === 'broadleaved' ? false : NEEDLES.test(t.genus ?? t.species ?? t.taxon ?? '') ? true : t.genus || t.species || t.taxon ? false : null);
const isWood = (t: Record<string, string>) => t.natural === 'wood' || t.landuse === 'forest', isScrub = (t: Record<string, string>) => t.natural === 'scrub' || t.natural === 'heath';
/** Trees planted and spaced by people, or bare rock, where a cliff can pass for trees: no wood to fill. */
const noWood = (t: Record<string, string>) => /^(park|garden|golf_course|playground|pitch)$/.test(t.leisure ?? '') || /^(cemetery|orchard|vineyard|allotments|recreation_ground|village_green|plant_nursery|residential)$/.test(t.landuse ?? '') || t.amenity === 'grave_yard' || t.tourism === 'zoo' || /^(bare_rock|scree|cliff|glacier)$/.test(t.natural ?? '');
/** Share of a place under roofs above which it is a city. There only the woods the map names count, because a park's outline may run off the map. */
const CITY = 0.1;
const WOOD = 1, BROAD = 2, NEEDLE = 3, SCRUB = 4;

/** How far heights stray from an even surface, in metres, averaged over three and a half metres. Roofs stay near zero. */
const BUMPY = 0.25;
function rough(h: Float32Array, n: number): Float32Array {
  const d = 2, a = new Float32Array(n * n); for (let j = d; j < n - d; j++) for (let i = d; i < n - d; i++) { const c = j * n + i, u = Math.abs(h[c] - (h[c - d] + h[c + d]) / 2), v = Math.abs(h[c] - (h[c - d * n] + h[c + d * n]) / 2); a[c] = Math.min(2, u < v ? u : v); }
  const R = 3, t = new Float32Array(n * n), pass = (from: Float32Array, to: Float32Array, step: number, line: number) => { for (let k = 0; k < n; k++) { let s = 0; for (let i = 0; i < n + R; i++) { if (i < n) s += from[k * line + i * step]; if (i > 2 * R) s -= from[k * line + (i - 2 * R - 1) * step]; if (i >= R) to[k * line + (i - R) * step] = s / (2 * R + 1); } } }; pass(a, t, 1, n); pass(t, a, n, 1); return a;
}

/** Which cells the map says are built on or wooded, and what kind of plant of a given height grows at a point. */
export function growth(g: Grid, areas: OsmArea[], lat: number, altitude: number, R: () => number): { built: Uint8Array; wood: Uint8Array; kindAt(x: number, y: number, h: number): Plant['kind'] } {
  const { n, half } = g, k = n / (2 * half), cell = (x: number, y: number) => { const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  const built = new Uint8Array(n * n), wood = new Uint8Array(n * n); for (const a of areas) { if (a.tags.building) fillRings(g, built, [...a.outer, ...a.inner], 1); else if (isWood(a.tags)) { const q = needles(a.tags); fillRings(g, wood, [...a.outer, ...a.inner], q === null ? WOOD : q ? NEEDLE : BROAD); } else if (isScrub(a.tags)) fillRings(g, wood, [...a.outer, ...a.inner], SCRUB); }
  const high = altitude > 850 || lat > 55, share = high ? 0.82 : lat < 44 ? 0.3 : 0.4, patch = (x: number, y: number) => 0.5 + 0.28 * Math.sin(x * 0.031 + 1.7 * Math.sin(y * 0.017)) + 0.22 * Math.sin(y * 0.043 + 2.1 * Math.sin(x * 0.023));
  /** Woods come in stands of one kind. Outside them nine trees in ten have leaves, which is what town registers show. */
  const kindAt = (x: number, y: number, h: number): Plant['kind'] => { if (h < 3) return 'bush'; const c = cell(x, y), w = c < 0 ? 0 : wood[c]; if (w === SCRUB && h < 7) return 'bush'; if (w === NEEDLE || w === BROAD) return R() < (w === NEEDLE ? 0.96 : 0.05) ? 'conifer' : 'broadleaf'; if (w || high) return patch(x, y) * 0.75 + R() * 0.25 < share ? 'conifer' : h < 6 && altitude > 1400 ? 'bush' : 'broadleaf'; return R() < 0.1 ? 'conifer' : 'broadleaf'; };
  return { built, wood, kindAt };
}

/** Trees and bushes that a survey or the map shows. Only where there is no survey are any guessed, and then never in a town. */
export const layPlants = (s: Site) => finish(layingPlants(s));
/** The same in pieces: after each it says how much is done, from 0 to 1. */
export function* layingPlants(s: Site): Generator<number, Plant[]> {
  const { half, osm, survey } = s, g: Grid = { n: survey?.n ?? Math.round(half * 4), half }, { n } = g, R = rng(77), k = n / (2 * half), cell = (x: number, y: number) => { const i = Math.floor((x + half) * k), j = Math.floor((half - y) * k); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  const { built, wood, kindAt } = growth(g, osm.areas, s.lat, s.altitude, R);
  const fits = (x: number, y: number, need: number) => { const c = cell(x, y); return c >= 0 && !built[c] && s.clear(x, y) >= need; };
  /** A crown can hang over the road or a roof, its trunk cannot: move it to the nearest place it could stand. */
  const stand = (x: number, y: number, r: number, need: number): [number, number] | null => { if (fits(x, y, need)) return [x, y]; for (let d = 0.5; d <= r + 1.5; d += 0.5) for (let a = 0; a < 16; a++) { const u = x + Math.cos(a * 0.3927) * d, v = y + Math.sin(a * 0.3927) * d; if (fits(u, v, need)) return [u, v]; } return null; };
  const need = (h: number, r: number) => (h < 3 ? 0.3 + r * 0.8 : 0.7), plants: Plant[] = [], mapped = osm.trees.filter((t) => Math.abs(t.x) < half - 2 && Math.abs(t.y) < half - 2);
  /** A tall hedge is cut back where a road or a pavement begins. Its leaves reach a third further than its radius. */
  const trim = (x: number, y: number, r: number): [number, number, number] | null => { for (const f of [1, 0.75, 0.55]) { const q = Math.max(0.6, r * f), out = q * 1.3, ok = (u: number, v: number) => { if (!fits(u, v, out + 0.2)) return false; if (s.paved) for (let a = 0; a < 8; a++) if (s.paved(u + Math.cos(a * 0.7854) * out * 0.9, v + Math.sin(a * 0.7854) * out * 0.9)) return false; return true; }; for (let d = 0; d <= r * 0.8 + 0.5; d += 0.4) for (let a = 0; a < (d ? 12 : 1); a++) { const u = x + Math.cos(a * 0.5236) * d, v = y + Math.sin(a * 0.5236) * d; if (ok(u, v)) return [u, v, q]; } } return null; };
  const add = (x: number, y: number, h: number, r: number, kind: Plant['kind'], source: Plant['source']) => { if (kind === 'bush' && h >= 3) { const p = trim(x, y, r); if (p) plants.push({ x: p[0], y: p[1], h, r: p[2], kind, source }); return; } const p = stand(x, y, r, need(h, r)); if (p) plants.push({ x: p[0], y: p[1], h, r, kind, source }); };
  const known = (t: OsmTree, h: number): Plant['kind'] => { const q = needles(t.tags); return q === null ? (R() < 0.1 ? 'conifer' : 'broadleaf') : q && h > 1.5 ? 'conifer' : 'broadleaf'; }, tall = (t: OsmTree) => { const v = parseFloat(t.tags.height ?? ''); return v > 1 && v < 60 ? v : NaN; };

  /** A mapped hedge is a row of bushes, unless the survey has already put some there. */
  const hedges = () => { const near = new Set(plants.map((p) => `${Math.round(p.x / 1.5)}/${Math.round(p.y / 1.5)}`)); for (const w of osm.ways) { if (w.tags.barrier !== 'hedge') continue; const v = parseFloat(w.tags.height ?? ''); let left = 0; for (let i = 1; i < w.pts.length; i++) { const [ax, ay] = w.pts[i - 1], [bx, by] = w.pts[i], L = Math.hypot(bx - ax, by - ay); for (; left < L; left += 0.75) { const x = ax + ((bx - ax) * left) / L, y = ay + ((by - ay) * left) / L; if (Math.abs(x) > half - 2 || Math.abs(y) > half - 2 || near.has(`${Math.round(x / 1.5)}/${Math.round(y / 1.5)}`) || !fits(x, y, 0.4)) continue; const c = cell(x, y), z = v > 0.3 && v < 6 ? v : survey && survey.h[c] > 0.5 && survey.h[c] < 3.5 ? survey.h[c] : 1.2; plants.push({ x, y, h: z, r: 0.55, kind: 'bush', source: 'mapped' }); } left -= L; } } };
  if (survey) {
    const { h, green } = survey, wall = grow(g, built, 1), ok = new Uint8Array(n * n), world = survey.source === 'world', exact = world || survey.source === 'es', near2 = survey.source === 'es' ? grow(g, built, 3) : null, bumpy = !green && !exact ? rough(h, n) : null;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (wall[c] || h[c] < 1 || h[c] > 62) continue; if (world) ok[c] = 1; else if (green) ok[c] = green[c] > (wood[c] ? -0.1 : 0.05) ? 1 : 0; else if (wood[c]) ok[c] = 1;
      else { /* no infrared photo: a crown is rough where a roof is smooth, and green where the photo is sharp enough to say */ if ((bumpy && bumpy[c] < (s.blurred ? 0.45 : BUMPY)) || near2?.[c]) continue; if (!s.photo || s.blurred) { ok[c] = 1; continue; } const [r, q, b] = s.photo(-half + (i + 0.5) / k, half - (j + 0.5) / k), l = r + q + b; ok[c] = 2 * q - r - b > (exact ? 0.03 * l : 0) || (!exact && l < 170) ? 1 : 0; } }
    // where the survey shows a wood, whether or not the map has it: the treetops found there are only some of its trees
    const tall3 = new Uint8Array(n * n), none = new Uint8Array(n * n), city = built.reduce((a, b) => a + b, 0) > CITY * n * n, high3 = (c: number) => h[c] >= 3 && h[c] <= 62 && !wall[c] && wood[c] !== SCRUB; for (const a of osm.areas) if (noWood(a.tags)) fillRings(g, none, [...a.outer, ...a.inner], 1);
    for (let c = 0; c < ok.length; c++) if (ok[c] && high3(c)) tall3[c] = 1; const forest = woodland(g, tall3);
    for (let c = 0; c < forest.length; c++) { if (!forest[c]) continue; if (!wood[c] && (city || none[c] || s.town?.(-half + ((c % n) + 0.5) / k, half - (((c / n) | 0) + 0.5) / k))) { forest[c] = 0; continue; } if (!wood[c]) wood[c] = WOOD; /* crowns in the shade of others do not look green */ if (green && !ok[c] && high3(c)) ok[c] = tall3[c] = 1; }
    const top10 = tops(g, h, tall3), inWood = (x: number, y: number) => { const c = cell(x, y); return c >= 0 && !!forest[c]; }, crowns = yield* findingCrowns(g, h, ok), owner = new Map<number, OsmTree[]>(), alone: OsmTree[] = [], near = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor((x + half) / 10) * 1000 + Math.floor((y + half) / 10);
    crowns.forEach((c, i) => { const q = key(c.x, c.y); (near.get(q) ?? near.set(q, []).get(q)!).push(i); });
    for (const t of mapped) { let best = -1, bd = 1e9; for (let a = -10; a <= 10; a += 10) for (let b = -10; b <= 10; b += 10) for (const i of near.get(key(t.x + a, t.y + b)) ?? []) { const c = crowns[i], d = Math.hypot(c.x - t.x, c.y - t.y); if (c.h >= 2 && d < Math.max(2.5, c.r + 0.7) && d - c.r * 0.5 < bd) { bd = d - c.r * 0.5; best = i; } } if (best < 0) alone.push(t); else (owner.get(best) ?? owner.set(best, []).get(best)!).push(t); }
    const top = (x: number, y: number) => { let z = 0; for (let v = -1.5; v <= 1.5; v += 0.5) for (let u = -1.5; u <= 1.5; u += 0.5) { const c = cell(x + u, y + v); if (c >= 0 && ok[c]) z = Math.max(z, h[c]); } return z; };
    // beside houses low growth without gaps is a hedge or a shrubbery; the coarse maps cannot tell
    const yard = exact ? null : gardens(g, osm.areas, survey).on, hedge = (c: Crown) => { const q = cell(c.x, c.y); return !!yard && q >= 0 && !!yard[q] && !inWood(c.x, c.y) && shrubby(c, (x, y) => { const e = cell(x, y); return e >= 0 && !!ok[e]; }); };
    crowns.forEach((c, i) => {
      const ts = owner.get(i); if (ts) { for (const t of ts) { const z = (exact && tall(t)) || (ts.length > 1 ? Math.max(2, top(t.x, t.y)) : c.h); add(t.x, t.y, z, ts.length > 1 ? Math.min(widest(z), Math.max(0.8, c.r / Math.sqrt(ts.length))) : c.r, known(t, z), 'measured'); } return; }
      // the global map is too coarse to tell trees apart, so where people have mapped them one by one it adds none
      if (exact && mapped.some((t) => Math.abs(t.x - c.x) < 15 && Math.abs(t.y - c.y) < 15)) return;
      // low growth far from the road is left to the photo
      if (c.h < 4 && s.away(c.x, c.y) > (c.h < 1.6 ? 70 : c.h < 2.6 ? 130 : 220)) return; add(c.x, c.y, c.h, c.h >= 3 && inWood(c.x, c.y) ? Math.min(c.r, 1.4 * room(top10(c.x, c.y))) : c.r, ((kind) => (hedge(c) ? 'bush' : kind))(kindAt(c.x, c.y, c.h)), 'measured');
    });
    for (const t of fillWood(g, h, tall3, forest, top10, plants.filter((p) => p.h >= 3), (x, y) => fits(x, y, 1.5), rng(78))) plants.push({ ...t, kind: kindAt(t.x, t.y, t.h), source: 'estimated' });
    // on the map but not in the survey: planted since, or too thin to show
    for (const t of alone) { const z = exact ? tall(t) || 6 + R() * 6 : Math.min(tall(t) || 4.5, 5); add(t.x, t.y, z, usual(z), known(t, z), 'mapped'); }
    hedges(); return plants;
  }

  for (const t of mapped) { const z = tall(t) || 6 + R() * 6; add(t.x, t.y, z, usual(z), known(t, z), 'mapped'); }
  for (const w of osm.ways) if (w.tags.natural === 'tree_row') { let left = 4; for (let i = 1; i < w.pts.length; i++) { const [ax, ay] = w.pts[i - 1], [bx, by] = w.pts[i], L = Math.hypot(bx - ax, by - ay); for (; left < L; left += 8) { const x = ax + ((bx - ax) * left) / L, y = ay + ((by - ay) * left) / L; if (mapped.some((t) => Math.hypot(t.x - x, t.y - y) < 5)) continue; const z = 8 + R() * 5; add(x, y, z, usual(z), needles(w.tags) ? 'conifer' : 'broadleaf', 'mapped'); } left -= L; } }
  // no survey: woods and scrub from the map, as many trees and bushes as surveys show in such places, thinned by the photo; in open country also what looks like leaves
  // leaves throw shadows on each other, a meadow is even; and towards the tree line there is less and less to find
  const patchy = (x: number, y: number) => { if (!s.photo || s.blurred) return 1; let a = 0, b = 0; for (let v = -4; v <= 4; v += 2) for (let u = -4; u <= 4; u += 2) { const p = s.photo(x + u, y + v), l = p[0] + p[1] + p[2]; a += l; b += l * l; } a /= 25; return Math.sqrt(Math.max(0, b / 25 - a * a)) / (a || 1); }, hardy = Math.max(0, Math.min(1, (treeline(s.lat) - s.altitude) / 600)), /* a forest is on the map, but its outline runs off it */ lost = osm.areas.some((a) => a.partial && isWood(a.tags));
  const town = grow(g, built, 40), step = 3.1; for (const a of osm.areas) if (/^(residential|commercial|retail|industrial)$/.test(a.tags.landuse ?? '')) fillRings(g, town, a.outer, 1); for (let gy = -half + 2; gy < half - 2; gy += step) for (let gx = -half + 2; gx < half - 2; gx += step) {
    const x = gx + (R() - 0.5) * step * 0.95, y = gy + (R() - 0.5) * step * 0.95, c = cell(x, y), r1 = R(), r2 = R(); if (c < 0 || built[c]) continue; let w = wood[c]; const [r, q, b] = s.photo?.(x, y) ?? [60, 70, 50], l = (r + q + b) / 3, leafy = () => l <= 95 && 2 * q - r - b >= 0.06 * (r + q + b) && patchy(x, y) >= 0.2;
    if (!w && lost && !town[c] && leafy()) w = WOOD; if (w === SCRUB ? l > 118 || r1 > 0.28 * (0.3 + 0.7 * hardy) || patchy(x, y) < 0.2 : w ? l > 125 || r1 > 0.42 : town[c] || r1 > 0.35 * hardy || !leafy()) continue; const bush = w === SCRUB || (!w && r2 < 0.6), z = bush ? 1.4 + r2 * 1.7 : ((w ? 13 : 8) + r2 * 10) * (s.altitude > 1700 ? 0.6 : 1); add(x, y, z, usual(z), bush ? 'bush' : kindAt(x, y, z), 'estimated');
  }
  hedges(); return plants;
}

/** Reads the colour of an aerial photo at any point. */
export function photoOf(o: Ortho, N = 1120): (x: number, y: number) => [number, number, number] {
  const small = new OffscreenCanvas(N, N), g = small.getContext('2d', { willReadFrequently: true })!, half = o.half; g.imageSmoothingQuality = 'high'; g.drawImage(o.canvas, 0, 0, N, N); const px = g.getImageData(0, 0, N, N).data; return (x, y) => { const u = Math.max(0, Math.min(N - 1, (((x + half) * N) / (2 * half)) | 0)), v = Math.max(0, Math.min(N - 1, (((half - y) * N) / (2 * half)) | 0)), i = (v * N + u) * 4; return [px[i], px[i + 1], px[i + 2]]; };
}
/** Share of the work that goes into finding the crowns. The rest places them. */
const FINDING = 0.9;
/** Hectares of anything that grows or stands, which is what the work depends on. Bare land takes as long as six of them. */
const grown = (c: Canopy) => { let n = 0; for (let i = 0; i < c.h.length; i++) if (c.h[i] >= 1.2) n++; return 6 + (n * (2 * c.half / c.n) ** 2) / 1e4; };
/** Where trees and bushes stand: measured where a survey answers, otherwise from the map. */
export async function placePlants(place: Place, gr: Ground, seen?: Canopy | null, photo?: Site['photo'], town?: Site['town'], paved?: Site['paved'], tell: Tell = () => {}): Promise<Vegetation> {
  const half = NEAR, road = place.road, look = photo ?? photoOf(place.near);
  const survey = seen === undefined ? await loadCanopy(place.frame, half) : seen, much = survey ? grown(survey) : 6, work = layingPlants({
    half, lat: place.frame.lat, altitude: place.altitude, osm: place.osm, survey, clear: (x, y) => Math.min(gr.edge(x, y)?.e ?? 99, gr.sideEdge(x, y)),
    away: (x, y) => { let b = 1e9; for (let i = 0; i < road.n; i += 8) b = Math.min(b, Math.hypot(x - road.x[i], y - road.y[i])); return b; },
    photo: look, blurred: place.near.res > 1.2, town, paved,
  }); tell('trees', 0, much);
  for (let last = performance.now(); ; ) { const r = work.next(); if (r.done) return { plants: r.value, credit: survey?.credit ?? '' }; if (performance.now() - last < 120) continue; tell('trees', FINDING * r.value * much, much); await shown(); last = performance.now(); }
}
