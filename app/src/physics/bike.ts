import type { BikeParams, HardPoint, TyreParams } from './params';
import { corneringStiffness, tyreForces, type TyreOut } from './tyre';
import { newSample, type Surface, type SurfaceSample } from './surface';

export const G = 9.81;
/** Links. Link 0 is the main frame with the rider's lower body. */
export const L = { main: 0, twist: 1, steer: 2, fork: 3, fWheel: 4, swing: 5, rWheel: 6, rider: 7 } as const;
/** Generalised coordinates: 0-2 position, 3-5 rotation, then one joint per link. */
export const D = { twist: 6, steer: 7, fork: 8, fSpin: 9, swing: 10, rSpin: 11, rider: 12 } as const;
const NL = 8, ND = 13;
const PARENT = [-1, 0, 1, 2, 3, 0, 5, 0];
const CHAIN: number[][] = Array.from({ length: NL }, (_, l) => { const c: number[] = []; for (let k = l; k > 0; k = PARENT[k]) c.push(k); return c; });

export interface Controls {
  steer: number;       // handlebar torque [Nm], positive turns the bar left
  throttle: number;    // 0..1
  brakeF: number;      // 0..1
  brakeR: number;      // 0..1
  hang: number;        // rider body offset [m], positive left
}

export interface WheelState {
  fz: number; fx: number; fy: number; mz: number; kappa: number; beta: number; camber: number; use: number;
  contact: [number, number, number]; normal: [number, number, number]; onRoad: boolean; slideV: number; peak: number;
}
const newWheel = (): WheelState => ({ fz: 0, fx: 0, fy: 0, mz: 0, kappa: 0, beta: 0, camber: 0, use: 0, contact: [0, 0, 0], normal: [0, 0, 1], onRoad: true, slideV: 0, peak: 1.2 });

export class Bike {
  // state
  pos = new Float64Array(3); quat = new Float64Array([1, 0, 0, 0]); q = new Float64Array(ND); u = new Float64Array(ND);
  lag = new Float64Array(4);      // front beta, front kappa, rear beta, rear kappa
  hang = 0;
  riderOn = true;
  // options
  abs = true; tc = true; wind: [number, number, number] = [0, 0, 0]; aeroScale = 1; gravity = G;
  /** Turned off in tests that check energy conservation. */
  dissipation = true;
  // outputs
  front = newWheel(); rear = newWheel();
  scrape = 0; scrapeKind: HardPoint['kind'] | null = null; driveForce = 0; brakeTorque: [number, number] = [0, 0]; accel: [number, number, number] = [0, 0, 0];
  /** Per hard point: force [N], speed into the ground (negative while closing), sliding velocity xyz, ground slope xy, 1 on the road. */
  touch = new Float64Array(20 * 8);
  /** Adds outside forces, such as a guardrail, just before each step is solved. */
  outside: ((b: Bike) => void) | null = null;
  absActive = false; tcActive = false; time = 0; gear = 2; rpm = 1200; private shiftAt = -1;

  // kinematics scratch, per link
  R = new Float64Array(NL * 9); P = new Float64Array(NL * 3); W = new Float64Array(NL * 3); V = new Float64Array(NL * 3);
  private aB = new Float64Array(NL * 3); private alB = new Float64Array(NL * 3); private A = new Float64Array(NL * 3);
  private C = new Float64Array(NL * 3); private Iw = new Float64Array(NL * 9);
  private M = new Float64Array(ND * ND); Q = new Float64Array(ND); private qdd = new Float64Array(ND);
  private jv = new Float64Array(ND * 3); private jw = new Float64Array(ND * 3); private ijw = new Float64Array(ND * 3);

  private ref: number[][]; private cg: number[][]; private mass: number[]; private inertia: number[][]; private axis: number[][];
  private fNom: [number, number]; private forkPre: number; private shockLen: Float64Array; private shockD: Float64Array;
  private ts = newSample(); private to: TyreOut = { fx: 0, fy: 0, mz: 0, use: 0, muX: 0, muY: 0, kya: 1 };
  private sg = newSample();

  constructor(public p: BikeParams, public surface: Surface) {
    const P = p.p, e = p.rake, m = p.m;
    const v = (a: [number, number]) => [a[0], 0, a[1]];
    this.ref = [v(P.mainCg), v(P.twist), v(P.steer), v(P.steer), v(P.fAxle), v(P.pivot), v(P.rAxle), v(P.riderHinge)];
    this.cg = [v(P.mainCg), v(P.twist), v(P.steerCg), v(P.forkCg), v(P.fAxle), v(P.swingCg), v(P.rAxle), v(P.riderCg)];
    this.mass = [m.main, 0, m.steer, m.forkLower, m.fWheel, m.swing, m.rWheel, m.rider];
    const up = [-Math.sin(e), 0, Math.cos(e)], tw = [Math.cos(e), 0, Math.sin(e)], y = [0, 1, 0];
    const sl = p.slide ?? e;
    this.axis = [[0, 0, 0], tw, up, [-Math.sin(sl), 0, Math.cos(sl)], y, y, y, [1, 0, 0]];
    const T = (i: number[]) => [i[0], 0, i[3], 0, i[1], 0, i[3], 0, i[2]];
    const tilt = (i: number[]) => { // principal axes along and across the fork
      const c = Math.cos(e), s = Math.sin(e), a = i[0], b = i[2];
      return [a * c * c + b * s * s, 0, (a - b) * s * c, 0, i[1], 0, (a - b) * s * c, 0, a * s * s + b * c * c];
    };
    this.inertia = [T(p.I.main), T([0, 0, 0, 0]), tilt(p.I.steer), tilt(p.I.forkLower), T(p.I.fWheel), T(p.I.swing), T(p.I.rWheel), T(p.I.rider)];

    // static loads at the nominal pose: tyre free height and spring preload follow from them
    const tot = this.mass.reduce((a, b) => a + b, 0);
    const mx = this.mass.reduce((a, b, i) => a + b * this.cg[i][0], 0);
    const Nf = (tot * G * mx) / tot / P.fAxle[0], Nr = tot * G - Nf;
    this.fNom = [Nf, Nr];
    this.forkPre = (Nf - (m.fWheel + m.forkLower) * G) * Math.cos(sl);
    // rear linkage tabulated against swingarm angle
    const n = 401; this.shockLen = new Float64Array(n); this.shockD = new Float64Array(n);
    for (let i = 0; i < n; i++) this.shockLen[i] = this.linkage(-0.4 + i * 0.002);
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); this.shockD[i] = (this.shockLen[b] - this.shockLen[a]) / ((b - a) * 0.002); }
    if (p.directShock) {
      // preload that carries the static rear load at this pose, and stops at the published wheel travel
      const [len, dl] = this.shock(0), a = P.pivot[0] - P.rAxle[0], need = ((Nr - m.rWheel * G) * a - m.swing * G * (P.pivot[0] - P.swingCg[0])) / -dl, r = -dl / a;
      p.shock = { ...p.shock, free: len + need / p.shock.k, max: len + 0.07 * r, min: len - 0.13 * r };
    }
    this.reset(0, 0, 0, 0, 10);
  }

  get totalMass() { return this.mass.reduce((a, b) => a + b, 0); }
  get cgHeight() { return this.mass.reduce((a, b, i) => a + b * this.cg[i][2], 0) / this.totalMass; }

  /** Shock length for a swingarm rotation q (positive about y left: wheel moves up). */
  linkage(q: number): number {
    const P = this.p.p, d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const l1 = d(P.linkPivot, P.linkRod), l2 = d(P.linkRod, P.rodSwing), l4 = d(P.linkRod, P.linkShock), l5 = d(P.linkPivot, P.linkShock);
    const rot = (p: number[], a: number): [number, number] => { const x = p[0] - P.pivot[0], z = p[1] - P.pivot[1]; return [P.pivot[0] + x * Math.cos(a) + z * Math.sin(a), P.pivot[1] - x * Math.sin(a) + z * Math.cos(a)]; };
    const s = rot(P.rodSwing, q); if (this.p.directShock) return d(s, P.shockTop);
    // rod end: circle(linkPivot, l1) x circle(s, l2), on the same side as at the nominal pose
    const inter = (c1: number[], r1: number, c2: number[], r2: number, near: number[]): [number, number] => {
      const dx = c2[0] - c1[0], dz = c2[1] - c1[1], D2 = dx * dx + dz * dz, D1 = Math.sqrt(D2);
      const a = (r1 * r1 - r2 * r2 + D2) / (2 * D1), h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
      const mx = c1[0] + (a * dx) / D1, mz = c1[1] + (a * dz) / D1;
      const A: [number, number] = [mx + (h * dz) / D1, mz - (h * dx) / D1], B: [number, number] = [mx - (h * dz) / D1, mz + (h * dx) / D1];
      return d(A, near) < d(B, near) ? A : B;
    };
    const rod = inter(P.linkPivot, l1, s, l2, P.linkRod);
    // the link is rigid: rotate the shock mount with it
    const a0 = Math.atan2(P.linkRod[1] - P.linkPivot[1], P.linkRod[0] - P.linkPivot[0]);
    const a1 = Math.atan2(rod[1] - P.linkPivot[1], rod[0] - P.linkPivot[0]);
    const as = Math.atan2(P.linkShock[1] - P.linkPivot[1], P.linkShock[0] - P.linkPivot[0]) + a1 - a0;
    void l4;
    return d([P.linkPivot[0] + l5 * Math.cos(as), P.linkPivot[1] + l5 * Math.sin(as)], P.shockTop);
  }
  private shock(q: number): [number, number] {
    const f = Math.max(0, Math.min(399.999, (q + 0.4) / 0.002)), i = f | 0, t = f - i;
    return [this.shockLen[i] * (1 - t) + this.shockLen[i + 1] * t, this.shockD[i] * (1 - t) + this.shockD[i + 1] * t];
  }

  /** Place the bike upright with the rear contact at (x, y, z), heading `yaw`, rolling at `speed`. */
  reset(x: number, y: number, z: number, yaw: number, speed: number, pitch = 0) {
    this.q.fill(0); this.u.fill(0); this.lag.fill(0); this.hang = 0; this.riderOn = true; this.time = 0; this.scrape = 0; this.scrapeKind = null;
    this.absActive = this.tcActive = false; this.driveForce = 0; this.shiftAt = -1; this.gear = speed < 9 ? 1 : speed < 15 ? 2 : speed < 22 ? 3 : speed < 30 ? 4 : 5;
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(-pitch / 2), sp = Math.sin(-pitch / 2);
    this.quat.set([cy * cp, -sy * sp, cy * sp, sy * cp]);
    const R = this.R; this.quatToR();
    const c = this.ref[0];
    this.pos[0] = x + R[0] * c[0] + R[2] * c[2]; this.pos[1] = y + R[3] * c[0] + R[5] * c[2]; this.pos[2] = z + R[6] * c[0] + R[8] * c[2];
    this.u[0] = R[0] * speed; this.u[1] = R[3] * speed; this.u[2] = R[6] * speed;
    this.u[D.fSpin] = speed / this.p.p.fAxle[1]; this.u[D.rSpin] = speed / this.p.p.rAxle[1];
    this.kinematics();
    this.front.contact = this.point(L.main, [this.p.p.fAxle[0], 0, 0]) as [number, number, number]; this.rear.contact = this.point(L.main, [0, 0, 0]) as [number, number, number];
  }

  private quatToR() {
    const [w, x, y, z] = this.quat, R = this.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y);
    R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x);
    R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  }

  kinematics() {
    const { R, P, W, V, aB, alB, A, C, Iw, u, q } = this;
    this.quatToR();
    for (let k = 0; k < 3; k++) { P[k] = this.pos[k]; V[k] = u[k]; W[k] = u[3 + k]; aB[k] = 0; alB[k] = 0; }
    for (let l = 1; l < NL; l++) {
      const pa = PARENT[l], r = l * 9, pr = pa * 9, o = l * 3, po = pa * 3, ax = this.axis[l], c = this.ref[l], pc = this.ref[pa], qq = q[5 + l], qd = u[5 + l];
      const wx = W[po], wy = W[po + 1], wz = W[po + 2];
      const Ax = R[pr] * ax[0] + R[pr + 1] * ax[1] + R[pr + 2] * ax[2], Ay = R[pr + 3] * ax[0] + R[pr + 4] * ax[1] + R[pr + 5] * ax[2], Az = R[pr + 6] * ax[0] + R[pr + 7] * ax[1] + R[pr + 8] * ax[2];
      A[o] = Ax; A[o + 1] = Ay; A[o + 2] = Az;
      let dx = c[0] - pc[0], dy = c[1] - pc[1], dz = c[2] - pc[2];
      const slide = l === L.fork ? qq : 0;
      if (slide) { dx += ax[0] * slide; dy += ax[1] * slide; dz += ax[2] * slide; }
      const Dx = R[pr] * dx + R[pr + 1] * dy + R[pr + 2] * dz, Dy = R[pr + 3] * dx + R[pr + 4] * dy + R[pr + 5] * dz, Dz = R[pr + 6] * dx + R[pr + 7] * dy + R[pr + 8] * dz;
      P[o] = P[po] + Dx; P[o + 1] = P[po + 1] + Dy; P[o + 2] = P[po + 2] + Dz;
      const cx = wy * Dz - wz * Dy, cy = wz * Dx - wx * Dz, cz = wx * Dy - wy * Dx;
      V[o] = V[po] + cx; V[o + 1] = V[po + 1] + cy; V[o + 2] = V[po + 2] + cz;
      const bx = alB[po], by = alB[po + 1], bz = alB[po + 2];
      aB[o] = aB[po] + (by * Dz - bz * Dy) + (wy * cz - wz * cy);
      aB[o + 1] = aB[po + 1] + (bz * Dx - bx * Dz) + (wz * cx - wx * cz);
      aB[o + 2] = aB[po + 2] + (bx * Dy - by * Dx) + (wx * cy - wy * cx);
      const gx = wy * Az - wz * Ay, gy = wz * Ax - wx * Az, gz = wx * Ay - wy * Ax; // w x axis
      if (l === L.fork) {
        for (let k = 0; k < 9; k++) R[r + k] = R[pr + k];
        W[o] = wx; W[o + 1] = wy; W[o + 2] = wz; alB[o] = bx; alB[o + 1] = by; alB[o + 2] = bz;
        V[o] += Ax * qd; V[o + 1] += Ay * qd; V[o + 2] += Az * qd;
        aB[o] += 2 * gx * qd; aB[o + 1] += 2 * gy * qd; aB[o + 2] += 2 * gz * qd;
      } else {
        W[o] = wx + Ax * qd; W[o + 1] = wy + Ay * qd; W[o + 2] = wz + Az * qd;
        alB[o] = bx + gx * qd; alB[o + 1] = by + gy * qd; alB[o + 2] = bz + gz * qd;
        if (l === L.fWheel || l === L.rWheel) { for (let k = 0; k < 9; k++) R[r + k] = R[pr + k]; } // wheels are axisymmetric, spin angle is irrelevant
        else {
          const s = Math.sin(qq), t = 1 - Math.cos(qq), x = ax[0], y = ax[1], z = ax[2];
          const m0 = 1 - t * (y * y + z * z), m1 = t * x * y - s * z, m2 = t * x * z + s * y, m3 = t * x * y + s * z, m4 = 1 - t * (x * x + z * z), m5 = t * y * z - s * x, m6 = t * x * z - s * y, m7 = t * y * z + s * x, m8 = 1 - t * (x * x + y * y);
          for (let i = 0; i < 9; i += 3) {
            const a = R[pr + i], b = R[pr + i + 1], d = R[pr + i + 2];
            R[r + i] = a * m0 + b * m3 + d * m6; R[r + i + 1] = a * m1 + b * m4 + d * m7; R[r + i + 2] = a * m2 + b * m5 + d * m8;
          }
        }
      }
    }
    // centres of mass and world inertias
    for (let l = 0; l < NL; l++) {
      if (!this.mass[l]) continue;
      const r = l * 9, o = l * 3, c = this.cg[l], f = this.ref[l], I = this.inertia[l];
      const dx = c[0] - f[0], dz = c[2] - f[2];
      const dy = l === L.rider ? this.hang : l === L.main ? (this.hang * 0.75 * this.p.riderLowerMass) / this.mass[0] : 0;
      C[o] = P[o] + R[r] * dx + R[r + 1] * dy + R[r + 2] * dz; C[o + 1] = P[o + 1] + R[r + 3] * dx + R[r + 4] * dy + R[r + 5] * dz; C[o + 2] = P[o + 2] + R[r + 6] * dx + R[r + 7] * dy + R[r + 8] * dz;
      for (let i = 0; i < 3; i++) {
        const a = R[r + i * 3], b = R[r + i * 3 + 1], d = R[r + i * 3 + 2];
        const x = a * I[0] + d * I[6], y = b * I[4], z = a * I[2] + d * I[8];
        for (let j = 0; j < 3; j++) Iw[r + i * 3 + j] = x * R[r + j * 3] + y * R[r + j * 3 + 1] + z * R[r + j * 3 + 2];
      }
    }
  }

  /** World position of a point given in the nominal (upright, static) layout. */
  point(l: number, p: ArrayLike<number>, out: number[] = [0, 0, 0]): number[] {
    const r = l * 9, o = l * 3, f = this.ref[l], R = this.R, x = p[0] - f[0], y = p[1] - f[1], z = p[2] - f[2];
    out[0] = this.P[o] + R[r] * x + R[r + 1] * y + R[r + 2] * z; out[1] = this.P[o + 1] + R[r + 3] * x + R[r + 4] * y + R[r + 5] * z; out[2] = this.P[o + 2] + R[r + 6] * x + R[r + 7] * y + R[r + 8] * z;
    return out;
  }

  force(l: number, x: number, y: number, z: number, fx: number, fy: number, fz: number, mx = 0, my = 0, mz = 0) {
    const { Q, P, A } = this;
    Q[0] += fx; Q[1] += fy; Q[2] += fz;
    let dx = x - P[0], dy = y - P[1], dz = z - P[2];
    Q[3] += dy * fz - dz * fy + mx; Q[4] += dz * fx - dx * fz + my; Q[5] += dx * fy - dy * fx + mz;
    for (const j of CHAIN[l]) {
      const o = j * 3, ax = A[o], ay = A[o + 1], az = A[o + 2];
      if (j === L.fork) { Q[5 + j] += ax * fx + ay * fy + az * fz; continue; }
      dx = x - P[o]; dy = y - P[o + 1]; dz = z - P[o + 2];
      Q[5 + j] += ax * (dy * fz - dz * fy + mx) + ay * (dz * fx - dx * fz + my) + az * (dx * fy - dy * fx + mz);
    }
  }

  private wheel(front: boolean, dt: number, w: WheelState) {
    const wl = front ? L.fWheel : L.rWheel, carrier = front ? L.fork : L.swing, t: TyreParams = front ? this.p.front : this.p.rear;
    const rN = front ? this.p.p.fAxle[1] : this.p.p.rAxle[1], R0 = t.r0, o = wl * 3, { P, V, W, A } = this;
    const cx = P[o], cy = P[o + 1], cz = P[o + 2], sx = A[o], sy = A[o + 1], sz = A[o + 2];
    const speed = Math.hypot(V[o], V[o + 1], V[o + 2]);
    const s: SurfaceSample = this.surface.sample(w.contact[0] || cx, w.contact[1] || cy, speed, this.ts);
    const nx = s.nx, ny = s.ny, nz = s.nz;
    const ns = nx * sx + ny * sy + nz * sz, inv = 1 / Math.max(1e-4, Math.sqrt(1 - ns * ns));
    // crown centre: down the wheel plane from the hub, then straight down to the road
    const k = -(rN - R0) * inv, rx = (nx - ns * sx) * k, ry = (ny - ns * sy) * k, rz = (nz - ns * sz) * k;
    const Cx = cx + rx, Cy = cy + ry, Cz = cz + rz;
    const h = nx * 0 + nz * (Cz - (s.z + 0)) + (nx * (Cx - (w.contact[0] || cx)) + ny * (Cy - (w.contact[1] || cy)));
    const Gx = Cx - nx * h, Gy = Cy - ny * h, Gz = Cz - nz * h;
    w.contact[0] = Gx; w.contact[1] = Gy; w.contact[2] = Gz; w.normal[0] = nx; w.normal[1] = ny; w.normal[2] = nz; w.onRoad = s.onRoad; w.peak = s.peak;
    // tyre axes
    let lx = sy * nz - sz * ny, ly = sz * nx - sx * nz, lz = sx * ny - sy * nx; const ll = 1 / Math.hypot(lx, ly, lz); lx *= ll; ly *= ll; lz *= ll;
    const tx = ny * lz - nz * ly, ty = nz * lx - nx * lz, tz = nx * ly - ny * lx; // points left
    // crown centre velocity without wheel spin
    const co = carrier * 3, ox = W[co], oy = W[co + 1], oz = W[co + 2];
    const vx = V[o] + oy * rz - oz * ry, vy = V[o + 1] + oz * rx - ox * rz, vz = V[o + 2] + ox * ry - oy * rx;
    const vl = vx * lx + vy * ly + vz * lz, vt = vx * tx + vy * ty + vz * tz, vn = vx * nx + vy * ny + vz * nz;
    const squash = R0 - h;
    let fz = (front ? this.fNom[0] : this.fNom[1]) + t.radialK * squash - (this.dissipation ? 350 * vn : 0);
    if (fz < 0 || h > R0 + 0.05) fz = 0;
    if (fz > 14000) fz = 14000;
    const camber = -Math.asin(Math.max(-1, Math.min(1, ns)));
    const spin = this.u[5 + wl], Re = rN - R0 + R0 * Math.sqrt(1 - ns * ns);
    const lb = front ? 0 : 2, av = Math.abs(vl);
    if (fz > 0) {
      const ks = corneringStiffness(t, fz, Math.min(1.05, Math.abs(camber)));
      const sig = Math.max(0.03, ks * (t.relax[0] + t.relax[1] * speed + t.relax[2] * speed * speed));
      const sk = 0.12; // longitudinal relaxation length, estimated
      this.lag[lb] = (this.lag[lb] - (dt * vt) / sig) / (1 + (dt * av) / sig);
      this.lag[lb + 1] = (this.lag[lb + 1] + (dt * (spin * Re - vl)) / sk) / (1 + (dt * av) / sk);
      this.lag[lb] = Math.max(-3, Math.min(3, this.lag[lb])); this.lag[lb + 1] = Math.max(-3, Math.min(3, this.lag[lb + 1]));
      const f = tyreForces(t, fz, this.lag[lb + 1], this.lag[lb], camber, { peak: s.peak, slide: s.slide }, this.to);
      let fx = f.fx; const fy = f.fy;
      if (vl < 0) fx = f.fx; // reversing is not modelled beyond this
      const mz = f.mz, roll = s.onRoad ? 0.015 : 0.06;
      this.force(wl, Gx, Gy, Gz, nx * fz + lx * fx + tx * fy, ny * fz + ly * fx + ty * fy, nz * fz + lz * fx + tz * fy, nx * mz, ny * mz, nz * mz);
      this.Q[5 + wl] -= roll * fz * Re * Math.tanh(spin);
      w.fz = fz; w.fx = fx; w.fy = fy; w.mz = mz; w.use = f.use;
      w.slideV = Math.hypot(spin * Re - vl, vt);
    } else {
      this.lag[lb] *= 0.98; this.lag[lb + 1] *= 0.98; w.fz = w.fx = w.fy = w.mz = w.use = w.slideV = 0;
    }
    w.kappa = this.lag[lb + 1]; w.beta = this.lag[lb]; w.camber = camber;
  }

  private stop(x: number, lo: number, hi: number, v: number, k: number): number {
    // bump stop: stiffening spring plus damping, only while in contact
    if (x < lo) return k * (lo - x) - 0.004 * k * Math.min(0, v);
    if (x > hi) return k * (hi - x) - 0.004 * k * Math.max(0, v);
    return 0;
  }

  /** Drive force at the tyre with the throttle closed and wide open, in the current gear. */
  driveRange(v: number): [number, number] {
    const p = this.p, s = p.shaft; if (!s) return [0, Math.min(p.drive.maxWheelForce, p.drive.powerW / Math.max(4, v))];
    const r = s.ratios[this.gear - 1] * s.primary * s.final, w = (v / p.p.rAxle[1]) * r, rpm = Math.max(1300, w * 9.549), t = s.torque; let i = 0; while (i < t.length - 2 && rpm > t[i + 1][0]) i++;
    const T = t[i][1] + (t[i + 1][1] - t[i][1]) * Math.min(1, Math.max(0, (rpm - t[i][0]) / (t[i + 1][0] - t[i][0]))), k = r / p.p.rAxle[1];
    return [-(s.drag[0] + s.drag[1] * rpm) * k * Math.min(1, Math.max(0, (w * 9.549 - 1200) / 500)), T * k * s.eff];
  }

  /**
   * Shaft drive. The final-drive housing would twist the swingarm with the full axle torque;
   * the torque arm above or below it passes most of that to the frame instead, which is the
   * same as a swingarm of length `leff`.
   */
  private shaftDrive(c: Controls, v: number, brake: number) {
    const p = this.p, s = p.shaft!, thr = this.riderOn ? c.throttle : 0, k = (s.primary * s.final * 9.549) / p.p.rAxle[1], at = (g: number) => v * s.ratios[g - 1] * k;
    // the rider changes gear upright, or if the engine would otherwise labour or over-rev
    const rpm = at(this.gear), busy = Math.abs(this.R[7]) > 0.36; if (this.time > this.shiftAt + 0.6) { if (this.gear < s.ratios.length && rpm > (busy ? 8600 : 4300 + 3700 * thr)) { this.gear++; this.shiftAt = this.time; } else if (this.gear > 1 && rpm < (busy ? 1450 : 2150) && at(this.gear - 1) < 7000) { this.gear--; this.shiftAt = this.time; } }
    this.rpm = Math.max(1200, at(this.gear)); const [lo, hi] = this.driveRange(v); let F = lo + (hi - lo) * thr; if (this.shiftAt >= 0 && this.time - this.shiftAt < 0.09) F *= 0.3; if (!this.riderOn) F = Math.min(0, F);
    this.tcActive = false; if (this.tc && F > 0 && this.rear.kappa > 0.07) { F *= Math.max(0, 1 - (this.rear.kappa - 0.07) / 0.08); this.tcActive = true; } if (F < 0 && this.rear.kappa < -0.05) F *= Math.max(0, 1 + (this.rear.kappa + 0.05) / 0.06);
    this.driveForce = F; const T = F * p.p.rAxle[1], f = (p.p.pivot[0] - p.p.rAxle[0]) / s.leff, a = L.rWheel * 3, A = this.A, x = A[a], y = A[a + 1], z = A[a + 2], P = this.P, B = brake * Math.sign(this.u[D.rSpin]);
    const S = L.swing * 3; this.force(L.rWheel, P[a], P[a + 1], P[a + 2], 0, 0, 0, x * T, y * T, z * T); const sw = -T * f - B * (1 - f), mn = -T * (1 - f) + B * (1 - f); // the brake caliper sits on the same housing
    this.force(L.swing, P[S], P[S + 1], P[S + 2], 0, 0, 0, x * sw, y * sw, z * sw); this.force(L.main, P[0], P[1], P[2], 0, 0, 0, x * mn, y * mn, z * mn);
  }

  /** Drive through a chain: equal and opposite pull on the wheel sprocket and the gearbox. */
  private chainDrive(c: Controls, v: number) {
    const { p, R, P } = this;
    let F = (this.riderOn ? c.throttle : 0) * this.driveRange(v)[1];
    this.tcActive = false;
    if (this.tc && F > 0 && this.rear.kappa > 0.07) { F *= Math.max(0, 1 - (this.rear.kappa - 0.07) / 0.08); this.tcActive = true; }
    if (c.throttle < 0.02 && this.riderOn && v > 5) F -= 90 + 4 * v; // engine braking, estimated
    this.driveForce = F;
    const T = (F * p.p.rAxle[1]) / p.drive.rRear, s = Math.sign(T) || 1;
    const a = this.point(L.main, [p.drive.sprocket[0], 0, p.drive.sprocket[1] + s * p.drive.rFront]), wx = P[18], wy = P[19], wz = P[20], ro = L.swing * 9;
    const b = [wx + R[2] * s * p.drive.rRear, wy + R[5] * s * p.drive.rRear, wz + R[8] * s * p.drive.rRear]; void ro;
    let ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2]; const ul = Math.abs(T) / Math.hypot(ux, uy, uz); ux *= ul; uy *= ul; uz *= ul;
    this.force(L.rWheel, b[0], b[1], b[2], ux, uy, uz); this.force(L.main, a[0], a[1], a[2], -ux, -uy, -uz);
  }

  step(dt: number, c: Controls) {
    const { Q, u, q, p, R, P } = this;
    this.hang += Math.max(-0.5 * dt, Math.min(0.5 * dt, c.hang - this.hang));
    this.kinematics();
    Q.fill(0);
    const dis = this.dissipation ? 1 : 0;

    // springs and dampers
    Q[D.twist] -= p.twistK * q[D.twist] + dis * p.twistC * u[D.twist];
    Q[D.steer] += (this.riderOn ? c.steer : 0) - dis * p.steerC * u[D.steer] + this.stop(q[D.steer], -p.steerLimit, p.steerLimit, u[D.steer], 4000);
    Q[D.fork] -= this.forkPre + p.fork.k * q[D.fork] + dis * p.fork.c * u[D.fork] - this.stop(q[D.fork], -p.fork.ext, p.fork.comp, u[D.fork], 4e5);
    const [len, dl] = this.shock(q[D.swing]), ldot = dl * u[D.swing];
    const fs = p.shock.k * (p.shock.free - len) - dis * p.shock.c * ldot + this.stop(len, p.shock.min, p.shock.max, ldot, 2e6);
    Q[D.swing] += fs * dl;
    Q[D.rider] -= p.riderK * q[D.rider] + dis * p.riderC * u[D.rider];

    // tyres
    this.wheel(true, dt, this.front); this.wheel(false, dt, this.rear);

    // brakes, reacted by the fork leg and the swingarm
    const v = Math.hypot(u[0], u[1]);
    const brake = (dof: number, max: number, cmd: number, w: WheelState) => {
      let T = (this.riderOn ? cmd : 0) * max, act = false;
      if (this.abs && T > 0 && v > 2 && w.kappa < -0.09) { T *= Math.max(0, 1 - (-0.09 - w.kappa) / 0.06); act = true; }
      const s = u[dof], lim = Math.abs(s) * 0.5 / dt; T = Math.min(T, lim);
      Q[dof] -= T * Math.sign(s);
      return [T, act] as const;
    };
    const [bf, a1] = brake(D.fSpin, p.brakes.frontMax, c.brakeF, this.front);
    const [br, a2] = brake(D.rSpin, p.brakes.rearMax, c.brakeR, this.rear);
    this.brakeTorque[0] = bf; this.brakeTorque[1] = br; this.absActive = a1 || a2;

    if (p.shaft) this.shaftDrive(c, v, br); else this.chainDrive(c, v);

    // aerodynamics, acting at the paper's ground-level reference point plus a pitching moment
    if (this.dissipation) {
      const rx = u[0] - this.wind[0], ry = u[1] - this.wind[1], rz = u[2] - this.wind[2];
      const al = rx * R[0] + ry * R[3] + rz * R[6], at = rx * R[1] + ry * R[4] + rz * R[7], va = Math.hypot(rx, ry, rz);
      const qA = 0.5 * p.aero.rho * p.aero.area * va, d = -qA * p.aero.cd * al * this.aeroScale, sd = -qA * 1.3 * at, lf = qA * p.aero.cl * Math.abs(al), pm = -qA * p.aero.cp * Math.abs(al);
      const g0 = this.point(L.main, [0.7, 0, 0]), sp = this.point(L.main, [0.72, 0, 0.62]);
      this.force(L.main, g0[0], g0[1], g0[2], R[0] * d + R[2] * lf, R[3] * d + R[5] * lf, R[6] * d + R[8] * lf, R[1] * pm, R[4] * pm, R[7] * pm);
      this.force(L.main, sp[0], sp[1], sp[2], R[1] * sd, R[4] * sd, R[7] * sd);
    }

    // hard parts touching the ground
    this.scrape = 0; this.scrapeKind = null; this.touch.fill(0);
    if (R[8] < 0.85) for (let k = 0; k < p.hard.length; k++) {
      const h = p.hard[k], x = this.point(h.link, h.p), g = this.surface.sample(x[0], x[1], v, this.sg);
      const pen = (g.z - x[2]) * g.nz; if (pen <= 0) continue;
      const o = h.link * 3, dx = x[0] - P[o], dy = x[1] - P[o + 1], dz = x[2] - P[o + 2], W = this.W, V = this.V;
      const vx = V[o] + W[o + 1] * dz - W[o + 2] * dy, vy = V[o + 1] + W[o + 2] * dx - W[o] * dz, vz = V[o + 2] + W[o] * dy - W[o + 1] * dx;
      const vn = vx * g.nx + vy * g.ny + vz * g.nz, N = Math.max(0, Math.min(12000, (h.kind === 'peg' ? 2.2e4 : 7e4) * pen - 900 * vn));
      const sx = vx - vn * g.nx, sy = vy - vn * g.ny, sz = vz - vn * g.nz, sl = Math.hypot(sx, sy, sz), fr = ((g.onRoad ? 0.42 : 0.6) * N) / Math.max(0.15, sl);
      this.force(h.link, x[0], x[1], x[2], g.nx * N - sx * fr, g.ny * N - sy * fr, g.nz * N - sz * fr);
      if (N > this.scrape) { this.scrape = N; this.scrapeKind = h.kind; }
      const T = this.touch, j = k * 8; T[j] = N; T[j + 1] = vn; T[j + 2] = sx; T[j + 3] = sy; T[j + 4] = sz; T[j + 5] = -g.nx / g.nz; T[j + 6] = -g.ny / g.nz; T[j + 7] = g.onRoad ? 1 : 0;
    }

    this.outside?.(this);
    this.solve();
    for (let i = 0; i < ND; i++) u[i] += this.qdd[i] * dt;
    this.accel[0] = this.qdd[0]; this.accel[1] = this.qdd[1]; this.accel[2] = this.qdd[2];
    this.integrate(dt); this.time += dt;
  }

  integrate(dt: number) {
    const { pos, quat, q, u } = this;
    for (let k = 0; k < 3; k++) pos[k] += u[k] * dt;
    for (let k = 6; k < ND; k++) q[k] += u[k] * dt;
    if (q[D.fSpin] > 1e4) q[D.fSpin] -= 2 * Math.PI * 1500; if (q[D.rSpin] > 1e4) q[D.rSpin] -= 2 * Math.PI * 1500;
    const wx = u[3] * dt * 0.5, wy = u[4] * dt * 0.5, wz = u[5] * dt * 0.5, [a, b, c, d] = quat;
    quat[0] = a - wx * b - wy * c - wz * d; quat[1] = b + wx * a + wy * d - wz * c; quat[2] = c + wy * a + wz * b - wx * d; quat[3] = d + wz * a + wx * c - wy * b;
    const n = 1 / Math.hypot(quat[0], quat[1], quat[2], quat[3]); for (let k = 0; k < 4; k++) quat[k] *= n;
  }

  /** Assemble M and the bias terms, then solve M qdd = Q - bias by Cholesky. */
  private solve() {
    const { M, Q, C, P, A, Iw, W, aB, alB, jv, jw, ijw, qdd } = this;
    this.massMatrix((l, idx, n, m) => {
      const o = l * 3, r = l * 9, f = o;
      const dx = C[o] - P[f], dy = C[o + 1] - P[f + 1], dz = C[o + 2] - P[f + 2], wx = W[o], wy = W[o + 1], wz = W[o + 2], bx = alB[o], by = alB[o + 1], bz = alB[o + 2];
      const cx = wy * dz - wz * dy, cy = wz * dx - wx * dz, cz = wx * dy - wy * dx;
      const ax = m * (aB[f] + by * dz - bz * dy + wy * cz - wz * cy), ay = m * (aB[f + 1] + bz * dx - bx * dz + wz * cx - wx * cz), az = m * (aB[f + 2] + bx * dy - by * dx + wx * cy - wy * cx + this.gravity);
      const hx = Iw[r] * wx + Iw[r + 1] * wy + Iw[r + 2] * wz, hy = Iw[r + 3] * wx + Iw[r + 4] * wy + Iw[r + 5] * wz, hz = Iw[r + 6] * wx + Iw[r + 7] * wy + Iw[r + 8] * wz;
      const tx = Iw[r] * bx + Iw[r + 1] * by + Iw[r + 2] * bz + wy * hz - wz * hy, ty = Iw[r + 3] * bx + Iw[r + 4] * by + Iw[r + 5] * bz + wz * hx - wx * hz, tz = Iw[r + 6] * bx + Iw[r + 7] * by + Iw[r + 8] * bz + wx * hy - wy * hx;
      for (let i = 0; i < n; i++) { const d = idx[i], a = d * 3; Q[d] -= jv[a] * ax + jv[a + 1] * ay + jv[a + 2] * az + jw[a] * tx + jw[a + 1] * ty + jw[a + 2] * tz; }
    });
    void A; void ijw;
    // Cholesky, in place
    for (let i = 0; i < ND; i++) {
      for (let j = 0; j <= i; j++) {
        let s = M[i * ND + j]; for (let k = 0; k < j; k++) s -= M[i * ND + k] * M[j * ND + k];
        M[i * ND + j] = i === j ? Math.sqrt(s) : s / M[j * ND + j];
      }
    }
    for (let i = 0; i < ND; i++) { let s = Q[i]; for (let k = 0; k < i; k++) s -= M[i * ND + k] * qdd[k]; qdd[i] = s / M[i * ND + i]; }
    for (let i = ND - 1; i >= 0; i--) { let s = qdd[i]; for (let k = i + 1; k < ND; k++) s -= M[k * ND + i] * qdd[k]; qdd[i] = s / M[i * ND + i]; }
  }

  private idx = new Int32Array(ND);
  private massMatrix(each?: (l: number, idx: Int32Array, n: number, m: number) => void) {
    const { M, C, P, A, Iw, jv, jw, ijw, idx } = this;
    M.fill(0);
    for (let l = 0; l < NL; l++) {
      const m = this.mass[l]; if (!m) continue;
      const o = l * 3, r = l * 9, X = C[o], Y = C[o + 1], Z = C[o + 2]; let n = 0;
      const put = (d: number, vx: number, vy: number, vz: number, wx: number, wy: number, wz: number) => {
        const a = d * 3; jv[a] = vx; jv[a + 1] = vy; jv[a + 2] = vz; jw[a] = wx; jw[a + 1] = wy; jw[a + 2] = wz;
        ijw[a] = Iw[r] * wx + Iw[r + 1] * wy + Iw[r + 2] * wz; ijw[a + 1] = Iw[r + 3] * wx + Iw[r + 4] * wy + Iw[r + 5] * wz; ijw[a + 2] = Iw[r + 6] * wx + Iw[r + 7] * wy + Iw[r + 8] * wz; idx[n++] = d;
      };
      let dx = X - P[0], dy = Y - P[1], dz = Z - P[2];
      put(0, 1, 0, 0, 0, 0, 0); put(1, 0, 1, 0, 0, 0, 0); put(2, 0, 0, 1, 0, 0, 0);
      put(3, 0, -dz, dy, 1, 0, 0); put(4, dz, 0, -dx, 0, 1, 0); put(5, -dy, dx, 0, 0, 0, 1);
      for (const j of CHAIN[l]) {
        const k = j * 3, ax = A[k], ay = A[k + 1], az = A[k + 2];
        if (j === L.fork) { put(5 + j, ax, ay, az, 0, 0, 0); continue; }
        dx = X - P[k]; dy = Y - P[k + 1]; dz = Z - P[k + 2];
        put(5 + j, ay * dz - az * dy, az * dx - ax * dz, ax * dy - ay * dx, ax, ay, az);
      }
      for (let i = 0; i < n; i++) { const a = idx[i], a3 = a * 3; for (let j = 0; j <= i; j++) { const b = idx[j], b3 = b * 3;
        const s = m * (jv[a3] * jv[b3] + jv[a3 + 1] * jv[b3 + 1] + jv[a3 + 2] * jv[b3 + 2]) + jw[a3] * ijw[b3] + jw[a3 + 1] * ijw[b3 + 1] + jw[a3 + 2] * ijw[b3 + 2];
        if (a >= b) M[a * ND + b] += s; else M[b * ND + a] += s; } }
      each?.(l, idx, n, m);
    }
  }

  /** Kinetic plus potential energy, for the conservation test. */
  energy(): number {
    this.kinematics(); this.massMatrix();
    let e = 0; const { M, u, q, C, p } = this;
    for (let i = 0; i < ND; i++) for (let j = 0; j < ND; j++) e += 0.5 * u[i] * u[j] * (i >= j ? M[i * ND + j] : M[j * ND + i]);
    for (let l = 0; l < NL; l++) e += this.mass[l] * this.gravity * C[l * 3 + 2];
    const s = p.shock.free - this.shock(q[D.swing])[0];
    return e + 0.5 * p.twistK * q[D.twist] ** 2 + this.forkPre * q[D.fork] + 0.5 * p.fork.k * q[D.fork] ** 2 + 0.5 * p.shock.k * s * s + 0.5 * p.riderK * q[D.rider] ** 2;
  }

  // convenient read-outs
  get speed() { return Math.hypot(this.u[0], this.u[1]); }
  /** Lean of the main frame, positive to the right [rad]. */
  get lean() { return Math.atan2(this.R[7], this.R[8]); }
  get leanRate() { const { R, u } = this; const h = Math.hypot(R[0], R[3]) || 1; return (u[3] * R[0] + u[4] * R[3]) / h; }
  get yaw() { return Math.atan2(this.R[3], this.R[0]); }
  get pitch() { return -Math.asin(Math.max(-1, Math.min(1, this.R[6]))); }
}
