// bun tools/tune.ts <speed>: search lean-controller gains for one speed.
import { Bike, D } from '../src/physics/bike';
import { r1200gs } from '../src/physics/params';
import { LeanController } from '../src/physics/rider';
import { FlatSurface } from '../src/physics/surface';
const v = Number(process.argv[2]), t0 = Date.now(), budget = 32000;
function cost(g: [number, number, number]): number {
  let J = 0;
  for (const deg of v > 45 ? [15, 35] : v < 5 ? [6, 14] : v < 7 ? [10, 24] : v < 10 ? [18, 36] : [18, 41]) {
    const b = new Bike(r1200gs(), new FlatSurface({ peak: 1.2, slide: 0.8 })), c = new LeanController(); c.fixed = g; b.reset(0, 0, 0, 0, v);
    let I = 0.05, st = 0, st2 = 0, n = 0; const tgt = (deg * Math.PI) / 180;
    for (let i = 0; i < 4500; i++) {
      const tq = c.update(b, i < 3000 ? tgt : tgt * 0.4, 0.001), e = v - b.speed; I = Math.max(0, Math.min(0.6, I + e * 0.0004));
      if (i === 2000) b.u[3] += 0.25; // gust-like kick in roll rate
      b.step(0.001, { steer: tq, throttle: Math.max(0, Math.min(1, I + 0.12 + e * 0.15)), brakeF: 0, brakeR: 0, hang: 0 });
      const err = b.lean - c.ref; J += err * err * 4 + 2e-9 * tq * tq * 1; J += b.q[D.steer] ** 2 * 0 + (b.u[D.steer] ** 2) * 0.004;
      if (!Number.isFinite(err) || Math.abs(b.lean) > 1.35) return 1e6 + (4500 - i);
      if (i > 1400 && i < 2000) { st += b.u[D.steer]; st2 += b.u[D.steer] ** 2; n++; }
    }
    J += Math.sqrt(st2 / n) * 60;
  }
  return J;
}
let best: [number, number, number] = [150, 45, 260], bJ = cost(best);
for (const s of [[60, 20, 100], [90, 30, 200], [220, 30, 200], [300, 50, 400], [120, 12, 150], [400, 70, 600], [200, 15, 200], [40, 8, 60], [200, 120, 300], [350, 120, 500], [120, 100, 150], [80, 60, 200]] as [number, number, number][]) { const j = cost(s); if (j < bJ) { bJ = j; best = s; } }
let step = 0.35; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
let fails = 0; while (step > 0.03 && Date.now() - t0 < budget) { const c = best.map((x, i) => Math.min([700, 170, 1000][i], x * Math.exp(step * rnd() * 1.5))) as [number, number, number]; const j = cost(c); if (j < bJ) { bJ = j; best = c; fails = 0; } else if (++fails > 14) { step *= 0.6; fails = 0; } }
console.log(`[${v}, ${best.map((x) => Math.round(x)).join(', ')}], // cost ${bJ.toFixed(2)} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
