import { describe, expect, it } from 'vitest';
import { Bike, D } from '../src/physics/bike';
import { r1200gs } from '../src/physics/params';
import { LeanController } from '../src/physics/rider';
import { FlatSurface } from '../src/physics/surface';
import { modes } from './stability.test';
const deg = 180 / Math.PI, none = { steer: 0, throttle: 0, brakeF: 0, brakeR: 0, hang: 0 };
/** Hold a speed and lean until things settle. */
function hold(v: number, lean: number, T: number, peak = 1.2) {
  const b = new Bike(r1200gs(), new FlatSurface({ peak, slide: 0.8 })), c = new LeanController(); b.reset(0, 0, 0, 0, v); let I = 0.1, mx = 0, scr = 0, kind = '', tq = 0; const first: Record<string, number> = {};
  for (let i = 0; i < T * 1000; i++) { const e = v - b.speed; I = Math.max(0, Math.min(1, I + e * 0.0004)); tq = c.update(b, lean / deg, 0.001); b.step(0.001, { ...none, steer: tq, throttle: Math.max(0, Math.min(1, I + e * 0.15)) }); mx = Math.max(mx, b.lean * deg); if (b.scrapeKind && b.scrape > 20) first[b.scrapeKind] ??= b.lean * deg; if (b.scrape > scr) { scr = b.scrape; kind = b.scrapeKind!; } }
  return { b, mx, scr, kind, tq, first };
}
describe('R 1200 GS', () => {
  it('has the published weight and geometry and sits level', () => {
    const p = r1200gs(), t = p.p.fAxle, ax = p.p.steer, s = Math.sin(p.rake), c = Math.cos(p.rake), ground = ax[0] + ax[1] * (s / c), b = new Bike(p, new FlatSurface()); console.log('castor', ((ground - t[0]) * 1000).toFixed(1), 'mm'); expect(Math.abs((ground - t[0]) * 1000 - 99.6)).toBeLessThan(2.5);
    b.reset(0, 0, 0, 0, 15); let I = 0.1; for (let i = 0; i < 2500; i++) { const e = 15 - b.speed; I += e * 0.0004; b.step(0.001, { ...none, throttle: Math.max(0, I + e * 0.15) }); }
    console.log(`mass ${b.totalMass.toFixed(1)} kg, CG ${b.cgHeight.toFixed(3)} m, loads ${b.front.fz.toFixed(0)}/${b.rear.fz.toFixed(0)} N, fork ${(b.q[D.fork] * 1000).toFixed(1)} mm, swingarm ${(b.q[D.swing] * deg).toFixed(2)} deg, gear ${b.gear}, ${b.rpm.toFixed(0)} rpm`);
    expect(b.totalMass).toBeCloseTo(310, 1); expect(Math.abs(b.q[D.fork])).toBeLessThan(0.012); expect(Math.abs(b.q[D.swing])).toBeLessThan(0.03); expect(Math.abs(b.lean)).toBeLessThan(1e-6);
  });
  it('conserves energy in free flight', () => {
    const b = new Bike(r1200gs(), new FlatSurface()); b.dissipation = false; b.reset(0, 0, 100, 0.3, 20); b.u[3] = 1.5; b.u[4] = -0.8; b.u[5] = 1.1; b.u[D.steer] = 0.6; b.u[D.swing] = 0.3; b.u[D.rider] = 0.5; b.riderOn = false; b.p.shaft!.drag = [0, 0];
    const e0 = b.energy(), ke = 0.5 * b.totalMass * 400; let w = 0; for (let i = 0; i < 4000; i++) { b.step(0.0005, none); if (i % 100 === 0) w = Math.max(w, Math.abs(b.energy() - e0)); } console.log('energy drift', w.toFixed(1), 'of', ke.toFixed(0), 'J'); expect(w / ke).toBeLessThan(2e-3);
  });
  it('dives less under braking than the same bike with a telescopic fork', () => {
    const dive = (tele: boolean) => { const p = r1200gs(); if (!tele) p.slide = undefined; const b = new Bike(p, new FlatSurface({ peak: 1.2, slide: 0.8 })); b.reset(0, 0, 0, 0, 25); for (let i = 0; i < 300; i++) b.step(0.001, { ...none, throttle: 0.1 }); const f0 = b.q[D.fork], v0 = b.speed; for (let i = 0; i < 900; i++) b.step(0.001, { ...none, brakeF: 0.42 }); return [(b.q[D.fork] - f0) * 1000, (v0 - b.speed) / 0.9 / 9.81]; };
    const a = dive(true), b = dive(false); console.log(`dive ${a[0].toFixed(0)} mm at ${a[1].toFixed(2)} g with Telelever, ${b[0].toFixed(0)} mm at ${b[1].toFixed(2)} g telescopic`); expect(a[0]).toBeLessThan(b[0] * 0.7); expect(a[0]).toBeGreaterThan(5);
  });
  it('is stable on the straight at road speeds', () => {
    const rows = [6, 10, 20, 30, 40, 55].map((v) => { const m = modes(v, 0.001, r1200gs), w = m.filter((x) => x.im > 0.5 && x.re > -14).sort((a, b) => a.im - b.im); return { v, worst: Math.max(...w.map((x) => x.re)), t: w.map((x) => `${x.re.toFixed(1)}+${x.im.toFixed(1)}i`).join('  ') }; }); console.log(rows.map((r) => `${r.v} m/s: ${r.t}`).join('\n')); for (const r of rows) if (r.v >= 10 && r.v <= 40) expect(r.worst).toBeLessThan(0.2);
  });
  it('touches down pegs first, then cylinders', () => {
    const rows = [40, 45, 52].map((l) => ({ l, ...hold(13, l, 5) })); console.log(rows.map((r) => `${r.l} deg: held ${(r.b.lean * deg).toFixed(1)}, max ${r.mx.toFixed(1)}, touching ${r.kind || 'nothing'} ${r.scr.toFixed(0)} N, first contact ${JSON.stringify(r.first, (_, x) => (typeof x === 'number' ? +x.toFixed(1) : x))}`).join('\n')); expect(rows[0].scr).toBe(0); expect(rows[1].kind).toBe('peg'); const f = rows[2].first; expect(f.peg).toBeGreaterThan(43); expect(f.peg).toBeLessThan(49); expect(f.case).toBeGreaterThan(f.peg);
  });
  it('steers and settles at every speed', () => { for (const [v, l] of [[6, 25], [8, 35], [12, 40], [20, 40], [30, 40]]) { const r = hold(v, l, v < 7 ? 9 : 5); console.log(`${v} m/s: ${(r.b.lean * deg).toFixed(1)} of ${l} deg, overshoot ${(r.mx - l).toFixed(1)}, bar ${r.tq.toFixed(1)} Nm`); expect(Math.abs(r.b.lean * deg - l)).toBeLessThan(1.5); expect(r.mx - l).toBeLessThan(5); } });
});
