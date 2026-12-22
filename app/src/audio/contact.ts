import { Band, Low, Noise } from './dsp';

/** Tyres on whatever they roll over, and the scrub and squeal when they start to slide. */
export class Tyres {
  private n = new Noise(9001); private roll = new Band(); private low = new Low(); private low2 = new Low(); private hiss = new Band(); private grain = new Band(); private stone = new Band(); private rub = new Band(); private rub2 = new Band(); private tear = new Band(); private cry = new Band(); private cry2 = new Band(); private wob = new Low(); private judder = new Low();
  private next = 0; private hit = 0; private fall: number; private ph = 0; private bite = 0;
  private g = { roll: 0, rumble: 0, step: 0, stones: 0, grit: 0, hiss: 0, scrub: 0, squeal: 0, loose: 0, note: 0 };
  constructor(private sr: number) { this.fall = Math.exp(-1 / (0.0035 * sr)); this.low.set(150, sr); this.low2.set(150, sr); this.hiss.set(4600, 0.45, sr); this.grain.set(2500, 0.8, sr); this.stone.set(210, 0.9, sr); this.wob.set(9, sr); this.judder.set(34, sr); this.tear.set(1250, 0.5, sr); }
  /** `beat` cobbles or stones per second under the wheels, `note` pitch of the squeal in Hz. */
  set(roll: number, tone: number, rumble: number, beat: number, stones: number, grit: number, hiss: number, scrub: number, squeal: number, loose: number, note: number) {
    const g = this.g, sr = this.sr; g.roll = roll; g.rumble = rumble; g.step = beat / sr; g.stones = stones; g.grit = grit; g.hiss = hiss; g.scrub = scrub; g.squeal = squeal; g.loose = loose; g.note = note / sr;
    this.roll.set(tone, 0.75, sr); this.rub.set(390, 1.7, sr); this.rub2.set(930, 1.5, sr); this.cry.set(note, 5, sr); this.cry2.set(note * 2.02, 5, sr);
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
      this.ph += g.note * (1 + 0.05 * w); if (this.ph >= 1) { this.ph -= 1; this.bite = 0.75 + 0.35 * this.n.next(); } const s = (this.ph < 0.72 ? this.ph / 0.72 : (1 - this.ph) / 0.28) * 2 - 1; // rubber sticks, winds up and lets go
      y += g.squeal * this.bite * (0.75 + 0.25 * w) * (1.25 * this.cry.run(s) + 0.8 * this.cry2.run(s * s * s));
    }
    return y;
  }
}

/** Parts that can be dragged along, in the order `Synth` expects them. Each rings at its own frequencies [Hz, sharpness, level]; `dull` is how much of the plain rasp comes through. */
export const DRAGS = [
  { name: 'peg', dull: 0.25, ring: [[1850, 16, 0.9], [3350, 20, 0.7], [5200, 22, 0.45]] },
  { name: 'cylinder', dull: 0.5, ring: [[640, 7, 0.9], [1210, 10, 0.8], [2180, 12, 0.6], [3300, 14, 0.35]] },
  { name: 'bar', dull: 0.35, ring: [[960, 11, 0.8], [2080, 15, 0.7], [3900, 18, 0.4]] },
  { name: 'plastic', dull: 0.75, ring: [[410, 2.5, 0.8], [830, 3, 0.7], [1500, 3, 0.4]] },
  { name: 'rail', dull: 0.4, ring: [[340, 18, 0.8], [790, 24, 0.9], [1560, 28, 0.6], [2480, 26, 0.4]] },
  { name: 'rider', dull: 0.8, ring: [[620, 0.9, 0.4]] },
  { name: 'earth', dull: 0.35, ring: [[190, 0.9, 1], [520, 0.8, 0.5]] },
] as const;
/** One kind of part dragging: rough noise as fine as the road is quick, through whatever the part rings at, never quite steady because it hops. */
export class Drag {
  private n: Noise; private grain = new Low(); private grain2 = new Low(); private hop = new Low(); private bands: Band[]; private gain: number[]; private level = 0; private dull: number;
  constructor(private sr: number, k: number) { const d = DRAGS[k]; this.n = new Noise(12007 + k * 77); this.dull = d.dull; this.bands = d.ring.map(([f, q]) => new Band().set(f, q, sr)); this.gain = d.ring.map((r) => r[2]); this.hop.set(17, sr); }
  /** `speed` in m/s along the ground */
  set(level: number, speed: number) { this.level = level; const f = 500 + speed * 230; this.grain.set(f, this.sr); this.grain2.set(f, this.sr); }
  tick() {
    if (this.level < 1e-4) return 0; const n = this.n.next(), x = this.grain2.run(this.grain.run(n * (0.55 + 0.9 * n * n))) * 1.6, a = Math.max(0.12, 0.8 + 20 * this.hop.run(this.n.next())); let y = x * this.dull;
    for (let i = 0; i < this.bands.length; i++) y += this.gain[i] * this.bands[i].run(x) * 1.9; return y * a * this.level;
  }
}
