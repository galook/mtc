import type { Simulation } from '../sim';
import type { Ground } from '../world/ground';
import type { Ask, Ridden } from './ride';
import type { FromWorker, ToWorker } from './desk';
export type { Ask, Ridden } from './ride';

/** 'ride' is the computer's ride on screen, 'ghost' one to compare with. */
export type Lane = 'ride' | 'ghost';
/**
 * Computer rides worked out beside the page, so the picture never waits for them. Each lane has one ride
 * under way: asking again overtakes it, and the overtaken one resolves to null.
 */
export class Rides {
  private worker: Worker | null; private failed = 0; private next = 1; private open = new Map<number, { lane: Lane; done: (r: Ridden | null) => void; fail: (e: Error) => void }>(); private ground: Ground | null = null; private sim: Simulation | null = null; private solids: unknown = null; private land: ToWorker | null = null; private course: ToWorker | null = null;
  constructor(private make: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })) { this.worker = this.start(); }
  private start(): Worker | null {
    let w: Worker; try { w = this.make(); } catch (e) { console.error(e); this.failed = 2; return null; }
    w.onmessage = (e: MessageEvent<FromWorker>) => { this.failed = 0; const { id, ride, error } = e.data, q = this.open.get(id); if (!q) return; this.open.delete(id); if (error) q.fail(new Error(error)); else q.done(ride); };
    // It may not even have loaded, for example because a new version of the page went live. That says so only once, perhaps before anybody asked for a ride, and a worker like that never answers.
    w.onerror = (e) => { if (this.worker !== w) return; this.failed++; this.worker = null; w.terminate(); const all = [...this.open.values()]; this.open.clear(); for (const q of all) q.fail(new Error(e.message || 'ride not worked out')); };
    return w;
  }
  /** A worker that broke is replaced once. Without one, asking for a ride fails at once and the page works it out itself. */
  private tell(m: ToWorker) { if (!this.worker && this.failed < 2 && (this.worker = this.start())) for (const x of [this.land, this.course]) if (x && x !== m) this.worker.postMessage(x); this.worker?.postMessage(m); }
  /** Which road, in which direction, on which ground. Anything still under way for the old one is dropped. */
  on(sim: Simulation, g: Ground) {
    if (this.sim === sim && this.ground === g && this.solids === sim.solids) return;
    if (this.ground !== g || this.solids !== sim.solids) { const { half, step, n, data } = g.raster; this.course = null; this.tell((this.land = { land: { road: g.road, side: g.sides.roads, half: g.half, raster: { half, step, n, data }, solids: { ...sim.solids } } })); this.ground = g; this.solids = sim.solids; }
    this.tell((this.course = { course: { road: sim.road, cornerAt: sim.cornerAt } })); this.sim = sim; for (const lane of ['ride', 'ghost'] as const) this.forget(lane);
  }
  private forget(lane: Lane) { for (const [id, q] of this.open) if (q.lane === lane) { this.open.delete(id); q.done(null); } }
  ride(lane: Lane, ask: Ask): Promise<Ridden | null> { this.forget(lane); const id = this.next++; return new Promise((done, fail) => { this.open.set(id, { lane, done, fail }); this.tell({ id, lane, ask }); if (!this.worker) { this.open.delete(id); fail(new Error('no worker')); } }); }
  /** Stop working on a lane, when nobody wants its ride any more. */
  drop(lane: Lane) { if (![...this.open.values()].some((q) => q.lane === lane)) return; this.forget(lane); this.tell({ drop: lane }); }
}
