import { fullLean } from '../physics/rider';
import type { Simulation } from '../sim';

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
/**
 * Leaning with a key, without help. `SOON` is how long a held key takes to the lean the road just ahead needs [s], `MORE` how much of the safe lean it adds each second after that, `PAST` the same once the lean is no longer safe, up to `MOST`, which no tyre holds, `SWAP` how fast a key for the other side takes
 * the old lean away [1/s], and `FADE` how slowly the lean goes once the key is up [s]. Between two taps it hardly goes, so tapping holds a lean, and more of it the more of the time the key is down. Once the key has been up for about `GAP` [s] that
 * was no tap, the hand has let go: what the road does not need goes quickly. The rest keeps fading slowly, or the bike would stand up in the middle of a bend.
 */
const SOON = 0.22, MORE = 0.7, PAST = 0.35, MOST = 2.2, SWAP = 5, FADE = 0.35, GAP = 0.15;
/** How long the throttle takes to follow the key, the same both ways, so that tapping half of the time is half throttle [s]. */
const ROLL = 0.11;
/** Slowest a leaning bike can still be balanced [m/s]. */
const CRAWL = 5;

/** A brake lever. The first half comes at once, the rest over the next half second, as the weight moves onto the front tyre. That takes a moment to go again too, so a hand that was off the lever only briefly finds most of it where it was. */
class Lever {
  private at = 0; private bite = 0;
  pull(dt: number, down: boolean) {
    if (!down) { this.bite *= Math.exp(-dt / 0.35); return (this.at = Math.max(0, this.at - dt * 9)); }
    if (this.at >= 0.5) this.bite = Math.min(1, this.bite + dt * 2.4); return (this.at = Math.min(0.5 + 0.5 * this.bite, this.at + dt * 6));
  }
}

/**
 * Turns keys, which are either down or up, into what two hands and a foot would do: a tap is a little, holding on is a lot.
 * Without help nothing in here keeps the player from falling: who holds on too long leans too far, and the brakes and the throttle pull as hard in a bend as on a straight.
 */
export class Keys {
  private held: string[] = []; /** Went down and up again between two pictures: a tap all the same */ private brief: string[] = []; private fresh: string[] = []; /** Share of the safe lean, right positive, and past 1 further than is safe */ private steer = 0; /** How long no steering key has been down [s] */ private idle = 0; private gas = 0; private front = new Lever(); private rear = new Lever();
  down(e: Press) { const p = placeOf(e); if (p in KEYS && !this.held.includes(p)) { this.held.push(p); this.fresh.push(p); } }
  up(e: Press) {
    // while Cmd is down a Mac does not say when other keys come up, so afterwards none of them can be trusted
    if (e.key === 'Meta') return this.clear(); const p = placeOf(e); this.held = this.held.filter((q) => q !== p); if (this.fresh.includes(p)) this.brief.push(p);
  }
  clear() { this.held = []; this.brief = []; this.fresh = []; }
  /** Hands off, for a new ride. Keys that are still down stay down. */
  rest() { this.steer = this.gas = 0; this.front = new Lever(); this.rear = new Lever(); this.brief = []; }
  private on(d: Does) { return this.held.some((p) => KEYS[p] === d) || this.brief.some((p) => KEYS[p] === d); }
  /** Of two opposite keys the one pressed last counts, so changing sides needs no clean release. */
  private side(minus: Does, plus: Does) { const all = [...this.held, ...this.brief]; for (let i = all.length - 1; i >= 0; i--) { const d = KEYS[all[i]]; if (d === minus) return -1; if (d === plus) return 1; } return 0; }
  /** How much of the safe lean the road just ahead needs at this speed, if it bends to that side, and a bit more. On a straight that is only a little: full lean would throw the bike across the road before anyone can let go. */
  private need(S: Pick<Simulation, 'bike' | 'auto' | 'c'>, side: number) {
    const L = S.auto.line, v = S.bike.speed, at = S.auto.near.i, to = Math.min(L.n - 1, Math.round(at + 4 + v * 0.8)); let k = 0; for (let i = Math.max(0, at - 2); i <= to; i++) k = Math.max(k, -L.k[i] * side);
    return Math.min(1, (Math.atan((v * v * k) / 9.81) * 1.2 + 0.14) / fullLean(v, L.mu, S.c.maxLean));
  }
  /** The lean goes on from where it is, whatever the keys do: a new press adds to what the last one left, and nothing ever jumps. */
  private lean(dt: number, side: number, need: number) {
    for (let left = dt; left > 1e-9; left -= 0.002) { // in small steps, so that it feels the same at any number of pictures a second
      const h = Math.min(0.002, left), x = this.steer * side; this.idle = side ? 0 : this.idle + h;
      if (!side) this.steer -= this.steer * (h / FADE) * (Math.abs(this.steer) > need ? Math.min(5, 1 + (this.idle / GAP) ** 2) : 1); else this.steer = side * (x < 0 ? Math.min(0, x + h * (SWAP - x / FADE)) : Math.min(MOST, x + h * (x < need ? need / SOON : x < 1 ? MORE : PAST)));
    }
    if (!side && Math.abs(this.steer) < 0.002) this.steer = 0;
  }
  /** Once per frame: what the keys ask for goes into the ride's input. */
  read(dt: number, S: Pick<Simulation, 'mode' | 'time' | 'bike' | 'auto' | 'input' | 'c'>) {
    const I = S.input, b = S.bike, on = (d: Does) => this.on(d);
    const side = this.side('left', 'right'); if (S.mode === 'raw') this.lean(dt, side, this.need(S, side || Math.sign(this.steer))); I.steer = S.mode === 'raw' ? this.steer : side; /* with help the ride itself moves across smoothly */ I.hang = this.side('hangLeft', 'hangRight');
    const front = this.front.pull(dt, on('brake')), rear = this.rear.pull(dt, on('rear')); this.gas += ((on('gas') ? 1 : 0) - this.gas) * (1 - Math.exp(-dt / ROLL)); if (!on('gas')) { if (on('brake')) this.gas -= dt * 9; if (this.gas < 0.01) this.gas = 0; }
    this.brief = []; this.fresh = [];
    if (S.mode !== 'raw') { I.throttle = this.gas * HELPED.throttle; I.brake = front * HELPED.brake; I.rear = rear * HELPED.rear; }
    else {
      const firm = Math.min(1, S.auto.line.mu / 1.05) /* a wet or loose road is braked on more gently from the start */, [lo, hi] = b.driveRange(b.speed);
      // nobody can balance a leaning bike at walking pace: the brakes let go before that, and without the brakes the idling engine keeps it rolling
      const over = Math.max(Math.abs(b.lean), Math.abs(S.auto.lean.ref)) > 0.09, roll = over ? Math.max(0, Math.min(1, (b.speed - CRAWL) / 2)) : 1, part = (a: number) => Math.max(0, Math.min(1, (b.totalMass * a - lo) / (hi - lo)));
      I.brake = front * firm * roll * FRONT; I.rear = rear * firm * roll * REAR; I.throttle = Math.max(this.gas * part(PUSH * firm), I.brake + I.rear > 0.02 ? 0 : part(1.5) * Math.max(0, Math.min(1, CRAWL + 0.7 - b.speed)));
    }
    if (S.time < 1 && !on('brake') && !on('rear')) I.throttle = Math.max(I.throttle, 0.12); // rolling while the player finds the keys
  }
}
