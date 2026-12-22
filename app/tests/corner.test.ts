import { describe, expect, it } from 'vitest';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Simulation } from '../src/sim';
import { findCorner } from '../src/world/road';
import { bend } from './bend';
function ride(o: Partial<Conditions>, R = 14, deg = 170, left = true, T = 45) {
  const { road, at } = bend(R, deg, left), sim = new Simulation(road, (x) => x * 0.06, { ...defaults(), ...o }, at);
  let worst = 0, off = 0; for (let i = 0; i < T * 1000 && !sim.finished; i++) { sim.tick(0.001); const l = sim.line, n = sim.auto.near; if (!sim.down && n.i > sim.startIndex + 8) worst = Math.max(worst, Math.abs(n.d)); if (!sim.bike.front.onRoad) off++; }
  const ap = sim.samples.filter((s) => s.s > sim.corner.start && s.s < sim.corner.end), v = Math.min(...ap.map((s) => s.v)) * 3.6;
  const txt = `${sim.outcome} | R~${sim.corner.radius.toFixed(1)} ${((sim.corner.angle * 180) / Math.PI).toFixed(0)}deg, slowest ${v.toFixed(0)} km/h, max lean ${((sim.maxLean * 180) / Math.PI).toFixed(0)}, off line ${worst.toFixed(2)} m, t ${sim.time.toFixed(1)} ${sim.cause}`;
  return { sim, worst, txt };
}
describe('riding a corner', () => {
  it('makes normal corners in both directions', () => {
    for (const [R, deg, left] of [[14, 170, true], [14, 170, false], [8, 180, true], [30, 90, false], [60, 80, true]] as const) { const r = ride({}, R, deg, left); console.log(`R${R} ${left ? 'left' : 'right'}: ${r.txt}`); expect(r.sim.outcome).toBe('made it'); expect(r.worst).toBeLessThan(0.9); }
  });
  it('responds to conditions the way it should', () => {
    const rows: string[] = []; const f = (n: string, o: Partial<Conditions>) => { const r = ride(o, 20, 150); rows.push(`${n}: ${r.txt}`); return r.sim.outcome; };
    const a = f('45 km/h dry', { cornerSpeed: 45 }), b = f('60 km/h dry', { cornerSpeed: 60 }), c = f('40 km/h, 0.5 mm water', { cornerSpeed: 40, water: 0.5 }), d = f('40 km/h wet cobbles', { cornerSpeed: 40, water: 0.5, surface: 'sett' }), e = f('oil at apex', { cornerSpeed: 45, patches: [{ s: 195, d: -1.5, length: 5, width: 3, material: 'oil' }] }), g = f('75 km/h dry', { cornerSpeed: 75 });
    console.log(rows.join('\n')); expect(a).toBe('made it'); expect(c).toBe('made it'); expect(d).not.toBe('made it'); expect(e).not.toBe('made it'); expect(g).not.toBe('made it'); void b;
    // the speed at which each surface gives up, for a 20 m bend
    const lim = (o: Partial<Conditions>) => { let v = 26; while (v < 90 && ride({ ...o, cornerSpeed: v + 2 }, 20, 150).sim.outcome === 'made it') v += 2; return v; };
    const L = { dry: lim({}), 'dry, warm tyres': lim({ tyreT: 65 }), wet: lim({ water: 0.5 }), 'cold tyres 5C': lim({ tyreT: 5 }), 'dry cobbles': lim({ surface: 'sett' }), 'wet cobbles': lim({ surface: 'sett', water: 0.5 }), 'gravel': lim({ surface: 'gravel' }), 'dry, hanging off': lim({ hang: 0.2 }) };
    console.log('highest speed that works in a 20 m bend [km/h]:', JSON.stringify(L)); expect(L.dry).toBeGreaterThan(L.wet); expect(L.wet).toBeGreaterThan(L['wet cobbles']); expect(L['cold tyres 5C']).toBeLessThan(L.dry);
  });
  it('is fast enough for real time', () => { const { road, at } = bend(14, 170), s = new Simulation(road, () => 0, defaults(), at), t = performance.now(); for (let i = 0; i < 6000; i++) s.tick(0.001); const ms = performance.now() - t; console.log(`6 s simulated in ${ms.toFixed(0)} ms`); expect(ms).toBeLessThan(3000); });
  it('finds the corner', () => { const { road, at } = bend(14, 170), c = findCorner(road, at + 15); expect(Math.abs(c.radius - 14)).toBeLessThan(2.5); });
});
