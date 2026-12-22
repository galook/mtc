import { cutBends, findCorner, movingAverage, type RoadPath } from './road';

export type Bend = ReturnType<typeof findCorner>;
/** Every real bend along the road, in riding order. Gentle sweeps are left out. The chosen one is always in the list, as the very object given. */
export function bendsOf(p: RoadPath, chosen: Bend): Bend[] {
  const ks = movingAverage(p.k, 4), out: Bend[] = [chosen];
  for (let i = 1; i < p.n - 1; i++) {
    const sg = Math.sign(ks[i]); if (Math.abs(ks[i]) <= 0.0025) continue;
    let e = i; while (e < p.n - 2 && ks[e + 1] * sg > 0.0025) e++;
    const cuts = cutBends(ks, i, e);
    for (let c = 0; c < cuts.length - 1; c++) {
      let top = cuts[c]; for (let j = cuts[c]; j <= cuts[c + 1]; j++) if (Math.abs(ks[j]) > Math.abs(ks[top])) top = j;
      const b = findCorner(p, top, 3); if (b.radius > 110 || b.angle < 0.35) continue;
      if (!out.some((q) => Math.min(q.end, b.end) - Math.max(q.start, b.start) > 0.3 * Math.min(q.end - q.start, b.end - b.start))) out.push(b);
    }
    i = e;
  }
  return out.sort((a, b) => a.start - b.start);
}
