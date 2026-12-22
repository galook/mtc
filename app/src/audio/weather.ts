import { Band, clamp, Low, Noise } from './dsp';

/** What reaches the ears from all round rather than from the bike: wind over the helmet, wind in the trees, rain. Stereo. */
export class Weather {
  left = 0; right = 0;
  private n = new Noise(31337); private m = new Noise(808); private deep = [new Band(), new Band(), new Band()]; private roar = [new Band(), new Band()]; private edge = [new Band(), new Band()]; private flutter = [new Low(), new Low()]; private tree = [new Band(), new Band()]; private leaf = [new Band(), new Band()]; private rain = [new Band(), new Band()]; private wash = [new Band(), new Band()]; private drop = [new Band(), new Band()]; private sway = new Low(); private puff = [0, 0];
  private g = { wind: 0, edge: 0, trees: 0, leaves: 0, rain: 0, taps: 0, p: 0 };
  constructor(private sr: number) {
    this.flutter.forEach((f) => f.set(5, sr)); this.sway.set(0.35, sr); [0, 1].forEach((i) => { this.leaf[i].set(3100 + 300 * i, 0.6, sr); this.rain[i].set(4300 + 500 * i, 0.4, sr); this.wash[i].set(1100 + 90 * i, 0.5, sr); this.drop[i].set(1500 + 260 * i, 2.6, sr); });
  }
  /** `air` is how fast the air passes the ears in m/s and `taps` how many drops a second hit the helmet. */
  set(wind: number, air: number, trees: number, rain: number, taps: number) {
    const g = this.g, sr = this.sr; g.wind = wind; g.edge = 0.1 * clamp(air / 30, 0, 1.6); g.trees = trees; g.leaves = trees * trees * 0.5; g.rain = rain; g.taps = rain > 0 || taps > 0 ? 0.9 : 0; g.p = taps / sr;
    this.deep.forEach((b) => b.set(70 + air * 6.5, 0.7, sr)); this.roar.forEach((b, i) => b.set(300 + air * 11 + i * 25, 0.55, sr)); this.edge.forEach((b, i) => b.set(1700 + air * 30 + i * 140, 0.7, sr)); this.tree.forEach((b, i) => b.set(330 + i * 40 + trees * 160, 0.9, sr));
  }
  tick() {
    const { g, n } = this, mid = n.next(), deep = (this.deep[2].run(mid), this.deep[2].lp), sway = clamp(1 + 130 * this.sway.run(this.m.next()), 0.35, 1.9);
    for (let i = 0; i < 2; i++) {
      const w = n.next(); let y = 0;
      if (g.wind > 1e-5) { const b = clamp(1 + 24 * this.flutter[i].run(this.m.next()), 0.45, 1.8); this.deep[i].run(w); y += g.wind * (b * (1.5 * deep + 1.5 * this.deep[i].lp) + 0.62 * (0.5 + 0.5 * b) * this.roar[i].run(w) + g.edge * this.edge[i].run(w)); }
      if (g.trees > 1e-5) y += sway * (g.trees * this.tree[i].run(w) + g.leaves * this.leaf[i].run(w));
      if (g.taps > 0) { if (this.m.unit() < g.p) this.puff[i] = 6 * this.m.next(); const d = this.puff[i]; this.puff[i] *= 0.8; y += g.rain * (this.rain[i].run(w) + 0.45 * this.wash[i].run(w)) + 0.11 * this.drop[i].run(d); }
      if (i) this.right = y; else this.left = y;
    }
  }
}
