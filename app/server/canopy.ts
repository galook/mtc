import { fromArrayBuffer, type GeoTIFFImage } from 'geotiff';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { reach, tiff as fromUrl } from './reach.ts';

/**
 * Height of whatever stands on the ground, from national laser and photo surveys where they are
 * open, otherwise from Meta's global one-metre canopy map. The reply is a square of bytes around
 * the point, north row first, in steps of 0.2 m. Where an infrared photo is open too, a second
 * square follows that says how green each spot is: leaves reflect infrared, roofs and shadows do not.
 */
const R = 6378137, UNIT = 0.2;
interface Want { lat: number; lon: number; half: number; n: number }
type Grid = Float32Array;
const merc = (lat: number, lon: number): [number, number] => [(lon * Math.PI * R) / 180, R * Math.asinh(Math.tan((lat * Math.PI) / 180))];
const square = (w: Want) => { const [x, y] = merc(w.lat, w.lon), h = w.half / Math.cos((w.lat * Math.PI) / 180); return { x0: x - h, y0: y - h, x1: x + h, y1: y + h, step: (2 * h) / w.n }; };
const get = async (url: string) => { const r = await reach(url, 30000); if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`); return r; };
/** These servers drop a connection now and then, so ask up to three times. */
const patient = async <T>(f: () => Promise<T>): Promise<T> => { for (const wait of [400, 1500]) try { return await f(); } catch (e) { if (/no height data/.test(String((e as Error).message))) throw e; await new Promise((r) => setTimeout(r, wait)); } return f(); };
const usable = (g: Grid) => { let ok = 0; for (let i = 0; i < g.length; i += 97) if (Number.isFinite(g[i]) && g[i] > -5 && g[i] < 80) ok++; return ok > (g.length / 97) * 0.9; };

/** Czechia: ČÚZK surface model minus terrain model. */
async function czechia(w: Want): Promise<Grid> {
  const b = square(w), one = async (s: string) => { const r = await get(`https://ags.cuzk.gov.cz/arcgis2/rest/services/${s}/ImageServer/exportImage?bbox=${b.x0},${b.y0},${b.x1},${b.y1}&bboxSR=3857&imageSR=3857&size=${w.n},${w.n}&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`), t = await fromArrayBuffer(await r.arrayBuffer()); return (await (await t.getImage()).readRasters({ interleave: true })) as unknown as Float32Array; };
  const [top, low] = await Promise.all([one('dmp'), one('dmr5g')]); return top.map((v, i) => v - low[i]);
}
/** France: IGN LiDAR HD publishes the height above ground directly. */
async function france(w: Want): Promise<Grid> {
  const b = square(w), r = await get(`https://data.geopf.fr/wms-r/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93&STYLES=&CRS=EPSG:3857&BBOX=${b.x0},${b.y0},${b.x1},${b.y1}&WIDTH=${w.n}&HEIGHT=${w.n}&FORMAT=${encodeURIComponent('image/x-bil;bits=32')}`), a = await r.arrayBuffer(); if (a.byteLength !== w.n * w.n * 4) throw new Error('no height data here'); return new Float32Array(a);
}
/** Swiss grid from WGS 84, swisstopo's approximation (about a metre). */
function lv95(lat: number, lon: number): [number, number] { const p = (lat * 3600 - 169028.66) / 1e4, l = (lon * 3600 - 26782.5) / 1e4; return [2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3, 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3]; }
/** Reads the part of a tiled GeoTIFF that covers a box in its own coordinates. */
async function part(im: GeoTIFFImage, x0: number, y0: number, x1: number, y1: number) { const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution(), W = im.getWidth(), H = im.getHeight(), cl = (v: number, m: number) => Math.max(0, Math.min(m, v)), a = cl(Math.floor((x0 - ox) / rx), W), c = cl(Math.ceil((x1 - ox) / rx), W), b = cl(Math.floor((y1 - oy) / ry), H), d = cl(Math.ceil((y0 - oy) / ry), H); if (c <= a || d <= b) return null; const v = (await im.readRasters({ window: [a, b, c, d], interleave: true })) as unknown as ArrayLike<number>, w = c - a; return (x: number, y: number) => { const i = Math.floor((x - ox) / rx) - a, j = Math.floor((y - oy) / ry) - b; return i < 0 || j < 0 || i >= w || j >= d - b ? NaN : v[j * w + i]; }; }
/** Switzerland: swissSURFACE3D minus swissALTI3D, newest flight of each square kilometre. */
async function switzerland(w: Want): Promise<Grid> {
  const b = square(w), ll = (x: number, y: number): [number, number] => [(Math.atan(Math.sinh(y / R)) * 180) / Math.PI, ((x / R) * 180) / Math.PI], [s, e0] = ll(b.x0, b.y0), [n, e1] = ll(b.x1, b.y1), corners = [[s, e0], [s, e1], [n, e0], [n, e1]].map(([p, l]) => lv95(p, l)), X0 = Math.min(...corners.map((c) => c[0])), X1 = Math.max(...corners.map((c) => c[0])), Y0 = Math.min(...corners.map((c) => c[1])), Y1 = Math.max(...corners.map((c) => c[1]));
  const model = async (name: string) => {
    const j = (await (await get(`https://data.geo.admin.ch/api/stac/v1/collections/${name}/items?bbox=${e0},${s},${e1},${n}&limit=60`)).json()) as { features: { id: string; assets: Record<string, { href: string }> }[] }, best = new Map<string, { year: number; url: string }>();
    for (const f of j.features) { const m = /_(\d{4})_(\d{4}-\d{4})/.exec(f.id), url = Object.values(f.assets).map((a) => a.href).find((h) => h.endsWith('.tif') && h.includes('_0.5_')); if (m && url && url.startsWith('https://data.geo.admin.ch/') && +m[1] > (best.get(m[2])?.year ?? 0)) best.set(m[2], { year: +m[1], url }); }
    const at = new Map<string, (x: number, y: number) => number>(); await Promise.all([...best].map(async ([k, v]) => { const f = await part(await (await fromUrl(v.url)).getImage(), X0, Y0, X1, Y1); if (f) at.set(k, f); })); return (x: number, y: number) => at.get(`${Math.floor(x / 1000)}-${Math.floor(y / 1000)}`)?.(x, y) ?? NaN;
  };
  const [top, low] = await Promise.all([model('ch.swisstopo.swisssurface3d-raster'), model('ch.swisstopo.swissalti3d')]), g = new Float32Array(w.n * w.n);
  for (let j = 0; j < w.n; j++) for (let i = 0; i < w.n; i++) { const [p, l] = ll(b.x0 + (i + 0.5) * b.step, b.y1 - (j + 0.5) * b.step), [x, y] = lv95(p, l); g[j * w.n + i] = top(x, y) - low(x, y); } return g;
}
/** Anywhere: canopy height estimated from satellite photos, by Meta and the World Resources Institute (CC BY 4.0). */
async function world(w: Want): Promise<Grid> {
  const b = square(w), side = (2 * Math.PI * R) / 2 ** 9, tile = (x: number, y: number) => [Math.floor((x + Math.PI * R) / side), Math.floor((Math.PI * R - y) / side)], [a0, b1] = tile(b.x0, b.y0), [a1, b0] = tile(b.x1, b.y1), g = new Float32Array(w.n * w.n);
  for (let ty = b0; ty <= b1; ty++) for (let tx = a0; tx <= a1; tx++) {
    let q = ''; for (let i = 8; i >= 0; i--) q += ((tx >> i) & 1) + 2 * ((ty >> i) & 1); const f = await part(await (await fromUrl(`https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/${q}.tif`)).getImage(), b.x0, b.y0, b.x1, b.y1); if (!f) continue;
    for (let j = 0; j < w.n; j++) for (let i = 0; i < w.n; i++) { const v = f(b.x0 + (i + 0.5) * b.step, b.y1 - (j + 0.5) * b.step); if (v === v) g[j * w.n + i] = v >= 255 ? 0 : v; }
  } return g;
}
/** Greenness from an infrared photo, -1 to 1, evened out over 2.5 m because shadows are noisy. Null when the photo is blank here. */
async function greenness(w: Want, url: string): Promise<Grid | null> {
  const t = await fromArrayBuffer(await (await get(url)).arrayBuffer()), im = await t.getImage(), W = im.getWidth(), H = im.getHeight(), ch = im.getSamplesPerPixel(), d = (await im.readRasters({ interleave: true })) as unknown as ArrayLike<number>; let blank = 0; for (let i = 0; i < W * H; i++) if ((d[i * ch] > 249 && d[i * ch + 1] > 249 && d[i * ch + 2] > 249) || !(d[i * ch] + d[i * ch + 1] + d[i * ch + 2])) blank++; if (blank > W * H * 0.03) return null;
  // running sums, so the averaging costs the same whatever its width
  const sum = (c: number) => { const o = new Float64Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += d[(y * W + x) * ch + c]; o[(y + 1) * (W + 1) + x + 1] = o[y * (W + 1) + x + 1] + r; } } return o; }, nir = sum(0), red = sum(1), k = Math.max(1, Math.round((1.25 * W) / (2 * w.half))), g = new Float32Array(w.n * w.n);
  for (let j = 0; j < w.n; j++) for (let i = 0; i < w.n; i++) { const x = Math.floor(((i + 0.5) * W) / w.n), y = Math.floor(((j + 0.5) * H) / w.n), x0 = Math.max(0, x - k), x1 = Math.min(W, x + k + 1), y0 = Math.max(0, y - k), y1 = Math.min(H, y + k + 1), box = (o: Float64Array) => o[y1 * (W + 1) + x1] - o[y0 * (W + 1) + x1] - o[y1 * (W + 1) + x0] + o[y0 * (W + 1) + x0], a = box(nir), b = box(red); g[j * w.n + i] = (a - b) / (a + b + 1e-6); }
  return g;
}
const PHOTO = 1200; // pixels across; the Czech service refuses more than about 1600
/** Czechia flies half the country each summer, so the newest photo is one of the last few years. */
async function greenCz(w: Want): Promise<Grid | null> {
  const b = square(w), year = new Date().getFullYear(), one = (y: number) => greenness(w, `https://geoportal.cuzk.cz/WMS_ORTOFOTO_CIR/WMService.aspx?service=WMS&request=GetMap&version=1.3.0&layers=${y}&styles=&crs=EPSG:3857&bbox=${b.x0},${b.y0},${b.x1},${b.y1}&width=${PHOTO}&height=${PHOTO}&format=image/tiff`).catch(() => null);
  for (const pair of [[year - 1, year - 2], [year - 3, year - 4]]) { const [p, q] = await Promise.all(pair.map(one)); if (p ?? q) return p ?? q; } return null;
}
async function greenFr(w: Want): Promise<Grid | null> { const b = square(w); return greenness(w, `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS.IRC&STYLES=&CRS=EPSG:3857&BBOX=${b.x0},${b.y0},${b.x1},${b.y1}&WIDTH=${PHOTO}&HEIGHT=${PHOTO}&FORMAT=image/tiff`); }

const SOURCES: { id: string; credit: string; box: [number, number, number, number]; read: (w: Want) => Promise<Grid>; green?: (w: Want) => Promise<Grid | null> }[] = [
  { id: 'ch', credit: 'Tree heights: swisstopo', box: [45.8, 5.9, 47.9, 10.6], read: switzerland },
  { id: 'cz', credit: 'Tree heights: ČÚZK, CC BY 4.0', box: [48.5, 12, 51.1, 18.9], read: czechia, green: greenCz },
  { id: 'fr', credit: 'Tree heights: IGN LiDAR HD', box: [41.3, -5.3, 51.2, 9.7], read: france, green: greenFr },
  { id: 'world', credit: 'Tree heights: Meta and WRI, CC BY 4.0', box: [-60, -180, 80, 180], read: world },
];
export async function canopy(w: Want): Promise<{ id: string; credit: string; data: Uint8Array; green: Uint8Array | null }> {
  let why: unknown = null; for (const s of SOURCES) { if (w.lat < s.box[0] || w.lat > s.box[2] || w.lon < s.box[1] || w.lon > s.box[3]) continue; try { const green = s.green?.(w).catch(() => null), g = await patient(() => s.read(w)); if (!usable(g)) continue; const v = await green; return { id: s.id, credit: s.credit, green: v ? Uint8Array.from(v, (q) => Math.max(0, Math.min(255, Math.round((q + 1) * 127.5)))) : null, data: Uint8Array.from(g, (v) => (v > 0 && v < 80 ? Math.min(255, Math.round(v / UNIT)) : 0)) }; } catch (e) { why = e; } }
  throw why ?? new Error('No tree heights for this spot.');
}

export function trees(cacheDir?: string): Plugin { const handle = canopyHandler(cacheDir); return { name: 'canopy', configureServer(s) { s.middlewares.use(handle); }, configurePreviewServer(s) { s.middlewares.use(handle); } }; }
export function canopyHandler(cacheDir = join(process.cwd(), '.cache')) {
  const busy = new Map<string, Promise<Buffer>>();
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const u = new URL(req.url ?? '/', 'http://x'); if (u.pathname !== '/canopy') return next();
    const v = ['lat', 'lon', 'half', 'n'].map((k) => Number(u.searchParams.get(k))); if (v.some((q) => !Number.isFinite(q)) || Math.abs(v[0]) > 80 || Math.abs(v[1]) > 180 || !(v[2] > 0 && v[2] <= 600) || !(v[3] >= 16 && v[3] <= 2048)) { res.statusCode = 400; return res.end('bad request'); }
    const w: Want = { lat: v[0], lon: v[1], half: v[2], n: Math.round(v[3]) }, key = createHash('sha1').update(`canopy2:${w.lat.toFixed(5)},${w.lon.toFixed(5)},${w.half},${w.n}`).digest('hex'), dir = join(cacheDir, 'canopy'), f = join(dir, key);
    try {
      let p = busy.get(key); if (!p) { p = (async () => { try { return await readFile(f); } catch { /* not kept yet */ } const c = await canopy(w), out = Buffer.concat([Buffer.from(JSON.stringify({ source: c.id, credit: c.credit, unit: UNIT, n: w.n, half: w.half, green: !!c.green }) + '\n'), c.data, ...(c.green ? [c.green] : [])]); await mkdir(dir, { recursive: true }); await writeFile(`${f}.${process.pid}`, out); await rename(`${f}.${process.pid}`, f); return out; })().finally(() => busy.delete(key)); busy.set(key, p); }
      const out = await p; res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Cache-Control', 'public, max-age=604800'); res.end(out);
    } catch (e) { res.statusCode = 502; res.end(String((e as Error).message ?? e)); }
  };
  return handle;
}
