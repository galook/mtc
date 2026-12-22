import { Simulation } from '../sim';
import { Ground, Raster } from '../world/ground';
import type { RoadPath } from '../world/road';
import { ready, ridden, riding, type Ask, type Ridden } from './ride';
import { Solids } from './solids';

/** The land around a bend: only what decides how high the ground is and what stands in the way. */
export interface Land { road: RoadPath; side: RoadPath[]; half: number; raster: { half: number; step: number; n: number; data: Float32Array }; solids: object }
/** The road in the direction it is ridden. */
export interface Course { road: RoadPath; cornerAt: number }
export type ToWorker = { land: Land } | { course: Course } | { id: number; lane: string; ask: Ask } | { drop: string };
export interface FromWorker { id: number; ride: Ridden | null; error?: string }

/** Rides one after another, the newest request of each lane only. Looks for news every 40 ms or so, so an overtaken ride stops almost at once. */
export class Desk {
  private land: Land | null = null; private ground: Ground | null = null; private course: Course | null = null; private sim: Simulation | null = null;
  private queue: { id: number; lane: string; ask: Ask }[] = []; private busy = false;
  constructor(private send: (m: FromWorker) => void, private pause: () => Promise<void>) {}
  take(m: ToWorker) {
    if ('land' in m) { this.land = m.land; this.ground = null; this.course = this.sim = null; this.queue = []; }
    else if ('course' in m) { this.course = m.course; this.sim = null; this.queue = []; }
    else if ('drop' in m) this.queue = this.queue.filter((q) => q.lane !== m.drop);
    else { this.queue = [...this.queue.filter((q) => q.lane !== m.lane), m]; void this.work(); }
  }
  private make(): Simulation {
    const land = this.land!, at = this.course!;
    if (!this.ground) {
      // The same class works out the heights as on the page. Its survey grid is copied over instead of read from map tiles again.
      const g = (this.ground = new Ground({ bestRes: 99, height: () => 0 } as any, land.road, land.side, land.half)); g.raster = Object.assign(Object.create(Raster.prototype) as Raster, land.raster);
    }
    const s = new Simulation(at.road, this.ground.base, this.queue[0].ask.c, at.cornerAt); s.solids = Object.assign(new Solids(), land.solids); return s;
  }
  private async work() {
    if (this.busy) return; this.busy = true;
    while (this.queue.length) {
      const job = this.queue[0]; let ride: Ridden | null = null, error: string | undefined;
      try {
        const s = (this.sim ??= this.make()); ready(s, job.ask); let kept = true, seen = performance.now();
        for (const _ of riding(s)) { if (performance.now() - seen < 40) continue; await this.pause(); seen = performance.now(); if (!this.queue.includes(job)) { kept = false; break; } }
        if (kept) ride = ridden(s);
      } catch (e) { error = e instanceof Error ? e.message : String(e); }
      this.queue = this.queue.filter((q) => q !== job); if (ride || error) this.send({ id: job.id, ride, error });
    }
    this.busy = false;
  }
}
