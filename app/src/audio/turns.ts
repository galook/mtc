import { clamp, Noise } from './dsp';
import { peek, type Real } from './real';

/** One place in the recordings: which piece, and which turn of the crank in it. */
interface Spot { d: Float32Array; at: number; /** samples this turn takes */ long: number; /** crank turns a second when it was recorded */ rps: number; /** which of the two cylinders fires */ side: number; next: Spot | null }

/**
 * A real R 1200 GS, one crank turn at a time. The recording holds a few hundred turns between idling and 4600 rpm, and
 * each of them is a real one with its own small faults. They are laid down one after another at the speed the ride asks
 * for, each fading into the next. As long as the recording happens to run at that speed it simply plays on. When it
 * strays too far, it goes on from another turn of the right speed and the same cylinder.
 */
export class Turns {
  private spots: Spot[][] = [[], []]; private rnd = new Noise(1170); private near: Spot[] = []; private rate: number;
  /** The turn that fades out, the one that fades in, where each is read and how fast */ private a: Spot | null = null; private b: Spot | null = null; private atA = 0; private atB = 0; private byA = 1; private byB = 1;
  /** Samples this turn was expected to last when it began */ private long = 1; /** Both are the same stretch of the recording, so there is nothing to fade */ private same = false;

  constructor(real: Real, sr: number) {
    this.rate = real.rate / sr;
    for (const p of real.pieces) if (p.kind === 'engine') { let last: Spot | null = null; for (let i = 1; i < p.turns.length - 2; i++) { const long = p.turns[i + 1] - p.turns[i], s: Spot = { d: p.sound, at: p.turns[i], long, rps: real.rate / long, side: i & 1, next: null }; if (last) last.next = s; last = s; this.spots[i & 1].push(s); } }
  }
  /** The crank begins a turn in which cylinder `side` fires. It sounds like an engine at `rps` and takes `long` samples, which in slow motion is longer than one turn at that speed. */
  turn(side: number, rps: number, long: number) {
    const want = clamp(rps, 18, 74), a = this.b ?? this.pick(side, want); if (this.b) { this.atA = this.atB; this.byA = this.byB; } else { this.atA = a.at; this.byA = this.pace(a, long); }
    const on = a.next && Math.abs(a.rps / want - 1) < 0.07 && this.rnd.unit() > 0.03 ? a.next : null, b = on ?? this.pick(1 - side, want), fit = a.long / (long * this.rate); this.a = a; this.b = b; this.long = long;
    this.same = on !== null && Math.abs(fit - 1) < 0.08; if (this.same) { this.byA = this.byB = a.long / long; this.atB = this.atA + a.long; } else { this.byB = this.pace(b, long); this.atB = b.at; }
  }
  /** How fast to read a turn that does not fit. Not as fast as the engine turns: the pipes do not get shorter with the revs, so their colour has to stay about where it is. */
  private pace(s: Spot, long: number) { const q = s.long / this.rate / long; return this.rate * Math.pow(q, q > 1 ? 0.35 : 0.5); }
  private pick(side: number, rps: number) {
    const { near, a, b } = this; for (let far = 0.04; ; far *= 1.4) { near.length = 0; for (const s of this.spots[side]) if (s !== a && s !== b && Math.abs(s.rps / rps - 1) < far) near.push(s); if (near.length > 11 || far > 9) break; }
    return near[Math.min(near.length - 1, (this.rnd.unit() * near.length) | 0)];
  }
  /** `u` is how far the crank is through this turn, 0 to 1. Everything follows it, so a turn is always finished when the next one begins, however the revs change meanwhile. */
  tick(u: number) {
    const { a, b, long } = this; if (!a || !b) return 0; if (this.same) return peek(a.d, this.atA + u * long * this.byA); const q = (Math.PI / 2) * u; return Math.pow(Math.cos(q), 1.4) * peek(a.d, this.atA + u * long * this.byA) + Math.pow(Math.sin(q), 1.4) * peek(b.d, this.atB - (1 - u) * long * this.byB);
  }
}
