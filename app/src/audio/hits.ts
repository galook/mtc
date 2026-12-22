import { Band, Noise } from './dsp';

export type Kind = 'metal' | 'earth' | 'plastic' | 'snap' | 'glass' | 'rail' | 'wood' | 'rider' | 'gear' | 'chip';
/** What a knock is made of: things that ring [Hz, seconds to die away, level], a crack of noise [level, highest Hz, seconds] and a thump [level, Hz, seconds]. */
interface Recipe { ring: [number, number, number][]; crack: [number, number, number]; thump: [number, number, number] }
const RECIPES: Record<Kind, Recipe> = {
  metal: { ring: [[310, 0.05, 0.5], [742, 0.08, 0.55], [1290, 0.1, 0.45], [2130, 0.11, 0.32], [3470, 0.08, 0.2]], crack: [0.95, 3600, 0.035], thump: [1, 68, 0.07] },
  earth: { ring: [], crack: [0.75, 520, 0.055], thump: [1.1, 56, 0.085] },
  plastic: { ring: [[540, 0.016, 0.5], [980, 0.018, 0.5], [1730, 0.014, 0.35]], crack: [0.55, 3200, 0.013], thump: [0.25, 165, 0.02] },
  snap: { ring: [[1250, 0.01, 0.5], [2600, 0.009, 0.5], [4100, 0.007, 0.3]], crack: [1, 6500, 0.008], thump: [0.3, 230, 0.012] },
  glass: { ring: [[3120, 0.05, 0.26], [4480, 0.06, 0.26], [6210, 0.05, 0.24], [7900, 0.04, 0.16]], crack: [0.5, 9000, 0.02], thump: [0, 100, 0.01] },
  rail: { ring: [[186, 0.22, 0.5], [412, 0.3, 0.5], [873, 0.34, 0.4], [1490, 0.27, 0.28], [2370, 0.2, 0.18]], crack: [0.8, 3000, 0.04], thump: [0.9, 62, 0.08] },
  wood: { ring: [[150, 0.03, 0.6], [290, 0.025, 0.4]], crack: [0.7, 1000, 0.04], thump: [1.1, 60, 0.09] },
  rider: { ring: [], crack: [0.4, 750, 0.04], thump: [0.8, 82, 0.05] },
  gear: { ring: [[420, 0.012, 0.5], [1130, 0.014, 0.4], [2350, 0.01, 0.2]], crack: [0.35, 2000, 0.009], thump: [0.7, 112, 0.018] },
  chip: { ring: [[5200, 0.01, 0.6]], crack: [0.35, 8000, 0.004], thump: [0, 100, 0.01] },
};
export const KINDS = Object.keys(RECIPES) as Kind[];
const RINGS = 6, NONE = 1e-5;

/** One knock dying away. The rings start from zero, so a new one never clicks. */
class Voice {
  /** How loud it still is */ left = 0; private a = new Float64Array(RINGS); private b = new Float64Array(RINGS); private c = new Float64Array(RINGS); private d = new Float64Array(RINGS); private n = 0; private crack = 0; private fade = 0; private rise = 0; private tone = new Band(); private drop = 0;
  start(r: Recipe, power: number, rnd: Noise, sr: number) {
    const add = (f: number, s: number, g: number) => { if (g <= 0) return; const i = this.n++, w = (2 * Math.PI * f) / sr, q = Math.exp(-1 / (s * sr)); this.a[i] = 0; this.b[i] = (-g * Math.sin(w)) / q; this.c[i] = 2 * q * Math.cos(w); this.d[i] = q * q; };
    this.n = 0; for (const [f, s, g] of r.ring) add(f * (1 + 0.1 * rnd.next()), s * (0.8 + 0.5 * power), g * power * (0.75 + 0.25 * rnd.next())); add(r.thump[1] * (1 + 0.08 * rnd.next()), r.thump[2], r.thump[0] * power);
    this.crack = r.crack[0] * power; this.fade = Math.exp(-1 / (r.crack[2] * (0.7 + 0.6 * power) * sr)); this.rise = 0; this.tone.set(r.crack[1] * (0.45 + 0.55 * power), 0.7, sr); this.left = power;
    this.drop = Math.exp(-1 / (Math.max(r.thump[2], r.crack[2], ...r.ring.map((x) => x[1])) * 1.3 * sr));
  }
  tick(noise: number) {
    let y = 0; for (let i = 0; i < this.n; i++) { const v = this.c[i] * this.a[i] - this.d[i] * this.b[i]; this.b[i] = this.a[i]; this.a[i] = v; y += v; }
    this.rise += (1 - this.rise) * 0.05; this.crack *= this.fade; this.tone.run(noise * this.crack * this.rise); this.left *= this.drop; if (this.left < 2e-4) this.left = 0; return y + this.tone.lp * 1.3;
  }
}
/** Everything that knocks once: crash impacts, parts landing, gears engaging. */
export class Hits {
  private pool = Array.from({ length: 14 }, () => new Voice()); private rnd = new Noise(4242); private n = new Noise(515);
  constructor(private sr: number) {}
  add(kind: number, power: number) {
    if (power < NONE) return; let v = this.pool[0]; for (const q of this.pool) if (q.left < v.left) v = q; if (v.left > power * 0.5) return; // full of louder things
    v.start(RECIPES[KINDS[kind]], power, this.rnd, this.sr);
  }
  clear() { for (const v of this.pool) v.left = 0; }
  tick() { let y = 0, n = 0, any = false; for (const v of this.pool) if (v.left > 0) { if (!any) { n = this.n.next(); any = true; } y += v.tick(n); } return y; }
}
