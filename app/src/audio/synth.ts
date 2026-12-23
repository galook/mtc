import { Around, clamp, Line, Low } from './dsp';
import { Drag, DRAGS, Tyres } from './contact';
import { Engine } from './engine';
import { Hits } from './hits';
import type { Real } from './real';
import { Weather } from './weather';

/** Everything the synthesiser is told, once per picture. `scene.ts` fills it in. */
export const P = {
  /** 1 while there is something to hear */ open: 0, /** Seconds to fade out when it stops */ fade: 1, volume: 2,
  /** Pitch of the bike (slow motion and Doppler) and of the air around, and how fast things happen: 1 is normal */ pitch: 3, airPitch: 4, pace: 5,
  rps: 6, load: 7, fire: 8, over: 9, exhaust: 10, intake: 11, mech: 12,
  roll: 13, tone: 14, rumble: 15, beat: 16, stones: 17, grit: 18, hiss: 19, scrub: 20, squeal: 21, loose: 22, note: 23,
  /** Bike to each ear, highest frequency that gets there, delay of the bounce off the road in ms, and echo from the surroundings */ left: 24, right: 25, bright: 26, bounce: 27, echo: 28,
  wind: 29, air: 30, trees: 31, rain: 32, taps: 33, drag: 34, // then level and speed for each of DRAGS
} as const;
export const NP = P.drag + DRAGS.length * 2;
/** A message is one flag (1: the playhead jumped, start afresh), the numbers above, then kind, power and delay in seconds for each knock. */
export const HEAD = 1 + NP;

const SUB = 32, /** Seconds without news after which the page must be busy or hidden */ QUIET = 0.25;
/** Seconds each number takes to follow. Levels are quick enough to keep up with the picture and slow enough not to click. */
const FOLLOW = Float32Array.from({ length: NP }, (_, i) => (i === P.rps ? 0.011 : i === P.pitch || i === P.airPitch || i === P.pace ? 0.03 : i === P.volume ? 0.03 : i === P.load ? 0.045 : 0.018));
/** Room left above ordinary riding for a crash */ const FULL = 0.8;
/** Leaves quiet sound alone and bends loud sound so that it never reaches full scale. */
const limit = (x: number) => { const a = Math.abs(x); return a < 0.55 ? x : Math.sign(x) * (0.55 + 0.4 * Math.tanh((a - 0.55) / 0.4)); };

/** The whole sound of a ride, sample by sample. It knows nothing of the page or of Web Audio, so tests hear exactly what the browser plays. */
export class Synth {
  /** What was asked for last, and what is heard now */ private want = new Float32Array(NP); private now = new Float32Array(NP);
  private engine: Engine; private tyres: Tyres; private drags: Drag[]; private hits: Hits; private weather: Weather;
  private due: number[] = []; private gate = 0; private jump = true; private since = 1e9; private piled = 0;
  private h = new Float64Array(4); private pos = 0; private hl = new Float64Array(4); private hr = new Float64Array(4); private apos = 0;
  private air = new Low(); private air2 = new Low(); private ground: Line; private groundLow = new Low(); private around: Around; private g = new Float64Array(6); private to = new Float64Array(6);

  constructor(private sr: number) {
    this.engine = new Engine(sr); this.tyres = new Tyres(sr); this.drags = DRAGS.map((_, k) => new Drag(sr, k)); this.hits = new Hits(sr); this.weather = new Weather(sr); this.ground = new Line(0.012 * sr); this.groundLow.set(650, sr); this.around = new Around(sr);
  }
  /** The recordings, once they have arrived. Until then only what is worked out can be heard. */
  learn(real: Real) { this.engine.learn(real); this.tyres.learn(real); this.hits.learn(real); for (const d of this.drags) d.learn(real); }
  control(m: ArrayLike<number>) {
    this.since = 0; for (let i = 0; i < NP; i++) this.want[i] = m[1 + i]; if (m[0]) { this.jump = true; this.due.length = 0; }
    if (++this.piled > 4) return; // messages that waited while the sound was held up: their knocks are long over, and would all go off at once
    for (let i = HEAD; i + 2 < m.length; i += 3) this.due.push(m[i], m[i + 1], m[i + 2]);
  }

  render(L: Float32Array, R: Float32Array) { this.piled = 0; for (let i = 0; i < L.length; i += SUB) this.block(L, R, i, Math.min(SUB, L.length - i)); }

  private block(L: Float32Array, R: Float32Array, o: number, len: number) {
    const { want, now, sr, g, to } = this, dt = len / sr; this.since += dt; const on = want[P.open] > 0 && this.since < QUIET;
    if (this.gate === 0) { // silent: the moment to move to another place in the ride
      if (!on) { L.fill(0, o, o + len); R.fill(0, o, o + len); this.due.length = 0; return; }
      now.set(want); this.hits.clear(); this.jump = false; this.gains(); g.set(to);
    }
    for (let i = 0; i < NP; i++) now[i] += (want[i] - now[i]) * (1 - Math.exp(-dt / FOLLOW[i])); this.gains();
    for (let i = 0; i < this.due.length; ) { if ((this.due[i + 2] -= dt) <= 0) { if (on && !this.jump) this.hits.add(this.due[i], this.due[i + 1]); this.due.splice(i, 3); } else i += 3; }
    const pace = now[P.pace] / Math.max(0.05, now[P.pitch]); // how fast things follow each other, once the pitch has already slowed them down
    this.engine.set(now[P.rps], pace, now[P.load], now[P.fire], now[P.over]); this.tyres.set(now[P.roll], now[P.tone], now[P.rumble], now[P.beat] * pace, now[P.stones], now[P.grit], now[P.hiss], now[P.scrub], now[P.squeal], now[P.loose], now[P.note]);
    this.drags.forEach((d, k) => d.set(now[P.drag + k * 2], now[P.drag + k * 2 + 1])); this.weather.set(now[P.wind], now[P.air], now[P.trees], now[P.rain], now[P.taps]); this.air.set(now[P.bright], sr); this.air2.set(now[P.bright], sr);

    const fade = this.jump ? 0.012 : Math.max(0.012, want[P.fade] || QUIET), step = (on && !this.jump ? 1 / 0.035 : -1 / fade) / sr, pitch = clamp(now[P.pitch], 0.05, 3), ap = clamp(now[P.airPitch], 0.05, 1), back = now[P.bounce] * 0.001 * sr, { h, hl, hr } = this; for (let k = 0; k < 6; k++) to[k] = (to[k] - g[k]) / len;
    for (let i = 0; i < len; i++) {
      for (let k = 0; k < 6; k++) g[k] += to[k]; this.gate = clamp(this.gate + step, 0, 1); const a = this.gate * this.gate * (3 - 2 * this.gate);
      // the bike runs on its own clock: slowed down or passing by, everything about it shifts together
      for (this.pos += pitch; this.pos >= 1; this.pos--) { h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; h[3] = this.bike(); }
      for (this.apos += ap; this.apos >= 1; this.apos--) { this.weather.tick(); hl[0] = hl[1]; hl[1] = hl[2]; hl[2] = hl[3]; hl[3] = this.weather.left; hr[0] = hr[1]; hr[1] = hr[2]; hr[2] = hr[3]; hr[3] = this.weather.right; }
      const dry = this.air2.run(this.air.run(between(h, this.pos))), v = g[2] * a * FULL; this.around.run(dry); this.ground.write(this.groundLow.run(dry)); const m = back > 0.5 ? dry + 0.4 * this.ground.read(back) : dry; // the bike is not a point and the road is not a mirror: only the deep part bounces as one
      L[o + i] = limit((m * g[0] + g[3] * this.around.left + between(hl, this.apos)) * v); R[o + i] = limit((m * g[1] + g[3] * this.around.right + between(hr, this.apos)) * v);
    }
    g[0] = now[P.left]; g[1] = now[P.right]; g[2] = now[P.volume]; g[3] = now[P.echo]; g[4] = 0; g[5] = 0; if (this.gate === 0) this.hits.clear();
  }
  private gains() { const { to, now } = this; to[0] = now[P.left]; to[1] = now[P.right]; to[2] = now[P.volume]; to[3] = now[P.echo]; }
  private bike() {
    const e = this.engine, n = this.now; e.tick(); let y = e.exhaust * n[P.exhaust] + e.intake * n[P.intake] + e.mech * n[P.mech] + this.tyres.tick() + this.hits.tick(); for (const d of this.drags) y += d.tick(); return y;
  }
}
/** Smooth curve through four samples, `f` of the way from the second to the third. */
const between = (h: Float64Array, f: number) => { const a = h[0], b = h[1], c = h[2], d = h[3], k = 0.5 * (c - a), m = a - 2.5 * b + 2 * c - 0.5 * d; return (((0.5 * (d - a) + 1.5 * (b - c)) * f + m) * f + k) * f + b; };
