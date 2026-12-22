// Try preview time and path stiffness over a spread of bends; report the worst deviation and lean ripple.
import { bend } from '../tests/bend'; import { defaults } from '../src/physics/conditions'; import { Simulation } from '../src/sim';
const cases = [[8, 180], [14, 170], [30, 90], [60, 80], [120, 60]] as const;
for (const tp of [0.25, 0.35, 0.45, 0.55]) for (const wn of [0.8, 1.1, 1.4, 1.8]) {
  const r = cases.map(([R, deg]) => { const { road, at } = bend(R, deg), s = new Simulation(road, (x) => x * 0.06, defaults(), at); s.auto.tp = tp; s.auto.wn = wn; let w = 0, rip = 0, pl = 0, n = 0; for (let i = 0; i < 40000 && !s.finished; i++) { s.tick(0.001); if (s.auto.near.i > s.corner.start - 30) w = Math.max(w, Math.abs(s.auto.near.d)); if (i % 50 === 0) { rip += Math.abs(s.bike.lean - pl); pl = s.bike.lean; n++; } } return s.outcome === 'made it' ? `${w.toFixed(2)}/${((rip * 57.3)).toFixed(0)}` : 'FELL'; });
  console.log(`tp ${tp} wn ${wn}: ${r.join('  ')}`);
}
