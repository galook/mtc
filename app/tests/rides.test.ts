import { describe, expect, it } from 'vitest';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Desk, type ToWorker } from '../src/ride/desk';
import { rideThrough } from '../src/ride/ride';
import { Rides } from '../src/ride/rides';
import { Solids } from '../src/ride/solids';
import { Simulation } from '../src/sim';
import { Ground } from '../src/world/ground';
import { nearest, reversed } from '../src/world/road';
import { ROADS } from './roads';

/** A worker in the same thread. Messages are copied and arrive later, as they do between real threads. */
class NearWorker {
  onmessage: ((e: MessageEvent) => void) | null = null; onerror: ((e: ErrorEvent) => void) | null = null; asked = 0; deaf = false;
  /** What a browser does when the file is gone or the program in it falls over. */ break() { this.deaf = true; this.onerror?.({ message: '' } as ErrorEvent); }
  terminate() { this.deaf = true; }
  private desk = new Desk((m) => { const d = structuredClone(m); setTimeout(() => { if (!this.deaf) this.onmessage?.({ data: d } as MessageEvent); }); }, () => new Promise((r) => setTimeout(r)));
  postMessage(m: ToWorker) { if ('ask' in m) this.asked++; if (this.deaf) return; const d = structuredClone(m); setTimeout(() => this.desk.take(d)); }
}
/** A place as the page has it: ground from a survey grid, and stones beside the road. */
function page(i: number, back = false) {
  const q = ROADS[i], cx = q.road.x[q.at], cy = q.road.y[q.at], base = { ...q.road, x: q.road.x.map((v) => v - cx), y: q.road.y.map((v) => v - cy) }, o = { i: 0, t: 0, d: 0, dist: 0 }; let last = -1;
  const g = new Ground({ bestRes: 2, height: (x: number, y: number) => { const n = nearest(base, x, y, last, o, 60); last = n.i; return base.z[n.i] + Math.sin(x / 7) * 0.3; } } as any, base, [], 300), road = back ? reversed(base) : base, s = new Simulation(road, g.base, { ...defaults(), surface: q.surface }, back ? road.n - 1 - q.at : q.at);
  s.solids = new Solids(); for (let k = 20; k < road.n - 20; k += 3) { const d = road.hw[k] + 1, x = road.x[k] - Math.sin(road.hdg[k]) * d, y = road.y[k] + Math.cos(road.hdg[k]) * d; s.solids.add({ x0: x, y0: y, x1: x + 0.3, y1: y, z: road.z[k], top: 0.6, r: 0.2, nx: 0, ny: 0, what: 'stone' }); } return { s, g };
}
const make = () => { const w = new NearWorker(); return { w, rides: new Rides(() => w as unknown as Worker) }; }, at = (n: string) => ROADS.findIndex((q) => q.name === n);

describe('rides worked out in a worker', () => {
  it('are the same as on the page, down to the last bit, falls included', async () => {
    const { s, g } = page(at('Furka Pass 1')), { rides } = make(); rides.on(s, g);
    for (const o of [{}, { cornerSpeed: 75 }] as Partial<Conditions>[]) {
      const c = { ...defaults(), ...o }; s.c = c; s.surface.c = c; s.mode = 'auto'; s.reset(); let tail = 0; while (s.down ? s.settledAt < 0 : s.time < 60 && tail < 2.5) { s.tick(0.001); if (s.finished) tail += 0.001; } // how the page did it
      const r = (await rides.ride('ride', { c, extent: 'bend' }))!; expect(r.outcome === 'made it').toBe(!o.cornerSpeed); expect(r.outcome).toBe(s.outcome); expect(r.cause).toBe(s.cause); expect(r.samples.length).toBe(s.samples.length); expect(r.samples).toEqual(s.samples); expect(r.wreck?.shards).toEqual(s.wreck?.shards); expect(r.time).toBe(s.time);
      const t = page(at('Furka Pass 1')).s; t.adopt(r); expect(t.finished).toBe(true); expect(t.wreck?.lost).toBe(s.wreck?.lost); expect(t.corner).toEqual(s.corner);
    }
  });
  it('come out the same every time, whatever was ridden before', () => {
    const { s } = page(at('Furka Pass 2')), c = { ...defaults(), gust: 0.8, windSpeed: 40 }, a = rideThrough(s, { c, extent: 'bend' }).samples; rideThrough(s, { c: { ...c, water: 1 }, extent: 'road' }); expect(rideThrough(s, { c, extent: 'bend' }).samples).toEqual(a);
  });
  it('are dropped when a newer change has overtaken them', async () => {
    const { s, g } = page(at('Furka Pass 1')), { w, rides } = make(); rides.on(s, g); const got: string[] = [], ask = (T: number) => rides.ride('ride', { c: { ...defaults(), tyreT: T }, extent: 'bend' }).then((r) => { got.push(`${T}: ${r ? 'ridden' : 'dropped'}`); return r; });
    const a = ask(20), b = ask(30), ghost = rides.ride('ghost', { c: defaults(), extent: 'bend' }), c = ask(40); expect(await a).toBeNull(); expect(await b).toBeNull(); const r = await c, h = await ghost; expect(got).toEqual(['20: dropped', '30: dropped', '40: ridden']); expect(w.asked).toBe(4); expect(h?.outcome).toBe('made it');
    s.c = { ...defaults(), tyreT: 40 }; expect(r!.samples).toEqual(rideThrough(s, { c: s.c, extent: 'bend' }).samples);
  });
  it('go on in a new worker when the old one breaks, on the same road', async () => {
    const { s, g } = page(at('Furka Pass 1')), all: NearWorker[] = [], rides = new Rides(() => { const w = new NearWorker(); all.push(w); return w as unknown as Worker; }), ask = { c: defaults(), extent: 'bend' as const }; rides.on(s, g);
    const lost = rides.ride('ride', ask); all[0].break(); await expect(lost).rejects.toThrow(); rides.on(s, g); expect((await rides.ride('ride', ask))!.samples).toEqual(rideThrough(s, ask).samples); expect(all).toHaveLength(2);
  });
  it('fail at once when no worker ever loads, instead of leaving the page waiting', async () => {
    const { s, g } = page(at('Furka Pass 1')), all: NearWorker[] = [], rides = new Rides(() => { const w = new NearWorker(); w.deaf = true; all.push(w); return w as unknown as Worker; }), ask = { c: defaults(), extent: 'bend' as const };
    all[0].break(); /* before anybody asked */ rides.on(s, g); all[1].break(); for (let i = 0; i < 3; i++) await expect(rides.ride('ride', ask)).rejects.toThrow(); expect(all).toHaveLength(2);
    const none = new Rides(() => { throw new Error('not allowed'); }); none.on(s, g); await expect(none.ride('ride', ask)).rejects.toThrow();
  });
  it('are dropped when the road is turned round, and the next one goes the other way', async () => {
    const one = page(at('Furka Pass 1')), two = page(at('Furka Pass 1'), true), { rides } = make(); rides.on(one.s, one.g); const a = rides.ride('ride', { c: defaults(), extent: 'bend' }); two.s.solids = one.s.solids; rides.on(two.s, one.g); const b = rides.ride('ride', { c: defaults(), extent: 'bend' });
    expect(await a).toBeNull(); expect((await b)!.samples[0].pose[0]).toBe(rideThrough(new Simulation(two.s.road, one.g.base, defaults(), two.s.cornerAt), { c: defaults(), extent: 'bend' }).samples[0].pose[0]);
  });
});
