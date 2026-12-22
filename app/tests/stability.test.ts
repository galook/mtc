import { EVD, Matrix } from 'ml-matrix';
import { describe, expect, it } from 'vitest';
import { Bike } from '../src/physics/bike';
import { gsxr1000, type BikeParams } from '../src/physics/params';
import { FlatSurface } from '../src/physics/surface';

/** Linearise one time step about steady straight running and return continuous eigenvalues. */
export function modes(v: number, dt = 0.001, make: () => BikeParams = gsxr1000) {
  const b = new Bike(make(), new FlatSurface({ peak: 1.33, slide: 0.8 })); b.tc = b.abs = false; b.reset(0, 0, 0, 0, v);
  let thr = 0; for (let i = 0; i < 4000; i++) { thr = Math.max(0.021, Math.min(1, thr + (v - b.u[0]) * 0.002)); b.step(dt, { steer: 0, throttle: thr + (v - b.u[0]) * 0.2, brakeF: 0, brakeR: 0, hang: 0 }); }
  const c = { steer: 0, throttle: thr, brakeF: 0, brakeR: 0, hang: 0 };
  const s = { pos: b.pos.slice(), quat: b.quat.slice(), q: b.q.slice(), u: b.u.slice(), lag: b.lag.slice() };
  const n = 1 + 3 + 5 + 13 + 4 + 0, qi = [6, 7, 8, 10, 12]; // z, rotations, joints (not wheel spin angle), velocities, lags
  const set = (d: Float64Array | null) => {
    b.pos.set(s.pos); b.quat.set(s.quat); b.q.set(s.q); b.u.set(s.u); b.lag.set(s.lag); b.front.contact = [0, 0, 0]; b.rear.contact = [0, 0, 0];
    if (!d) return; b.pos[2] += d[0]; const u = b.u.slice(); b.u.fill(0); b.u[3] = d[1]; b.u[4] = d[2]; b.u[5] = d[3]; b.integrate(1); b.u.set(u);
    qi.forEach((k, i) => (b.q[k] += d[4 + i])); for (let i = 0; i < 13; i++) b.u[i] += d[9 + i]; for (let i = 0; i < 4; i++) b.lag[i] += d[22 + i];
  };
  const get = () => { const o = new Float64Array(n), q0 = s.quat, q1 = b.quat; o[0] = b.pos[2];
    const w = q1[0] * q0[0] + q1[1] * q0[1] + q1[2] * q0[2] + q1[3] * q0[3];
    o[1] = 2 * (-q1[0] * q0[1] + q1[1] * q0[0] - q1[2] * q0[3] + q1[3] * q0[2]) * Math.sign(w); o[2] = 2 * (-q1[0] * q0[2] + q1[1] * q0[3] + q1[2] * q0[0] - q1[3] * q0[1]) * Math.sign(w); o[3] = 2 * (-q1[0] * q0[3] - q1[1] * q0[2] + q1[2] * q0[1] + q1[3] * q0[0]) * Math.sign(w);
    qi.forEach((k, i) => (o[4 + i] = b.q[k])); for (let i = 0; i < 13; i++) o[9 + i] = b.u[i]; for (let i = 0; i < 4; i++) o[22 + i] = b.lag[i]; return o; };
  const A = Matrix.zeros(n, n), h = 1e-6;
  for (let j = 0; j < n; j++) { const d = new Float64Array(n); d[j] = h; set(d); b.step(dt, c); const p = get(); d[j] = -h; set(d); b.step(dt, c); const m = get(); for (let i = 0; i < n; i++) A.set(i, j, (p[i] - m[i]) / (2 * h)); }
  const e = new EVD(A);
  return e.realEigenvalues.map((re, i) => { const im = e.imaginaryEigenvalues[i], r = Math.hypot(re, im); return { re: Math.log(r) / dt, im: Math.atan2(im, re) / dt }; });
}
/** Lateral oscillations: weave sits near 8-30 rad/s and wobble near 45-60 in the paper's root locus. */
describe('straight-running stability against figure 18', () => {
  it('has weave and wobble at the published frequencies', () => {
    const rows: string[] = [], res: Record<number, { re: number; im: number }[]> = {};
    for (const v of [4, 8, 15, 25, 40, 55, 70]) { const m = modes(v).filter((x) => x.im > 0.5 && x.re > -14).sort((a, b) => a.im - b.im); res[v] = m; rows.push(`${String(v).padStart(2)} m/s: ` + m.map((x) => `${x.re.toFixed(1)}+${x.im.toFixed(1)}i`).join('  ')); }
    console.log(rows.join('\n'));
    const has = (v: number, lo: number, hi: number) => res[v].some((x) => x.im > lo && x.im < hi);
    expect(has(40, 43, 62)).toBe(true); expect(has(70, 24, 33)).toBe(true);
  });
});
