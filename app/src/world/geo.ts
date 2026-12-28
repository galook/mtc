import { ask, type Patience } from '../net';
import { detail } from '../quality';

/** Map projection, tiles, elevation and OpenStreetMap parsing. Local frame: metres, x east, y north. */
const R = 6378137, C = 2 * Math.PI * R;
export class Frame {
  readonly mx: number; readonly my: number; readonly k: number;
  constructor(public lat: number, public lon: number) { [this.mx, this.my] = merc(lat, lon); this.k = Math.cos((lat * Math.PI) / 180); }
  toLocal(lat: number, lon: number): [number, number] { const [x, y] = merc(lat, lon); return [(x - this.mx) * this.k, (y - this.my) * this.k]; }
  toLatLon(x: number, y: number): [number, number] { const X = this.mx + x / this.k, Y = this.my + y / this.k; return [(Math.atan(Math.sinh(Y / R)) * 180) / Math.PI, ((X / R) * 180) / Math.PI]; }
  /** Global pixel position at a zoom level for tiles of `size` pixels. */
  px(x: number, y: number, z: number, size: number): [number, number] { const n = (2 ** z * size) / C; return [(this.mx + x / this.k + C / 2) * n, (C / 2 - (this.my + y / this.k)) * n]; }
  metresPerPx(z: number, size: number) { return (C * this.k) / (2 ** z * size); }
  fromPx(px: number, py: number, z: number, size: number): [number, number] { const n = (2 ** z * size) / C; return [(px / n - C / 2 - this.mx) * this.k, (C / 2 - py / n - this.my) * this.k]; }
}
const merc = (lat: number, lon: number): [number, number] => [(lon * Math.PI * R) / 180, R * Math.asinh(Math.tan((lat * Math.PI) / 180))];

async function pool<T>(jobs: (() => Promise<T>)[], n = 24): Promise<T[]> { const out: T[] = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); } })); return out; }

/** A map tile. Null where the service has none; throws when it could not be loaded, which is something else. */
const bitmap = (src: string, z: number, x: number, y: number, o?: Partial<Patience>) => ask(`/geo/tile/${src}/${z}/${x}/${y}`, (b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), o);
/** Photos make the picture nicer, but a ride does without the odd one. */
const PHOTO = { within: 12000 };

/** Elevation from the finest tile available at each point. */
export class Dem {
  levels: { z: number; tiles: Map<string, Float32Array> }[] = []; readonly S = 512; bestRes = 99; /** Altitude of the local origin; heights are relative to it. */ base = 0;
  constructor(public f: Frame) {}
  /** Loads one level. `share` is how much of it exists, `lost` how many tiles there should be but did not arrive. */
  async load(z: number, half: number, got?: (done: number, of: number) => void): Promise<{ share: number; lost: number }> {
    const { f, S } = this, a = f.px(-half, half, z, S), b = f.px(half, -half, z, S), tiles = new Map<string, Float32Array>(), jobs: (() => Promise<void>)[] = []; let lost = 0, n = 0;
    for (let x = Math.floor(a[0] / S); x <= Math.floor(b[0] / S); x++) for (let y = Math.floor(a[1] / S); y <= Math.floor(b[1] / S); y++) jobs.push(async () => {
      const bm = await bitmap('dem', z, x, y).catch(() => { lost++; return null; }); got?.(++n, jobs.length); if (!bm) return; const c = new OffscreenCanvas(S, S), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(bm, 0, 0, S, S); const d = g.getImageData(0, 0, S, S).data, h = new Float32Array(S * S);
      for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; tiles.set(`${x}/${y}`, h); bm.close();
    });
    got?.(0, jobs.length); await pool(jobs); if (tiles.size) { this.levels.push({ z, tiles }); this.levels.sort((p, q) => q.z - p.z); this.bestRes = Math.min(this.bestRes, f.metresPerPx(z, S)); }
    return { share: tiles.size / jobs.length, lost };
  }
  private at(l: { tiles: Map<string, Float32Array> }, px: number, py: number): number { const S = this.S, x = Math.floor(px / S), y = Math.floor(py / S), t = l.tiles.get(`${x}/${y}`); return t ? t[(py - y * S) * S + (px - x * S)] : NaN; }
  /** Zoom level of the finest tile at a point, 0 where there is none. */
  finest(x: number, y: number): number { for (const l of this.levels) { const [a, b] = this.f.px(x, y, l.z, this.S); if (l.tiles.has(`${Math.floor(a / this.S)}/${Math.floor(b / this.S)}`)) return l.z; } return 0; }
  height = (x: number, y: number): number => {
    for (const l of this.levels) {
      const [gx, gy] = this.f.px(x, y, l.z, this.S), px = Math.floor(gx - 0.5), py = Math.floor(gy - 0.5), u = gx - 0.5 - px, v = gy - 0.5 - py;
      const a = this.at(l, px, py), b = this.at(l, px + 1, py), c = this.at(l, px, py + 1), d = this.at(l, px + 1, py + 1), h = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
      if (h === h) return h - this.base;
    }
    return 0;
  };
}

export const IMAGERY: { id: string; name: string; credit: string; box: [number, number, number, number]; max: number }[] = [
  { id: 'at', name: 'basemap.at orthophoto', credit: 'basemap.at, CC BY 4.0', box: [46.3, 9.5, 49.1, 17.2], max: 19 },
  { id: 'ch', name: 'swisstopo SWISSIMAGE', credit: 'swisstopo', box: [45.8, 5.9, 47.9, 10.6], max: 20 },
  { id: 'cz', name: 'ČÚZK Ortofoto', credit: 'ČÚZK, CC BY 4.0', box: [48.5, 12, 51.1, 18.9], max: 20 },
  { id: 'es', name: 'PNOA orthophoto', credit: 'PNOA, IGN España, CC BY 4.0', box: [27.5, -18.3, 43.9, 4.4], max: 20 },
  { id: 'fr', name: 'IGN BD ORTHO', credit: 'IGN France, Licence Ouverte', box: [41.3, -5.3, 51.2, 9.7], max: 19 },
  { id: 'nl', name: 'PDOK luchtfoto', credit: 'Beeldmateriaal Nederland / PDOK, CC BY 4.0', box: [50.7, 3.2, 53.7, 7.3], max: 20 },
  { id: 'us', name: 'USGS imagery', credit: 'USGS, public domain', box: [24, -125, 49.6, -66], max: 16 },
  { id: 's2', name: 'Sentinel-2 cloudless', credit: 'Sentinel-2 cloudless by EOX (contains modified Copernicus data 2020), CC BY-NC-SA 4.0', box: [-90, -180, 90, 180], max: 14 },
];
export async function pickImagery(f: Frame) {
  for (const s of IMAGERY) {
    if (f.lat < s.box[0] || f.lat > s.box[2] || f.lon < s.box[1] || f.lon > s.box[3]) continue; const z = Math.min(s.max, 17), [px, py] = f.px(0, 0, z, 256), bm = await bitmap(s.id, z, Math.floor(px / 256), Math.floor(py / 256), PHOTO).catch(() => null); if (!bm) continue;
    // outside their country these services send blank tiles
    const c = new OffscreenCanvas(16, 16), g = c.getContext('2d')!; g.drawImage(bm, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let m = 0, q = 0; for (let i = 0; i < 256; i++) { const l = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]; m += l; q += l * l; } m /= 256; const sd = Math.sqrt(Math.max(0, q / 256 - m * m)); if (sd > 4 && d[3] > 0) return s;
  }
  return IMAGERY[IMAGERY.length - 1];
}
export interface Ortho { canvas: OffscreenCanvas; half: number; res: number }
/** Aerial photo of a square around the origin. */
export async function ortho(f: Frame, src: string, max: number, half: number, target: number, limit = 4096, got?: (done: number, of: number) => void): Promise<Ortho> {
  if (half > 1000) limit = Math.min(limit, detail.photo); // far photos are only looked at; the near one also gives the road its width, so it keeps its detail
  let z = max; while (z > 3 && ((2 * half) / f.metresPerPx(z, 256) > limit || f.metresPerPx(z, 256) < target * 0.7)) z--;
  const a = f.px(-half, half, z, 256), b = f.px(half, -half, z, 256), w = Math.round(b[0] - a[0]), size = Math.min(limit, w), k = size / (b[0] - a[0]), canvas = new OffscreenCanvas(size, size), g = canvas.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#6b6f58'; g.fillRect(0, 0, size, size); g.imageSmoothingQuality = 'high';
  const jobs: (() => Promise<void>)[] = []; let late = false, n = 0;
  for (let x = Math.floor(a[0] / 256); x <= Math.floor(b[0] / 256); x++) for (let y = Math.floor(a[1] / 256); y <= Math.floor(b[1] / 256); y++) jobs.push(async () => { if (late) return; const bm = await bitmap(src, z, x, y, PHOTO).catch(() => null); if (bm) { g.drawImage(bm, (x * 256 - a[0]) * k, (y * 256 - a[1]) * k, 256 * k + 0.6, 256 * k + 0.6); bm.close(); } if (!late) got?.(++n, jobs.length); });
  // a slow photo service must not hold up the ride: after a while go on with what has arrived
  got?.(0, jobs.length); await Promise.race([pool(jobs), new Promise((f) => setTimeout(f, 25000))]); late = true; return { canvas, half, res: (2 * half) / size };
}

export interface OsmWay { id: number; tags: Record<string, string>; pts: [number, number][]; nodes: number[] }
export interface OsmArea { tags: Record<string, string>; /** Outline runs off the loaded map, so its shape is unknown here. */ partial?: boolean; /** The ridden road runs through this building */ through?: boolean; outer: [number, number][][]; inner: [number, number][][] }
/** A single tree on the map; the tags may hold its kind and height. */
export interface OsmTree { x: number; y: number; tags: Record<string, string> }
/** Any other single object on the map: a lamp, a crossing, a pole. */
export interface OsmPoint { id: number; x: number; y: number; tags: Record<string, string> }
export interface Osm { ways: OsmWay[]; areas: OsmArea[]; trees: OsmTree[]; /** Missing where only the map's own tiles answered */ points?: OsmPoint[] }
export async function loadOsm(f: Frame, half: number): Promise<Osm> {
  const [s, w] = f.toLatLon(-half, -half), [n, e] = f.toLatLon(half, half), r = await fetch(`/geo/osm?bbox=${[s, w, n, e].map((v) => v.toFixed(5)).join(',')}`, { signal: AbortSignal.timeout(13000) }); if (!r.ok) throw new Error((await r.text()).slice(0, 160) || 'The map service did not answer. Try again in a moment.');
  return parseOsm(f, (await r.json()).elements);
}
/** Closed lines with one of these are ground or buildings, not just a loop of road or fence. */
const isArea = (t: Record<string, string>) => !!(t.natural || t.landuse || t.building || t.leisure || t.amenity || t['area:highway'] || t.place === 'square' || t.waterway === 'riverbank' || /^(platform|station)$/.test(t.railway ?? '') || (t.area === 'yes' && (t.highway || t.railway || t.man_made)));
export function parseOsm(f: Frame, els: any[]): Osm {
  const N = new Map<number, [number, number]>(), W = new Map<number, OsmWay>(), trees: OsmTree[] = [], points: OsmPoint[] = [];
  for (const e of els) if (e.type === 'node') { const p = f.toLocal(e.lat, e.lon); N.set(e.id, p); if (e.tags?.natural === 'tree') trees.push({ x: p[0], y: p[1], tags: e.tags }); else if (e.tags) points.push({ id: e.id, x: p[0], y: p[1], tags: e.tags }); }
  for (const e of els) if (e.type === 'way' && e.nodes) { const nodes = e.nodes.filter((i: number) => N.has(i)), old = W.get(e.id); if (!old || (e.tags && !Object.keys(old.tags).length)) W.set(e.id, { id: e.id, tags: e.tags ?? {}, nodes, pts: nodes.map((i: number) => N.get(i)!) }); }
  const areas: OsmArea[] = [];
  for (const w of W.values()) if (w.nodes.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] && isArea(w.tags)) areas.push({ tags: w.tags, outer: [w.pts], inner: [] });
  for (const e of els) if (e.type === 'relation' && e.tags?.type === 'multipolygon' && isArea(e.tags)) {
    const ring = (role: string) => stitch((e.members ?? []).filter((m: any) => m.type === 'way' && (m.role || 'outer') === role).map((m: any) => W.get(m.ref)).filter(Boolean) as OsmWay[]); const outer = ring('outer'), all = (e.members ?? []).filter((m: any) => m.type === 'way').every((m: any) => W.get(m.ref)?.pts.length); areas.push({ tags: e.tags, outer, inner: ring('inner'), partial: !all });
  }
  return { ways: [...W.values()], areas, trees, points };
}
function stitch(ws: OsmWay[]): [number, number][][] {
  const left = ws.map((w) => w.nodes.map((n, i) => [n, w.pts[i]] as const)), out: [number, number][][] = [];
  while (left.length) { const c = [...left.pop()!]; for (let grew = true; grew && c[0][0] !== c[c.length - 1][0]; ) { grew = false; for (let i = 0; i < left.length; i++) { const l = left[i], end = c[c.length - 1][0]; if (l[0][0] === end) c.push(...l.slice(1)); else if (l[l.length - 1][0] === end) c.push(...[...l].reverse().slice(1)); else continue; left.splice(i, 1); grew = true; break; } } if (c.length > 3 && c[0][0] === c[c.length - 1][0]) out.push(c.map((v) => v[1])); }
  return out;
}
export function inside(p: [number, number][], x: number, y: number): boolean { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) r = !r; } return r; }
export const inArea = (a: OsmArea, x: number, y: number) => a.outer.some((o) => inside(o, x, y)) && !a.inner.some((o) => inside(o, x, y));
