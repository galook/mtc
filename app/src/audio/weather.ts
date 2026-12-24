import { Band, clamp, Low, Noise } from './dsp';

/** Slow noise with a spread of about 1: how the wind swells and drops. */
class Sway {
  private low = new Low(); private k: number; constructor(f: number, sr: number, private n: Noise) { this.low.set(f, sr); this.k = 1 / Math.sqrt(1 - Math.exp((-2 * Math.PI * f) / sr)) * Math.sqrt(6); }
  next() { return clamp(this.k * this.low.run(this.n.next()), -2.5, 2.5); }
}

/**
 * What reaches the ears from all round rather than from the bike: wind over the helmet, wind in the trees, rain. Stereo.
 *
 * Wind in a helmet is mostly rumble. Microphones worn inside one have next to nothing above 2 kHz, and the loudness is
 * never still: from one twentieth of a second to the next it wanders by 2 to 5 dB, and more so the higher the sound.
 */
export class Weather {
  left = 0; right = 0;
  private n = new Noise(31337); private m = new Noise(808); private rumble = new Band(); private deep = [new Band(), new Band()]; private roar = [new Low(), new Low()]; private roar2 = [new Low(), new Low()]; private edge = [new Band(), new Band()]; private tree = [new Band(), new Band()]; private leaf = [new Band(), new Band()]; private rain = [new Band(), new Band()]; private wash = [new Band(), new Band()]; private drop = [new Band(), new Band(), new Band(), new Band()];
  private gust: Sway; private buffet: Sway[]; private flap: Sway[]; private sway: Sway; private swell = 1; private b = [1, 1]; private f = [1, 1]; private leaves = 1; private k = 0; private puff = [0, 0, 0, 0]; private turn = 0;
  private g = { wind: 0, edge: 0, trees: 0, leaves: 0, rain: 0, taps: 0, p: 0, close: 0 };
  constructor(private sr: number) {
    const s = sr / 16; this.gust = new Sway(0.5, s, this.m); this.buffet = [0, 1].map(() => new Sway(3.5, s, this.m)); this.flap = [0, 1].map(() => new Sway(11, s, this.m)); this.sway = new Sway(0.35, s, this.m);
    [0, 1].forEach((i) => { this.leaf[i].set(3100 + 300 * i, 0.6, sr); this.rain[i].set(4300 + 500 * i, 0.4, sr); this.wash[i].set(1100 + 90 * i, 0.5, sr); }); this.drop.forEach((d, i) => d.set(900 + 420 * i, 3, sr));
  }
  /** `air` is how fast the air passes the ears in m/s and `taps` how many drops a second hit the helmet. */
  set(wind: number, air: number, trees: number, rain: number, taps: number) {
    const g = this.g, sr = this.sr; g.wind = wind; g.edge = 0.035 * clamp(air / 30, 0, 1.6); g.trees = trees; g.leaves = trees * trees * 0.5; g.rain = rain; g.taps = rain > 0 || taps > 0 ? 0.9 : 0; g.p = taps / sr; g.close = clamp(taps / 26, 0, 1); /* fewer reach a camera than a helmet, and more softly */
    this.rumble.set(42 + air * 1.6, 0.7, sr); this.deep.forEach((b, i) => b.set(60 + air * 2.6 + i * 6, 0.6, sr)); this.roar.forEach((b) => b.set(170 + air * 5, sr)); this.roar2.forEach((b) => b.set(420 + air * 13, sr)); this.edge.forEach((b, i) => b.set(1100 + air * 22 + i * 90, 0.7, sr)); this.tree.forEach((b, i) => b.set(330 + i * 40 + trees * 160, 0.9, sr));
  }
  tick() {
    const { g, n } = this;
    if (--this.k < 0) { this.k = 15; const q = this.gust.next(); this.swell = Math.exp(0.16 * q); for (let i = 0; i < 2; i++) { this.b[i] = Math.exp(0.2 * this.buffet[i].next()); this.f[i] = Math.exp(0.22 * q + 0.36 * this.flap[i].next()) * this.b[i]; } this.leaves = clamp(1 + 0.4 * this.sway.next(), 0.35, 1.9); }
    this.rumble.run(n.next()); const deep = this.rumble.lp;
    for (let i = 0; i < 2; i++) {
      const w = n.next(); let y = 0;
      if (g.wind > 1e-5) { this.deep[i].run(w); y += g.wind * (this.swell * this.b[i] * (2.6 * deep + 2.1 * this.deep[i].lp) + this.swell * this.f[i] * (1.5 * this.roar2[i].run(this.roar[i].run(w)) + g.edge * this.edge[i].run(w))); }
      if (g.trees > 1e-5) y += this.leaves * (g.trees * this.tree[i].run(w) + g.leaves * this.leaf[i].run(w));
      if (g.taps > 0) {
        if (this.m.unit() < g.p) { const j = i + 2 * (this.turn ^= 1); this.drop[j].set(700 + 1900 * this.m.unit(), 2.5 + 3 * this.m.unit(), this.sr); this.puff[j] = Math.min(10, 1.1 * Math.pow(this.m.unit() + 1e-3, -0.8)) * (this.m.next() > 0 ? 1 : -1); } // many light drops, a few heavy ones
        y += g.rain * (this.rain[i].run(w) + 0.6 * this.wash[i].run(w)); for (let j = i; j < 4; j += 2) { const q = this.puff[j]; y += g.close * (0.5 * this.drop[j].run(q) + 0.035 * q * w); this.puff[j] = q * (q > 0.4 || q < -0.4 ? 0.93 : 0.6); }
      }
      if (i) this.right = y; else this.left = y;
    }
  }
}
