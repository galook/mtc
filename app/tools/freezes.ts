/**
 * Finds the moments when the picture stands still. tools/cost.ts measures the usual picture, this looks for the single long one.
 *
 *     bun tools/freezes.ts                          # three built-in bends, about a minute each
 *     bun tools/freezes.ts 46.56275,8.36859 --why   # one bend, and which functions ran in every long gap
 *     bun tools/freezes.ts --only rain,fall         # some situations only
 *     bun tools/freezes.ts --only watching --watch 60 # a longer look at the middle of the ride
 *     bun tools/freezes.ts --json before.json       # keeps every gap, to compare two versions
 *
 * Every bend starts on a freshly loaded page and is ridden the way a user does: watched, from every camera, by hand, into a fall, and in rain.
 * A gap is the time between two pictures, both as the page asks for them and as the graphics card finishes them, whichever is longer.
 * Other programs on the graphics card cause gaps too, so run it more than once. Add --size 1512x850x2 for another screen.
 */
import { writeFile } from 'node:fs/promises';
import { openPage, type Page } from './page';

const args = process.argv.slice(2), value = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined), LONG = Number(value('--long') ?? 50), why = args.includes('--why'), only = value('--only')?.split(','), watching = Number(value('--watch') ?? 12), [W, H, D] = (value('--size') ?? '1512x850x2').split('x').map(Number);
const BENDS = ['50.11418,17.15223', '46.53122,10.45754', '49.19510,16.60680'], asked = args.filter((a) => /^-?\d[\d.]*,-?\d/.test(a)), rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Frame { at: number; gap: number; card: number; js: number; label: string; dpr: number; did: Record<string, number> }
interface Log { frames: Frame[]; label: string; tasks: { at: number; ms: number; by: string }[] }

/** Runs in the page before anything else: writes down every picture, and what was asked of the graphics card for it. */
function watch() {
  const log: Log = { frames: [], label: '', tasks: [] }, w = window as any, ask = window.requestAnimationFrame.bind(window); w.freezes = log; let did: Record<string, number> = {}, now: Frame | null = null, stamp = -1, before = 0, shown = 0, queue: any = null;
  const add = (k: string, n = 1) => { did[k] = (did[k] ?? 0) + n; };
  window.requestAnimationFrame = (f) => ask((t) => {
    if (t !== stamp) { stamp = t; const at = performance.now(), n: Frame = (now = { at, gap: before ? at - before : 0, card: 0, js: 0, label: log.label, dpr: w.app?.dpr ?? 0, did }); before = at; did = {}; if (log.label) log.frames.push(n); queueMicrotask(() => queue?.onSubmittedWorkDone().then(() => { const d = performance.now(); n.card = shown ? d - shown : 0; shown = d; })); }
    const a = performance.now(); f(t); now!.js += performance.now() - a;
  });
  const wrap = (o: any, k: string, name: string, size: (a: any[]) => number = () => 1) => { const was = o?.prototype?.[k]; if (was) o.prototype[k] = function (...a: any[]) { const t = performance.now(), r = was.apply(this, a); add(name, size(a)); add(`${name} ms`, performance.now() - t); return r; }; }, mb = (n: number) => n / 1e6, area = (s: any) => (s.width ?? s[0]) * (s.height ?? s[1] ?? 1) * (s.depthOrArrayLayers ?? s[2] ?? 1);
  wrap(w.GPUDevice, 'createRenderPipeline', 'pipelines'); wrap(w.GPUDevice, 'createComputePipeline', 'pipelines'); wrap(w.GPUDevice, 'createRenderPipelineAsync', 'pipelines aside'); wrap(w.GPUDevice, 'createShaderModule', 'shaders'); wrap(w.GPUDevice, 'createTexture', 'new textures MP', (a) => mb(area(a[0].size) * (a[0].sampleCount ?? 1))); wrap(w.GPUDevice, 'createBuffer', 'new buffers MB', (a) => mb(a[0].size)); wrap(w.GPUQueue, 'writeBuffer', 'buffers MB', (a) => mb(a[4] ? a[4] * (a[2].BYTES_PER_ELEMENT ?? 1) : (a[2].byteLength ?? 0))); wrap(w.GPUQueue, 'writeTexture', 'textures MP', (a) => mb(area(a[3]))); wrap(w.GPUQueue, 'copyExternalImageToTexture', 'textures MP', (a) => mb(area(a[2])));
  const device = w.GPUAdapter?.prototype.requestDevice; if (device) w.GPUAdapter.prototype.requestDevice = async function (...a: any[]) { const d = await device.apply(this, a); d.lost.then((i: any) => sessionStorage.setItem('freezes.lost', `${i.reason}: ${i.message}`)); return d; };
  const submit = w.GPUQueue?.prototype.submit; if (submit) w.GPUQueue.prototype.submit = function (...a: any[]) { queue = this; return submit.apply(this, a); };
  new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) for (const s of e.scripts) if (s.duration > 8) log.tasks.push({ at: s.startTime, ms: s.duration, by: `${s.invoker} ${s.sourceFunctionName || ''}@${s.sourceURL.split('/').pop().split('?')[0]}` }); }).observe({ type: 'long-animation-frame', buffered: true } as any);
}

/** What a user does, one situation after the other. Each gets a name in the table. */
const key = (k: string, up = false) => `document.querySelector('canvas.world').dispatchEvent(new KeyboardEvent('key${up ? 'up' : 'down'}', { key: '${k}', bubbles: true }))`;
async function ride(page: Page, bend: string, done: (name: string) => Promise<void>) {
  const run = (c: string) => page.run<any>(c), name = async (n: string) => { await done(n); await run(`void (freezes.label = '${n}')`); }, press = async (k: string, ms: number) => { await run(key(k)); await rest(ms); await run(key(k, true)); }, wants = (...n: string[]) => !only || n.some((x) => only.includes(x)), until = async (c: string, s: number) => { for (let i = 0; i < s * 10 && !(await run(c)); i++) await rest(100); };
  await page.go('/?detail=full'); for (let i = 0; !(await page.run<boolean>('!!window.app').catch(() => false)); i++) { if (i > 300) throw new Error('The app did not start'); await rest(200); }
  await page.send('Runtime.evaluate', { expression: `document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`, userGesture: true }); /* the click on the map, which also starts the sound */ await rest(1000); await page.run(`app.open(${bend})`, 3); await run(`void (freezes.label = 'first seconds')`); await rest(7000);
  if (wants('watching')) { await name('watching'); await rest(watching * 1000); }
  if (wants('cameras')) { await name('cameras'); for (const k of ['2', '3', '4', '5', '6', '1']) { await press(k, 60); await rest(1300); } }
  if (wants('restart')) { await name('restart'); await press('r', 60); await rest(2500); }
  if (wants('by hand')) { await run(`app.mode('assist')`); await name('by hand'); await rest(800); await run(key('w')); await rest(3500); for (const k of ['d', 'a', 'd']) { await press(k, 500); await rest(1200); } await press('s', 900); await rest(600); await press('r', 60); await rest(2500); await run(key('w', true)); }
  if (wants('fall')) { /* the computer, told to go far too fast: a player's bike does not fall over by itself */ await run(`app.mode('auto')`); await rest(600); await name('fall'); await run(`app.c.cornerSpeed = 120, app.changed('both')`); await until('app.sim.down && app.T > app.sim.crashAt', 20); await rest(3000); await press('3', 60); await rest(2000); await press('1', 60); await run(`app.c.cornerSpeed = 0, app.changed('both')`); await rest(1500); }
  if (wants('rain')) { await run(`app.mode('auto')`); await rest(1000); await name('rain'); await run(`app.c.water = 1.5, app.changed('both')`); await rest(4500); await press('2', 60); await rest(1200); await press('1', 60); await run(`app.c.water = 0, app.changed('both')`); await rest(2500); }
  await done('');
}
/** The app loads itself again when the graphics card is taken away from it. That is worse than any freeze, and what follows would measure nothing. */
const alive = async (page: Page) => { const l = await page.run<string | null>(`sessionStorage.getItem('freezes.lost')`); if (l !== null) { await page.run(`sessionStorage.clear()`); throw new Error(`The page lost the graphics card. ${l}`); } };

const page = await openPage(), all: { bend: string; label: string; seconds: number; frames: number; sharp: number; long: (Frame & { ms: number; from: number; why: string[] })[] }[] = [];
try {
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: D, mobile: false }); await page.send('Page.enable'); await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watch})()` });
  if (why) { await page.send('Performance.enable'); await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 500 }); }
  for (const bend of asked.length ? asked : BENDS) {
    console.log(`\n${bend}`); let logged = 0, on = false; if (why) { await page.send('Profiler.start'); on = true; }
    try { await ride(page, bend, async () => {
      await rest(150); await alive(page); const log = await page.run<Log>('freezes'), label = log.label, fr = log.frames.slice(logged).filter((f) => f.label === label); logged = log.frames.length; let busy: (from: number, to: number) => string[] = () => [];
      if (on) { const { profile } = await page.send('Profiler.stop', {}, 3), { metrics } = await page.send('Performance.getMetrics'), t = await page.run<number>('performance.now()'); busy = reader(profile, metrics.find((m: any) => m.name === 'Timestamp').value * 1e3 - t); on = false; }
      const long = fr.map((f, i) => ({ ...f, ms: Math.max(f.gap, f.card), from: fr[Math.max(0, i - 4)].dpr })).filter((f) => f.ms > LONG).map((f) => ({ ...f, why: [...log.tasks.filter((t) => t.at < f.at + 5 && t.at + t.ms > f.at - f.ms).map((t) => `${t.ms.toFixed(0)} ms ${t.by}`), ...busy(f.at - f.ms, f.at + f.js)] })), seconds = fr.length ? (fr[fr.length - 1].at - fr[0].at) / 1000 : 0;
      if (label) { all.push({ bend, label, seconds, frames: fr.length, sharp: fr.reduce((a, f) => a + f.dpr, 0) / Math.max(1, fr.length), long }); print(all[all.length - 1], fr[0]?.at ?? 0); } if (why) { await page.send('Profiler.start'); on = true; }
    }); } catch (e) { process.exitCode = 1; console.log(`  ${(e as Error).message}`); } if (on) await page.send('Profiler.stop', {}, 3);
  }
} finally { await page.close(); }
const out = value('--json'); if (out) await writeFile(out, JSON.stringify(all));
process.exit();

/** Which functions a stretch of time went to, from Chrome's profile. `shift` turns its clock into the page's. */
function reader(p: any, shift: number) {
  const node = new Map<number, any>(p.nodes.map((n: any) => [n.id, n])), up = new Map<number, number>(); for (const n of p.nodes) for (const c of n.children ?? []) up.set(c, n.id); const at: number[] = []; let t = p.startTime; for (const d of p.timeDeltas) at.push((t += d) / 1000 - shift);
  return (from: number, to: number) => { const total = new Map<string, number>(), add = (k: string, ms: number) => total.set(k, (total.get(k) ?? 0) + ms); for (let i = 0; i < at.length - 1; i++) { if (at[i] < from || at[i] > to) continue; const ms = at[i + 1] - at[i], seen = new Set<string>(); let leaf = true; for (let n: number | undefined = p.samples[i]; n !== undefined; n = up.get(n)) { const f = node.get(n).callFrame, k = `${f.functionName || '(nameless)'}${f.url ? `@${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}` : ''}`; if (/^\((root|idle|program)\)/.test(k) && !leaf) continue; if (leaf && f.functionName === '(garbage collector)') add('  garbage collection', ms); if (!seen.has(k)) { seen.add(k); add(k, ms); } leaf = false; } } return [...total].filter(([k, ms]) => ms > 4 && !k.startsWith('(root)')).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, ms]) => `${ms.toFixed(0)} ms in ${k}`); };
}
function print(r: (typeof all)[number], from: number) {
  const worst = Math.max(0, ...r.long.map((f) => f.ms)), say = (d: Record<string, number>) => Object.entries(d).filter(([k, n]) => (k.endsWith(' ms') ? n > 3 : /pipelines|shaders/.test(k) || n > 0.5)).map(([k, n]) => `${k} ${n < 10 && n % 1 ? n.toFixed(1) : Math.round(n)}`).join(', ');
  console.log(`  ${r.label.padEnd(15)}${r.seconds.toFixed(0).padStart(3)} s, ${String(r.long.length).padStart(3)} over ${LONG} ms (${((r.long.length * 60) / Math.max(1, r.seconds)).toFixed(0)} a minute), worst ${worst.toFixed(0)}, drawn at ${r.sharp.toFixed(2)}x`);
  for (const f of r.long) { console.log(`    ${((f.at - from) / 1000).toFixed(1).padStart(5)} s ${f.gap.toFixed(0).padStart(5)} ms, card ${f.card.toFixed(0)}, script ${f.js.toFixed(0)}, at ${f.from === f.dpr ? '' : `${f.from.toFixed(2)}x, now `}${f.dpr.toFixed(2)}x. ${say(f.did)}`); if (why) for (const l of f.why.filter((x) => /\.ts:|garbage|idle|three.*(build|_createRenderPipeline|setSize|updateTexture|createAttribute)@|touched/.test(x) && !/frame@main/.test(x)).slice(0, 12)) console.log(`              ${l}`); }
}
