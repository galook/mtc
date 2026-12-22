import type { Line } from '../physics/autopilot';
import type { Conditions } from '../physics/conditions';
import type { Extent, Outcome, Sample, Simulation } from '../sim';
import type { Wreck } from './wreck';

/** What to ride: patches in `c` are measured along the road, as in `Simulation.c`. */
export interface Ask { c: Conditions; extent: Extent }
/** A computer ride from start to finish. `t` in the samples counts from 0, 60 samples a second. */
export interface Ridden {
  extent: Extent; samples: Sample[]; outcome: Outcome; cause: string; down: boolean; time: number; crashAt: number; settledAt: number; maxLean: number; apexSpeed: number;
  startIndex: number; finishIndex: number; tail: number; line: Line; /** What came off and flew about, null without a fall */ wreck: Pick<Wreck, 'bursts' | 'shards' | 'bodies'> | null;
}

/** The computer's ride, up to a few seconds past the finish, or until everything lies still after a fall. Hands back control every `slice` of a simulated second. */
export function* riding(s: Simulation, slice = 1): Generator<void, void> {
  const cap = s.extent === 'road' ? 240 : 60; let after = 0, next = slice;
  while (s.down ? s.settledAt < 0 : s.time < cap && after < (s.outcome === 'made it' ? s.tail : 2.5)) { s.tick(0.001); if (s.finished) after += 0.001; if (s.time >= next) { next += slice; yield; } }
}
/** Puts new conditions into a simulation and sets it back to the start of a computer ride. */
export function ready(s: Simulation, a: Ask) { s.c = a.c; s.surface.c = a.c; s.mode = 'auto'; s.extent = a.extent; s.reset(); }
export const ridden = (s: Simulation): Ridden => ({
  extent: s.extent, samples: s.samples, outcome: s.outcome, cause: s.cause, down: s.down, time: s.time, crashAt: s.crashAt, settledAt: s.settledAt, maxLean: s.maxLean, apexSpeed: s.apexSpeed,
  startIndex: s.startIndex, finishIndex: s.finishIndex, tail: s.tail, line: s.line, wreck: s.wreck && { bursts: s.wreck.bursts, shards: s.wreck.shards, bodies: s.wreck.bodies },
});
/** The whole thing at once, for tests and tools. */
export function rideThrough(s: Simulation, a: Ask): Ridden { ready(s, a); for (const _ of riding(s)) { /* nobody is waiting */ } return ridden(s); }
