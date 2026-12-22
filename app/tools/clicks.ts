// In the page of the development server: rides random clicked turns on their real terrain, without drawing them.
// const { run } = await import('/tools/clicks.ts'); run({ per: 1 }); then read window.clicks
import { defaults } from '../src/physics/conditions'; import { Simulation } from '../src/sim';
import { Frame, inArea } from '../src/world/geo'; import { loadPlace } from '../src/world/place'; import { reversed } from '../src/world/road'; import { driveSide } from '../src/world/sides'; import { loadTiles } from '../src/world/tiles'; import { describe, pickTurn } from '../src/world/turns';
import { PLACES } from './world';
const D = 180 / Math.PI;
let ride = true;
/** One turn, as the map would open it, both ways. */
export async function click(name: string, lat: number, lon: number, hint: { from: number; to: number }, what = '') {
  const t0 = performance.now(), row: Record<string, unknown> = { name, at: `${lat.toFixed(5)},${lon.toFixed(5)},${Math.round(hint.from * D)},${Math.round(hint.to * D)}`, what };
  try {
    const p = await loadPlace(lat, lon, () => {}, hint), r = p.road; row.load = +((performance.now() - t0) / 1000).toFixed(1); row.title = p.title ?? (p as any).name; row.res = +p.dem.bestRes.toFixed(1); let g = 0; for (let i = 6; i < r.n; i++) g = Math.max(g, Math.abs(r.z[i] - r.z[i - 6]) / (6 * r.ds)); row.slope = Math.round(g * 100);
    for (const back of [false, true]) { const road = back ? reversed(r) : r, s = new Simulation(road, (x, y) => p.dem.height(x, y), { ...defaults(), surface: p.surface, traffic: p.traffic, patches: [] }, back ? r.n - 1 - p.cornerAt : p.cornerAt), k = s.corner; if (!back) { const x = r.x[k.apex], y = r.y[k.apex]; row.corner = `${Math.round(k.angle * D)}° ${k.left ? 'left' : 'right'} R ${k.radius.toFixed(1)}`; row.off = +Math.hypot(x, y).toFixed(1); const B = p.osm.areas.filter((a) => a.tags.building), hit = (d: (i: number) => number) => { let m = 0; for (let i = s.startIndex; i < Math.min(r.n - 1, k.end + 25); i++) { const o = d(i), X = r.x[i] - Math.sin(r.hdg[i]) * o, Y = r.y[i] + Math.cos(r.hdg[i]) * o; if (B.some((a) => inArea(a, X, Y))) m++; } return m; }; const L = s.line; row.kind = p.kind; row.walls = [hit((i) => L.off[i]), hit((i) => L.off[i] + 0.6), hit((i) => L.off[i] - 0.6), hit((i) => r.hw[i]), hit((i) => -r.hw[i])].join('/'); } if (!ride) continue; let off = 0, n = 0; while (!s.finished && s.time < 60) { s.tick(0.001); if (!s.down) off = Math.max(off, Math.abs(s.auto.near.d)); if (++n % 6000 === 0) await new Promise((q) => setTimeout(q)); } row[back ? 'back' : 'there'] = s.outcome === 'made it' ? 'made it' : `${s.outcome} ${s.time.toFixed(1)}s ${s.cause}`; if (off > 1.2) row[back ? 'wideB' : 'wide'] = +off.toFixed(1); }
  } catch (e) { row.error = String((e as Error).message); }
  return row;
}
export async function run({ per = 1, part = 0, parts = 1, seed = 11, tilesOnly = true, at = 3, only = '', rides = true } = {}) {
  ride = rides;
  const out: Record<string, unknown>[] = ((window as any).clicks = []), real = window.fetch; if (tilesOnly) window.fetch = ((u: any, o: any) => (String(u).startsWith('/geo/osm') ? Promise.reject(new Error('switched off for the test')) : real(u, o))) as typeof fetch; let q = seed; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647, jobs: (() => Promise<unknown>)[] = [];
  for (const [name, lat, lon] of PLACES.filter((p, i) => i % parts === part && (!only || p[0] === only))) { const f = new Frame(lat, lon); let osm; try { osm = await loadTiles(f, 700, undefined, false); } catch (e) { out.push({ name, error: `tiles: ${(e as Error).message}` }); continue; } for (let n = 0, tries = 0; n < per && tries < 400; tries++) { const x = (rnd() - 0.5) * 900, y = (rnd() - 0.5) * 900, t = pickTurn(osm.ways, x, y, 25, { side: driveSide(lat, lon), length: 170 }); if (!t || t.kind === 'straight' || t.dist > 25 || t.angle < 0.5) continue; n++; const [la, lo] = f.toLatLon(...t.at); jobs.push(() => click(name, la, lo, { from: t.from, to: t.to }, `${t.kind} ${describe(t)}`).then((r) => out.push(r))); } }
  await Promise.all(Array.from({ length: at }, async () => { while (jobs.length) await jobs.shift()!(); })); window.fetch = real; (window as any).clicksDone = true; return out.length;
}
