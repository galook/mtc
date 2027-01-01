import type { Bike } from './bike';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/**
 * Turns "lean to this angle" into handlebar torque, the way a rider does: push the bar
 * away from the turn first (countersteer), then ease off. Same structure as section 6 of
 * Sharp et al. (speed-scheduled PID on lean), with a shaped reference so quick flicks do
 * not ask for more than a rider can do.
 */
export class LeanController {
  ref = 0; refRate = 0; private integ = 0; private out = 0;
  lag = 0.04;         // [s] arms and nerves, estimated
  maxRate = 1.3;      // [rad/s] roll rate the rider will use
  quick = 14;         // [rad/s2] how fast that roll rate may change
  maxTorque = 110;     // [Nm] at the bars
  /** Set to override the schedule while tuning. */
  fixed: [number, number, number] | null = null;
  reset(lean = 0) { this.ref = lean; this.refRate = 0; this.integ = 0; this.out = 0; }
  update(b: Bike, target: number, dt: number): number {
    const v = Math.max(3, b.speed), w = 9;
    // critically damped reference with a roll-rate limit
    const want = clamp(4.5 * (target - this.ref), -this.maxRate, this.maxRate);
    this.refRate += clamp(2 * w * (want - this.refRate), -this.quick, this.quick) * dt; this.ref += this.refRate * dt;
    const e = this.ref - b.lean, er = this.refRate - b.leanRate;
    const [Kp, Kd, Ki] = this.fixed ?? gains(v, b.p.gains ?? TABLE);
    // Past the tyre's best slip angle more steering only makes it slide: the bars go light and a rider holds them there.
    const F = b.front, over = Math.abs(F.beta) - (0.05 + 0.07 * F.peak), feel = over > 0 && F.fz > 50 ? -Math.sign(F.beta) * Math.min(1, over / 0.06) : 0;
    let raw = Kp * e + Kd * er + this.integ; if (feel && raw * feel < 0) raw *= 1 - Math.abs(feel); raw += feel * 25;
    const t = clamp(raw, -this.maxTorque, this.maxTorque);
    if (t === raw || Math.sign(e) !== Math.sign(raw)) this.integ = clamp(this.integ + Ki * e * dt, -70, 70);
    this.out += ((t - this.out) * dt) / this.lag;
    return this.out;
  }
}

/** [speed, Kp, Kd, Ki], found by tools/tune.ts */
const TABLE = [[4, 73, 90, 352], [6, 100, 88, 560], [8, 182, 85, 800], [12, 350, 48, 700], [18, 471, 50, 850], [26, 590, 30, 880], [36, 600, 31, 900], [50, 600, 32, 900], [70, 600, 22, 900]];
function gains(v: number, TABLE: number[][]): [number, number, number] {
  let i = 0; while (i < TABLE.length - 2 && v > TABLE[i + 1][0]) i++;
  const a = TABLE[i], b = TABLE[i + 1], t = clamp((v - a[0]) / (b[0] - a[0]), 0, 1);
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}

/** Tightest circle [m] a full push on the controls asks for. Below it the bike would fall into the bend at walking pace. */
const TIGHT = 5;
/** Nothing holds a bike up this far over [rad]. */
const FLAT = 1.1;
/** The lean [rad] a full push on the controls asks for: what the surface holds with a little to spare, less at speed, where bumps take more of the grip, and at walking pace no tighter than a bike can turn. `most` is the lean the rider is willing to use [degrees].
 * `share` is how much of that is asked for. More than 1 is further than is safe, and whether the bike stays up is for the tyres to say. Only at walking pace there is no more: it cannot turn tighter. */
export function fullLean(v: number, mu: number, most: number, share = 1, g = 9.81): number {
  const safe = Math.min((most * 0.94 * Math.PI) / 180, Math.atan(0.62 * mu * (1 - 0.012 * clamp(v - 14, 0, 30)))), tight = Math.atan((v * v) / (g * TIGHT)); return share > 1 ? Math.min(safe * share, tight, FLAT) : Math.min(safe, tight) * share;
}

/** Lean needed for a given lateral acceleration, including the tyre-width correction (Cossalter). */
export function leanFor(latAcc: number, cgHeight: number, crown = 0.076, g = 9.81): number {
  const a = Math.atan(latAcc / g);
  return a + Math.asin(clamp((crown * Math.sin(a)) / (cgHeight - crown), -1, 1));
}
