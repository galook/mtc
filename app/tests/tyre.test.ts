import { describe, expect, it } from 'vitest';
import { TYRE_120_70, TYRE_160_70, TYRE_180_55, type TyreParams } from '../src/physics/params';
import { tyreForces, type TyreOut } from '../src/physics/tyre';
const o = (): TyreOut => ({ fx: 0, fy: 0, mz: 0, use: 0, muX: 0, muY: 0, kya: 1 });
const f = (t: TyreParams, fz: number, k: number, b: number, g: number, grip: any = null) => ({ ...tyreForces(t, fz, k, b, g, grip, o()) });
const rad = (d: number) => (d * Math.PI) / 180;
const peak = (t: TyreParams, fz: number) => Math.max(...Array.from({ length: 200 }, (_, i) => f(t, fz, i / 200, 0, 0).fx));

// Values read off the graphs in Sharp et al. 2004; tolerances reflect reading a printed plot.
describe('tyre model against the published graphs', () => {
  it('figure 5: longitudinal force, 160/70', () => {
    expect(peak(TYRE_160_70, 3000)).toBeGreaterThan(3200); expect(peak(TYRE_160_70, 3000)).toBeLessThan(3500);
    expect(peak(TYRE_160_70, 2000)).toBeCloseTo(2350, -2); expect(peak(TYRE_160_70, 1000)).toBeCloseTo(1230, -2);
    expect(Math.abs(f(TYRE_160_70, 3000, 1, 0, 0).fx - 2200)).toBeLessThan(150);
  });
  it('figure 13: side force lost under braking, 160/70 at 3 kN', () => {
    expect(Math.abs(f(TYRE_160_70, 3000, 0, rad(-8), 0).fy + 2900)).toBeLessThan(150);
    expect(Math.abs(f(TYRE_160_70, 3000, 0, rad(-5), 0).fy + 2400)).toBeLessThan(200);
    const b = Math.abs(f(TYRE_160_70, 3000, -0.4, rad(-8), 0).fy); console.log('Fy at 40% braking slip, -8deg:', b.toFixed(0)); expect(b).toBeGreaterThan(600); expect(b).toBeLessThan(1300); // plot shows roughly 1000
  });
  it('figure 10: aligning moment of the 120/70 front', () => {
    const at = (fz: number, g: number) => Math.max(...Array.from({ length: 21 }, (_, i) => f(TYRE_120_70, fz, 0, -i / 100, rad(g)).mz));
    console.log('120/70 Mz peak 2.4kN: 0deg', at(2400, 0).toFixed(1), '45deg', at(2400, 45).toFixed(1), '| 3.2kN: 0deg', at(3200, 0).toFixed(1), '45deg', at(3200, 45).toFixed(1));
    expect(Math.abs(at(2400, 45) - 90)).toBeLessThan(15); expect(Math.abs(at(3200, 45) - 125)).toBeLessThan(20);
    expect(Math.abs(at(2400, 0) - 43)).toBeLessThan(12);
  });
  it('figures 7 and 8: camber carries most of the side force', () => {
    for (const t of [TYRE_120_70, TYRE_180_55]) { const s = f(t, 1600, 0, 0, rad(45)).fy; console.log(t.name, 'Fy/Fz at 45deg camber, no slip', (s / 1600).toFixed(2)); expect(s / 1600).toBeGreaterThan(0.4); expect(s / 1600).toBeLessThan(1.2); }
  });
  it('is left/right symmetric', () => { const a = f(TYRE_120_70, 1200, 0.03, 0.05, 0.6), b = f(TYRE_120_70, 1200, 0.03, -0.05, -0.6); expect(a.fy).toBeCloseTo(-b.fy, 6); expect(a.mz).toBeCloseTo(-b.mz, 6); });
  it('honours measured peak and sliding grip', () => {
    for (const g of [{ peak: 1.2, slide: 0.8 }, { peak: 1.01, slide: 0.38 }]) {
      const pk = Math.max(...Array.from({ length: 200 }, (_, i) => f(TYRE_180_55, 1600, i / 200, 0, 0, g).fx)) / 1600, sl = f(TYRE_180_55, 1600, -1, 0, 0, g).fx / -1600;
      console.log('grip', g, '-> peak', pk.toFixed(2), 'locked', sl.toFixed(2));
      expect(Math.abs(pk - g.peak)).toBeLessThan(0.07); expect(Math.abs(sl - g.slide)).toBeLessThan(0.12);
    }
  });
});
