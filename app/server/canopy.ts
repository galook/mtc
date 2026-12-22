import { fromArrayBuffer, type GeoTIFF, type GeoTIFFImage } from 'geotiff';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Plugin } from 'vite';
import { keep } from './cache.ts';
import { reach, trouble, tiff as fromUrl } from './reach.ts';

/**
 * Height of whatever stands on the ground, from national laser and photo surveys where they are
 * open, otherwise from Meta's global one-metre canopy map. The reply is a square of 16-bit numbers
 * around the point, north row first, in steps of 0.05 m. Where an infrared photo is open too, a
 * square of bytes follows that says how green each spot is: leaves reflect infrared, roofs and shadows do not.
 */
const R = 6378137, UNIT = 0.05, TALL = 330;
export interface Want { lat: number; lon: number; half: number; n: number }
type Grid = Float32Array;
const merc = (lat: number, lon: number): [number, number] => [(lon * Math.PI * R) / 180, R * Math.asinh(Math.tan((lat * Math.PI) / 180))];
const square = (w: Want) => { const [x, y] = merc(w.lat, w.lon), h = w.half / Math.cos((w.lat * Math.PI) / 180); return { x0: x - h, y0: y - h, x1: x + h, y1: y + h, step: (2 * h) / w.n }; };
const get = async (url: string) => { const r = await reach(url, 30000); if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`); return r; };
/** These servers drop a connection now and then, so ask up to three times. */
const patient = async <T>(f: () => Promise<T>): Promise<T> => { for (const wait of [400, 1500]) try { return await f(); } catch (e) { if (/no height data/.test(String((e as Error).message))) throw e; await new Promise((r) => setTimeout(r, wait)); } return f(); };
/** A square of a few kilometres, read more coarsely */
const far = (w: Want) => w.half > 600;
/** Outside their country these services answer with gaps or with plain zeros. */
const usable = (g: Grid) => { let ok = 0, some = 0; for (let i = 0; i < g.length; i += 97) if (Number.isFinite(g[i]) && g[i] > -5 && g[i] < TALL) { ok++; if (g[i]) some++; } return ok > (g.length / 97) * 0.9 && some > 0; };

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
/** Reads the part of a tiled GeoTIFF that covers a box in its own coordinates. Big files carry smaller copies of themselves: with `step`, the smallest one is read whose cells are no larger than that. */
async function part(file: GeoTIFF, x0: number, y0: number, x1: number, y1: number, step = 0) { const whole = await file.getImage(); let im: GeoTIFFImage = whole; if (step) for (let i = 1, k = await file.getImageCount(); i < k; i++) { const q = await file.getImage(i), r = q.getResolution(whole)[0]; if (r <= step * 1.01 && r > im.getResolution(whole)[0] * 1.01) im = q; }
  const [ox, oy] = whole.getOrigin(), [rx, ry] = im.getResolution(whole), W = im.getWidth(), H = im.getHeight(), cl = (v: number, m: number) => Math.max(0, Math.min(m, v)), a = cl(Math.floor((x0 - ox) / rx), W), c = cl(Math.ceil((x1 - ox) / rx), W), b = cl(Math.floor((y1 - oy) / ry), H), d = cl(Math.ceil((y0 - oy) / ry), H); if (c <= a || d <= b) return null; const v = (await im.readRasters({ window: [a, b, c, d], interleave: true })) as unknown as ArrayLike<number>, w = c - a; return (x: number, y: number) => { const i = Math.floor((x - ox) / rx) - a, j = Math.floor((y - oy) / ry) - b; return i < 0 || j < 0 || i >= w || j >= d - b ? NaN : v[j * w + i]; }; }
/** Switzerland: swissSURFACE3D minus swissALTI3D, newest flight of each square kilometre. */
async function switzerland(w: Want): Promise<Grid> {
  const b = square(w), ll = latLon, [s, e0] = ll(b.x0, b.y0), [n, e1] = ll(b.x1, b.y1), corners = [[s, e0], [s, e1], [n, e0], [n, e1]].map(([p, l]) => lv95(p, l)), X0 = Math.min(...corners.map((c) => c[0])), X1 = Math.max(...corners.map((c) => c[0])), Y0 = Math.min(...corners.map((c) => c[1])), Y1 = Math.max(...corners.map((c) => c[1]));
  const model = async (name: string) => {
    const j = (await (await get(`https://data.geo.admin.ch/api/stac/v1/collections/${name}/items?bbox=${e0},${s},${e1},${n}&limit=100`)).json()) as { features: { id: string; assets: Record<string, { href: string }> }[] }, best = new Map<string, { year: number; url: string }>();
    for (const f of j.features) { const m = /_(\d{4})_(\d{4}-\d{4})/.exec(f.id), url = Object.values(f.assets).map((a) => a.href).find((h) => h.endsWith('.tif') && h.includes('_0.5_')); if (m && url && url.startsWith('https://data.geo.admin.ch/') && +m[1] > (best.get(m[2])?.year ?? 0)) best.set(m[2], { year: +m[1], url }); }
    const at = new Map<string, (x: number, y: number) => number>(); await Promise.all([...best].map(async ([k, v]) => { const f = await part(await fromUrl(v.url), X0, Y0, X1, Y1, far(w) ? 2 : 0); if (f) at.set(k, f); })); return (x: number, y: number) => at.get(`${Math.floor(x / 1000)}-${Math.floor(y / 1000)}`)?.(x, y) ?? NaN;
  };
  const [top, low] = await Promise.all([model('ch.swisstopo.swisssurface3d-raster'), model('ch.swisstopo.swissalti3d')]), g = new Float32Array(w.n * w.n);
  for (let j = 0; j < w.n; j++) for (let i = 0; i < w.n; i++) { const [p, l] = ll(b.x0 + (i + 0.5) * b.step, b.y1 - (j + 0.5) * b.step), [x, y] = lv95(p, l); g[j * w.n + i] = top(x, y) - low(x, y); } return g;
}
/** ETRS89 / LAEA Europe (EPSG:3035) from longitude and latitude. */
export function laea(lat: number, lon: number): [number, number] {
  const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), e = Math.sqrt(e2), r = Math.PI / 180, q = (p: number) => { const s = Math.sin(p); return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); }, p0 = 52 * r, qp = q(Math.PI / 2), b0 = Math.asin(q(p0) / qp), b = Math.asin(q(lat * r) / qp);
  const S = a * Math.sqrt(qp / 2), D = (a * Math.cos(p0)) / Math.sqrt(1 - e2 * Math.sin(p0) ** 2) / (S * Math.cos(b0)), l = (lon - 10) * r, B = S * Math.sqrt(2 / (1 + Math.sin(b0) * Math.sin(b) + Math.cos(b0) * Math.cos(b) * Math.cos(l))); return [4321000 + B * D * Math.cos(b) * Math.sin(l), 3210000 + (B / D) * (Math.cos(b0) * Math.sin(b) - Math.sin(b0) * Math.cos(b) * Math.cos(l))];
}
const latLon = (x: number, y: number): [number, number] => [(Math.atan(Math.sinh(y / R)) * 180) / Math.PI, ((x / R) * 180) / Math.PI];
/** Austria: the survey office's laser models, one metre, in files of 50 by 50 km that can be read in part. */
async function austria(w: Want): Promise<Grid> {
  const b = square(w), P = 50000, at = (x: number, y: number) => laea(...latLon(x, y)), c = [at(b.x0, b.y0), at(b.x0, b.y1), at(b.x1, b.y0), at(b.x1, b.y1)], X = c.map((v) => v[0]), Y = c.map((v) => v[1]), x0 = Math.min(...X) - 2, x1 = Math.max(...X) + 2, y0 = Math.min(...Y) - 2, y1 = Math.max(...Y) + 2;
  const model = async (k: string) => {
    const got = new Map<string, (x: number, y: number) => number>(), jobs: Promise<void>[] = []; for (let N = Math.floor(y0 / P); N <= Math.floor(y1 / P); N++) for (let E = Math.floor(x0 / P); E <= Math.floor(x1 / P); E++) jobs.push((async () => { const url = `https://data.bev.gv.at/download/ALS/${k}/20250915/ALS_${k}_CRS3035RES50000mN${N * P}E${E * P}.tif`, h = await reach(url, 20000, { method: 'HEAD' }); if (h.status === 404) return; if (!h.ok) throw new Error(`data.bev.gv.at answered ${h.status}`); const f = await part(await fromUrl(url), x0, y0, x1, y1); if (f) got.set(`${N}/${E}`, f); })());
    await Promise.all(jobs); if (!got.size) throw new Error('no height data here'); return (x: number, y: number) => got.get(`${Math.floor(y / P)}/${Math.floor(x / P)}`)?.(x, y) ?? NaN;
  };
  const [top, low] = await Promise.all([model('DSM'), model('DTM')]), g = new Float32Array(w.n * w.n);
  for (let j = 0; j < w.n; j++) for (let i = 0; i < w.n; i++) { const [x, y] = at(b.x0 + (i + 0.5) * b.step, b.y1 - (j + 0.5) * b.step), z = low(x, y); g[j * w.n + i] = z > -100 && z < 5000 ? top(x, y) - z : NaN; } return g;
}
/** A coverage service that can cut out and scale a square by itself. Missing values come back as not a number. */
async function coverage(w: Want, base: string, id: string): Promise<Grid> {
  const b = square(w), crs = 'http://www.opengis.net/def/crs/EPSG/0/3857', r = await get(`${base}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${id}&format=image/tiff&subsettingCrs=${crs}&outputCrs=${crs}&subset=x(${b.x0},${b.x1})&subset=y(${b.y0},${b.y1})&scaleSize=x(${w.n}),y(${w.n})`); if (!/tif/.test(r.headers.get('content-type') ?? '')) throw new Error('no height data here');
  const v = (await (await (await fromArrayBuffer(await r.arrayBuffer())).getImage()).readRasters({ interleave: true })) as unknown as ArrayLike<number>; if (v.length !== w.n * w.n) throw new Error('no height data here'); return Float32Array.from(v, (q) => (q > -1000 && q < 9000 ? q : NaN));
}
/** The Dutch ground model has holes under every building: close them from the edges inwards, coarse to fine. */
function close(g: Grid, n: number): Grid {
  if (n < 4) return g; const m = Math.ceil(n / 2), s = new Float32Array(m * m).fill(NaN); let holes = 0; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let t = 0, c = 0; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const v = i * 2 + a < n && j * 2 + b < n ? g[(j * 2 + b) * n + i * 2 + a] : NaN; if (v === v) { t += v; c++; } } if (c) s[j * m + i] = t / c; } for (const v of g) if (v !== v) holes++; if (!holes) return g;
  const c = close(s, m); return g.map((v, k) => { if (v === v) return v; const x = Math.max(0, Math.min(m - 1.001, ((k % n) - 0.5) / 2)), y = Math.max(0, Math.min(m - 1.001, (Math.floor(k / n) - 0.5) / 2)), i = x | 0, j = y | 0, a = x - i, b = y - j; return (c[j * m + i] * (1 - a) + c[j * m + i + 1] * a) * (1 - b) + (c[(j + 1) * m + i] * (1 - a) + c[(j + 1) * m + i + 1] * a) * b; });
}
/** Netherlands: AHN, half a metre. */
async function netherlands(w: Want): Promise<Grid> { const u = 'https://service.pdok.nl/rws/ahn/wcs/v1_0', [top, low] = await Promise.all([coverage(w, u, 'dsm_05m'), coverage(w, u, 'dtm_05m')]); let ok = 0; for (const v of low) if (v === v) ok++; if (ok < low.length * 0.08) throw new Error('no height data here'); const z = close(low, w.n); /* open water has no echo at all */ return top.map((v, i) => (v === v ? v - z[i] : 0)); }
/** Spain: IGN publishes buildings and plants as separate heights above ground, 2.5 m. */
async function spain(w: Want): Promise<Grid> { const u = 'https://wcs-mds.idee.es/mds', [e, v] = await Promise.all([coverage(w, u, 'mdsn_e025'), coverage(w, u, 'mdsn_v025')]); return e.map((q, i) => Math.max(q || 0, v[i] || 0)); }
/** Anywhere: canopy height estimated from satellite photos, by Meta and the World Resources Institute (CC BY 4.0). */
async function world(w: Want): Promise<Grid> {
  /* the second edition has smaller copies inside, which a wide square needs; the trees near the road were fitted to the first */ const wide = far(w), deep = wide ? 10 : 9, files = wide ? 'v2/global/dinov3_global_chm_v2_ml3' : 'v1/alsgedi_global_v6_float', b = square(w), side = (2 * Math.PI * R) / 2 ** deep, tile = (x: number, y: number) => [Math.floor((x + Math.PI * R) / side), Math.floor((Math.PI * R - y) / side)], [a0, b1] = tile(b.x0, b.y0), [a1, b0] = tile(b.x1, b.y1), g = new Float32Array(w.n * w.n);
  for (let ty = b0; ty <= b1; ty++) for (let tx = a0; tx <= a1; tx++) {
    let q = ''; for (let i = deep - 1; i >= 0; i--) q += ((tx >> i) & 1) + 2 * ((ty >> i) & 1); const f = await part(await fromUrl(`https://dataforgood-fb-data.s3.amazonaws.com/forests/${files}/chm/${q}.tif`), b.x0, b.y0, b.x1, b.y1, wide ? b.step : 0); if (!f) continue;
    for (let j = 0; j < w.n; j++) for (let i = 0; i < w.n; i++) { const v = f(b.x0 + (i + 0.5) * b.step, b.y1 - (j + 0.5) * b.step); if (v === v) g[j * w.n + i] = v >= 255 ? 0 : v; }
  } return g;
}
/** Puts a JPEG inside a TIFF, because the TIFF reader brings a JPEG decoder along. Colours come out as brightness and two colour differences. */
function wrapped(j: Uint8Array): ArrayBuffer {
  let p = 2, W = 0, H = 0; while (p < j.length && !W) { const m = j[p + 1]; if (m >= 0xc0 && m <= 0xc2) { H = j[p + 5] * 256 + j[p + 6]; W = j[p + 7] * 256 + j[p + 8]; if (j[p + 9] !== 3) throw new Error('not a colour photo'); } else p += 2 + j[p + 2] * 256 + j[p + 3]; } if (!W) throw new Error('unreadable photo');
  const tags = [[256, 4, 1, W], [257, 4, 1, H], [258, 3, 3, 134], [259, 3, 1, 7], [262, 3, 1, 6], [273, 4, 1, 140], [277, 3, 1, 3], [278, 4, 1, H], [279, 4, 1, j.length], [284, 3, 1, 1]], o = new ArrayBuffer(140 + j.length), v = new DataView(o); v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, 8, true); v.setUint16(8, tags.length, true);
  tags.forEach(([id, type, n, x], i) => { const q = 10 + i * 12; v.setUint16(q, id, true); v.setUint16(q + 2, type, true); v.setUint32(q + 4, n, true); v.setUint32(q + 8, x, true); }); for (let i = 0; i < 3; i++) v.setUint16(134 + i * 2, 8, true); new Uint8Array(o).set(j, 140); return o;
}
/** Pixels of a TIFF or a JPEG. */
export async function picture(body: ArrayBuffer): Promise<{ W: number; H: number; ch: number; d: Uint8Array }> {
  const jpg = new Uint8Array(body, 0, 2)[0] === 0xff, im = await (await fromArrayBuffer(jpg ? wrapped(new Uint8Array(body)) : body)).getImage(), W = im.getWidth(), H = im.getHeight(), ch = im.getSamplesPerPixel(), d = (await im.readRasters({ interleave: true })) as unknown as Uint8Array, byte = (v: number) => Math.max(0, Math.min(255, v));
  if (jpg) for (let i = 0; i < W * H * 3; i += 3) { const y = d[i], b = d[i + 1] - 128, r = d[i + 2] - 128; d[i] = byte(y + 1.402 * r); d[i + 1] = byte(y - 0.344 * b - 0.714 * r); d[i + 2] = byte(y + 1.772 * b); } return { W, H, ch, d };
}
/** Greenness from an infrared photo, -1 to 1, evened out over 2.5 m because shadows are noisy. Null when the photo is blank here. */
async function greenness(w: Want, url: string): Promise<Grid | null> {
  const body = await (await get(url)).arrayBuffer(), { W, H, ch, d } = await picture(body);
  let blank = 0; for (let i = 0; i < W * H; i++) if ((d[i * ch] > 249 && d[i * ch + 1] > 249 && d[i * ch + 2] > 249) || !(d[i * ch] + d[i * ch + 1] + d[i * ch + 2])) blank++; if (blank > W * H * 0.03) return null;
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
async function greenNl(w: Want): Promise<Grid | null> { const b = square(w); return greenness(w, `https://service.pdok.nl/hwh/luchtfotocir/wms/v1_0?service=WMS&request=GetMap&version=1.3.0&layers=Actueel_ortho25IR&styles=&crs=EPSG:3857&bbox=${b.x0},${b.y0},${b.x1},${b.y1}&width=${PHOTO}&height=${PHOTO}&format=image/jpeg`); }
async function greenFr(w: Want): Promise<Grid | null> { const b = square(w); return greenness(w, `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS.IRC&STYLES=&CRS=EPSG:3857&BBOX=${b.x0},${b.y0},${b.x1},${b.y1}&WIDTH=${PHOTO}&HEIGHT=${PHOTO}&FORMAT=image/tiff`); }

const SOURCES: { id: string; credit: string; box: [number, number, number, number]; read: (w: Want) => Promise<Grid>; green?: (w: Want) => Promise<Grid | null> }[] = [
  { id: 'ch', credit: 'Tree and building heights: swisstopo', box: [45.8, 5.9, 47.9, 10.6], read: switzerland },
  { id: 'cz', credit: 'Tree and building heights: ČÚZK, CC BY 4.0', box: [48.5, 12, 51.1, 18.9], read: czechia, green: greenCz },
  { id: 'fr', credit: 'Tree and building heights: IGN LiDAR HD', box: [41.3, -5.3, 51.2, 9.7], read: france, green: greenFr },
  { id: 'at', credit: 'Tree and building heights: BEV, CC BY 4.0', box: [46.3, 9.5, 49.1, 17.2], read: austria },
  { id: 'nl', credit: 'Tree and building heights: AHN, CC0', box: [50.7, 3.2, 53.7, 7.3], read: netherlands, green: greenNl },
  { id: 'es', credit: 'Tree and building heights: PNOA-LiDAR, IGN España, CC BY 4.0', box: [27.5, -18.3, 43.9, 4.4], read: spain },
  { id: 'world', credit: 'Tree heights: Meta and WRI, CC BY 4.0', box: [-60, -180, 80, 180], read: world },
];
export interface Heights { id: string; credit: string; data: Uint8Array; green: Uint8Array | null }
export async function canopy(w: Want): Promise<Heights> {
  let why: unknown = null; for (const s of SOURCES) { if (w.lat < s.box[0] || w.lat > s.box[2] || w.lon < s.box[1] || w.lon > s.box[3]) continue; try { const green = far(w) ? null : s.green?.(w).catch(() => null), g = await patient(() => s.read(w)); if (!usable(g)) continue; const v = await green; return { id: s.id, credit: s.credit, green: v ? Uint8Array.from(v, (q) => Math.max(0, Math.min(255, Math.round((q + 1) * 127.5)))) : null, data: new Uint8Array(Uint16Array.from(g, (v) => (v > 0 && v < TALL ? Math.round(v / UNIT) : 0)).buffer) }; } catch (e) { why = e; } }
  throw why ?? new Error('No tree heights for this spot.');
}

/** The same in a thread of its own. It is seconds of arithmetic and hundreds of megabytes, during which the server would answer nobody else, and afterwards the memory is free again. Cut off when a service keeps it hanging, because only a few of these run at a time. */
export const aside = (w: Want, ms = 120e3): Promise<Heights> => new Promise((ok, no) => {
  const t = new Worker(new URL('./canopy-worker.ts', import.meta.url), { workerData: w }), late = setTimeout(() => { no(new Error('The tree heights took too long.')); void t.terminate(); }, ms);
  t.once('message', (m: Heights | { error: string }) => { if ('error' in m) no(new Error(m.error)); else ok(m); }); t.once('error', no); t.once('exit', () => { clearTimeout(late); no(new Error('The tree heights stopped halfway.')); });
});

export function trees(cacheDir?: string): Plugin { const handle = canopyHandler(cacheDir); return { name: 'canopy', configureServer(s) { s.middlewares.use(handle); }, configurePreviewServer(s) { s.middlewares.use(handle); } }; }
/** Whether a kept reply is as long as it says it is. */
const whole = (b: Buffer) => { try { const cut = b.indexOf(10), m = JSON.parse(b.subarray(0, cut).toString()); return b.length - cut - 1 === m.n * m.n * (m.green ? 3 : 2); } catch { return false; } };
export function canopyHandler(cacheDir = join(process.cwd(), '.cache'), work: (w: Want) => Promise<Heights> = aside) {
  const busy = new Map<string, Promise<Buffer>>();
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const u = new URL(req.url ?? '/', 'http://x'); if (u.pathname !== '/canopy') return next();
    const v = ['lat', 'lon', 'half', 'n'].map((k) => Number(u.searchParams.get(k))); if (v.some((q) => !Number.isFinite(q)) || Math.abs(v[0]) > 80 || Math.abs(v[1]) > 180 || !(v[2] > 0 && v[2] <= 1600) || !(v[3] >= 16 && v[3] <= 2048)) { res.statusCode = 400; return res.end('bad request'); }
    const w: Want = { lat: v[0], lon: v[1], half: v[2], n: Math.round(v[3]) }, /* raise this together with FORMAT in src/world/canopy.ts */ key = createHash('sha1').update(`canopy4:${w.lat.toFixed(5)},${w.lon.toFixed(5)},${w.half},${w.n}`).digest('hex'), dir = join(cacheDir, 'canopy'), f = join(dir, key);
    try {
      let p = busy.get(key); if (!p) { p = (async () => { try { const b = await readFile(f); if (whole(b)) return b; } catch { /* not kept yet */ } const c = await work(w), out = Buffer.concat([Buffer.from(JSON.stringify({ source: c.id, credit: c.credit, unit: UNIT, n: w.n, half: w.half, green: !!c.green }) + '\n'), c.data, ...(c.green ? [c.green] : [])]); await keep(f, out); return out; })().finally(() => busy.delete(key)); busy.set(key, p); }
      const out = await p; res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Cache-Control', 'public, max-age=604800'); res.end(out);
    } catch (e) { const why = String((e as Error).message ?? e); if (!/no height data|No tree heights/i.test(why)) trouble('Tree heights', why); res.statusCode = 502; res.end(why); }
  };
  return handle;
}
