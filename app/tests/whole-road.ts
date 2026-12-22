import { expect } from 'vitest';
import type { Conditions } from '../src/physics/conditions';
import { rideThrough } from '../src/ride/ride';
import { sim, WHOLE } from './roads';
/** Rides every built-in road from one end to the other. Slow, so each kind of weather is a file of its own and they run side by side. */
export function wholeRoads(back: boolean, o: Partial<Conditions>) {
  let metres = 0, seconds = 0; const roads = WHOLE();
  for (let i = 0; i < roads.length; i++) {
    const s = sim(i, back, o, roads), r = rideThrough(s, { c: s.c, extent: 'road' }), name = roads[i].name, off = Math.max(...r.samples.map((q) => Math.abs(q.d))), L = s.line;
    expect.soft(r.outcome, `${name}: ${r.cause} at ${s.station.toFixed(0)} m`).toBe('made it');
    // from near one end, past the chosen bend, to near the other, and never off the end of the road
    expect.soft(s.startIndex, name).toBeLessThanOrEqual(Math.round(135 / s.road.ds)); expect.soft(s.startIndex, name).toBeLessThan(s.corner.start - 20 / s.road.ds); expect.soft(r.samples.at(-1)!.s, name).toBeGreaterThan((s.road.n - 34) * s.road.ds); expect.soft(s.auto.near.i, name).toBeLessThan(s.road.n - 3);
    expect.soft(off, `${name}, metres off the planned line`).toBeLessThan(1.25); const over = Math.max(...r.samples.map((q) => q.v - L.v[Math.min(L.n - 1, Math.round(q.s / s.road.ds))])); expect.soft(over * 3.6, `${name}, km/h too fast`).toBeLessThan(4.5);
    metres += r.samples.at(-1)!.s - r.samples[0].s; seconds += r.time;
  }
  return { metres: metres / roads.length, seconds: seconds / roads.length };
}
