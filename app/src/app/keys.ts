import { fullTurn } from '../physics/steady';
import { keyPush, type Simulation } from '../sim';

type Riding = Pick<Simulation, 'mode' | 'time' | 'bike' | 'auto' | 'input' | 'c'>;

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

/** Most a key asks of the throttle, the front and the rear brake. */
const GAS = 0.7, FRONT = 0.6, REAR = 0.8;

/**
 * Turns keys, which are either down or up, into what two hands and a foot would do: a tap is a little, holding on is a lot.
 * A key cannot say "only as far as this bend", so without help it starts with about that much. A stick or a thumb can say it, and gets what it asks for.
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
  /** How much of the tightest turn a key asks for at first: what the road just ahead needs, if it bends to that side, and a bit more. On a straight the whole of it would have the bike in the ditch before anyone can let go. Whoever keeps holding gets it all. */
  private reach(S: Riding, side: number) {
    const L = S.auto.line, v = Math.max(1, S.bike.speed), at = S.auto.near.i, to = Math.min(L.n - 1, Math.round(at + 4 + v * 0.8)); let k = 0; for (let i = Math.max(0, at - 2); i <= to; i++) k = Math.max(k, -L.k[i] * side);
    const first = Math.min(1, (v * k * 1.5 + 1.4 / v) / fullTurn(v, L.mu, S.c.maxLean)); return first + (1 - first) * Math.max(0, Math.min(1, (this.long - 0.6) / 0.8));
  }
  /** Once per frame: what the keys ask for goes into the ride's input. */
  read(dt: number, S: Riding) {
    const I = S.input, on = (d: Does) => this.on(d);
    const side = this.side('left', 'right'); this.long = side && side === this.way ? this.long + dt : 0; this.way = side; this.steer = keyPush(this.steer, side, dt); I.steer = this.steer * (S.mode === 'raw' ? this.reach(S, Math.sign(this.steer)) : 1); I.hang = this.side('hangLeft', 'hangRight');
    // the first half of the lever comes at once, the rest over the next moment
    const squeeze = (now: number, down: boolean) => (down ? Math.min(1, now + dt * (now < 0.5 ? 8 : 2)) : Math.max(0, now - dt * 10));
    this.front = squeeze(this.front, on('brake')); this.rear = squeeze(this.rear, on('rear')); this.gas = on('gas') ? Math.min(1, this.gas + dt * 6) : Math.max(0, this.gas - dt * 10);
    I.throttle = this.gas * GAS; I.brake = this.front * FRONT; I.rear = this.rear * REAR; if (S.time < 1 && !on('brake') && !on('rear')) I.throttle = Math.max(I.throttle, 0.12); // rolling while the player finds the keys
  }
}
