import { Band, clamp, Line, Low, Noise, ramp, Smear } from './dsp';

/** Metres of exhaust from each cylinder to where they join. Not published: estimated from the layout, the pipe from the far side has to cross under the engine. */
const PIPE = [0.62, 0.94];
/** Speed of sound in hot exhaust gas, about 500 °C. */
const GAS = 550;

/**
 * The boxer twin of the R 1200 GS, 1170 cc. Both pistons reach the top together but only one of them fires, so there is
 * one power stroke per crank turn and the note is rpm / 60. The two sides are not quite alike: pipes of different length
 * and a slightly weaker second cylinder repeat only every second turn, which is the uneven beat heard under that note.
 *
 * Each exhaust stroke sends a pressure pulse down its own pipe, where it echoes, and both meet in the silencer. BMW fits a
 * flap there that opens with speed and load. On a closed throttle the engine only pumps air, with an odd pop in the pipe.
 */
export class Engine {
  /** The three places sound comes from, renewed by every `tick` */ exhaust = 0; intake = 0; mech = 0;
  /** Crank turns within one full cycle, 0 to 2 */ phase = 0;
  private step = 0; private load = 0; private fire = 1; private over = 0; private flap = 0; private rough = 0; private strong = 1;
  private at = [0, 1]; private amp = [0.2, 0.2]; private wide = [0.05, 0.05]; private noise = new Noise(7001);
  private pipe: Line[]; private back = [new Low(), new Low()]; private go: number[]; private click = 0; private knock = 0; private fall: number;
  private body = new Band(); private mid = new Band(); private rasp = new Band(); private rush = new Band(); private dc = new Low(); private smear: Smear[];
  private box = new Band(); private honk = new Band(); private suck = new Band(); private tick1 = new Band(); private tick2 = new Band(); private block = new Band();

  constructor(private sr: number) {
    this.go = PIPE.map((m) => (m / GAS) * sr); this.pipe = this.go.map((n) => new Line(2 * n + 4)); this.back.forEach((b) => b.set(1900, sr)); this.smear = [0.00171, 0.00293, 0.00467].map((t) => new Smear(t * sr, 0.55)); this.fall = Math.exp(-1 / (0.0011 * sr)); this.dc.set(28, sr);
    this.box.set(148, 1.8, sr); this.honk.set(305, 2.6, sr); this.suck.set(820, 0.9, sr); this.tick1.set(1650, 1.6, sr); this.tick2.set(3700, 2, sr); this.block.set(780, 2.4, sr);
  }
  /** What the engine is doing for the next few samples. `rps` crank turns per second, `load` and `fire` 0 to 1, `over` how much it is braking the bike. */
  set(rps: number, load: number, fire: number, over: number) {
    this.step = rps / this.sr; this.load = load; this.fire = fire; this.over = over; this.strong = 0.55 + 0.45 * clamp(rps / 75, 0, 1.6);
    this.flap = 0.14 + 0.86 * ramp(load * 0.75 + rps / 150, 0.2, 1.05); this.rough = 0.05 + 0.14 * (1 - ramp(load, 0.05, 0.4)) + 0.25 * over;
    this.body.set(195 + 45 * this.flap, 0.95, this.sr); this.mid.set(440 + 90 * load, 0.9, this.sr); this.rasp.set(1050 + 500 * load, 0.8, this.sr); this.rush.set(1500 + rps * 9, 0.55, this.sr);
  }
  tick() {
    const { noise, load } = this, n = noise.next(); let join = 0, air = 0; this.phase += this.step; if (this.phase >= 2) this.phase -= 2;
    for (let c = 0; c < 2; c++) {
      let u = this.phase - c; if (u < 0) u += 2; const was = this.at[c]; this.at[c] = u; // crank turns since this exhaust valve opened
      if (u < was) { // a new exhaust stroke: no two burn quite alike
        const burn = (0.26 + 0.74 * Math.pow(load, 0.9)) * (1 - 0.35 * this.over) * (c ? 0.84 : 1) * Math.max(0.1, 1 + this.rough * noise.next() * 1.4), pop = this.over > 0.25 && noise.unit() < 0.075 * this.over;
        this.amp[c] = 0.035 + this.fire * (pop ? 0.3 + 0.25 * noise.unit() : burn); this.wide[c] = pop ? 0.03 : 0.052 + 0.02 * (1 - load) + 0.004 * noise.next();
      }
      if (was < 0.62 && u >= 0.62) this.click += 0.5 + 0.2 * n; if (was < 1.2 && u >= 1.2) this.click += 0.75 + 0.25 * n; // valves closing
      if (was < 1.64 && u >= 1.64) this.knock += this.fire * (0.22 + 0.78 * load) * (c ? 0.9 : 1);
      let p = 0; if (u < 0.75) { const x = u / this.wide[c], A = this.amp[c]; p = 1.35 * A * (Math.exp(-0.9 * x) - Math.exp(-11 * x)) + (u < 0.56 ? 0.24 * A * Math.sin((Math.PI * u) / 0.56) : 0); p += 0.55 * load * p * p; } // the burst when the valve opens, then the piston pushing the rest out
      const L = this.pipe[c], g = this.go[c]; L.write(p * this.strong - 0.46 * this.back[c].run(L.read(2 * g - 1))); join += L.read(g);
      if (u > 0.62 && u < 1.2) { const s = Math.sin((Math.PI * (u - 0.62)) / 0.58); air += s * s * (c ? 0.92 : 1); }
    }
    for (const q of this.smear) join = q.run(join);
    const b = (this.body.run(join), this.body.lp), flow = join > 0 ? join : 0, all = b * 0.85 + (0.3 + 0.7 * this.flap) * 0.95 * this.mid.run(join) + this.flap * (0.62 * this.rasp.run(join) + 0.5 * this.rush.run(n * flow)); this.exhaust = all - this.dc.run(all);
    const open = 0.06 + 0.94 * load, s = -air * open * this.strong; this.intake = 0.75 * this.box.run(s) + 0.85 * this.honk.run(s) + 0.5 * open * this.suck.run(n * air * open);
    this.click *= this.fall; this.knock *= this.fall; const e = n * this.click; this.mech = 0.55 * this.tick1.run(e) + 0.4 * this.tick2.run(e) + 0.8 * this.block.run(n * this.knock) + 0.012 * load * Math.sin(2 * Math.PI * 23 * this.phase);
  }
}
