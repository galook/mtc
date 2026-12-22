import { describe, expect, it } from 'vitest';
import { Bike, D } from '../src/physics/bike';
import { gsxr1000 } from '../src/physics/params';
import { LeanController, leanFor } from '../src/physics/rider';
import { FlatSurface } from '../src/physics/surface';

export function run(v: number, deg: number, T: number, grip = { peak: 1.33, slide: 0.8 }, tweak?: (b: Bike, c: LeanController) => void) {
  const b = new Bike(gsxr1000(), new FlatSurface(grip)), c = new LeanController(); b.reset(0, 0, 0, 0, v); tweak?.(b, c);
  let I = 0; const log: { t: number; lean: number; tq: number; ref: number }[] = []; let tq = 0, sumTq = 0, n = 0; const first = { tq: 0, steer: 0 };
  for (let i = 0; i < T * 1000; i++) {
    tq = c.update(b, (deg * Math.PI) / 180, 0.001); const e = v - b.speed; I = Math.max(0, Math.min(0.6, I + e * 0.0004));
    b.step(0.001, { steer: tq, throttle: Math.max(0.021, Math.min(1, I + e * 0.15)), brakeF: 0, brakeR: 0, hang: 0 });
    if (i < 250 && Math.abs(tq) > Math.abs(first.tq)) first.tq = tq; if (i < 120 && Math.abs(b.q[D.steer]) > Math.abs(first.steer)) first.steer = b.q[D.steer];
    if (i % 100 === 0) log.push({ t: i / 1000, lean: (b.lean * 180) / Math.PI, tq, ref: (c.ref * 180) / Math.PI });
    if (i > T * 1000 - 500) { sumTq += tq; n++; }
  }
  return { b, log, tq: sumTq / n, first };
}
describe('turning', () => {
  it('figure 20: steady 30 degree turns', () => {
    const rows: string[] = [];
    for (const v of [8, 15, 30, 50, 70]) {
      const r = run(v, 30, 14), b = r.b, w = Math.abs(b.u[5]);
      rows.push(`${v} m/s lean ${((b.lean * 180) / Math.PI).toFixed(2)} steer ${b.q[D.steer].toFixed(3)} rad, torque ${r.tq.toFixed(1)} Nm | Fy front ${b.front.fy.toFixed(0)} rear ${b.rear.fy.toFixed(0)} | Fz ${b.front.fz.toFixed(0)}/${b.rear.fz.toFixed(0)} | Fx rear ${b.rear.fx.toFixed(0)} | Mz ${b.front.mz.toFixed(1)}/${b.rear.mz.toFixed(1)} | R ${(b.speed / w).toFixed(1)} m, basic lean ${((Math.atan((b.speed * w) / 9.81) * 180) / Math.PI).toFixed(1)}, corrected ${((leanFor(b.speed * w, b.cgHeight) * 180) / Math.PI).toFixed(1)}`);
      expect(Math.abs((b.lean * 180) / Math.PI - 30)).toBeLessThan(0.6);
      // side forces must supply the centripetal force
      expect(Math.abs((Math.abs(b.front.fy + b.rear.fy) + 0) / (b.totalMass * b.speed * w) - 1)).toBeLessThan(0.12);
    }
    console.log(rows.join('\n'));
  });
  it('countersteers into the turn and settles', () => {
    for (const [v, a] of [[8, 38], [12, 45], [20, 45], [30, 45]]) {
      const r = run(v, a, 5, { peak: 1.2, slide: 0.8 }), max = Math.max(...r.log.map((x) => x.lean)), t = r.log.find((x) => x.lean > a * 0.9)?.t;
      console.log(`${v} m/s to ${a} deg: first torque ${r.first.tq.toFixed(0)} Nm, bar turns ${r.first.steer > 0 ? 'left' : 'right'} for a right turn, 90% after ${t}s, overshoot ${(max - a).toFixed(1)}, end ${r.log.at(-1)!.lean.toFixed(1)}  ` + r.log.filter((_, i) => i % 4 === 0).slice(0, 10).map((x) => x.lean.toFixed(0) + '/' + x.tq.toFixed(0)).join(' '));
      expect(r.first.steer).toBeGreaterThan(0); expect(Math.abs(r.log.at(-1)!.lean - a)).toBeLessThan(1.5); expect(max - a).toBeLessThan(5);
    }
  });
});
