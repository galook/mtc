/**
 * Says how honest the loading screen is: how far the road was filled against how much of the wait had really passed.
 *
 *     bun tools/loading.ts [--at=lat,lon|lat,lon] [--mbit=30] [--slow=4] [--fresh] [--again] [--runs=2] [--steps]
 *
 * The first bend of each run is a first visit with nothing kept in the browser, the others are opened on the same page.
 * The system keeps shaders too, for all browsers: only with --fresh do they have to be built, as for somebody who was never here.
 * --again closes the page at the end and opens the first bend once more, as somebody who comes back.
 * --mbit slows the line down, --slow the processor by so many times, --steps lists when each step began. "off" is the average distance between filled and passed.
 */
import { openPage } from './page';

const arg = (k: string, d = '') => { const a = process.argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a ? a.split('=').slice(1).join('=') || 'yes' : d; };
const bends = arg('at', '46.57286,8.38913|50.11468,17.14512|47.12333,12.83206').split('|'), mbit = Number(arg('mbit', '0')), slow = Number(arg('slow', '1')), runs = Number(arg('runs', '1'));
/** Notes in the page what the loading screen shows each time it is drawn. */
const WATCH = `(() => { const all = (window.seen = []); let was = false, now = null; const look = () => { requestAnimationFrame(() => setTimeout(look)); /* after this picture was drawn, and before whatever the page does next */ const el = document.querySelector('.loading'), on = !!el && !el.hidden; if (on && !was) all.push((now = { from: performance.now(), to: 0, at: [] })); if (on) { const d = el.querySelector('.done'), b = el.querySelector('.bar i'); now.at.push([performance.now() - now.from, d ? 1 - parseFloat(d.style.strokeDashoffset || '1') : parseFloat((b.style.transform.match(/[\\d.]+/) ?? ['0'])[0]), el.querySelector('p').textContent + ' ' + (el.querySelector('.doing span')?.textContent ?? '')]); } if (!on && was) now.to = performance.now() - now.from; was = on; }; look(); })()`;
/** Changes a number in the shaders by next to nothing, so that nobody has built them before. */
const FRESH = () => `if (window.GPUDevice) { const k = '${(0.5 + (1 + Math.floor(Math.random() * 4000)) * 6e-8).toFixed(9)}', make = GPUDevice.prototype.createShaderModule; GPUDevice.prototype.createShaderModule = function (d) { return make.call(this, { ...d, code: d.code.replace(/([^\\w.])0\\.5(?!\\d)/g, '$1' + k) }); }; }`;
interface Seen { to: number; at: [number, number, string][] }

for (let r = 0; r < runs; r++) {
  const p = await openPage(); try {
    await p.send('Page.enable'); await p.send('Network.enable'); await p.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH + (arg('fresh') ? `;${FRESH()}` : '') }); await p.go('/'); 
    if (slow > 1) await p.send('Emulation.setCPUThrottlingRate', { rate: slow });
    if (mbit) await p.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: (mbit * 1e6) / 8, uploadThroughput: 1e6 });
    for (const [j, at] of [...bends, ...(arg('again') ? [bends[0]] : [])].entries()) {
      const anew = j === bends.length, i = anew ? 0 : j; if (i) await p.run(`location.hash = '#${at}'`); else await p.go(`/?${anew ? 'again' : 'first'}#${at}`);
      await p.run(`new Promise((ok) => { const n = ${i + 1}, t = setInterval(() => { if (window.seen?.length >= n && window.seen[n - 1].to) { clearInterval(t); ok(); } }, 100); })`, 1); const s = await p.run<Seen>(`window.seen[${i}]`), bad = await p.run<string>(`document.querySelector('.picker .bad')?.checkVisibility() ? document.querySelector('.picker .bad').textContent : ''`);
      let off = 0, worst = 0, back = 0, still = 0; for (let k = 1; k < s.at.length; k++) { const [a, f] = s.at[k - 1], [b, g] = s.at[k], w = b - a, d = Math.abs((a + b) / 2 / s.to - f); off += (d * w) / s.to; worst = Math.max(worst, d); back = Math.max(back, f - g); still = Math.max(still, w); }
      console.log(`${i ? 'next bend  ' : anew ? 'came back  ' : 'first visit'} ${at.padEnd(18)} ${(s.to / 1000).toFixed(1).padStart(5)} s, off by ${(off * 100).toFixed(0)} %, at worst ${(worst * 100).toFixed(0)} %, ends at ${(s.at.at(-1)![1] * 100).toFixed(0)} %, back ${(back * 100).toFixed(1)} %, longest still picture ${Math.round(still)} ms${bad ? `, FAILED: ${bad}` : ''}`);
      if (arg('steps')) { let last = ''; for (const [t, f, w] of s.at) { const k = w.replace(/[\d.,]+/g, '#'); if (k !== last) console.log(`    ${(t / 1000).toFixed(2).padStart(6)} s  ${((t / s.to) * 100).toFixed(0).padStart(3)} % passed  ${(f * 100).toFixed(0).padStart(3)} % filled  ${w}`); last = k; } console.log('    seconds for each: ' + await p.run<string>(`localStorage.getItem('turn-sim.pace.${i ? 'next' : 'first'}')`)); }
      if (j < bends.length) await p.run(`new Promise((r) => setTimeout(r, 1500))`); // the trees further out still arrive
    }
  } finally { await p.close(); }
}
process.exit(0);
