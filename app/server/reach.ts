import { fromCustomClient, type GeoTIFF } from 'geotiff';

/** The only hosts the app's server ever talks to. An address from somewhere else, a redirect included, is refused. */
export const HOSTS = new Set([
  'tiles.mapterhorn.com', 'tiles.openfreemap.org', 'photon.komoot.io', 'api.openstreetmap.org', 'overpass-api.de', 'overpass.private.coffee', 'overpass.kumi.systems',
  'mapsneu.wien.gv.at', 'data.bev.gv.at', 'service.pdok.nl', 'wcs-mds.idee.es', 'wmts.geo.admin.ch', 'data.geo.admin.ch', 'data.geopf.fr', 'ags.cuzk.gov.cz', 'geoportal.cuzk.cz', 'www.ign.es', 'basemap.nationalmap.gov', 'tiles.maps.eox.at', 'dataforgood-fb-data.s3.amazonaws.com',
]);
/** Map services ask to know who is calling. A public site should say so in CONTACT, for example an address of its own. */
const UA = process.env.CONTACT ? `turn-sim/0.1 (${process.env.CONTACT.replace(/[^\x20-\x7e]/g, '')})` : 'turn-sim/0.1';
const MOST = 48 * 2 ** 20;

/**
 * Requests a day on a public address, where the terms of these free services matter; the README has the links.
 * The editing API of OpenStreetMap is not for reading only, overpass-api.de is not for apps, and overpass.kumi.systems
 * is the old name of overpass.private.coffee, which welcomes any project. When it does not answer, the page draws its roads from the map tiles.
 */
const DAILY: Record<string, number> = { 'api.openstreetmap.org': 0, 'overpass-api.de': 0, 'overpass.kumi.systems': 0, 'overpass.private.coffee': 5000, 'photon.komoot.io': 5000 };
let used: Map<string, number> | null = null, day = '';
/** Follows those limits from here on. */
export const publicRules = () => { used = new Map(); };
/** Whether a service may be asked at all from here. */
export const allowed = (url: string) => !used || DAILY[new URL(url).host] !== 0;
/** Refused by our own rules, so there is no point in trying again. */
export class Limit extends Error {}
function count(host: string) { const most = DAILY[host]; if (!used || most === undefined) return; const d = new Date().toISOString().slice(0, 10); if (d !== day) { day = d; used.clear(); } const n = used.get(host) ?? 0; if (n >= most) throw new Limit(most ? `${host} had enough requests from here today.` : `${host} is not for public addresses.`); used.set(host, n + 1); }

const said = new Map<string, { at: number; more: number }>();
/** Tells the log that a service is in trouble: once, and then every five minutes with how often it happened meanwhile. */
export function trouble(who: string, why: string, now = Date.now()) { const s = said.get(who); if (s && now - s.at < 300e3) { s.more++; return; } said.set(who, { at: now, more: 0 }); console.error(`${who}: ${why.slice(0, 300)}${s?.more ? ` (and ${s.more} more since the last time)` : ''}`); }

export function listed(url: string | URL): URL { const u = new URL(url); if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.port || u.username) throw new Error('address not on the list'); return u; }

/** At most this many requests to one host at the same time; the rest wait, and the time limit starts when it is their turn. */
const TOGETHER = 24, busy = new Map<string, { n: number; queue: (() => void)[] }>();
async function inTurn<T>(host: string, work: () => Promise<T>): Promise<T> {
  let h = busy.get(host); if (!h) busy.set(host, (h = { n: 0, queue: [] })); if (h.n < TOGETHER) h.n++; else await new Promise<void>((ok) => h.queue.push(ok));
  try { return await work(); } finally { const next = h.queue.shift(); if (next) next(); else if (!--h.n) busy.delete(host); }
}
/** Like fetch, but only to listed hosts, with a time limit, and with a limit on how much is read. */
export const reach = async (url: string, ms: number, init: RequestInit = {}, most = MOST): Promise<Response> => inTurn(listed(url).host, () => ask(url, ms, init, most));
async function ask(url: string, ms: number, init: RequestInit, most: number): Promise<Response> {
  const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms); let at = listed(url);
  for (let hop = 0; hop < 4; hop++) {
    count(at.host);
    const r = await fetch(at, { ...init, headers: { 'User-Agent': UA, ...(init.headers as Record<string, string>) }, redirect: 'manual', signal }), to = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!to) return new Response(init.method === 'HEAD' || NOBODY.has(r.status) ? null : await read(r, most, at.host), { status: r.status, headers: r.headers });
    await r.body?.cancel(); at = listed(new URL(to, at));
  }
  throw new Error(`${at.host} keeps redirecting.`);
}
const NOBODY = new Set([204, 205, 304]);
async function read(r: Response, most: number, host: string): Promise<Uint8Array<ArrayBuffer>> {
  const bits: Uint8Array[] = []; let n = 0; const tooMuch = () => new Error(`${host} sent too much data.`); if (Number(r.headers.get('content-length')) > most) { await r.body?.cancel(); throw tooMuch(); }
  if (r.body) for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) { n += b.length; if (n > most) throw tooMuch(); bits.push(b); } // leaving the loop closes the connection
  const out = new Uint8Array(n); let o = 0; for (const b of bits) { out.set(b, o); o += b.length; } return out;
}
/** Opens a GeoTIFF of which only the parts that are needed get read, under the same rules. */
export function tiff(url: string): Promise<GeoTIFF> {
  // The worldwide tree map is stored row by row. Asked for one by one, that is thousands of requests, so it is read in blocks. The Swiss files come in small squares and are quicker without.
  const blocks = new URL(url).host.startsWith('dataforgood') ? { blockSize: 65536, cacheSize: 400 } : {};
  const client = { url, request: async (o: RequestInit = {}) => { const r = await reach(url, 30000, o); return { ok: r.ok, status: r.status, getHeader: (n: string) => r.headers.get(n) ?? undefined, getData: () => r.arrayBuffer() }; } };
  return fromCustomClient(client as unknown as Parameters<typeof fromCustomClient>[0], blocks as Parameters<typeof fromCustomClient>[1]);
}
