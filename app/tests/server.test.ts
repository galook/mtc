import { execFile } from 'node:child_process';
import { chmod, mkdtemp, mkdir, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { request, type IncomingMessage, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { sweep } from '../server/cache';
import { aside, canopyHandler, type Heights } from '../server/canopy';
import { geoHandler } from '../server/geo';
import { Budget, visitor, type Allowance, type Handler, type Kind } from '../server/limits';
import { listed, publicRules, reach } from '../server/reach';
import { site } from '../server/site';

const folders: string[] = [], folder = async () => { const d = await mkdtemp(join(tmpdir(), 'turn-sim-')); folders.push(d); return d; }, open: Server[] = []; afterAll(async () => { for (const d of folders) await rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }); afterEach(() => { for (const s of open.splice(0)) { s.closeAllConnections(); s.close(); } vi.unstubAllGlobals(); });
const roomy: Allowance = { burst: 1000, perSecond: 1000, together: 100, waiting: 100 }, allow = (o: Partial<Record<Kind, Partial<Allowance>>> = {}) => Object.fromEntries((['tile', 'osm', 'search', 'canopy'] as Kind[]).map((k) => [k, { ...roomy, ...o[k] }])) as Record<Kind, Allowance>;
/** A server with a tiny page and made-up map services. */
async function start(handler: Handler, o: { allow?: Record<Kind, Allowance>; deadline?: number; ipHeader?: string } = {}) {
  const dist = await folder(); await mkdir(join(dist, 'assets')); await writeFile(join(dist, 'index.html'), '<!doctype html><title>Page</title>'); await writeFile(join(dist, 'assets/a-1.js'), 'let a = 1;'.repeat(500)); await writeFile(join(dist, '..', 'secret.txt'), 'secret');
  const s = site({ dist, cacheDir: await folder(), allow: allow(), ...o, handlers: [handler] }); open.push(s); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); const port = (s.address() as { port: number }).port;
  // not fetch, which tidies up addresses like /../ before sending them
  return (path: string, headers: Record<string, string> = {}, method = 'GET', body = '') => new Promise<{ code: number; text: string; h: IncomingMessage['headers'] }>((ok, no) => { const r = request({ port, host: '127.0.0.1', path, headers, method }, (m) => { let t = ''; m.setEncoding('latin1').on('data', (d) => (t += d)).on('end', () => ok({ code: m.statusCode!, text: t, h: m.headers })); }); r.on('error', no); r.end(body); });
}
const echo: Handler = (_q, r) => { r.end('map data'); }, TILE = '/geo/tile/dem/3/1/2', wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('built page', () => {
  // Node only strips the types, so anything in server/ that needs a real compiler works in Vite and in these tests but not with pnpm start
  it('starts with plain Node', async () => { const { stdout } = await promisify(execFile)(process.execPath, ['-e', "import('./server/site.ts').then((m) => console.log(typeof m.site))"], { cwd: join(import.meta.dirname, '..') }); expect(stdout.trim()).toBe('function'); });
  it('is served with its type, packed, and kept by the browser', async () => {
    const get = await start(echo), a = await get('/'); expect(a.code).toBe(200); expect(a.text).toContain('Page'); expect(a.h['content-type']).toContain('text/html'); expect(a.h['cache-control']).toBe('no-cache');
    const b = await get('/assets/a-1.js', { 'accept-encoding': 'gzip, br' }); expect(b.h['content-encoding']).toBe('br'); expect(b.text.length).toBeLessThan(200); expect(b.h['cache-control']).toContain('immutable'); expect((await get('/assets/a-1.js')).text).toHaveLength(5000);
    expect((await get('/', { 'if-none-match': a.h.etag! })).code).toBe(304); expect((await get('/', {}, 'HEAD')).text).toBe('');
  });
  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt', '//etc/passwd', '/assets', '/%E0%A4%A', '/server/geo.ts'])('has nothing at %s', async (p) => { expect((await (await start(echo))(p)).code).toBe(404); });
});

describe('limits', () => {
  it('only answers short questions that carry nothing', async () => { const get = await start(echo); expect((await get(TILE, {}, 'POST')).code).toBe(405); expect((await get(TILE, {}, 'DELETE')).code).toBe(405); expect((await get(TILE, { 'content-length': '3' }, 'GET', 'abc')).code).toBe(413); expect((await get(`/geo/search?q=${'a'.repeat(3000)}`)).code).toBe(414); });
  it('refuses tiles that cannot exist', async () => { const get = await start(echo); expect((await get(TILE)).code).toBe(200); for (const p of ['/geo/tile/dem/3/8/0', '/geo/tile/dem/99/0/0', '/geo/tile/dem/3/1', '/geo/tile/dem/3/-1/0', '/geo/tile/../3/1/1']) expect((await get(p)).code, p).toBe(400); });
  it('never lets map data act as a page, and serves no other site', async () => { const get = await start(echo), r = await get(TILE); expect(r.h['content-security-policy']).toContain('sandbox'); expect(r.h['x-content-type-options']).toBe('nosniff'); expect((await get(TILE, { 'sec-fetch-site': 'cross-site' })).code).toBe(403); expect((await get(TILE, { 'sec-fetch-site': 'same-origin' })).code).toBe(200); });
  it('slows down one visitor without stopping the others', async () => {
    const get = await start(echo, { allow: allow({ osm: { burst: 3, perSecond: 0.1 } }), ipHeader: 'X-Forwarded-For' }), as = (ip: string) => get('/geo/osm', { 'x-forwarded-for': ip });
    for (let i = 0; i < 3; i++) expect((await as('1.1.1.1')).code).toBe(200); const r = await as('9.9.9.9, 1.1.1.1'); expect(r.code).toBe(429); expect(Number(r.h['retry-after'])).toBeGreaterThan(5); expect((await as('2.2.2.2')).code).toBe(200); expect((await get(TILE, { 'x-forwarded-for': '1.1.1.1' })).code).toBe(200);
  });
  it('works on a few things at a time and turns the rest away', async () => {
    let now = 0, most = 0; const get = await start(async (_q, r) => { most = Math.max(most, ++now); await wait(60); now--; r.end('ok'); }, { allow: allow({ canopy: { together: 2, waiting: 3 } }) });
    const codes = (await Promise.all(Array.from({ length: 9 }, () => get('/canopy')))).map((r) => r.code).sort(); expect(most).toBe(2); expect(codes).toEqual([200, 200, 200, 200, 200, 503, 503, 503, 503]); expect((await get('/canopy')).code).toBe(200);
  });
  it('gives up on slow services and survives their late answer', async () => {
    const get = await start(async (_q, r) => { await wait(150); try { r.setHeader('a', 'b'); r.end('late'); } catch (e) { r.statusCode = 502; r.end(String(e)); } }, { deadline: 40 }); expect((await get(TILE)).code).toBe(504); await wait(180); expect((await get('/')).code).toBe(200);
  });
  it('fills a budget up again over time', () => { const b = new Budget(2, 1); expect([b.take('a', 0), b.take('a', 0), b.take('a', 0), b.take('a', 500), b.take('a', 1100), b.take('b', 1100)]).toEqual([0, 0, 1, 1, 0, 0]); });
  it('does not grow without end', () => { const b = new Budget(5, 1, 100); for (let i = 0; i < 5000; i++) b.take(`v${i}`, i); expect((b as unknown as { left: Map<string, unknown> }).left.size).toBeLessThanOrEqual(100); });
  it('knows a visitor by address or IPv6 network', () => { const who = (ip: string, h = {}) => visitor({ headers: h, socket: { remoteAddress: ip } } as unknown as IncomingMessage, 'CF-Connecting-IP'); expect(who('::ffff:10.0.0.7')).toBe('10.0.0.7'); expect(who('2001:db8:1:2:3:4:5:6')).toBe(who('2001:0db8:1:2::9')); expect(who('2001:db8:1:3::9')).not.toBe(who('2001:db8:1:2::9')); expect(who('::1', { 'cf-connecting-ip': '5.6.7.8' })).toBe('5.6.7.8'); });
});

describe('map services in trouble', () => {
  const webp = Buffer.from('RIFF0000WEBPVP8L0000'), tile = () => new Response(webp, { headers: { 'content-type': 'image/webp' } }), week = 'public, max-age=604800', html = () => new Response('<html>Too busy</html>', { headers: { 'content-type': 'text/html' } });
  /** The real handler on an empty folder, with the services answering as told; the last answer is repeated. */
  async function real(...answers: ((u: string) => Response)[]) { let n = 0; vi.stubGlobal('fetch', async (u: URL) => answers[Math.min(++n, answers.length) - 1](String(u))); vi.spyOn(console, 'error').mockImplementation(() => {}); const dir = await folder(), get = await start(geoHandler(dir)); return { get, dir, asked: () => n }; }
  const drop = (): Response => { throw new TypeError('fetch failed'); };
  it('asks again after a hiccup, so the visitor never notices', async () => { for (const first of [() => new Response('', { status: 503 }), drop, html]) { const { get, asked } = await real(first, tile), r = await get(TILE); expect(r.code).toBe(200); expect(r.h['cache-control']).toBe(week); expect(asked()).toBe(2); } });
  it('never lets a browser keep a failure', async () => { const { get, asked } = await real(() => new Response('', { status: 503 })), r = await get(TILE); expect(r.code).toBe(502); expect(r.h['cache-control']).toBe('no-store'); expect(asked()).toBe(3); });
  it('never keeps an error page as a map tile, and heals a folder that has one', async () => {
    const { get, dir, asked } = await real(html, html, html, tile); expect((await get(TILE)).code).toBe(502); expect((await get(TILE)).code).toBe(200); expect((await get(TILE)).code).toBe(200); expect(asked()).toBe(4);
    const f = (await readdir(dir, { recursive: true })).find((q) => /[0-9a-f]{40}$/.test(q))!; await writeFile(join(dir, f), '{"type":"text/html","status":200}\n<html>Too busy</html>'); const r = await get(TILE); expect(r.text).toContain('WEBP'); expect(asked()).toBe(5);
  });
  it('keeps the answer that there is nothing', async () => { const { get, asked } = await real(() => new Response('none', { status: 404 })); for (let i = 0; i < 2; i++) { const r = await get(TILE); expect(r.code).toBe(404); expect(r.h['cache-control']).toBe(week); } expect(asked()).toBe(1); });
  it.skipIf(process.getuid?.() === 0)('goes on when the disk cannot be written', async () => { const { get, dir } = await real(tile); await chmod(dir, 0o500); try { expect((await get(TILE)).code).toBe(200); } finally { await chmod(dir, 0o700); } });
  it('gets over a hiccup in the search and in the address of the map tiles', async () => {
    const a = await real(html, () => new Response('{"features":[]}')); expect((await a.get('/geo/search?q=abc')).text).toBe('{"features":[]}');
    const b = await real(() => new Response('', { status: 500 }), () => new Response('{"tiles":["https://tiles.openfreemap.org/a/{z}/{x}/{y}.pbf"]}'), () => new Response(Buffer.from([0x1a, 1, 0]))); expect((await b.get('/geo/tile/vec/14/1/1')).code).toBe(200);
  });
  it('asks for places close to the map first, and passes on nothing but whole degrees', async () => {
    const urls: string[] = [], { get } = await real((u) => { urls.push(u); return new Response('{"features":[]}'); }); for (const near of ['', '&near=47,10', '&near=-47,170', '&near=47.1234,10', '&near=1%26limit=99,2']) expect((await get(`/geo/search?q=stelvio${near}`)).code).toBe(200);
    expect(urls.map((u) => /&lat=.*?&zoom/.exec(u)?.[0])).toEqual([undefined, '&lat=47&lon=10&zoom', '&lat=-47&lon=170&zoom']); // the last two ask the same as the first, which is already known
  });
  it('does not keep tree heights that were cut short, and works them out once for everyone', async () => {
    let n = 0; const dir = await folder(), h: Heights = { id: 'x', credit: 'y', data: new Uint8Array(16 * 16 * 2), green: null }, get = await start(canopyHandler(dir, async () => { n++; await wait(20); return h; })), Q = '/canopy?lat=46&lon=8&half=100&n=16'; expect((await Promise.all([get(Q), get(Q)])).map((r) => r.code)).toEqual([200, 200]); await get(Q); expect(n).toBe(1);
    const [f] = await readdir(join(dir, 'canopy')); await writeFile(join(dir, 'canopy', f), '{"n":16}\nshort'); expect((await get(Q)).text.length).toBeGreaterThan(512); expect(n).toBe(2);
  });
});

describe('tree heights in a thread of their own', () => {
  // so far north that no source covers it, so nothing is asked of anybody
  const nowhere = { lat: 85, lon: 0, half: 100, n: 16 };
  it('hand back what went wrong', async () => { await expect(aside(nowhere)).rejects.toThrow('No tree heights for this spot.'); });
  it('are cut off when they take too long', async () => { await expect(aside(nowhere, 1)).rejects.toThrow('too long'); });
});

describe('going out', () => {
  it('only reaches listed hosts', () => { expect(listed('https://tiles.mapterhorn.com/1/0/0.webp').hostname).toBe('tiles.mapterhorn.com'); for (const u of ['http://tiles.mapterhorn.com/', 'https://example.com/', 'https://tiles.mapterhorn.com.example.com/', 'https://tiles.mapterhorn.com:8443/', 'https://user@tiles.mapterhorn.com/', 'https://127.0.0.1/', 'file:///etc/passwd']) expect(() => listed(u), u).toThrow(); });
  it('does not follow a redirect off the list', async () => {
    const seen: string[] = []; vi.stubGlobal('fetch', async (u: URL) => { seen.push(u.href); return u.pathname === '/a' ? new Response(null, { status: 302, headers: { location: '/b' } }) : u.pathname === '/b' ? new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }) : new Response('fine'); });
    expect(await (await reach('https://www.ign.es/c', 1000)).text()).toBe('fine'); await expect(reach('https://www.ign.es/a', 1000)).rejects.toThrow('not on the list'); expect(seen).toEqual(['https://www.ign.es/c', 'https://www.ign.es/a', 'https://www.ign.es/b']);
  });
  it('asks one host for a few things at a time', async () => { let now = 0, most = 0; vi.stubGlobal('fetch', async () => { most = Math.max(most, ++now); await wait(5); now--; return new Response('x'); }); expect(await Promise.all(Array.from({ length: 80 }, () => reach('https://www.ign.es/', 1000).then((r) => r.text())))).toHaveLength(80); expect(most).toBe(24); });
  it('keeps to what the free services allow on a public address', async () => {
    vi.stubGlobal('fetch', async () => new Response('x')); const osm = 'https://api.openstreetmap.org/', coffee = 'https://overpass.private.coffee/'; expect((await reach(osm, 5000)).ok).toBe(true); publicRules();
    await expect(reach(osm, 5000)).rejects.toThrow('not for public'); await Promise.all(Array.from({ length: 5000 }, () => reach(coffee, 5000))); await expect(reach(coffee, 5000)).rejects.toThrow('enough requests'); expect((await reach('https://www.ign.es/', 5000)).ok).toBe(true);
    // with nobody left to ask, the page is told at once and draws the roads from the map tiles
    vi.spyOn(console, 'error').mockImplementation(() => {}); const get = await start(geoHandler(await folder())), t = Date.now(); expect((await get('/geo/osm?bbox=46.5,8.4,46.51,8.41')).code).toBe(502); expect(Date.now() - t).toBeLessThan(1000);
  });
  it('stops reading an answer that is too long', async () => { let sent = 0; vi.stubGlobal('fetch', async () => new Response(new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(1000)); } }))); await expect(reach('https://www.ign.es/', 1000, {}, 5000)).rejects.toThrow('too much'); expect(sent).toBeLessThan(12); });
});

describe('kept map data', () => {
  const name = (c: string) => c.repeat(40), DAY = 86400e3;
  async function fill() { const d = await folder(), now = Date.now(), put = async (p: string, size: number, usedDaysAgo: number, madeDaysAgo = usedDaysAgo) => { await mkdir(join(d, p, '..'), { recursive: true }); await writeFile(join(d, p), Buffer.alloc(size)); await utimes(join(d, p), new Date(now - usedDaysAgo * DAY), new Date(now - madeDaysAgo * DAY)); }; return { d, put, left: async () => (await readdir(d, { recursive: true, withFileTypes: true })).filter((e) => !e.isDirectory()).map((e) => e.name).sort() }; }
  it('drops what was used longest ago once there is too much', async () => { const { d, put, left } = await fill(); await put(`aa/${name('a')}`, 400, 5); await put(`bb/${name('b')}`, 400, 1, 9); await put(`canopy/${name('c')}`, 400, 3); expect((await sweep(d, 1000, 30)).bytes).toBe(800); expect(await left()).toEqual([name('b'), name('c')]); });
  it('drops what is too old and what was left half written', async () => { const { d, put, left } = await fill(); await put(`aa/${name('a')}`, 10, 0, 31); await put(`aa/${name('b')}`, 10, 2); await put(`aa/${name('c')}.123.abc`, 10, 1); await put(`aa/${name('d')}.123.abc`, 10, 0); expect((await sweep(d, 1000, 30)).removed).toBe(2); expect(await left()).toEqual([name('b'), `${name('d')}.123.abc`]); });
  it('never touches anything else', async () => { const { d, put, left } = await fill(), other = await fill(); await other.put(`aa/${name('e')}`, 500, 90); await put('truth/a.json', 500, 90); await put('aa/notes.txt', 500, 90); await symlink(join(other.d, 'aa'), join(d, 'ee')); await sweep(d, 1, 1); expect(await left()).toEqual(['a.json', 'ee', 'notes.txt']); expect(await other.left()).toEqual([name('e')]); });
});
