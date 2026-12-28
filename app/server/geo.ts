import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { keep } from './cache.ts';
import { allowed, Limit, reach, trouble } from './reach.ts';

/**
 * Small caching proxy for the open map services the app reads. Only the hosts listed here
 * can be reached (reach.ts holds the list), every reply is kept on disk, and requests carry a generic client name.
 */
type Tile = (z: string, x: string, y: string) => string;
export const TILES: Record<string, Tile> = {
  dem: (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`,
  at: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg`,
  ch: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg`,
  fr: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
  cz: (z, x, y) => `https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/${z}/${y}/${x}`,
  es: (z, x, y) => `https://www.ign.es/wmts/pnoa-ma?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=OI.OrthoimageCoverage&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
  nl: (z, x, y) => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/${z}/${x}/${y}.jpeg`,
  us: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`,
  s2: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`,
};
/** Bytes a picture starts with. Overloaded services send error pages with code 200, and the type they claim is not always right either. */
const picture = (b: Buffer) => (b[0] === 0xff && b[1] === 0xd8) || b.readUInt32BE(0) === 0x89504e47 || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP');
export const CHECK = {
  picture: (b: Buffer) => b.length > 12 && picture(b),
  /** Map tiles start with their first layer. An empty one is a place without anything. */ vector: (b: Buffer) => !b.length || b[0] === 0x1a,
  found: (b: Buffer) => { try { return Array.isArray(JSON.parse(b.toString()).features); } catch { return false; } },
  roads: (b: Buffer) => b[0] === 0x7b, // osmJson has looked closer
};
type Reply = { body: Buffer; type: string; status: number };
/** Either what was asked for, or a clear "there is nothing here". Everything else is trouble and never kept, here or in a browser. */
const sound = (r: Reply, ok: (b: Buffer) => boolean) => r.status === 404 || (r.status === 200 && ok(r.body));
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

/** Map tiles are published under a dated address that changes every week or so. The last one is kept on disk, so places seen before open without a connection too. */
let vec: { at: number; url: Promise<string> } | null = null;
const vecUrl = (get: (u: string) => Promise<Reply>, file: string) => {
  if (!vec || Date.now() - vec.at > 6 * 3600e3) {
    const url = get('https://tiles.openfreemap.org/planet').then(async (r) => { const u = String(JSON.parse(r.body.toString()).tiles[0]); await writeFile(file, u).catch(() => {}); return u; }).catch(async (e) => { vec = null; try { return await readFile(file, 'utf8'); } catch { throw e; } }); vec = { at: Date.now(), url }; url.catch(() => { vec = null; });
  } return vec.url;
};

export function geo(cacheDir?: string): Plugin { const handle = geoHandler(cacheDir); return { name: 'geo', configureServer(s) { s.middlewares.use(handle); }, configurePreviewServer(s) { s.middlewares.use(handle); } }; }
export function geoHandler(cacheDir = join(process.cwd(), '.cache')) {
  const inflight = new Map<string, Promise<Reply>>();
  const cached = (key: string, ok: (b: Buffer) => boolean, load: () => Promise<Reply>) => {
    const h = createHash('sha1').update(key).digest('hex'), dir = join(cacheDir, h.slice(0, 2)), f = join(dir, h);
    let p = inflight.get(h);
    if (!p) {
      p = (async () => {
        try { const raw = await readFile(f), n = raw.indexOf(10), m = JSON.parse(raw.subarray(0, n).toString()), r = { body: raw.subarray(n + 1), type: m.type, status: m.status }; if (sound(r, ok)) return r; } catch { /* not cached yet, or damaged */ }
        const r = await load();
        if (sound(r, ok)) await keep(f, Buffer.concat([Buffer.from(JSON.stringify({ type: r.type, status: r.status }) + '\n'), r.body])); return r;
      })().finally(() => inflight.delete(h));
      inflight.set(h, p);
    }
    return p;
  };
  const get = async (url: string, ms: number, init: RequestInit = {}): Promise<Reply> => { const r = await reach(url, ms, init); return { body: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') ?? 'application/octet-stream', status: r.status }; };
  /** Asks for something that can be asked for twice: a service that is busy or drops the connection gets two more tries, all within `ms`. */
  const steady = async (url: string, ms: number, ok: (b: Buffer) => boolean): Promise<Reply> => {
    const end = Date.now() + ms, host = new URL(url).host;
    for (let n = 0; ; n++) {
      let why = '', again = n < 2, wait = 300 * 3 ** n * (0.7 + 0.6 * Math.random());
      try { const r = await reach(url, Math.max(1, end - Date.now())), q = { body: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') ?? 'application/octet-stream', status: r.status }; if (sound(q, ok)) return q; why = r.status === 200 ? 'sent something else than map data' : `answered ${r.status}`; wait = Math.max(wait, (Number(r.headers.get('retry-after')) || 0) * 1000); if (r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status)) again = false; }
      catch (e) { if (e instanceof Limit) throw e; why = (e as Error).cause ? String(((e as Error).cause as Error).message ?? e) : String((e as Error).message ?? e); }
      if (!again || Date.now() + wait > end - 500) { trouble(host, why); throw new Error(`${host} ${why}`); } await new Promise((r) => setTimeout(r, wait));
    }
  };
  /** Mirrors answer 200 with an HTML error page when overloaded, so check that it really is map data. */
  const osmJson = (b: Buffer) => { const j = JSON.parse(b.toString()); if (!Array.isArray(j.elements) || !j.elements.length) throw new Error('There is no road data for this spot. Try another one.'); return b; };
  /** Services that failed a moment ago are left alone for a while. */
  const rest = new Map<string, number>(), up = (u: string) => (rest.get(u) ?? 0) < Date.now(), tired = (u: string) => (e: unknown) => { if (!/no road data/.test(String((e as Error).message))) rest.set(u, Date.now() + 90e3); throw e; };
  const osm = async (s: number, w: number, n: number, e: number) => {
    // the same things openstreetmap.org would send, so the scenery does not depend on which service answers first
    const ways = ['highway', 'building', 'building:part', 'natural', 'landuse', 'leisure', 'barrier', 'waterway', 'railway', 'amenity', 'man_made', 'power'], points = ['natural', 'highway', 'barrier', 'amenity', 'man_made', 'power', 'railway'];
    const q = `[out:json][timeout:20][bbox:${s},${w},${n},${e}];(${ways.map((k) => `way["${k}"];`).join('')}${points.map((k) => `node["${k}"];`).join('')}relation[type=multipolygon];relation[type=building];);out body;>;out skel qt;`;
    /** Some mirrors stopped following the map months ago. What they send is kept for when nobody else answers. */
    let old: Buffer | null = null; const current = (u: string) => (b: Buffer) => { const at = Date.parse(/"timestamp_osm_base":\s*"([^"]+)"/.exec(b.toString('utf8', 0, 600))?.[1] ?? ''); if (Date.now() - at < 14 * 86400e3) return b; old ??= b; rest.set(u, Date.now() + 6 * 3600e3); throw new Error('an outdated copy of the map'); };
    const over = OVERPASS.filter((u) => up(u) && allowed(u)).map((u) => get(u, 9000, { method: 'POST', body: new URLSearchParams({ data: q }) }).then((r) => osmJson(r.body)).catch(tired(u)).then(current(u)));
    /** The service refuses squares with more than 50,000 points, which a dense old town has, so then ask for its quarters. */
    const square = async (a: number[], cuts = 1): Promise<Buffer> => { const [y0, x0, y1, x1] = a, r = await get(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${x0},${y0},${x1},${y1}`, 9000, { headers: { Accept: 'application/json' } }); if (r.status !== 400 || !cuts || !/too many nodes/.test(r.body.toString('utf8', 0, 200))) return osmJson(r.body); const y = +((y0 + y1) / 2).toFixed(6), x = +((x0 + x1) / 2).toFixed(6), parts = await Promise.all([[y0, x0, y, x], [y0, x, y, x1], [y, x0, y1, x], [y, x, y1, x1]].map((q) => square(q, cuts - 1))), seen = new Map<string, unknown>(); for (const p of parts) for (const el of JSON.parse(p.toString()).elements) seen.set(`${el.type}${el.id}`, el); return Buffer.from(JSON.stringify({ elements: [...seen.values()] })); };
    const api = allowed('https://api.openstreetmap.org/') ? new Promise<Buffer>((ok, no) => setTimeout(() => square([s, w, n, e]).then(ok).catch(no), over.length ? 2500 : 0)) : Promise.reject(new Error('not for public addresses'));
    api.catch(() => {}); over.forEach((p) => p.catch(() => {}));
    try { return { body: await Promise.any([...over, api]), type: 'application/json', status: 200 }; } catch (e) { if (old) return { body: old, type: 'application/json', status: 203 }; /* not kept in the cache */ const all = (e as AggregateError).errors ?? [e]; trouble('road data', all.map((x: Error) => x.message).join('; ')); throw new Error(all.find((x: Error) => /no road data/.test(x.message))?.message ?? 'The map service did not answer. Try again in a moment.'); }
  };
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const u = new URL(req.url ?? '/', 'http://x'); if (!u.pathname.startsWith('/geo/')) return next();
    const send = (r: Reply) => { res.statusCode = r.status; res.setHeader('Content-Type', r.type); res.setHeader('Cache-Control', r.status === 203 ? 'no-store' : 'public, max-age=604800'); res.end(r.body); };
    try {
      const m = /^\/geo\/tile\/(\w+)\/(\d+)\/(\d+)\/(\d+)$/.exec(u.pathname);
      if (m?.[1] === 'vec') { if (+m[2] !== 14) { res.statusCode = 400; return res.end('bad zoom'); } const url = (await vecUrl((u) => steady(u, 8000, (b) => /"tiles"/.test(b.toString())), join(cacheDir, 'vec-address.txt'))).replace('{z}', m[2]).replace('{x}', m[3]).replace('{y}', m[4]); return send(await cached(url, CHECK.vector, () => steady(url, 12000, CHECK.vector))); }
      if (m && TILES[m[1]]) { const url = TILES[m[1]](m[2], m[3], m[4]); return send(await cached(url, CHECK.picture, () => steady(url, 15000, CHECK.picture))); }
      if (u.pathname === '/geo/osm') { const b = (u.searchParams.get('bbox') ?? '').split(',').map(Number); if (b.length !== 4 || b.some((v) => !Number.isFinite(v)) || b[2] - b[0] > 0.05 || b[3] - b[1] > 0.08) { res.statusCode = 400; return res.end('bad bbox'); } const k = b.map((v) => v.toFixed(5)); return send(await cached(`osm5:${k}`, CHECK.roads, () => osm(+k[0], +k[1], +k[2], +k[3]))); }
      if (u.pathname === '/geo/search') { const q = (u.searchParams.get('q') ?? '').slice(0, 120), at = /^(-?\d{1,2}),(-?\d{1,3})$/.exec(u.searchParams.get('near') ?? ''), near = at ? `&lat=${at[1]}&lon=${at[2]}&zoom=7&location_bias_scale=0.5` : ''; /* any stronger and a restaurant called Tokyo close by comes before the city */ return send(await cached(`q:${q}${near}`, CHECK.found, () => steady(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}${near}`, 8000, CHECK.found))); }
      res.statusCode = 404; res.end();
    } catch (e) { res.statusCode = 502; res.end(String((e as Error).message ?? e)); }
  };
  return handle;
}
