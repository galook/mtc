import { Band, clamp, Line, Low, Noise, ramp, Smear } from './dsp';
import type { Real } from './real';
import { Turns } from './turns';

/** Metres of exhaust from each cylinder to where they join. Not published: estimated from the layout, the pipe from the far side has to cross under the engine. */
const PIPE = [0.62, 0.94];
/** Speed of sound in hot exhaust gas, about 500 °C. */
const GAS = 550;
/** Where pipes and silencer ring [Hz, sharpness, level, how much more of it with an open throttle]. Fitted to recordings of an R 1150 RT at 2600 to 5400 rpm: its overtones are nearly as strong as the note itself up to 650 Hz. */
const VOICE = [[95, 1, 0.62, 0.3], [285, 1.5, 0.55, 0.3], [385, 2.6, 0.62, 0.9], [590, 2.4, 0.72, 0.9], [930, 1.7, 0.42, 1], [1650, 1.3, 0.16, 1.4]] as const;

/**
 * The boxer twin of the R 1200 GS, 1170 cc. Both pistons reach the top together but only one of them fires, so there is
 * one power stroke per crank turn and the note is rpm / 60. The two sides are not quite alike: pipes of different length
 * and a slightly weaker second cylinder repeat only every second turn, which is the uneven beat heard under that note.
 *
 * Everything the engine itself does, valves, gears, injectors and the breath of the cylinders, is a recording of a real
 * one, see `Turns`. It was made with a telephone beside a bike that stood still, so two things are missing in it and are
 * worked out here: the deep part of the exhaust, and what an open throttle does. Each exhaust stroke sends a pressure
 * pulse down its own pipe, where it echoes, and both meet in the silencer. BMW fits a flap there that opens with speed
 * and load. On a closed throttle the engine only pumps air, with an odd pop in the pipe.
 */
export class Engine {
  /** The three places sound comes from, renewed by every `tick` */ exhaust = 0; intake = 0; mech = 0;
  /** Crank turns within one full cycle, 0 to 2 */ phase = 0;
  private step = 0; private rps = 0; private load = 0; private fire = 1; private over = 0; private flap = 0; private rough = 0; private strong = 1; private loud = 0; private pops = 0; /** The recording fades in when it arrives in the middle of a ride */ private known = 0;
  private at = [0, 1]; private amp = [0.2, 0.2]; private wide = [0.05, 0.05]; private noise = new Noise(7001); private turns: Turns | null = null;
  private pipe: Line[]; private back = [new Low(), new Low()]; private go: number[];
  private voice = PIPE.map((_, c) => VOICE.map(() => new Band())); private much = VOICE.map(() => 0); private rush = new Band(); private dc = new Low(); private smear: Smear[];
  private box = new Band(); private honk = new Band(); private suck = new Band();

  constructor(private sr: number) {
    this.go = PIPE.map((m) => (m / GAS) * sr); this.pipe = this.go.map((n) => new Line(2 * n + 4)); this.back.forEach((b) => b.set(1900, sr)); this.smear = [0.00171, 0.00293, 0.00467].map((t) => new Smear(t * sr, 0.45)); this.dc.set(28, sr);
    this.voice.forEach((v, c) => v.forEach((b, i) => b.set(VOICE[i][0] * (c ? 0.95 : 1.02), VOICE[i][1], sr))); // no two pipes ring alike: the uneven beat goes all the way up
    this.box.set(148, 1.8, sr); this.honk.set(305, 2.2, sr); this.suck.set(820, 0.9, sr);
  }
  /** Until this is called only the exhaust and the intake are heard. */
  learn(real: Real) { this.turns = real.pieces.some((p) => p.kind === 'engine') ? new Turns(real, this.sr) : null; }
  /** What the engine is doing for the next few samples. `rps` crank turns per second and `pace` how much slower they come in slow motion, `load` and `fire` 0 to 1, `over` how much it is braking the bike. */
  set(rps: number, pace: number, load: number, fire: number, over: number) {
    const k = rps / 60; this.rps = rps; this.step = (rps * pace) / this.sr; this.load = load; this.fire = fire; this.over = over; this.strong = 0.4 + 0.6 * clamp(k, 0, 1.9);
    this.flap = 0.14 + 0.86 * ramp(load * 0.75 + rps / 150, 0.2, 1.05); this.rough = 0.05 + 0.14 * (1 - ramp(load, 0.05, 0.4)) + 0.25 * over;
    VOICE.forEach(([, , g, more], i) => { this.much[i] = g * (1 + more * load) * (i > 2 ? 0.45 + 0.55 * this.flap : 1); }); this.rush.set(1300 + rps * 8, 0.55, this.sr);
    this.loud = 0.72 * Math.pow(clamp(k, 0, 2.2), 0.85) * (0.75 + 0.45 * load) * (0.2 + 0.8 * fire) * ramp(rps, 2, 11) * (this.known = this.turns ? Math.min(1, this.known + 0.02) : 0); // standing tests of this engine rise by about 14 dB from idling to 3900 rpm
  }
  tick() {
    const { noise, load, much } = this, n = noise.next(); let all = 0, join = 0, air = 0; this.phase += this.step; if (this.phase >= 2) this.phase -= 2;
    for (let c = 0; c < 2; c++) {
      let u = this.phase - c; if (u < 0) u += 2; const was = this.at[c]; this.at[c] = u; // crank turns since this exhaust valve opened
      if (u < was) { // a new exhaust stroke: no two burn quite alike
        this.pops = clamp(this.pops * 0.93 + 0.12 * noise.next(), -0.4, 0.4); // pops come in handfuls
        const burn = (0.26 + 0.74 * Math.pow(load, 0.9)) * (1 - 0.35 * this.over) * (c ? 0.82 : 1) * Math.max(0.1, 1 + this.rough * noise.next() * 1.4), pop = this.over > 0.25 && noise.unit() < this.over * (0.05 + 0.5 * Math.max(0, this.pops));
        this.amp[c] = 0.035 + this.fire * (pop ? 0.35 + 0.4 * noise.unit() : burn); this.wide[c] = pop ? 0.02 : 0.045 + 0.02 * (1 - load) + 0.004 * noise.next(); if (this.step > 1e-6) this.turns?.turn(c, this.rps, 1 / this.step);
      }
      let p = 0; if (u < 0.75) { const x = u / this.wide[c], A = this.amp[c]; p = 1.35 * A * (Math.exp(-0.9 * x) - Math.exp(-11 * x)) + (u < 0.56 ? 0.24 * A * Math.sin((Math.PI * u) / 0.56) : 0); p += 0.55 * load * p * p; } // the burst when the valve opens, then the piston pushing the rest out
      const L = this.pipe[c], g = this.go[c], V = this.voice[c]; L.write(p * this.strong - 0.46 * this.back[c].run(L.read(2 * g - 1))); const q = L.read(g) * (0.92 + 0.16 * n * load); join += q; for (let i = 0; i < V.length; i++) all += much[i] * V[i].run(q);
      if (u > 0.62 && u < 1.2) { const s = Math.sin((Math.PI * (u - 0.62)) / 0.58); air += s * s * (c ? 0.92 : 1); }
    }
    all += 0.4 * this.flap * this.rush.run(n * Math.max(0, join)); for (const q of this.smear) all = q.run(all); this.exhaust = (1.15 / (1 + 0.5 * load)) * (all - this.dc.run(all)); // wide open is louder than this in truth, but there has to be room left for it
    const open = 0.06 + 0.94 * load, s = -air * open * this.strong; this.intake = 0.6 * this.box.run(s) + 0.85 * this.honk.run(s) + 0.6 * open * this.suck.run(n * air * open);
    this.mech = this.turns ? this.loud * this.turns.tick(this.phase % 1) : 0;
  }
}
