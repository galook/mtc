// In the page of the development server: saves what stands around every built-in bend, to check the cameras against without the network.
// First run bun tools/scenes-save.ts, then in the page: (await import("/tools/scenes.ts")).dump("http://localhost:5399/")
import { PASSES } from '../src/app/places';
import { defaults } from '../src/physics/conditions';
import { roadside } from '../src/render/props';
import { inArea } from '../src/world/geo';
import { Ground } from '../src/world/ground';
import { NEAR, loadPlace } from '../src/world/place';
import { placePlants } from '../src/world/vegetation';

const STEP = 2, REACH = 64, WIN = 280;
export async function dump(url: string) {
  const log: string[] = ((window as any).scenes = []);
  for (const q of PASSES) for (let k = 0; k < q.bends.length; k++) {
    const p = await loadPlace(q.bends[k][0], q.bends[k][1], () => {}), c = { ...defaults(), surface: p.surface }, g = new Ground(p.dem, p.road, p.side.map((s) => s.path), NEAR).bind(c), veg = await placePlants(p, g), r = p.road;
    const a = Math.max(0, p.cornerAt - WIN), b = Math.min(r.n, p.cornerAt + WIN), f = (v: Float64Array, d = 3) => Array.from(v.slice(a, b), (x) => +x.toFixed(d)), away = (x: number, y: number) => { let m = 1e9; for (let i = a; i < b; i += 3) m = Math.min(m, (r.x[i] - x) ** 2 + (r.y[i] - y) ** 2); return Math.sqrt(m); };
    const cells: number[] = [], rows: number[][] = [], lim = NEAR - 4, x0 = Math.max(-lim, Math.min(...r.x.slice(a, b)) - REACH), x1 = Math.min(lim, Math.max(...r.x.slice(a, b)) + REACH), y0 = Math.max(-lim, Math.min(...r.y.slice(a, b)) - REACH), y1 = Math.min(lim, Math.max(...r.y.slice(a, b)) + REACH), nx = Math.floor((x1 - x0) / STEP) + 1, ny = Math.floor((y1 - y0) / STEP) + 1;
    // each row: runs of [first column, heights in 5 cm steps, each as the change from the one before]
    for (let j = 0; j < ny; j++) { let run: number[] | null = null, last = 0; for (let i = 0; i < nx; i++) { const x = x0 + i * STEP, y = y0 + j * STEP; if (away(x, y) > REACH) { run = null; continue; } const z = Math.round(g.base(x, y) * 20); if (!run) { run = [j, i]; rows.push(run); last = 0; } run.push(z - last); last = z; cells.push(z); } }
    const solids = roadside(p, g, p.cornerAt).userData.solids, all = new Set<any>(); for (const l of (solids as any).grid.values()) for (const s of l) all.add(s);
    const n2 = (v: number) => +v.toFixed(2), body = JSON.stringify({
      name: `${q.name} ${k + 1}`, lat: q.bends[k][0], lon: q.bends[k][1], surface: p.surface, at: p.cornerAt - a, road: { ds: r.ds, half: r.half, centre: r.centre, edge: r.edge, x: f(r.x), y: f(r.y), z: f(r.z), hdg: f(r.hdg, 4), k: f(r.k, 6), bank: f(r.bank, 4), hw: f(r.hw, 2) },
      ground: { x0, y0, step: STEP, nx, ny, rows }, trees: veg.plants.filter((t) => away(t.x, t.y) < REACH + 6).map((t) => [n2(t.x), n2(t.y), n2(t.r), n2(t.h), t.kind[0] === 'c' ? 0 : t.kind === 'bush' ? 2 : 1]),
      rails: [...all].filter((s) => s.what !== 'tree').map((s) => [n2(s.x0), n2(s.y0), n2(s.x1), n2(s.y1), n2(s.z), s.top]),
      houses: p.osm.areas.filter((w) => w.tags.building && w.outer[0]?.length > 3 && w.outer[0].some(([x, y]) => away(x, y) < REACH + 20)).map((w) => ({ tags: { building: 'yes', height: w.tags.height, 'building:levels': w.tags['building:levels'] }, outer: w.outer.map((o) => o.map(([x, y]) => [n2(x), n2(y)])), inner: [] })),
    }); void inArea; await fetch(url, { method: 'POST', mode: 'no-cors', body }); log.push(`${q.name} ${k + 1}: ${(body.length / 1024).toFixed(0)} kB, ${veg.plants.length} plants, ${cells.length} cells, ${veg.credit || 'no survey'}`);
  }
  await fetch(url, { method: 'POST', mode: 'no-cors', body: 'END' }); log.push('END'); return log;
}
