import type { TyreParams } from './params';

export interface Grip { peak: number; slide: number }

export interface TyreOut { fx: number; fy: number; mz: number; use: number; muX: number; muY: number; kya: number }

/** Camber beyond this is outside the range where the published fit is well behaved. */
const GAMMA_MAX = 1.05;
/** Peak grip the tyre fits already contain, i.e. what "grip.peak" is measured against. */
export const FIT_PEAK = 1.36;

export function corneringStiffness(t: TyreParams, fz: number, g: number): number {
  const g2 = g * g;
  return (t.pKy[0] * t.fz0 * Math.sin(t.pKy[1] * Math.atan(fz / ((t.pKy[2] + t.pKy[3] * g2) * t.fz0)))) / (1 + t.pKy[4] * g2);
}

/** Pure lateral force, equation (7). `lam` scales peak friction and leaves stiffness alone. */
function lateral(t: TyreParams, fz: number, beta: number, g: number, lam: number): { f: number; d: number; kya: number; by: number } {
  const df = (fz - t.fz0) / t.fz0, g2 = g * g;
  const d = (lam * fz * t.pDy[0] * Math.exp(t.pDy[1] * df)) / (1 + t.pDy[2] * g2);
  const e = Math.min(1, t.pEy[0] + t.pEy[1] * g2 + t.pEy[2] * g * Math.sign(beta));
  const kya = corneringStiffness(t, fz, g);
  const by = kya / (t.cy * d);
  const bg = ((t.pKy[5] + t.pKy[6] * df) * fz) / (t.cg * d);
  const xb = by * beta, xg = bg * g;
  const f = d * Math.sin(t.cy * Math.atan(xb - e * (xb - Math.atan(xb))) + t.cg * Math.atan(xg - t.eg * (xg - Math.atan(xg))));
  return { f, d, kya, by };
}

/**
 * Magic Formula motorcycle tyre with combined slip (equations 1-31).
 * beta and gamma are positive when they push the tyre towards +fy.
 * `grip` rescales the peak and sets how far force falls once the tyre slides.
 */
export function tyreForces(t: TyreParams, fz: number, kappa: number, beta: number, gamma: number, grip: Grip | null, out: TyreOut): TyreOut {
  if (fz <= 1) { out.fx = out.fy = out.mz = out.use = 0; out.muX = out.muY = 0; out.kya = 1; return out; }
  const g = Math.max(-GAMMA_MAX, Math.min(GAMMA_MAX, gamma));
  const lam = grip ? grip.peak / FIT_PEAK : 1;
  const df = (fz - t.fz0) / t.fz0;

  // longitudinal
  const ratio = grip ? Math.min(0.98, grip.slide / grip.peak) : 0;
  const dx = lam * (t.pDx1 + t.pDx2 * df) * fz;
  const ex = Math.min(1, (t.pEx[0] + t.pEx[1] * df + t.pEx[2] * df * df) * (1 - t.pEx[3] * Math.sign(kappa)));
  const kx = fz * (t.pKx[0] + t.pKx[1] * df) * Math.exp(t.pKx[2] * df);
  // Pick the shape factor so a locked wheel (slip = 1) lands on the measured sliding grip.
  let cx = t.cx;
  if (grip) {
    const target = Math.PI - Math.asin(ratio);
    for (let i = 0; i < 3; i++) { const x = kx / (cx * dx); cx = Math.min(2, target / Math.atan(x - ex * (x - Math.atan(x)))); }
  }
  const bx = kx / (cx * dx), xk = bx * kappa;
  const fx0 = dx * Math.sin(cx * Math.atan(xk - ex * (xk - Math.atan(xk))));

  // lateral
  const L = lateral(t, fz, beta, g, lam);
  // The lateral fit stops at small slip angles and never drops off. A sliding tyre does,
  // so fade towards sliding friction once total slip is well past the peak.
  let fy0 = L.f;
  if (grip) {
    const s = Math.hypot(beta, kappa * 0.5);
    const k = Math.max(0, Math.min(1, (s - 0.18) / 0.5));
    fy0 *= 1 - (1 - ratio) * k * k * (3 - 2 * k);
  }

  // combined slip loss functions
  const bxa = 13.476 * Math.cos(Math.atan(11.354 * kappa));
  const byk = 7.7856 * Math.cos(Math.atan(8.1697 * (Math.abs(beta) - 0.05914)));
  const gx = Math.max(0, Math.cos(1.1231 * Math.atan(bxa * beta)));
  const gy = Math.max(0, Math.cos(1.0533 * Math.atan(byk * kappa)));
  out.fx = gx * fx0;
  out.fy = gy * fy0;

  // aligning moment
  const L0 = lateral(t, fz, beta, 0, lam);
  const ag = Math.abs(g), g2 = g * g;
  const bt = (t.qBz[0] + t.qBz[1] * df) * (1 + t.qBz[2] * ag + t.qBz[3] * g2);
  const dt = fz * (t.r0 / t.fz0) * (t.qDz[0] + t.qDz[1] * df) * (1 + t.qDz[2] * ag + t.qDz[3] * g2);
  const slipEq = (kx * kappa) / L0.kya;
  const lt = Math.sqrt(beta * beta + slipEq * slipEq) * Math.sign(beta);
  const et = Math.min(1, (t.qEz[0] + t.qEz[1] * df) * (1 + t.qEz[2] * g * (2 / Math.PI) * Math.atan(bt * t.ct * beta)));
  const xt = bt * lt;
  const cosB = 1 / Math.sqrt(1 + beta * beta);
  const trail = dt * Math.cos(t.ct * Math.atan(xt - et * (xt - Math.atan(xt)))) * cosB;
  const shr = (t.qHz[0] + t.qHz[1] * df) * g;
  const lr0 = beta + shr;
  const lr = Math.sqrt(lr0 * lr0 + slipEq * slipEq) * (Math.sign(lr0) || 1);
  const br = t.qBr[0] + t.qBr[1] * L.by * t.cy;
  const dr = fz * t.r0 * ((t.qDr[0] + t.qDr[1] * df) * g + (t.qDr[2] + t.qDr[3] * df) * g * ag) * cosB;
  out.mz = -trail * gy * L0.f + dr * Math.cos(Math.atan(br * lr));

  out.muX = dx / fz; out.muY = L.d / fz; out.kya = L.kya;
  out.use = Math.hypot(out.fx / dx, out.fy / L.d);
  return out;
}
