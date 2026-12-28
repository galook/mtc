import { shown } from '../app/dom';
import { passNear } from '../app/places';
import type { Material } from '../physics/conditions';
import { tally, type Tell } from '../progress';
import { Dem, Frame, inArea, loadOsm, ortho, pickImagery, type Osm, type Ortho } from './geo';
import { buildPath, designBank, findCorner, headingsAndCurvature, level, movingAverage, nearest, smooth, type RoadPath } from './road';
import { driveSide } from './sides';
import { loadTiles } from './tiles';
import { otherWay, pickTurn, rideable, RMIN, roadLine, widen, type Hint, type Turn } from './turns';

export interface SideRoad { path: RoadPath; cls: string; paved: boolean }
export interface Place {
  name: string; frame: Frame; dem: Dem; osm: Osm; road: RoadPath; cornerAt: number; surface: Material; surfaceKnown: boolean; side: SideRoad[]; cls: string; kind: Turn['kind'];
  near: Ortho; mid: Ortho; far: Ortho; credit: string[]; facts: { label: string; value: string; how: 'measured' | 'derived' | 'estimated' }[]; lidar: boolean; altitude: number; traffic: 'right' | 'left';
}
/** Fastest change of cross slope along a road, per metre. Built roads roll over gently, scans of the ground do not. */
const TWIST = 0.005;
export const NEAR = 420, MID = 2600, FAR = 15000;
const WIDTH: Record<string, number> = { motorway: 11, trunk: 8, primary: 7, secondary: 6.4, tertiary: 5.8, unclassified: 5, residential: 5.2, service: 3.6, track: 2.8, raceway: 12, living_street: 4.8 };

export function roadWidth(t: Record<string, string>): [number, boolean] { const w = parseFloat(t.width ?? ''); if (w > 2 && w < 25) return [w, true]; const l = parseFloat(t.lanes ?? ''); if (l > 0 && l < 6) return [l === 1 ? 3.6 : l * 3.1, false]; return [WIDTH[t.highway?.replace('_link', '')] ?? 5, false]; }
function surfaceOf(t: Record<string, string>): [Material, boolean] { const s = t.surface ?? ''; if (/sett|cobble|unhewn/.test(s)) return ['sett', true]; if (/concrete/.test(s)) return ['concrete', true]; if (/gravel|compacted|ground|dirt|earth|unpaved|pebble|sand|grass/.test(s) || (!s && t.highway === 'track')) return ['gravel', !!s]; return ['sma', false]; }

/**
 * Fine lidar shows the road as a flat strip cut into the hillside. Slide the mapped line
 * sideways onto that strip and read the cross slope from it.
 */
function snapToRoadBed(px: Float64Array, py: Float64Array, half: number, dem: Dem): { x: Float64Array; y: Float64Array; bank: Float64Array; shift: number; quality: number } {
  const n = px.length, { hdg } = headingsAndCurvature(px, py), O = 17, stepO = 0.4, off = (j: number) => (j - (O - 1) / 2) * stepO, M = 9, w = Math.max(1.4, half - 0.45);
  const cost = new Float64Array(n * O), slope = new Float64Array(n * O), rms = new Float64Array(n * O);
  for (let i = 0; i < n; i++) for (let j = 0; j < O; j++) { const nx = -Math.sin(hdg[i]), ny = Math.cos(hdg[i]); let sy = 0, sxy = 0, sxx = 0; const h: number[] = [], d: number[] = []; for (let m = 0; m < M; m++) { const u = -w + (2 * w * m) / (M - 1), o = off(j) + u, z = dem.height(px[i] + nx * o, py[i] + ny * o); h.push(z); d.push(u); sy += z; } const my = sy / M; for (let m = 0; m < M; m++) { sxy += d[m] * (h[m] - my); sxx += d[m] * d[m]; } const g = sxy / sxx; let r = 0; for (let m = 0; m < M; m++) r += (h[m] - my - g * d[m]) ** 2; r = Math.sqrt(r / M); const q = i * O + j; slope[q] = g; rms[q] = r; cost[q] = Math.min(4, r / 0.05) + Math.min(4, Math.max(0, Math.abs(g) - 0.03) / 0.05) + Math.abs(off(j)) * 0.22; }
  const D = new Float64Array(n * O), B = new Int8Array(n * O); for (let j = 0; j < O; j++) D[j] = cost[j];
  for (let i = 1; i < n; i++) for (let j = 0; j < O; j++) { let b = Infinity, bk = 0; for (let k = Math.max(0, j - 2); k <= Math.min(O - 1, j + 2); k++) { const c = D[(i - 1) * O + k] + 5 * (j - k) ** 2; if (c < b) { b = c; bk = k; } } D[i * O + j] = b + cost[i * O + j]; B[i * O + j] = bk; }
  let j = 0; for (let k = 1; k < O; k++) if (D[(n - 1) * O + k] < D[(n - 1) * O + j]) j = k; const o = new Float64Array(n), bank = new Float64Array(n); let q = 0, sh = 0; for (let i = n - 1; i >= 0; i--) { o[i] = off(j); bank[i] = slope[i * O + j]; if (rms[i * O + j] < 0.09) q++; sh += Math.abs(o[i]); j = B[i * O + j]; }
  const os = smooth(o, 3000, 2), x = new Float64Array(n), y = new Float64Array(n); for (let i = 0; i < n; i++) { x[i] = px[i] - Math.sin(hdg[i]) * os[i]; y[i] = py[i] + Math.cos(hdg[i]) * os[i]; } return { x, y, bank, shift: sh / n, quality: q / n };
}

/**
 * Real width from the aerial photo and the terrain: walk outwards from the middle until the
 * colour stops looking like this road's asphalt or the ground leaves the road plane.
 */
function measureEdges(road: RoadPath, o: Ortho, dem: Dem, fine: boolean): number {
  const S = o.canvas.width, img = o.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, S, S).data, k = S / (2 * o.half), n = road.n;
  const px = (x: number, y: number, c: number[]) => { const u = Math.max(1, Math.min(S - 2, Math.round((x + o.half) * k))), v = Math.max(1, Math.min(S - 2, Math.round((o.half - y) * k))); c[0] = c[1] = c[2] = 0; for (let a = -1; a <= 1; a += 1) { const q = (v * S + u + a) * 4; c[0] += img[q] / 3; c[1] += img[q + 1] / 3; c[2] += img[q + 2] / 3; } return c; };
  const L = new Float64Array(n), Rr = new Float64Array(n), ok = new Uint8Array(n), c = [0, 0, 0], max = Math.min(8, road.half * 1.75), min = road.half * 0.72;
  for (let i = 0; i < n; i++) {
    const nx = -Math.sin(road.hdg[i]), ny = Math.cos(road.hdg[i]), m = [0, 0, 0]; let w = 0; for (let d = -1.2; d <= 1.2; d += 0.3) { px(road.x[i] + nx * d, road.y[i] + ny * d, c); for (let j = 0; j < 3; j++) m[j] += c[j]; w++; } for (let j = 0; j < 3; j++) m[j] /= w;
    const lum = (m[0] + m[1] + m[2]) / 3, sat = Math.max(...m) - Math.min(...m); ok[i] = lum > 62 && sat < 34 ? 1 : 0; // skip shadow and tree cover
    for (const sg of [1, -1]) { let miss = 0, d = 1.4; for (; d < max; d += 0.2) { const x = road.x[i] + nx * d * sg, y = road.y[i] + ny * d * sg; px(x, y, c); const dl = (c[0] + c[1] + c[2]) / 3 - lum, dc = Math.abs(c[0] - c[1] - m[0] + m[1]) + Math.abs(c[1] - c[2] - m[1] + m[2]); const step = fine ? Math.abs(dem.height(x, y) - (road.z[i] + d * sg * road.bank[i])) > 0.16 + d * 0.02 : false; if (dl < -38 || dl > 62 || dc > 20 || step) { if (++miss > 2) break; } else miss = 0; } (sg > 0 ? L : Rr)[i] = Math.max(min, Math.min(max, d - 0.4)); }
  }
  const good = ok.reduce((a, b) => a + b, 0) / n; if (good < 0.35) return 0;
  const med = (a: Float64Array) => { const r = new Float64Array(n); for (let i = 0; i < n; i++) { const v: number[] = []; for (let j = Math.max(0, i - 9); j <= Math.min(n - 1, i + 9); j++) if (ok[j]) v.push(a[j]); r[i] = v.length > 4 ? v.sort((p, q) => p - q)[v.length >> 1] : road.half; } return smooth(r, 600, 2); };
  const l = med(L), r = med(Rr); for (const a of [l, r]) { const typ = Array.from(a).filter((_, i) => !road.span?.[i]).sort((p, q) => p - q)[n >> 1] ?? road.half; if (road.span) for (let i = 0; i < n; i++) a[i] += (Math.max(a[i], typ) - a[i]) * road.span[i]; } const x0 = road.x.slice(), y0 = road.y.slice();
  const mid = smooth(l.map((v, i) => (v - r[i]) / 2), 4000, 2); for (let i = 0; i < n; i++) { const s = mid[i]; road.x[i] = x0[i] - Math.sin(road.hdg[i]) * s; road.y[i] = y0[i] + Math.cos(road.hdg[i]) * s; road.z[i] += s * road.bank[i]; road.hw[i] = (l[i] + r[i]) / 2; }
  const g = headingsAndCurvature(road.x, road.y); road.hdg = g.hdg; road.k = movingAverage(g.k, 2); road.half = Array.from(road.hw).sort((a, b) => a - b)[n >> 1]; return good;
}

/** Terrain near the road and further out, each from the finest survey there is. */
async function terrain(f: Frame, tell: Tell): Promise<Dem> {
  const dem = new Dem(f), count = tally((n, of) => tell('terrain', n, of)), mid = async () => { let lost = 0; for (const z of [14, 13, 12]) { const r = await dem.load(z, MID + 200, count()); lost += r.lost; if (r.share > 0.5 || r.lost) break; } return lost; }; const [near, around] = await Promise.all([dem.load(16, NEAR + 60, count()), mid(), dem.load(11, FAR + 800, count())]); tell('terrain');
  // Without it the road would come out level, or with slopes read from points some 25 m apart, and nobody could tell.
  if ((near.lost || around) && dem.finest(0, 0) < 12) throw new Error('The map did not load here. Try again in a moment.'); dem.base = dem.height(0, 0); return dem;
}
/** The turn at the origin, with the roads around it. What the map showed decides which turn; the detailed data, when it answers, adds width, surface and scenery. */
async function findTurn(f: Frame, hint: Hint | undefined, side: 'left' | 'right'): Promise<{ turn: Turn; osm: Osm; coarse?: boolean }> {
  const half = NEAR + 160, fine = loadOsm(f, half).then((o) => (o.ways.some(rideable) ? o : null)).catch((e: Error) => e), tiles = await loadTiles(f, half).catch((e: Error) => e), t = tiles instanceof Error ? null : pickTurn(tiles.ways, 0, 0, 45, { hint, side }) ?? pickTurn(tiles.ways, 0, 0, 130, { hint, side });
  const o = await fine; if (o && !(o instanceof Error)) {
    const h = t ? { from: t.from, to: t.to } : hint, u = t ? pickTurn(o.ways, t.at[0], t.at[1], 30, { hint: h, side }) : pickTurn(o.ways, 0, 0, 130, { hint, side }), off = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    if (u && (!t || (!otherWay(t, u.left) && off(u.from, t.from) < 0.7 && off(u.to, t.to) < 0.7 && Math.hypot(u.at[0] - t.at[0], u.at[1] - t.at[1]) < 30))) return { turn: u, osm: o }; if (t) return { turn: t, osm: o };
  }
  if (t && !(tiles instanceof Error)) return { turn: t, osm: tiles, coarse: true }; if (tiles instanceof Error) throw o instanceof Error ? o : tiles; throw new Error('There is no road here. Pick a spot on a road.');
}

/** `hint` holds the headings of a turn picked on the map, to tell apart several turns at one junction. */
export async function loadPlace(lat: number, lon: number, tell: Tell, hint?: Hint): Promise<Place> {
  const f = new Frame(lat, lon), traffic = driveSide(lat, lon);
  const ground = terrain(f, tell), src = pickImagery(f); ground.catch(() => {}); const { turn, osm, coarse } = await findTurn(f, hint, traffic), drive = osm.ways.filter(rideable), best = turn.way;
  const [width, widthKnown] = roadWidth(best.tags), half = width / 2, [surface, surfaceKnown] = surfaceOf(best.tags);
  tell('roads'); const dem = await ground, lidar = dem.bestRes < 1.3, soft = dem.bestRes < 1.3 ? 4000 : dem.bestRes < 6 ? 60000 : 2.5e6;
  const cl = roadLine(turn, NEAR - 12); let { x, y } = cl, bankM: Float64Array | null = null, quality = 0, shift = 0;
  if (lidar && turn.kind === 'bend') { const s = snapToRoadBed(x, y, half, dem); quality = s.quality; shift = s.shift; if (quality > 0.55) { x = s.x; y = s.y; bankM = s.bank; } }
  const decks = cl.pts.filter((_, i) => cl.br[i] && (cl.br[i + 1] || cl.br[i - 1])), onDeck = (a: number, b: number) => { for (let i = 0; i < cl.pts.length - 1; i++) { if (!cl.br[i] || !cl.br[i + 1]) continue; const [px, py] = cl.pts[i], ex = cl.pts[i + 1][0] - px, ey = cl.pts[i + 1][1] - py, t = Math.max(0, Math.min(1, ((a - px) * ex + (b - py) * ey) / (ex * ex + ey * ey || 1))); if (Math.hypot(a - px - ex * t, b - py - ey * t) < 4) return true; } return false; };
  const road = buildPath(x, y, half, dem.height, 1, 12, decks.length ? onDeck : undefined, RMIN, soft);
  if (bankM && Math.abs(bankM.length - road.n) < 40) { const m = movingAverage(movingAverage(bankM, 6), 5), top = Float64Array.from({ length: road.n }, (_, i) => Math.max(-0.14, Math.min(0.14, m[Math.min(m.length - 1, Math.round((i * (m.length - 1)) / (road.n - 1)))]))); const d = designBank(road.k); for (let i = 0; i < road.n; i++) top[i] += (d[i] - top[i]) * road.span![i]; road.bank.set(level(movingAverage(movingAverage(top, 3), 3), 1, TWIST)); } else bankM = null;
  tell('fit'); const im = await src, count = tally((n, of) => tell('photos', n, of));
  const [near, mid, far] = await Promise.all([ortho(f, im.id, im.max, NEAR, 0.2, undefined, count()), ortho(f, im.id, im.max, MID, 1.3, undefined, count()), ortho(f, im.id, im.max, FAR, 9, 3072, count())]); tell('photos'); await shown();
  // at a junction the photo shows asphalt in every direction, so the width there comes from the kind of road
  let seen = 0; if (im.max > 16 && turn.kind === 'bend') { const was = { x: road.x.slice(), y: road.y.slice(), z: road.z.slice(), hdg: road.hdg, k: road.k, half: road.half, hw: road.hw.slice() }; seen = measureEdges(road, near, dem, lidar); let m = 0; for (let i = 5; i < road.n - 5; i++) m = Math.max(m, Math.abs(road.k[i])); let w = 0; for (const v of was.k) w = Math.max(w, Math.abs(v)); if (m > Math.max(1 / (RMIN * 0.85), w * 1.5)) { Object.assign(road, was); seen = 0; } }
  if (!seen) widen(road);
  road.oneway = turn.kind === 'roundabout' || (turn.kind !== 'corner' && (/^(yes|true|1|-1)$/.test(best.tags.oneway ?? '') || /roundabout|circular/.test(best.tags.junction ?? '')));
  // no painted centre line where all lanes run one way, or across a junction
  road.centre = turn.kind !== 'corner' && !road.oneway && !/no/.test(best.tags.lane_markings ?? '') && road.half > 2.4 && !/service|track|residential|living/.test(best.tags.highway) && surface !== 'sett' && surface !== 'gravel'; road.edge = (road.centre || (road.oneway && road.half > 2.4 && surface !== 'sett' && surface !== 'gravel')) && /motorway|trunk|primary|secondary/.test(best.tags.highway);
  const nr = nearest(road, turn.at[0], turn.at[1], -1, { i: 0, t: 0, d: 0, dist: 0 }), at = nr.i, c = findCorner(road, at, 12);
  // a road under a building: a short passage gets an archway, under anything longer the rider would see only walls
  const over = (w: (typeof osm.areas)[number]) => { if (!w.tags.building) return false; let m = 0; for (let i = 0; i < road.n; i += 2) for (const d of [0, road.hw[i], -road.hw[i]]) if (inArea(w, road.x[i] - Math.sin(road.hdg[i]) * d, road.y[i] + Math.cos(road.hdg[i]) * d)) { m += 2; break; } w.through = m > 0; return m > 40; }; osm.areas = osm.areas.filter((w) => !over(w));
  // the other roads, only where they run apart from the one being ridden
  const side: SideRoad[] = []; for (const w of drive) {
    const [paved] = surfaceOf(w.tags), hw = roadWidth(w.tags)[0] / 2, runs: [number, number][][] = []; let run: [number, number][] = [], last: [number, number] | null = null;
    for (let i = 0; i < w.pts.length; i++) { const p = w.pts[i], q = w.pts[i - 1], n = q ? Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 5)) : 1; for (let j = q ? 1 : 0; j <= (q ? n : 0); j++) { const t = q ? j / n : 0, u: [number, number] = q ? [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t] : p; const out = Math.abs(u[0]) > NEAR + 100 || Math.abs(u[1]) > NEAR + 100, m = nearest(road, u[0], u[1], -1, nr), on = m.dist < road.hw[m.i] * 0.7; if (out || on) { if (run.length) { if (on) run.push(u); runs.push(run); run = []; } last = on ? u : null; } else { if (!run.length && last) run.push(last); run.push(u); last = null; } } } if (run.length) runs.push(run);
    for (const l of runs) { let L = 0; for (let i = 1; i < l.length; i++) L += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (L < 6) continue; try { side.push({ path: buildPath(l.map((p) => p[0]), l.map((p) => p[1]), hw, dem.height, 2, 1, undefined, 0, soft), cls: w.tags.highway, paved: paved !== 'gravel' }); } catch { /* degenerate way */ } }
  }
  const alt = dem.base + dem.height(road.x[c.apex], road.y[c.apex]), i0 = Math.max(0, c.start - 10), i1 = Math.min(road.n - 1, c.end + 10), grade = (road.z[i1] - road.z[i0]) / (i1 - i0), bankPk = Math.max(...Array.from(road.bank.slice(c.start, c.end + 1), Math.abs));
  const [na, nb] = turn.names, name = turn.kind === 'roundabout' && !best.tags.name ? 'Roundabout' : turn.kind === 'corner' && na && nb && na !== nb ? `${na} into ${nb}` : best.tags.name ? best.tags.name + (best.tags.ref ? ` (${best.tags.ref})` : '') : (lat && passNear(lat, lon)) || (best.tags.ref ? `Road ${best.tags.ref}` : 'Unnamed road');
  tell('width');
  return { name, frame: f, dem, osm, road, cornerAt: c.apex, surface, surfaceKnown, side, cls: best.tags.highway, kind: turn.kind, near, mid, far, lidar: !!bankM, altitude: alt, traffic,
    credit: [`Roads © OpenStreetMap contributors (ODbL)${coarse ? ', © OpenMapTiles, OpenFreeMap' : ''}`, 'Terrain: Mapterhorn and its national sources', `Aerial photo: ${im.credit}`],
    facts: [
      { label: 'Radius', value: `${c.radius.toFixed(0)} m`, how: 'derived' }, { label: 'Turn', value: `${((c.angle * 180) / Math.PI).toFixed(0)}° ${c.left ? 'left' : 'right'}`, how: 'derived' },
      { label: 'Gradient', value: `${(Math.abs(grade) * 100).toFixed(1)}% ${grade > 0 ? 'up' : 'down'}`, how: 'measured' }, { label: 'Banking', value: `up to ${(bankPk * 100).toFixed(1)}%`, how: bankM ? 'measured' : 'estimated' },
      { label: 'Width', value: seen ? `${(2 * road.half).toFixed(1)} m, ${(2 * road.hw[c.apex]).toFixed(1)} m in the bend` : `${width.toFixed(1)} m`, how: seen || widthKnown ? 'measured' : 'estimated' }, { label: 'Altitude', value: `${alt.toFixed(0)} m`, how: 'measured' }, { label: 'Terrain detail', value: `${dem.bestRes < 1 ? dem.bestRes.toFixed(1) : dem.bestRes.toFixed(0)} m per pixel`, how: 'measured' }, { label: 'Photo detail', value: `${near.res < 1 ? (near.res * 100).toFixed(0) + ' cm' : near.res.toFixed(0) + ' m'} per pixel`, how: 'measured' }, ...(bankM ? [{ label: 'Map line moved', value: `${shift.toFixed(1)} m onto the road bed`, how: 'derived' as const }] : []),
    ] };
}
