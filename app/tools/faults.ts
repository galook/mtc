/**
 * Breaks one thing at a time and says how the built page copes, in a headless Chrome.
 *
 *     pnpm build && node tools/faults.ts [names]      # all of them without names; --list shows them
 *
 * --dist=another build (dist)  --cache=folder with map data (.cache)  --at=lat,lon  --together=3  --limit=55 (seconds for each)  --out=folder for pictures  --log (slow and broken-off requests)
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { site } from '../server/site.ts';

const arg = (k: string, d = '') => { const a = process.argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a ? a.split('=').slice(1).join('=') || 'yes' : d; }, root = resolve(import.meta.dirname, '..'), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cacheDir = resolve(arg('cache', join(root, '.cache'))), at = arg('at', '46.57286,8.38913'), LIMIT = Number(arg('limit', '55')) * 1000, out = arg('out');

/** What a page shows, read from outside: the built page keeps nothing on `window`. */
interface Seen { building: boolean; riding: boolean; clock: number; told: string; facts: string; stopped: string }
interface Tab { js<T>(code: string): Promise<T>; look(): Promise<Seen>; until(ok: (s: Seen) => boolean, ms: number): Promise<Seen | null>; go(at: string): Promise<void>; reload(): Promise<void>; crashGraphics(): Promise<void>; picture(name: string): Promise<void>; since(): number }
/** Answers a request in place of the server, or lets it pass by returning false. `n` counts how often this address was asked for. */
type Fault = (path: string, res: ServerResponse, n: number) => boolean | void;
interface Case { about: string; fault: Fault; /** Null when all is well, otherwise what went wrong */ check: (t: Tab, asked: Map<string, number>) => Promise<string | null> }

const refuse = (res: ServerResponse, code: number, h: Record<string, string> = {}) => { res.writeHead(code, { 'Content-Type': 'text/plain', ...h }); res.end('Not now'); return true; }, WEEK = { 'Cache-Control': 'public, max-age=604800' };
const rides = async (t: Tab, ms = LIMIT): Promise<string | null> => { const s = await t.until((s) => s.riding && s.clock > 0.5, ms); if (s) return null; const l = await t.look(); return l.building ? `still building after ${Math.round(t.since())} s` : l.riding ? `the bend is there, but the bike stands still at ${l.clock} s` : `no ride: "${l.told || l.stopped}"`; };
/** Tiles that were refused have to be asked for again. */
const given = (asked: Map<string, number>, no: Set<string>) => { const left = [...no].filter((p) => asked.get(p) === 1).length; return left ? `${left} of ${no.size} tiles were never asked for again` : null; };
const slope = (s: Seen) => /Gradient\s*([\d.]+% \w+)/.exec(s.facts)?.[1] ?? '?';

const CASES: Record<string, Case> = {
  nothing: { about: 'nothing is broken, so nothing should be asked for twice', fault: () => {}, check: async (t, asked) => { const bad = await rides(t), twice = [...asked].filter(([p, n]) => n > 1 && /^\/(geo\/tile|scans|bike|rider)/.test(p)); return bad ?? (twice.length ? `${twice.length} of ${asked.size} were, for example ${twice[0][0]}` : null); } },
  blip: { about: 'every tile fails once, with an answer the browser keeps for a week', fault: (p, r, n) => p.startsWith('/geo/tile/') && n === 1 && refuse(r, 503, WEEK), check: async (t, asked) => (await rides(t)) ?? given(asked, new Set([...asked.keys()].filter((p) => p.startsWith('/geo/tile/')))) },
  stall: { about: 'one piece of terrain never arrives', fault: (() => { let which = ''; return (p: string) => p.startsWith('/geo/tile/dem/16/') && p === (which ||= p); })(), check: (t) => rides(t) },
  flat: { about: 'no terrain arrives at all', fault: (p, r) => p.startsWith('/geo/tile/dem/') && refuse(r, 502), check: async (t) => { const s = await t.until((s) => (s.riding && s.clock > 0) || (!s.building && !!s.told), LIMIT); return !s ? 'still building' : s.riding ? `rides a mountain pass as if it were level, and calls it measured: gradient ${slope(s)}` : /map/i.test(s.told) ? null : `says "${s.told}"`; } },
  worker: { about: 'the program that works out rides does not load, as after a new version went live', fault: (p, r) => /\/assets\/worker-/.test(p) && refuse(r, 404), check: (t) => rides(t) },
  picture: { about: 'one surface picture fails once', fault: (p, r, n) => /asphalt_c/.test(p) && n === 1 && refuse(r, 503), check: (t) => rides(t) },
  model: { about: 'the bike does not load, then does: the next try has to work without a reload', fault: (() => { const t0 = { at: 0 }; return (p: string, r: ServerResponse) => { if (!p.endsWith('/bike.glb')) return false; t0.at ||= Date.now(); return Date.now() - t0.at < 14000 && refuse(r, 503); }; })(), check: async (t) => { const s = await t.until((s) => (s.riding && s.clock > 0) || (!s.building && !!s.told), LIMIT); if (s?.riding) return null; if (/graphics/i.test(s?.told ?? '')) return `blames the browser: "${s!.told}"`; await sleep(6000); await t.go('46.57286,8.38914'); return rides(t, 25000); } },
  busy: { about: 'the server asks to slow down for five seconds', ...(() => { let t0 = 0; const no = new Set<string>(); return { fault: (p: string, r: ServerResponse) => { if (!p.startsWith('/geo/tile/')) return false; t0 ||= Date.now(); if (Date.now() - t0 > 5000) { no.delete(p); return false; } no.add(p); return refuse(r, 429, { 'Retry-After': '2' }); }, check: async (t: Tab) => (await rides(t)) ?? (no.size ? `${no.size} tiles are missing for good` : null) }; })() },
  restart: { about: 'a new version goes live: the server is away for six seconds', ...(() => { let t0 = 0, n = 0; const no = new Set<string>(); return { fault: (p: string, r: ServerResponse) => { if (!/^\/(geo\/tile|scans)\//.test(p)) return false; if (++n < 20) return false; t0 ||= Date.now(); if (Date.now() - t0 > 6000) { no.delete(p); return false; } no.add(p); return refuse(r, 503); }, check: async (t: Tab) => (await rides(t)) ?? (no.size ? `${no.size} files are missing for good` : null) }; })() },
  graphics: { about: 'the graphics card is taken away in the middle of a ride', fault: () => {}, check: async (t) => { const bad = await rides(t); if (bad) return bad; await t.crashGraphics(); await sleep(1500); const s = await t.until((s) => (s.riding && s.clock > 0.3 && !s.stopped) || !!s.stopped, 30000), dark = await t.js<boolean>(BLACK); return s?.stopped ? null : dark ? 'the picture is dead and nothing says so' : s ? null : 'nothing happened'; } },
  again: { about: 'the graphics card is taken away twice in a row: the page has to say so, not go round in circles', fault: () => {}, check: async (t) => { for (let i = 0; i < 2; i++) { const bad = await rides(t); if (bad) return i ? `after the first time: ${bad}` : bad; await t.crashGraphics(); await sleep(2500); } const s = await t.until((s) => !!s.stopped, 8000); return s ? null : 'nothing says so'; } },
};
/** Whether the 3D picture shows one flat colour. Read a moment after a drawn frame. */
const BLACK = `new Promise((ok) => requestAnimationFrame(() => { const c = document.querySelector('canvas.world'), o = new OffscreenCanvas(32, 18), g = o.getContext('2d'); try { g.drawImage(c, 0, 0, 32, 18); } catch { return ok(true); } const d = g.getImageData(0, 0, 32, 18).data; let lo = 999, hi = -1; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; lo = Math.min(lo, v); hi = Math.max(hi, v); } ok(hi - lo < 12); }))`;

if (arg('list')) { for (const [k, c] of Object.entries(CASES)) console.log(k.padEnd(10), c.about); process.exit(0); }
const names = process.argv.slice(2).filter((a) => !a.startsWith('--')), todo = names.length ? names : Object.keys(CASES); for (const n of todo) if (!CASES[n]) { console.error(`There is no ${n}. Try --list.`); process.exit(2); }
const chromeAt = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p)); if (!chromeAt) { console.error('Google Chrome was not found. Set CHROME to its path.'); process.exit(2); }

async function browser() {
  const dir = mkdtempSync(join(tmpdir(), 'faults-')), c = spawn(chromeAt!, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--window-size=1280,720', '--disable-gpu-process-crash-limit', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const close = async () => { if (c.exitCode === null) { const gone = new Promise((r) => c.on('exit', r)); c.kill(); await Promise.race([gone, sleep(3000)]); } rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  const address = await new Promise<string>((ok, no) => { let t = ''; c.stderr!.on('data', (d) => { t += d; const m = /ws:\/\/\S+/.exec(t); if (m) ok(m[0]); }); c.on('exit', () => no(new Error(t))); }), ws = new WebSocket(address); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map<number, [(v: any) => void, (e: Error) => void]>(); ws.onmessage = (e) => { const m = JSON.parse(String(e.data)), w = wait.get(m.id); if (!w) return; wait.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); };
  const cdp = (method: string, params: object = {}, sessionId?: string): Promise<any> => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  return { close, async tab(url: string): Promise<Tab> {
    const { browserContextId } = await cdp('Target.createBrowserContext'), { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId, width: 1280, height: 720 }), { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true }); let began = Date.now();
    const js = async <T>(expression: string): Promise<T> => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const look = () => js<Seen>(`(() => { const q = (s) => document.querySelector(s), seen = (e) => !!e && e.checkVisibility(); return { building: seen(q('.loading')), riding: !seen(q('.loading')) && seen(q('.ride')), clock: parseFloat(q('.playline output')?.textContent || '0'), told: [...document.querySelectorAll('.picker .bad')].filter(seen).map((e) => e.textContent).join(' ').trim(), facts: q('.panel.left')?.textContent ?? '', stopped: q('.nogfx')?.textContent ?? '' }; })()`).catch(() => ({ building: true, riding: false, clock: 0, told: '', facts: '', stopped: '' }));
    await cdp('Page.enable', {}, sessionId); await cdp('Page.navigate', { url }, sessionId); began = Date.now();
    return { js, look, since: () => (Date.now() - began) / 1000, until: async (ok, ms) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(250)) { const s = await look(); if (ok(s)) return s; } return null; }, go: async (a) => { await js(`location.hash = '#${a}'`); }, reload: async () => { await cdp('Page.reload', {}, sessionId); }, crashGraphics: async () => { await cdp('Browser.crashGpuProcess').catch(() => {}); }, picture: async (n) => { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `${n}.jpg`), Buffer.from((await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70 }, sessionId)).data, 'base64')); } };
  } };
}
async function serve(f: Fault): Promise<{ url: string; asked: Map<string, number>; srv: Server }> {
  const roomy = { burst: 1e6, perSecond: 1e6, together: 100, waiting: 5000 }, inner = site({ dist: resolve(arg('dist', join(root, 'dist'))), cacheDir, allow: { tile: roomy, osm: roomy, search: roomy, canopy: { ...roomy, together: 2 } } }), asked = new Map<string, number>();
  const log = arg('log'), t0 = Date.now(); const srv = createServer((q: IncomingMessage, r) => { const p = (q.url ?? '/').split('?')[0], n = (asked.get(p) ?? 0) + 1; asked.set(p, n); if (log) { const a = Date.now(); r.on('close', () => { if (Date.now() - a > 1500 || !r.writableFinished) console.log(`  ${((a - t0) / 1000).toFixed(1)} s, took ${((Date.now() - a) / 1000).toFixed(1)} s${r.writableFinished ? '' : ', cut off'}  ${q.url?.slice(0, 90)}`); }); } if (!f(p, r, n)) inner.emit('request', q, r); }); await new Promise<void>((ok) => srv.listen(0, 'localhost', ok)); return { url: `http://localhost:${(srv.address() as { port: number }).port}/`, asked, srv };
}

// a browser for each, because one slows down the pages it thinks nobody looks at
let bad = 0; const queue = [...todo], open = new Set<{ close(): Promise<void> }>(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, async () => { for (const b of open) await b.close(); process.exit(1); });
await Promise.all(Array.from({ length: Number(arg('together', '3')) }, async () => {
  for (let n = queue.shift(); n; n = queue.shift()) {
    const c = CASES[n], s = await serve(c.fault), b = await browser(); open.add(b); let r: string | null, t: Tab | null = null;
    try { t = await b.tab(`${s.url}#${at}`); r = await c.check(t, s.asked); if (out) await t.picture(n); } catch (e) { r = `the check itself failed: ${(e as Error).message.split('\n')[0]}`; }
    if (r) bad++; console.log(`${r ? 'BAD ' : 'ok  '} ${n.padEnd(9)} ${String(Math.round(t?.since() ?? 0)).padStart(3)} s  ${c.about}${r ? `\n                    ${r}` : ''}`); await b.close(); open.delete(b); s.srv.closeAllConnections(); s.srv.close();
  }
}));
process.exit(bad ? 1 : 0);
