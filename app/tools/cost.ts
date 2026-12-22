/**
 * How long a picture takes to draw, without the wait for the screen: 60 a second leave 16.7 ms.
 *
 *     bun tools/cost.ts                          # three built-in bends
 *     bun tools/cost.ts 46.56275,8.36859 --parts # one bend, and what each part of its picture costs
 *     bun tools/cost.ts --limit 12               # fails when a bend takes longer than 12 ms
 *
 * Add --light for the set phones get. Run nothing else on the graphics card meanwhile. Results move by about a millisecond from run to run.
 */
import { openPage } from './page';

const BENDS = ['50.11418,17.15223', '46.53122,10.45754', '49.19510,16.60680'], args = process.argv.slice(2), limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity, asked = args.filter((a) => /^-?\d[\d.]*,-?\d/.test(a));
interface Cost { frame: number; cpu: number; triangles: number; calls: number; parts: [string, number][] }

/** Runs in the page: rides through the middle of the bend over and over, always two pictures ahead of the graphics card. */
async function measure(lat: number, lon: number, parts: boolean): Promise<Cost> {
  const app = (window as any).app, view = app.view, rest = (ms: number) => new Promise((r) => setTimeout(r, ms)), busy = () => !(document.querySelector('.loading') as HTMLElement).hidden; while (busy()) await rest(50);
  if (!location.hash.startsWith(`#${lat.toFixed(5)},${lon.toFixed(5)}`) || !app.sim) await app.open(lat, lon); for (let i = 0; i < 600 && !app.sim?.samples.length; i++) await rest(50);
  await view.whole; await rest(500); view.r.setAnimationLoop(null); app.pause(); view.size(1920, 1080, 1); app.setCam('chase');
  const sim = app.sim, c = sim.corner, s = (c.start + (c.end - c.start) * 0.35) * sim.road.ds, from = sim.samples.reduce((a: any, b: any) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a)).t, queue = view.r.backend.device?.queue, done = () => queue?.onSubmittedWorkDone() ?? rest(0); if (!queue) throw new Error('This needs WebGPU');
  let t = from; const draw = () => { view.r._nodes.nodeFrame.update(1 / 60); t += 1 / 60; if (t > from + 0.9) t = from; app.seek(t); app.frame(); };
  const run = async (n = 60) => { for (let i = 0; i < 10; i++) { draw(); await done(); } const open: Promise<unknown>[] = [], t0 = performance.now(); let cpu = 0; for (let i = 0; i < n; i++) { const a = performance.now(); draw(); cpu += performance.now() - a; open.push(done()); if (open.length > 1) await open.shift(); } await Promise.all(open); return { frame: (performance.now() - t0) / n, cpu: cpu / n }; };
  await run(20); const all = await run(); draw(); /* the counts are those of the last picture */ const info = { triangles: view.r.info.render.triangles as number, calls: view.r.info.render.drawCalls as number }, out: [string, number][] = [];
  if (parts) {
    const pick = (f: (o: any) => boolean) => { const l: any[] = []; view.root.traverse((o: any) => { if (o.isMesh && o.visible && f(o)) l.push(o); }); return l; }, woods = view.root.getObjectByName('woods'), far = new Set<any>(); woods?.traverse((o: any) => far.add(o));
    const kinds: [string, (o: any) => boolean][] = [['stones', (o) => o.name === 'rocks'], ['grass', (o) => o.name === 'grass'], ['far trees', (o) => far.has(o)], ['trees as pictures', (o) => o.geometry.attributes.iAt && !far.has(o)], ['trees leaf by leaf', (o) => !!o.geometry.attributes.open]];
    for (const [name, f] of kinds) { const l = pick(f), before = await run(); for (const o of l) o.visible = false; const without = await run(); for (const o of l) o.visible = true; out.push([name, before.frame - without.frame]); }
    const choose = view.shade.choose, before = await run(); view.shade.choose = (maps: any[]) => { for (const m of maps) m.shadow.autoUpdate = false; }; const without = await run(); view.shade.choose = choose; out.push(['shadow maps', before.frame - without.frame]);
  }
  return { ...all, ...info, parts: out };
}

const page = await openPage(); let slow = false;
try {
  const list = asked.length ? asked : BENDS; await page.go(`/${args.includes('--light') ? '?detail=light' : '?detail=full'}#${list[0].split(',').map((v) => Number(v).toFixed(5)).join()}`); for (let i = 0; !(await page.run<boolean>('!!window.app')); i++) { if (i > 300) throw new Error('The app did not start'); await new Promise((r) => setTimeout(r, 200)); }
  for (const bend of list) { const [lat, lon] = bend.split(',').map(Number), c = await page.run<Cost>(`(${measure})(${lat},${lon},${args.includes('--parts')})`, 3); if (c.frame > limit) slow = true; console.log(`${bend.padEnd(22)}${c.frame.toFixed(1)} ms a picture, ${c.cpu.toFixed(1)} of them on the processor, ${(c.triangles / 1e6).toFixed(1)} million triangles in ${c.calls} calls${c.frame > limit ? `, more than ${limit}` : ''}`); for (const [n, ms] of c.parts) console.log(`  ${n.padEnd(20)}${ms.toFixed(1)}`); }
} finally { await page.close(); }
process.exit(slow ? 1 : 0);
