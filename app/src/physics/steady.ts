import { D, G, L, type Bike } from './bike';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** Extra grip a player's tyres have. */
export const GRIP = 1.4;
/** Tightest turn at walking pace [m]. */
const TIGHT = 3.5;
/** How far the bike may tip forwards or backwards against the ground before the hand stops it [rad]. */
const PLAY = 0.07;
/** Speed backwards [m/s]. */
const BACK = 2.2;

/**
 * How fast a player can turn at this speed [rad/s]: tight when slow, wide when fast, as far as the tyres hold. `mu` is the grip of the road without the extra, `most` the lean the rider is willing to use [degrees],
 * to which a player gets a bit more.
 */
export const fullTurn = (v: number, mu: number, most: number) => Math.min(v / TIGHT, Math.min(Math.tan(((most + 8) * Math.PI) / 180), 0.8 * GRIP * mu) * G / Math.max(1, v));

/**
 * The bike of a player, the way bikes in games are: it never has to be balanced. A steady hand holds it at the lean that fits the turn, and the bars go to the angle the turn needs, instead of the rider pushing them
 * the other way first and catching the bike as it falls over. Nothing here waits for anything else to swing back, so nothing can start to weave. Everything below the rider is as real as in the computer's ride:
 * engine, brakes, suspension, bumps, sliding tyres and whatever the bike runs into.
 */
export class Steady {
  /** Lean [rad] and how fast it changes, as the hand wants them now */ lean = 0; leanRate = 0; /** Turn that belongs to it [rad/s], left positive */ turn = 0; /** Rolling backwards, slowly and with the feet down */ back = false;
  reset() { this.lean = this.leanRate = this.turn = 0; this.back = false; }
  /** Torque on the bars for a turn of `want` [rad/s], left positive. */
  update(b: Bike, want: number, dt: number): number {
    const v = Math.max(1.5, b.speed), to = -Math.atan((v * want) / G), w = 9;
    this.leanRate += clamp(w * w * (to - this.lean) - 2 * w * this.leanRate, -22, 22) * dt; this.leanRate = clamp(this.leanRate, -2.6, 2.6); this.lean += this.leanRate * dt;
    const ahead = b.u[0] * b.R[0] + b.u[1] * b.R[3] < 0 ? -1 : 1, turn = (-G * Math.tan(this.lean)) / v; this.turn = turn * ahead; // backwards, bars to the left swing the front to the right
    // the angle of the front wheel on the road for this turn, seen from the bars of a leaning bike, and a bit more or less when it does not turn enough or too much
    const on = (b.p.p.fAxle[0] * (turn + 0.35 * clamp(turn - ahead * b.u[5], -0.6, 0.6))) / v, bars = clamp(Math.atan((on * Math.cos(this.lean)) / Math.cos(b.p.rake)), -0.9 * b.p.steerLimit, 0.9 * b.p.steerLimit);
    return clamp(6000 * (bars - b.q[D.steer]) - 190 * b.u[D.steer], -900, 900);
  }
  /** The hand itself, as an extra force in the bike's own equations of motion. */
  push(b: Bike) {
    const { R, u, P } = b, h = Math.hypot(R[0], R[3]) || 1, fx = R[0] / h, fy = R[3] / h;
    const roll = clamp(30000 * (this.lean - b.lean) + 4500 * (this.leanRate - b.leanRate), -7000, 7000), yaw = clamp(700 * (this.turn - u[5]), -900, 900);
    if (this.back) { const f = b.totalMass * clamp(2 * (-BACK - (u[0] * fx + u[1] * fy)), -2.5, 0); b.force(L.main, P[0], P[1], P[2], f * fx, f * fy, 0); }
    // hard on the brakes the back may rise a little and hard on the throttle the front, but neither goes over
    const F = b.front.contact, B = b.rear.contact, slope = clamp(Math.atan2(F[2] - B[2], Math.max(0.5, Math.hypot(F[0] - B[0], F[1] - B[1]))), -0.45, 0.45), nose = b.pitch + slope, past = nose - clamp(nose, -PLAY, PLAY), rate = u[4] * fx - u[3] * fy;
    const pitch = past ? clamp(-26000 * past - 3200 * rate, -9000, 9000) : 0;
    b.force(L.main, P[0], P[1], P[2], 0, 0, 0, roll * fx - pitch * fy, roll * fy + pitch * fx, yaw);
  }
}
