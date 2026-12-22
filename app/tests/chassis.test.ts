import { describe, expect, it } from 'vitest';
import { Bike, D } from '../src/physics/bike';
import { gsxr1000 } from '../src/physics/params';
import { FlatSurface } from '../src/physics/surface';
const idle = { steer: 0, throttle: 0.0, brakeF: 0, brakeR: 0, hang: 0 };
describe('chassis', () => {
  it('figure 17: rear spring length against hub travel', () => {
    const b = new Bike(gsxr1000(), new FlatSurface()), arm = Math.hypot(0.549, 0.3608 - 0.297);
    const slope = (b.linkage(-0.05) - b.linkage(0.05)) / (2 * 0.05 * arm);
    console.log('spring length', b.linkage(0).toFixed(4), 'dl/dhub', slope.toFixed(3));
    expect(b.linkage(0)).toBeCloseTo(0.3135, 3); expect(Math.abs(slope - 0.6)).toBeLessThan(0.06);
  });
  it('conserves energy while tumbling through the air', () => {
    const b = new Bike(gsxr1000(), new FlatSurface()); b.dissipation = false; b.reset(0, 0, 100, 0.3, 20);
    b.u[3] = 1.5; b.u[4] = -0.8; b.u[5] = 1.1; b.u[D.steer] = 0.6; b.u[D.swing] = 0.3; b.u[D.rider] = 0.5; b.p.drive.powerW = 0; b.riderOn = false;
    const e0 = b.energy(); const ke = 0.5 * b.totalMass * 400; let worst = 0;
    for (let i = 0; i < 4000; i++) { b.step(0.0005, idle); if (i % 100 === 0) worst = Math.max(worst, Math.abs(b.energy() - e0)); }
    console.log('energy drift', worst.toFixed(2), 'J of', ke.toFixed(0), 'J kinetic'); expect(worst / ke).toBeLessThan(2e-3);
  });
  it('sits still at the measured static pose', () => {
    const b = new Bike(gsxr1000(), new FlatSurface()); b.reset(0, 0, 0, 0, 15);
    for (let i = 0; i < 1500; i++) b.step(0.001, { ...idle, throttle: 0.03 });
    console.log('loads F/R', b.front.fz.toFixed(0), b.rear.fz.toFixed(0), 'fork', (b.q[D.fork] * 1000).toFixed(1), 'mm swing', b.q[D.swing].toFixed(4), 'mass', b.totalMass.toFixed(1), 'cg', b.cgHeight.toFixed(3));
    expect(Math.abs(b.front.fz + b.rear.fz - b.totalMass * 9.81)).toBeLessThan(30); expect(Math.abs(b.q[D.fork])).toBeLessThan(0.006); expect(Math.abs(b.lean)).toBeLessThan(1e-6);
  });
});
