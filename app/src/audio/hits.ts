import { Low, Noise } from './dsp';
import { peek, type PieceKind, type Real } from './real';

export type Kind = 'metal' | 'earth' | 'plastic' | 'snap' | 'glass' | 'rail' | 'wood' | 'rider' | 'gear' | 'chip';
/** What a knock is made of. `real`: recordings struck together [which, how fast it is played, level, highest Hz at full power]. `thump`: the ground giving way [level, Hz, seconds]. */
interface Recipe { real: [PieceKind, number, number, number][]; thump: [number, number, number] }
const RECIPES: Record<Kind, Recipe> = {
  metal: { real: [['iron', 0.85, 0.8, 9000], ['clang', 1.25, 0.55, 9000], ['heap', 0.9, 0.9, 14000]], thump: [0.4, 82, 0.03] },
  earth: { real: [['shell', 0.45, 0.9, 1200], ['iron', 0.5, 0.7, 900]], thump: [0.75, 66, 0.04] },
  plastic: { real: [['shell', 0.9, 1, 13000]], thump: [0.2, 170, 0.012] },
  snap: { real: [['shell', 1.35, 0.8, 15000], ['iron', 1.8, 0.3, 12000]], thump: [0.2, 230, 0.008] },
  glass: { real: [['shell', 2.1, 0.55, 16000], ['heap', 2.2, 0.5, 16000]], thump: [0, 100, 0.01] },
  rail: { real: [['long', 0.85, 0.9, 9000], ['iron', 0.7, 0.6, 7000], ['heap', 0.8, 0.5, 12000]], thump: [0.5, 72, 0.04] },
  wood: { real: [['iron', 0.45, 0.8, 1100], ['shell', 0.55, 0.6, 1500]], thump: [0.7, 68, 0.04] },
  rider: { real: [['shell', 0.55, 0.8, 1800]], thump: [0.5, 92, 0.03] },
  gear: { real: [['iron', 0.8, 0.55, 2600]], thump: [0.4, 120, 0.012] },
  chip: { real: [['shell', 2.4, 0.5, 16000]], thump: [0, 100, 0.01] },
};
export const KINDS = Object.keys(RECIPES) as Kind[];
const LAYERS = 3, NONE = 1e-5;

/** One knock dying away: up to three recordings and a thump. */
class Voice {
  /** How loud it still is */ left = 0; private d: (Float32Array | null)[] = Array(LAYERS).fill(null); private at = new Float64Array(LAYERS); private by = new Float64Array(LAYERS); private g = new Float64Array(LAYERS); private dull = Array.from({ length: LAYERS }, () => new Low()); private n = 0;
  private a = 0; private b = 0; private c = 0; private e = 0; private drop = 0; private rest = 0;
  start(r: Recipe, power: number, rnd: Noise, sr: number, real: Real | null) {
    this.n = 0; this.rest = 0.05 * sr; if (real) for (const [kind, pace, level, top] of r.real) {
      const L = real.pieces.filter((p) => p.kind === kind); if (!L.length) continue; const i = this.n++, p = L[Math.min(L.length - 1, (rnd.unit() * L.length) | 0)];
      this.d[i] = p.sound; this.at[i] = 1; this.by[i] = (real.rate / sr) * pace * (1.12 - 0.2 * power) * (1 + 0.13 * rnd.next()); this.g[i] = level * power * (0.8 + 0.2 * rnd.next()); this.dull[i].y = 0; this.dull[i].set(top * (0.35 + 0.65 * Math.min(1, power)), sr); this.rest = Math.max(this.rest, p.sound.length / this.by[i]); // a light touch is duller and higher than a heavy blow
    }
    const [g, f, s] = r.thump, w = (2 * Math.PI * f * (1 + 0.1 * rnd.next())) / sr, q = Math.exp(-1 / (s * (0.8 + 0.5 * power) * sr)); this.a = 0; this.b = (-g * power * Math.sin(w)) / q; this.c = 2 * q * Math.cos(w); this.e = q * q; this.left = power; this.drop = Math.exp(-6 / this.rest);
  }
  tick() {
    const v = this.c * this.a - this.e * this.b; this.b = this.a; this.a = v; let y = v; for (let i = 0; i < this.n; i++) { y += this.g[i] * this.dull[i].run(peek(this.d[i]!, this.at[i])); this.at[i] += this.by[i]; }
    this.left *= this.drop; if (--this.rest < 0) this.left = 0; return y;
  }
}
/** Everything that knocks once: crash impacts, parts landing, gears engaging. */
export class Hits {
  private pool = Array.from({ length: 14 }, () => new Voice()); private rnd = new Noise(4242); private real: Real | null = null;
  constructor(private sr: number) {}
  learn(real: Real) { this.real = real; }
  add(kind: number, power: number) {
    if (power < NONE) return; let v = this.pool[0]; for (const q of this.pool) if (q.left < v.left) v = q; if (v.left > power * 0.5) return; // full of louder things
    v.start(RECIPES[KINDS[kind]], power, this.rnd, this.sr, this.real);
  }
  clear() { for (const v of this.pool) v.left = 0; }
  tick() { let y = 0; for (const v of this.pool) if (v.left > 0) y += v.tick(); return y; }
}
