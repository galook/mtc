import type { Simulation } from '../sim';
import { bendsOf, type Bend } from '../world/bends';
import type { Run } from './telemetry';

/** What a ride over the whole road adds to the numbers for the chosen bend. Distances are measured from where that bend starts. */
export interface RoadRun { /** The other bends, for shading in the charts */ others: { x0: number; x1: number }[]; /** Bends ridden to their end, and all of them */ passed: number; bends: number; tightest: string; hardest: string; /** Where a fall happened, empty without one */ where: string; /** Most grip used anywhere on the way [%] */ maxUse: number; time: number }

const known = new WeakMap<object, Bend[]>();
/** The bends of the road a simulation rides, found once per road and chosen bend. */
export const bendsFor = (s: Pick<Simulation, 'road' | 'corner'>) => { let b = known.get(s.corner); if (!b) known.set(s.corner, (b = bendsOf(s.road, s.corner))); return b; };

const side = (b: Bend) => `${b.left ? 'left' : 'right'} bend`;
/** Says where a point is, seen from the chosen bend. */
export function whereabouts(x: number, bends: Bend[], chosen: Bend, ds: number): string {
  const L = (chosen.end - chosen.start) * ds; if (x >= 0 && x <= L) return `${Math.round(x)} m into the chosen bend`;
  const far = x < 0 ? `${Math.round(-x)} m before the chosen one` : `${Math.round(x - L)} m after the chosen one`, at = chosen.start + x / ds, b = bends.find((q) => q !== chosen && at >= q.start && at <= q.end);
  // just past a bend the bike is still upright from it, so a fall there belongs to that bend
  const out = b ?? bends.filter((q) => at > q.end && at <= q.end + 12 / ds).pop(); if (out === chosen) return `${Math.round(x - L)} m after the chosen bend`;
  return b ? `in a ${side(b)} of ${Math.round(b.radius)} m radius, ${far}` : out ? `coming out of a ${side(out)} of ${Math.round(out.radius)} m radius, ${far}` : `between bends, ${far.replace('one', 'bend')}`;
}
export function overRoad(run: Run, s: Pick<Simulation, 'road' | 'corner' | 'startIndex' | 'finishIndex'>): RoadRun {
  const bends = bendsFor(s).filter((b) => b === s.corner || (b.start >= s.startIndex && b.start < s.finishIndex - 5)), ds = s.road.ds, a = s.corner.start, last = run.n ? run.x[run.n - 1] : 0, on = run.outcome === 'made it' ? bends : bends.filter((b) => (b.end - a) * ds <= last), tight = bends.reduce((p, q) => (q.radius < p.radius ? q : p));
  let hi = 0; for (let i = 0; i < run.n; i++) if (Math.max(run.useF[i], run.useR[i]) > Math.max(run.useF[hi], run.useR[hi])) hi = i; const maxUse = run.n ? Math.min(150, Math.max(run.useF[hi], run.useR[hi])) : 0, fell = run.done && !/made it|riding|stopped/.test(run.outcome) && run.n > 0;
  return {
    others: bends.filter((b) => b !== s.corner).map((b) => ({ x0: (b.start - a) * ds, x1: (b.end - a) * ds })), passed: on.length, bends: bends.length, maxUse, time: run.n ? run.t[run.n - 1] : 0,
    tightest: tight === s.corner ? `the chosen one, ${Math.round(tight.radius)} m radius` : `${Math.round(tight.radius)} m radius, ${tight.start < a ? `${Math.round((a - tight.end) * ds)} m before` : `${Math.round((tight.start - s.corner.end) * ds)} m after`} the chosen one`,
    hardest: run.n ? `${maxUse > 104 ? 'all of the grip' : `${Math.round(maxUse)}%`}, ${whereabouts(run.x[hi], bends, s.corner, ds)}` : '', where: fell ? `This was ${whereabouts(last, bends, s.corner, ds)}.` : '',
  };
}
/** Stretch of road the charts show: around the chosen bend, or around the fall when the ride ended before or after that stretch. */
export function stretch(run: Run): [number, number] {
  const a = -80, b = Math.max(60, Math.ceil((run.bend + 40) / 10) * 10), end = run.n ? run.x[run.n - 1] : 0; if (!run.road?.where || (end > a + 20 && end < b)) return [a, b];
  const e = Math.ceil((end + 30) / 10) * 10; return [e - (b - a), e];
}
