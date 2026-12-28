import { D, G, L, type Bike, type WheelState } from './bike';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** A leaning bike turns as if it leaned this much less, because its wide tyres roll over to the side. */
const WIDE = 0.87;
/** The lean [rad] that goes with cornering at `a` [m/s2], left positive, and the other way round. */
export const leanOf = (a: number) => -Math.atan(a / G) / WIDE;
const corners = (lean: number) => -G * Math.tan(WIDE * lean);
/** Past the angle at which it holds best a tyre only slides further, and a locked or spinning one slides anyway. */
const slides = (w: WheelState) => w.fz > 50 && (w.slideV > 3 || (w.slideV > 0.8 && Math.abs(w.beta) > 0.07 + 0.07 * w.peak));

/** How quickly the bars find that balance [1/s]. */
const TRIM = 4;
/**
 * How a player steers. A rider balances the bike by pushing its bars away from the bend first and then catching it, and with keys, which are on or off, that never stops swaying. So while both tyres grip, the bike is taken
 * straight to the lean that is asked for, and the bars to the angle that goes with it.
 * This is steering and nothing else. The tyres carry the bike round the bend with the grip they have. Once one of them slides, or a hard part lifts them off the road, the hand lets go and the bike does what it does with
 * the computer's rider on it.
 */
export class Steady {
  /** Lean [rad] and how it changes, as the hand wants them now */ lean = 0; leanRate = 0; private leanAcc = 0; /** Turn that the bars add or take away until the bike turns as much as its lean calls for [rad/s] */ private trim = 0; /** Share of its grip the busier tyre has used over the last moment */ private used = 0; /** How firmly the hand holds: 1 while the tyres grip, 0 once they do not */ hold = 1;
  reset(lean = 0) { this.lean = lean; this.leanRate = this.leanAcc = this.trim = this.used = 0; this.hold = 1; }
  /** Torque on the bars for a lean of `to` [rad], `calm` of the usual quickness. Call once per step, before `push`. */
  update(b: Bike, to: number, calm: number, dt: number): number {
    // with ABS or on oil a tyre can be at its end without sliding much: then it no longer holds the bike up, and the hand must not do it instead
    const share = (w: WheelState) => (w.fz > 50 ? w.use : 0); this.used += (Math.max(share(b.front), share(b.rear)) - this.used) * Math.min(1, dt / 0.25);
    const lost = this.used > 1 || slides(b.front) || slides(b.rear) || (b.scrape > 700 && b.scrapeKind !== 'peg');
    this.hold = clamp(this.hold + (lost ? -8 : 2) * dt, 0, 1); if (this.hold < 0.02) { this.lean = b.lean; this.leanRate = b.leanRate; }
    const v = Math.max(1.5, b.speed), w = 9, was = this.leanRate; this.leanRate = clamp(was + clamp(w * w * (to - this.lean) - 2 * w * was, -18 * calm, 18 * calm) * dt, -2.4 * calm, 2.4 * calm); this.leanAcc = (this.leanRate - was) / dt; this.lean += this.leanRate * dt;
    // the angle of the front wheel on the road for this turn, seen from the bars of a leaning bike. Then more or less, until lean and turn balance each other as they do on a real bike: the hand must not carry it round tighter than that
    const turn = corners(this.lean) / v, miss = clamp(turn - b.u[5], -0.6, 0.6); this.trim = clamp(this.trim + TRIM * miss * dt, -0.8, 0.8); if (b.speed < 3 || this.hold < 1) this.trim *= 1 - 4 * dt; const on = (b.p.p.fAxle[0] * (turn + 0.35 * miss + this.trim)) / v, bars = clamp(Math.atan((on * Math.cos(this.lean)) / Math.cos(b.p.rake)), -0.9 * b.p.steerLimit, 0.9 * b.p.steerLimit);
    return clamp(6000 * (bars - b.q[D.steer]) - 190 * b.u[D.steer], -900, 900);
  }
  /** The hand on the bike, as an extra force in its own equations of motion. */
  push(b: Bike) {
    if (!this.hold) return; const { R, P } = b, h = Math.hypot(R[0], R[3]) || 1, fx = R[0] / h, fy = R[3] / h, roll = this.hold * clamp(30000 * (this.lean - b.lean) + 4500 * (this.leanRate - b.leanRate), -7000, 7000);
    // it swings the bike about the ground, not about its middle, or leaning over would push the tyres aside and lift them
    const m = this.hold * b.totalMass * b.cgHeight, s = Math.sin(this.lean), c = Math.cos(this.lean), side = m * (c * this.leanAcc - s * this.leanRate ** 2), up = -m * (s * this.leanAcc + c * this.leanRate ** 2);
    b.force(L.main, P[0], P[1], P[2], side * fy, -side * fx, up, roll * fx, roll * fy, 0);
  }
}
