import { fullLean } from '../physics/rider';
import { keyPush, type Simulation } from '../sim';

type Does = 'left' | 'right' | 'gas' | 'brake' | 'rear' | 'hangLeft' | 'hangRight';
/** Riding keys by where they are, not by what is printed on them, so they lie under the same fingers on every keyboard. */
const KEYS: Record<string, Does> = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', Space: 'rear', KeyQ: 'hangLeft', KeyE: 'hangRight' };
/** For the few that send no place with the key, such as on-screen keyboards. */
const NAMES: Record<string, string> = { a: 'KeyA', d: 'KeyD', w: 'KeyW', s: 'KeyS', q: 'KeyQ', e: 'KeyE', ' ': 'Space', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown' };
type Press = Pick<KeyboardEvent, 'code' | 'key'>;
const placeOf = (e: Press) => e.code || NAMES[e.key.toLowerCase()] || '';
export const isRiding = (e: Press) => placeOf(e) in KEYS;
/** The number on a key of the top row or the number pad, also where that row types letters, as on a Czech or French keyboard. */
export const digit = (e: Press) => Number(/^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? (/^\d$/.test(e.key) ? e.key : NaN));

/** Most a key asks for without help: a push forward [m/s2], and shares of the front and the rear brake. `HELPED` is the same for the assisted ride, which turns it into a push of its own, see `tick` in sim.ts. */
const PUSH = 3.2, FRONT = 0.32, REAR = 0.4, HELPED = { throttle: 0.75, brake: 0.55, rear: 0.6 };
/** Slowest a leaning bike can still be balanced [m/s]. */
const CRAWL = 5;

/**
 * Turns keys, which are either down or up, into what two hands and a foot would do: a tap is a little, holding on is a lot.
 * A key cannot say "gently, I am leaning", so without help it leaves the tyres the grip that the lean needs. A trigger or a thumb can say it, and gets what it asks for.
 */
export class Keys {
  private held: string[] = []; private steer = 0; private front = 0; private rear = 0; private gas = 0; /** Which way the steering key goes, and for how long it has been down */ private way = 0; private long = 0;
  down(e: Press) { const p = placeOf(e); if (p in KEYS && !this.held.includes(p)) this.held.push(p); }
  up(e: Press) {
    // while Cmd is down a Mac does not say when other keys come up, so afterwards none of them can be trusted
    if (e.key === 'Meta') return this.clear(); const p = placeOf(e); this.held = this.held.filter((q) => q !== p);
  }
  clear() { this.held = []; }
  /** Hands off, for a new ride. Keys that are still down stay down. */
  rest() { this.steer = this.front = this.rear = this.gas = this.long = 0; }
  private on(d: Does) { return this.held.some((p) => KEYS[p] === d); }
  /** Of two opposite keys the one pressed last counts, so changing sides needs no clean release. */
  private side(minus: Does, plus: Does) { for (let i = this.held.length - 1; i >= 0; i--) { const d = KEYS[this.held[i]]; if (d === minus) return -1; if (d === plus) return 1; } return 0; }
  /** How much of the full lean a held key asks for: what the road just ahead needs at this speed, if it bends to that side, and a bit more. Full lean on a straight would throw the bike across the road before anyone can let go. Whoever keeps holding gets it all. */
  private reach(S: Pick<Simulation, 'bike' | 'auto' | 'c'>, side: number) {
    const L = S.auto.line, v = S.bike.speed, at = S.auto.near.i, to = Math.min(L.n - 1, Math.round(at + 4 + v * 0.8)); let k = 0; for (let i = Math.max(0, at - 2); i <= to; i++) k = Math.max(k, -L.k[i] * side);
    const first = Math.min(1, (Math.atan((v * v * k) / 9.81) * 1.2 + 0.14) / fullLean(v, L.mu, S.c.maxLean)); return first + (1 - first) * Math.max(0, Math.min(1, (this.long - 0.6) / 0.8));
  }
  /** Once per frame: what the keys ask for goes into the ride's input. */
  read(dt: number, S: Pick<Simulation, 'mode' | 'time' | 'bike' | 'auto' | 'input' | 'c'>) {
    const I = S.input, b = S.bike, on = (d: Does) => this.on(d);
    const side = this.side('left', 'right'); this.long = side && side === this.way ? this.long + dt : 0; this.way = side; this.steer = keyPush(this.steer, side, dt); I.steer = this.steer * (S.mode === 'raw' ? this.reach(S, Math.sign(this.steer)) : 1); I.hang = this.side('hangLeft', 'hangRight');
    // the first half of the lever comes at once, the rest over the next half second
    const squeeze = (now: number, down: boolean) => (down ? Math.min(1, now + dt * (now < 0.5 ? 6 : 1.2)) : Math.max(0, now - dt * 9));
    this.front = squeeze(this.front, on('brake')); this.rear = squeeze(this.rear, on('rear')); this.gas = on('gas') ? Math.min(1, this.gas + dt * 5) : Math.max(0, this.gas - dt * 9);
    if (S.mode !== 'raw') { I.throttle = this.gas * HELPED.throttle; I.brake = this.front * HELPED.brake; I.rear = this.rear * HELPED.rear; }
    else {
      const mu = S.auto.line.mu, lat = Math.tan(Math.min(1.2, Math.max(Math.abs(b.lean), Math.abs(S.auto.lean.ref)))) / (0.65 * mu), left = Math.sqrt(Math.max(0, 1 - lat * lat)), firm = left * Math.min(1, mu / 1.05), [lo, hi] = b.driveRange(b.speed);
      // nobody can balance a leaning bike at walking pace: the brakes let go before that, and without the brakes the idling engine keeps it rolling
      const over = Math.max(Math.abs(b.lean), Math.abs(S.auto.lean.ref)) > 0.09, roll = over ? Math.max(0, Math.min(1, (b.speed - CRAWL) / 2)) : 1, part = (a: number) => Math.max(0, Math.min(1, (b.totalMass * a - lo) / (hi - lo)));
      I.brake = this.front * firm * roll * FRONT; I.rear = this.rear * firm * roll * REAR; I.throttle = Math.max(this.gas * part(PUSH * firm), I.brake + I.rear > 0.02 ? 0 : part(1.5) * Math.max(0, Math.min(1, CRAWL + 0.7 - b.speed)));
    }
    if (S.time < 1 && !on('brake') && !on('rear')) I.throttle = Math.max(I.throttle, 0.12); // rolling while the player finds the keys
  }
}
