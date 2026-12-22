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
  private worker: Worker; private next = 1; private open = new Map<number, { lane: Lane; done: (r: Ridden | null) => void; fail: (e: Error) => void }>(); private ground: Ground | null = null; private sim: Simulation | null = null; private solids: unknown = null;
  constructor(make: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })) {
    this.worker = make();
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => { const { id, ride, error } = e.data, q = this.open.get(id); if (!q) return; this.open.delete(id); if (error) q.fail(new Error(error)); else q.done(ride); };
    this.worker.onerror = (e) => { const all = [...this.open.values()]; this.open.clear(); for (const q of all) q.fail(new Error(e.message || 'The ride could not be worked out.')); };
  }
  private tell(m: ToWorker) { this.worker.postMessage(m); }
  /** Which road, in which direction, on which ground. Anything still under way for the old one is dropped. */
  on(sim: Simulation, g: Ground) {
    if (this.sim === sim && this.ground === g && this.solids === sim.solids) return;
    if (this.ground !== g || this.solids !== sim.solids) { const { half, step, n, data } = g.raster; this.tell({ land: { road: g.road, side: g.sides.roads, half: g.half, raster: { half, step, n, data }, solids: { ...sim.solids } } }); this.ground = g; this.solids = sim.solids; }
    this.tell({ course: { road: sim.road, cornerAt: sim.cornerAt } }); this.sim = sim; for (const lane of ['ride', 'ghost'] as const) this.forget(lane);
  }
  private forget(lane: Lane) { for (const [id, q] of this.open) if (q.lane === lane) { this.open.delete(id); q.done(null); } }
  ride(lane: Lane, ask: Ask): Promise<Ridden | null> { this.forget(lane); const id = this.next++; return new Promise((done, fail) => { this.open.set(id, { lane, done, fail }); this.tell({ id, lane, ask }); }); }
  /** Stop working on a lane, when nobody wants its ride any more. */
  drop(lane: Lane) { if (![...this.open.values()].some((q) => q.lane === lane)) return; this.forget(lane); this.tell({ drop: lane }); }
}
