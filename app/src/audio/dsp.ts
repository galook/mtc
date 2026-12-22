/** Small building blocks of the synthesiser. No Web Audio in here, so they also run in tests. */

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** 0 below `a`, 1 above `b`, smooth in between. */
export const ramp = (x: number, a: number, b: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** Repeatable noise: the same seed always gives the same sound, so a ride can be compared sample by sample. */
export class Noise {
  private s: number;
  constructor(seed: number) { this.s = seed | 1; }
  /** -1 to 1 */
  next() { let s = this.s; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.s = s; return s / 2147483648; }
  /** 0 to 1 */
  unit() { return this.next() * 0.5 + 0.5; }
}

/** One-pole low-pass. */
export class Low {
  y = 0; private k = 1; private f = -1;
  set(f: number, sr: number) { if (f !== this.f) { this.f = f; this.k = 1 - Math.exp((-2 * Math.PI * Math.min(f, sr * 0.45)) / sr); } return this; }
  run(x: number) { return (this.y += (x - this.y) * this.k); }
}

/** Two-pole filter whose frequency can be moved while it runs. `run` returns the band around `f` at the level it came in; `lp` is what lies below. */
export class Band {
  lp = 0; private a = 0; private b = 0; private k = 1; private a1 = 0; private a2 = 0; private a3 = 0; private f = -1; private q = -1;
  set(f: number, q: number, sr: number) {
    if (f === this.f && q === this.q) return this; this.f = f; this.q = q;
    const g = Math.tan((Math.PI * Math.min(f, sr * 0.45)) / sr); this.k = 1 / q; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2; return this;
  }
  run(x: number) { const c = x - this.b, m = this.a1 * this.a + this.a2 * c, l = this.b + this.a2 * this.a + this.a3 * c; this.a = 2 * m - this.a; this.b = 2 * l - this.b; this.lp = l; return m * this.k; }
}

/** Delay line that can be read between two samples. */
export class Line {
  private d: Float32Array; private i = 0; private mask: number;
  constructor(samples: number) { let n = 2; while (n < samples + 2) n *= 2; this.d = new Float32Array(n); this.mask = n - 1; }
  write(x: number) { this.i = (this.i + 1) & this.mask; this.d[this.i] = x; }
  /** What went in `back` samples ago; 0 is the newest. */
  read(back: number) { const n = back | 0, f = back - n, a = this.d[(this.i - n) & this.mask]; return a + (this.d[(this.i - n - 1) & this.mask] - a) * f; }
}

/** Smears a sharp pulse over a few milliseconds without changing its colour, the way the chambers of a silencer do. */
export class Smear {
  private d: Line; constructor(private n: number, private g: number) { this.d = new Line(n + 2); }
  run(x: number) { const o = this.d.read(this.n - 1), v = x - this.g * o; this.d.write(v); return o + this.g * v; }
}
