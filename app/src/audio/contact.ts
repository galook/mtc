import { Band, clamp, Low, Noise } from './dsp';
import { peek, type PieceKind, type Real } from './real';

/** Plays a recording of something rubbing for as long as it is needed: short stretches from anywhere in it, each fading into the next, so it never repeats. */
class Rub {
  private L: Float32Array[] = []; private d: (Float32Array | null)[] = [null, null]; private at = [0, 0]; private by = [1, 1]; private u = 0; private step = 0; private k = 0; private rate = 1;
  constructor(private sr: number, private rnd: Noise) {}
  learn(real: Real, kind: PieceKind) { this.L = real.pieces.filter((p) => p.kind === kind).map((p) => p.sound); this.rate = real.rate / this.sr; this.d = [null, null]; }
  /** `pace` is how fast it is played, `long` how many seconds a stretch lasts. */
  tick(pace: number, long: number) {
    if (!this.L.length) return 0; const { d, at, by } = this;
    if ((this.u += this.step) >= 1 || !d[0]) for (let n = d[0] ? 1 : 2; n > 0; n--) { this.k ^= 1; const s = this.L[Math.min(this.L.length - 1, (this.rnd.unit() * this.L.length) | 0)], q = this.rate * pace * (1 + 0.08 * this.rnd.next()), need = 2.6 * long * this.sr * q; d[this.k] = s; by[this.k] = q; at[this.k] = 2 + this.rnd.unit() * Math.max(0, s.length - need); this.u = 0; this.step = 1 / (long * (1 + 0.3 * this.rnd.next()) * this.sr); }
    const w = Math.sqrt(clamp(this.u, 0, 1)), v = Math.sqrt(clamp(1 - this.u, 0, 1)), i = this.k, j = i ^ 1, y = w * peek(d[i]!, at[i]) + v * peek(d[j]!, at[j]); at[0] += by[0]; at[1] += by[1]; return y;
  }
}

/** Tyres on whatever they roll over, and the scrub and squeal when they start to slide. */
export class Tyres {
  private n = new Noise(9001); private roll = new Band(); private low = new Low(); private low2 = new Low(); private hiss = new Band(); private grain = new Band(); private stone = new Band(); private rub = new Band(); private rub2 = new Band(); private tear = new Band(); private wob = new Low(); private judder = new Low(); private cry: Rub;
  private next = 0; private hit = 0; private fall: number;
  private g = { roll: 0, rumble: 0, step: 0, stones: 0, grit: 0, hiss: 0, scrub: 0, squeal: 0, loose: 0, note: 0 };
  constructor(private sr: number) { this.fall = Math.exp(-1 / (0.0035 * sr)); this.low.set(150, sr); this.low2.set(150, sr); this.hiss.set(4600, 0.45, sr); this.grain.set(2500, 0.8, sr); this.stone.set(210, 0.9, sr); this.wob.set(9, sr); this.judder.set(34, sr); this.tear.set(1250, 0.5, sr); this.cry = new Rub(sr, new Noise(6007)); }
  learn(real: Real) { this.cry.learn(real, 'squeal'); }
  /** `beat` cobbles or stones per second under the wheels, `note` pitch of the squeal in Hz. */
  set(roll: number, tone: number, rumble: number, beat: number, stones: number, grit: number, hiss: number, scrub: number, squeal: number, loose: number, note: number) {
    const g = this.g, sr = this.sr; g.roll = roll; g.rumble = rumble; g.step = beat / sr; g.stones = stones; g.grit = grit; g.hiss = hiss; g.scrub = scrub; g.squeal = squeal; g.loose = loose; g.note = note / 960; // the tyres in the recording cry at about 960 Hz
    this.roll.set(tone, 0.75, sr); this.rub.set(390, 1.2, sr); this.rub2.set(930, 1, sr);
  }
  tick() {
    const g = this.g, n = this.n.next(); let y = g.roll * this.roll.run(n) + g.rumble * 5 * this.low2.run(this.low.run(this.n.next()));
    if (g.stones + g.grit > 1e-5) {
      this.next -= g.step; if (this.next <= 0) { const r = this.n.next(); this.next += 1 + 0.22 * r; this.hit = 0.7 + 0.3 * this.n.next(); } this.hit *= this.fall; // one block after another
      const m = this.n.unit() < g.step * 9 ? this.n.next() * 9 : 0; y += g.stones * 5 * this.stone.run(this.hit * (0.6 + 0.4 * n)) + g.grit * this.grain.run(m + n * 0.35);
    }
    if (g.hiss > 1e-5) y += g.hiss * this.hiss.run(n);
    if (g.scrub + g.squeal + g.loose > 1e-5) {
      const w = this.wob.run(this.n.next()) * 14, j = Math.max(0, 0.6 + 15 * this.judder.run(this.n.next())); y += g.scrub * j * (1.1 * this.rub.run(n) + 0.7 * this.rub2.run(n)) + g.loose * j * this.tear.run(n);
      if (g.squeal > 1e-4) y += g.squeal * 3.4 * (0.75 + 0.25 * w) * this.cry.tick(g.note, 0.16);
    }
    return y;
  }
}

/** Parts that can be dragged along, in the order `Synth` expects them. Each colours the scraping with its own frequencies [Hz, sharpness, level]; `dull` is how much of the plain scrape comes through, `pace` how fast it is played: a small part sounds higher than a big one. */
export const DRAGS = [
  { name: 'peg', dull: 0.8, pace: 1.35, ring: [[1850, 7, 0.5], [3350, 9, 0.4], [5200, 9, 0.25]] },
  { name: 'cylinder', dull: 0.9, pace: 0.85, ring: [[640, 4, 0.5], [1210, 6, 0.4], [2180, 7, 0.3]] },
  { name: 'bar', dull: 0.9, pace: 1.15, ring: [[960, 6, 0.4], [2080, 8, 0.35], [3900, 9, 0.2]] },
  { name: 'plastic', dull: 0.7, pace: 0.7, ring: [[410, 2, 0.6], [830, 2.2, 0.5], [1500, 2, 0.3]] },
  { name: 'rail', dull: 0.7, pace: 0.8, ring: [[340, 9, 0.5], [790, 12, 0.5], [1560, 14, 0.35], [2480, 13, 0.25]] },
  { name: 'rider', dull: 0, pace: 0.5, ring: [[620, 0.9, 1.2]] },
  { name: 'earth', dull: 0, pace: 0.4, ring: [[210, 0.8, 1.1], [620, 0.7, 1.2], [1700, 0.6, 0.5]] },
] as const;
/** One kind of part dragging: iron scraped over concrete, played faster and brighter the quicker it slides, coloured by the part, never quite steady because it hops. */
export class Drag {
  private a: Rub; private b: Rub; private rnd: Noise; private hop = new Low(); private top = new Low(); private bands: Band[]; private gain: number[]; private level = 0; private dull: number; private pace: number; private quick = 1;
  constructor(private sr: number, k: number) { const d = DRAGS[k]; this.rnd = new Noise(12007 + k * 77); this.a = new Rub(sr, this.rnd); this.b = new Rub(sr, this.rnd); this.dull = d.dull; this.pace = d.pace; this.bands = d.ring.map(([f, q]) => new Band().set(f, q, sr)); this.gain = d.ring.map((r) => r[2]); this.hop.set(17, sr); }
  learn(real: Real) { this.a.learn(real, 'scrape'); this.b.learn(real, 'scrape'); }
  /** `speed` in m/s along the ground */
  set(level: number, speed: number) { this.level = level; this.quick = this.pace * clamp(0.75 + speed * 0.035, 0.75, 1.6); this.top.set(4500 + speed * 900, this.sr); }
  tick() {
    if (this.level < 1e-4) return 0; const x = this.top.run(this.a.tick(this.quick, 0.13) + this.b.tick(this.quick * 1.31, 0.09)) * 3, a = clamp(0.8 + 20 * this.hop.run(this.rnd.next()), 0.12, 2.2); let y = x * this.dull; // two at once: at speed there are more scratches a second than a hand can make
    for (let i = 0; i < this.bands.length; i++) y += this.gain[i] * this.bands[i].run(x) * 1.6; return y * a * this.level;
  }
}
