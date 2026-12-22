/**
 * Rides a bend on an emulated phone with real touch events, in a headless Chrome.
 *
 *     pnpm dev                                        # in another terminal
 *     node tools/phone.ts [ride|look|size] [options]
 *
 * ride: rides the bend with two thumbs and prints how it ended. look: only takes pictures. size: prints what is downloaded and held in memory.
 * --at=lat,lon  --url=http://localhost:5199  --mode=assist|raw  --side (phone on its side)  --detail=light|full  --out=folder for pictures
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (k: string, d = '') => { const a = process.argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a ? a.split('=').slice(1).join('=') || 'yes' : d; }, what = process.argv[2] ?? 'ride';
const base = arg('url', 'http://localhost:5199'), at = arg('at', '46.57286,8.38913'), side = !!arg('side'), out = arg('out'), mode = arg('mode', 'assist'), [W, H] = side ? [844, 390] : [390, 844];
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', dir = mkdtempSync(join(tmpdir(), 'phone-')), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--enable-unsafe-webgpu', ...arg('chrome').split(' ').filter(Boolean), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const port = await new Promise<string>((ok, no) => { let t = ''; chrome.stderr!.on('data', (d) => { t += d; const m = /127\.0\.0\.1:(\d+)\//.exec(t); if (m) ok(m[1]); }); chrome.on('exit', () => no(new Error(t))); });
const began = Date.now(), log = (...a: unknown[]) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s`, ...a);
// never leave a browser behind, whatever stops this
const close = () => { chrome.kill(); }, limit = setTimeout(() => { log('Took too long, stopping'); close(); setTimeout(() => process.exit(1), 500); }, Number(arg('limit', '55')) * 1000); for (const q of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(q, () => { close(); process.exit(1); });
const page = ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as any[]).find((p) => p.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = new Map<number, [(v: any) => void, (e: Error) => void]>(), on = new Map<string, (p: any) => void>();
ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { const [ok, no] = wait.get(m.id)!; wait.delete(m.id); if (m.error) no(new Error(m.error.message)); else ok(m.result); } else on.get(m.method)?.(m.params); };
const cdp = (method: string, params: object = {}): Promise<any> => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
const js = async <T>(expression: string): Promise<T> => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const until = async (e: string, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await js(`!!(${e})`)) return; throw new Error(`Waited too long for ${e}`); };
const shot = async (name: string) => { if (!out) return; mkdirSync(out, { recursive: true }); const f = join(out, `${name}${side ? '-side' : ''}.jpg`); writeFileSync(f, Buffer.from((await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80, optimizeForSpeed: true })).data, 'base64')); log('picture', f); };
/** Fingers on the screen now, by name. */
const fingers = new Map<string, { x: number; y: number; id: number }>(); let next = 0;
const touch = (type: string) => cdp('Input.dispatchTouchEvent', { type, touchPoints: [...fingers.values()] });
const press = async (n: string, x: number, y: number) => { fingers.set(n, { x, y, id: next++ % 10 }); await touch('touchStart'); }, slide = async (n: string, x: number, y: number) => { const f = fingers.get(n)!; f.x = x; f.y = y; await touch('touchMove'); }, lift = async (n: string) => { fingers.delete(n); await touch('touchEnd'); };
const middle = (q: string) => js<[number, number] | null>(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(q)})].find((x) => x.checkVisibility()); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const tap = async (q: string) => { const m = await middle(q); if (!m) throw new Error(`Nothing to tap: ${q}`); await press('tap', ...m); await lift('tap'); await sleep(150); };

let code = 0; try {
  const errors: string[] = []; on.set('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)); on.set('Log.entryAdded', (p) => { if (p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url ?? ''}`); });
  let bytes = 0, files = 0; const kinds = new Map<string, [number, number]>(), urls = new Map<string, string>(); on.set('Network.requestWillBeSent', (p) => urls.set(p.requestId, p.request.url)); on.set('Network.loadingFinished', (p) => { const u = new URL(urls.get(p.requestId) ?? 'x:/'), k = /scans/.test(u.pathname) ? 'scans' : /\.glb/.test(u.pathname) ? 'models' : /geo\/tile\/dem/.test(u.pathname) ? 'terrain' : /geo\/tile/.test(u.pathname) ? 'photos and map' : /geo/.test(u.pathname) ? 'map' : 'page', v = kinds.get(k) ?? [0, 0]; kinds.set(k, [v[0] + 1, v[1] + p.encodedDataLength]); bytes += p.encodedDataLength; files++; });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await cdp(`${d}.enable`); await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, screenOrientation: side ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Emulation.setSafeAreaInsetsOverride', { insets: side ? { left: 47, right: 47, bottom: 21, top: 0 } : { top: 47, bottom: 34, left: 0, right: 0 } }).catch(() => {});
  if (arg('before')) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: arg('before') });
  const t0 = Date.now(); await cdp('Page.navigate', { url: `${base}/${arg('detail') ? `?detail=${arg('detail')}` : ''}#${at}` });
  if (what === 'message') { await until(`document.querySelector('.nogfx')`, 15000); console.log(await js(`document.querySelector('.nogfx').innerText`)); await shot('message'); }
  else {
    await until(`document.querySelector('.ride') && !document.querySelector('.ride').hidden && document.querySelector('.loading').hidden && document.querySelector('.hud b').textContent`); log(`ready after ${((Date.now() - t0) / 1000).toFixed(1)} s:`, await js(`document.querySelector('.panel.left h2').textContent + ', ' + document.querySelector('.panel.left .note').textContent`)); await sleep(800); log(await js(`(async () => { const g = await navigator.gpu?.requestAdapter(), n = await new Promise((r) => { let k = 0; const t = performance.now(), f = () => (performance.now() - t > 1000 ? r(k) : (k++, requestAnimationFrame(f))); f(); }); return n + ' frames a second, ' + (g ? g.info.vendor + ' ' + g.info.architecture + (g.info.isFallbackAdapter ? ' (software)' : '') : 'no WebGPU'); })()`));
    if (what === 'size') { console.log(`downloaded ${(bytes / 1e6).toFixed(1)} MB in ${files} files`); for (const [k, [n, b]] of kinds) console.log(`  ${k}: ${(b / 1e6).toFixed(2)} MB, ${n} files`); const m = await js<any>(`window.app && { gpu: app.view.gpu, tex: app.view.r.info.memory.texturesSize, all: app.view.r.info.memory.total, tri: app.view.r.info.render.triangles }`); if (m) console.log(`${m.gpu}: textures ${(m.tex / 1e6).toFixed(0)} MB, all buffers ${(m.all / 1e6).toFixed(0)} MB, ${(m.tri / 1e6).toFixed(2)} million triangles a frame`); }
    if (what === 'look') { await shot('watch'); for (const q of arg('tap').split('|').filter(Boolean)) { await tap(q); await sleep(400); await shot(q.replace(/\W+/g, '-')); } }
    if (what === 'ride') {
      await js(`app.mode(${JSON.stringify(mode)})`); await sleep(400); console.log('waiting for a thumb:', await js(`app.sim.time < 0.01`)); await shot('ready');
      const L = (await middle('.touch .steer .base'))!, R = (await middle('.touch .lever .base'))!; if (!L || !R) throw new Error('No touch controls on the screen'); await press('left', ...L); await press('right', ...R);
      // looks a little up the road like a person and works one lever; the left thumb keeps to the planned line without help
      const state = () => js<any>(`(() => { const s = app.sim, b = s.bike, L = s.line, i = s.auto.near.i, at = Math.min(L.n - 1, i + Math.round(b.speed * 0.7)); return { t: s.time, v: b.speed, to: L.v[at], lean: b.lean, d: s.auto.near.d, down: s.down, end: s.outcome, cause: s.cause, input: { ...s.input } }; })()`);
      let q = await state(), pictured = false, stopped = false, seen = { throttle: 0, brake: 0, steer: 0 }; const t1 = Date.now();
      while (q.end === 'riding' && Date.now() - t1 < 45000) { const e = q.to - q.v, v = e > 0.3 ? Math.min(1, 0.35 + e * 0.25) : e < -0.4 ? Math.max(-1, -0.25 + e * 0.12) : 0.12, w = Math.sin(q.t * 0.9) * 0.35; await slide('right', R[0], R[1] - v * 60); await slide('left', L[0] + w * 60, L[1]); await sleep(40); q = await state(); for (const k of ['throttle', 'brake', 'steer'] as const) seen[k] = Math.max(seen[k], Math.abs(q.input[k])); if (!pictured && Math.abs(q.lean) > 0.35) { pictured = true; await shot('riding'); }
        if (!stopped && q.t > 2) { // stop on the way, and go on
          stopped = true; await lift('left'); await lift('right'); await tap('.quick button'); const a = await state(); await sleep(300); const b = await state(); await shot('rest'); await tap('.touch .on'); const c = await state(); log(`paused at ${a.t.toFixed(2)} s, still ${b.t.toFixed(2)} s, and ${c.t.toFixed(2)} s until a thumb is back`); if (c.t > a.t + 0.05) code = 1; await press('left', ...L); await press('right', ...R);
        } }
      await lift('left'); await lift('right'); log(`${q.end} after ${q.t.toFixed(1)} s${q.cause ? `: ${q.cause}` : ''}. Most used: throttle ${seen.throttle.toFixed(2)}, brake ${seen.brake.toFixed(2)}, steering ${seen.steer.toFixed(2)}`); if (q.end !== 'made it') code = 1; await until(`document.querySelector('.ride').dataset.touch === 'off'`, 15000); await sleep(700); await shot('after');
    }
  }
  if (errors.length) { console.log('errors on the page:', [...new Set(errors)].slice(0, 6)); }
} catch (e) { console.error(e); code = 1; await shot('failed').catch(() => {}); } finally { clearTimeout(limit); ws.close(); await new Promise((r) => { chrome.once('exit', r); chrome.kill(); }); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exit(code);
