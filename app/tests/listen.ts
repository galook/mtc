import { readFileSync } from 'node:fs';
import type { Conditions } from '../src/physics/conditions';
import { DRAGS } from '../src/audio/contact';
import { Scene, find, type Ear, type Take } from '../src/audio/scene';
import { unpack } from '../src/audio/real';
import { HEAD, P, Synth } from '../src/audio/synth';
import { Simulation } from '../src/sim';
import { sim as real } from './roads';
import { WEATHER } from './weather';

export const SR = 48000, FPS = 60;
/** The recordings, as the page loads them. */
export const REAL = unpack(new Uint8Array(readFileSync(new URL('../src/audio/real.bin', import.meta.url))).buffer);
/** The same bend, not ridden yet. */
export const unridden = (i: number, o: Partial<Conditions> = {}) => real(i, false, o);
/** Ride to the end the way the app does. */
export function finish(s: Simulation) { let tail = 0; while (s.down ? s.settledAt < 0 : s.time < 60 && tail < 2.5) { s.tick(0.001); if (s.finished) tail += 0.001; } return s; }
const done = new Map<string, Simulation>();
/** One of the saved real bends, ridden once however often it is asked for. */
export const ride = (i: number, o: Partial<Conditions> = {}, back = false) => { const k = JSON.stringify([i, o, back]); if (!done.has(k)) done.set(k, finish(real(i, back, o))); return done.get(k)!; };

/** A straight pass at one speed and one engine speed, made up by hand: no physics, so any difference in the sound comes from where you listen. It runs east, and is level with x = 0 half way. */
export function pass(v: number, rpm: number, seconds: number, thr = 0.5): Take {
  const samples = Array.from({ length: Math.round(seconds * 60) + 1 }, (_, i) => { const t = i / 60, pose = new Float32Array(16); pose.set([(t - seconds / 2) * v, 0, 0.65, 1]); return { t, s: t * v, d: 0, v, lean: 0, tq: 0, steer: 0, useF: 0.2, useR: 0.3, fzF: 1300, fzR: 1700, ax: 0, ay: 0, peak: 1.2, thr, brk: 0, scr: 0, gear: 4, rpm, pose, body: null, bits: null, rubs: [] }; });
  return { samples, crashAt: -1, c: real(0, false).c, wreck: null, surface: { materialAt: () => 'sma' } };
}
/** A camera that does not move or turn, at `x, y` beside that road, looking north. */
export const post = (x: number, y: number): ((t: number) => Ear) => { const e = new Float32Array(16); e.set([1, 0, 0]); e.set([x, 1.5, -y], 12); return () => e; };

/** A ride along a straight road made up by hand, for moments the bends do not have: standing still, pulling away, wide open through the gears. `plan` gives speed in m/s, revs, throttle and gear at a time. */
export function drive(seconds: number, plan: (t: number) => { v: number; rpm: number; thr: number; gear: number }): Take {
  let x = 0; const samples = Array.from({ length: Math.round(seconds * 60) + 1 }, (_, i) => { const t = i / 60, q = plan(t), pose = new Float32Array(16); if (i) x += q.v / 60; pose.set([x, 0, 0.65, 1]); return { t, s: x, d: 0, v: q.v, lean: 0, tq: 0, steer: 0, useF: 0.1, useR: 0.2, fzF: 1300, fzR: 1700, ax: 0, ay: 0, peak: 1.2, thr: q.thr, brk: 0, scr: 0, gear: q.gear, rpm: q.rpm, pose, body: null, bits: null, rubs: [] }; });
  return { samples, crashAt: -1, c: real(0, false).c, wreck: null, surface: { materialAt: () => 'sma' } };
}
/** Engine speed for each m/s in the six gears of the R 1200 GS. */ const REVS = [2.438, 1.714, 1.296, 1.059, 0.943, 0.848].map((g) => (g * 1.65 * 2.91 * 60) / (2 * Math.PI * 0.312));
/** Off a standstill with a slipping clutch, then wide open, changing up at `up` revs. Force from the published torque, 125 Nm at most. */
export function pull(thr: number, up: number, seconds: number, wait = 1): Take {
  let v = 0, gear = 1, cut = 0, revs = 1150; const at: ReturnType<Parameters<typeof drive>[1]>[] = []; for (let i = 0; i <= seconds * 60; i++) {
    const t = i / 60, on = t < wait ? 0 : Math.min(1, (t - wait) / 0.9); if (gear < 6 && REVS[gear - 1] * v > up) { gear++; cut = 0.1; } cut -= 1 / 60; const road = REVS[gear - 1] * v, clutch = 1150 + 1500 * on * (0.4 + 0.6 * thr); revs += (Math.max(road, clutch) - revs) * 0.2; const gas = cut > 0 ? 0 : thr * on, rpm = gear === 1 && road < clutch ? revs : road;
    v = Math.max(0, v + ((gas * Math.min(118, 80 + rpm / 100) * 0.92 * REVS[gear - 1] * 2 * Math.PI) / 60 - 0.35 * v * v - 60 * on) / 330 / 60); at.push({ v, rpm, thr: cut > 0 ? 0 : gas, gear }); }
  return drive(seconds, (t) => at[Math.round(t * 60)]);
}
/** Behind or on a bike that runs along that straight road. */
export const follow = (take: Take, view: 'chase' | 'rider'): ((t: number) => Ear) => (t) => { const i = find(take.samples, t), a = take.samples[i], b = take.samples[Math.min(i + 1, take.samples.length - 1)], x = a.pose[0] + (b.pose[0] - a.pose[0]) * Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))), e = new Float32Array(16); e.set([0, 0, 1]); e.set([x - (view === 'chase' ? 4.3 + a.v * 0.035 : 0.05), view === 'chase' ? 1.25 : 1.55, 0], 12); return e; };

export type View = 'chase' | 'rider' | 'roadside';
/** A camera like the app's, as a three.js matrix. */
export function camera(s: Simulation, view: View): (t: number) => Ear {
  const r = s.road, m = Math.round((s.corner.start + s.corner.end) / 2), out = r.k[m] > 0 ? -1 : 1, d = out * (r.hw[m] + 3), spot = [r.x[m] - Math.sin(r.hdg[m]) * d, r.y[m] + Math.cos(r.hdg[m]) * d, r.z[m] + 1.5];
  return (t) => {
    const i = find(s.samples, t), a = s.samples[i], b = s.samples[Math.min(i + 1, s.samples.length - 1)], f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))), p = [0, 1, 2].map((k) => a.pose[k] + (b.pose[k] - a.pose[k]) * f), q = a.pose.subarray(3, 7), h = Math.atan2(2 * (q[0] * q[3] + q[1] * q[2]), 1 - 2 * (q[2] * q[2] + q[3] * q[3])), far = view === 'chase' ? 4.3 + a.v * 0.035 : 0.05;
    const c = view === 'roadside' ? spot : [p[0] - Math.cos(h) * far, p[1] - Math.sin(h) * far, p[2] + (view === 'chase' ? 0.6 : 0.9)], look = view === 'roadside' ? Math.atan2(p[1] - c[1], p[0] - c[0]) : h, x = [Math.sin(look), -Math.cos(look)]; // the camera's right
    const e = new Float32Array(16); e.set([x[0], 0, -x[1]], 0); e.set([c[0], c[2], -c[1]], 12); return e;
  };
}
/** What happens on the screen: `null` holds the last picture still, a number sets the playhead, `stall` stops the pictures altogether. */
export interface Act { /** seconds on the clock */ at: number; do: 'play' | 'pause' | 'stall' | 'go'; t?: number; rate?: number }
export interface Told { at: number; say: Float32Array }
/** Everything the page would tell the synthesiser, picture by picture. */
export function script(take: Take, ear: (t: number) => Ear, length: number, acts: Act[] = [{ at: 0, do: 'play', t: 0 }], volume = 1, fps = FPS) {
  const scene = new Scene(), out: Told[] = [], heads: number[] = [], end = take.samples.at(-1)!.t; let t = 0, playing = false, rate = 1, stall = false, n = 0;
  for (let k = 0; k / fps < length; k++) {
    const now = k / fps; while (n < acts.length && acts[n].at <= now + 1e-9) { const a = acts[n++]; if (a.t !== undefined) t = a.t; if (a.rate) rate = a.rate; if (a.do === 'play') playing = true; else if (a.do === 'pause') playing = false; else stall = a.do === 'stall'; }
    heads.push(t); if (!stall) { scene.hear({ take, t, rate, playing, ear: ear(t) }, 1 / fps); const say = new Float32Array(HEAD + scene.hits.length); say[0] = scene.jumped ? 1 : 0; say.set(scene.out, 1); say[1 + P.volume] = volume; say.set(scene.hits, HEAD); out.push({ at: now, say }); }
    if (playing && !stall) { t += rate / fps; if (t >= end) { t = end; playing = false; } }
  }
  return { told: out, heads };
}
/** `real` null is a page whose recordings did not arrive. */
export function render(told: Told[], length: number, sr = SR, real: typeof REAL | null = REAL) {
  const s = new Synth(sr); if (real) s.learn(real); const n = Math.round((length * sr) / 128) * 128, L = new Float32Array(n), R = new Float32Array(n); let k = 0;
  for (let i = 0; i < n; i += 128) { while (k < told.length && told[k].at <= i / sr + 1e-9) s.control(told[k++].say); s.render(L.subarray(i, i + 128), R.subarray(i, i + 128)); }
  return { L, R, synth: s };
}
export function wav(L: Float32Array, R: Float32Array, sr = SR) {
  const b = Buffer.alloc(44 + L.length * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + L.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(L.length * 4, 40);
  for (let i = 0; i < L.length; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4); } return b;
}

// ---- measuring
export const FALL = { cornerSpeed: 95, maxLean: 60 }, WETFALL = { ...WEATHER.rain, cornerSpeed: 80, maxLean: 60 }, db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
export const play = (s: Simulation, view: View, length: number, acts?: Act[], volume?: number) => { const { told, heads } = script(s, camera(s, view), length, acts, volume); return { told, heads, ...render(told, length) }; };
export const level = (x: Float32Array, from: number, to: number) => { const a = Math.max(0, Math.round(from * SR)), b = Math.min(x.length, Math.round(to * SR)); let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return db(Math.sqrt(e / Math.max(1, b - a))); };
export const peak = (x: Float32Array, from = 0, to = 1e9) => { let p = 0; for (let i = Math.round(from * SR); i < Math.min(x.length, to * SR); i++) p = Math.max(p, Math.abs(x[i])); return p; };
/** The same ride with only some of the sounds left in. */
export const only = (told: Told[], keep: number[], knocks = false) => told.map((q) => { const say = knocks ? q.say.slice() : q.say.slice(0, HEAD), all = [P.exhaust, P.intake, P.mech, P.roll, P.rumble, P.stones, P.grit, P.hiss, P.scrub, P.squeal, P.loose, P.wind, P.trees, P.rain, P.taps, ...DRAGS.map((_, k) => P.drag + 2 * k)]; for (const k of all) if (!keep.includes(k)) say[1 + k] = 0; return { at: q.at, say }; });
/** Strength of a note and its overtones in `w` seconds of sound around `t`. The sound is thinned out eight times first: all of this lies below 1 kHz. */
const THIN = 8; export function thin(x: Float32Array) { const o = new Float32Array(Math.floor(x.length / THIN)); for (let i = 0; i < o.length; i++) { let a = 0; for (let k = 0; k < THIN; k++) a += x[i * THIN + k]; o[i] = a / THIN; } return o; }
export function note(x: Float32Array, t: number, f: number, w = 0.3, tones = 6) { const sr = SR / THIN, n = Math.round(w * sr), o = Math.round(t * sr - n / 2); let e = 0; for (let h = 1; h <= tones; h++) { let re = 0, im = 0; const q = (2 * Math.PI * f * h) / sr; for (let i = 0; i < n; i++) { const v = (x[o + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); re += v * Math.cos(q * i); im -= v * Math.sin(q * i); } e += Math.hypot(re, im); } return e; }
/** How far off the expected note the sound really is: 1.02 is 2 % sharp. */
export function tuned(x: Float32Array, t: number, f: number, span = 0.12, w = 0.3) { let best = 1, top = 0; for (let r = 1 - span; r <= 1 + span; r += 0.0025) { const e = note(x, t, f * r, w); if (e > top) { top = e; best = r; } } return best; }
/** Places on the clock where the engine turns steadily enough to be measured, with the revs there. */
export const steady = (s: Simulation, w = 0.3) => {  const o: { t: number; rpm: number }[] = []; for (let t = 0.6; t < s.samples.at(-1)!.t - 0.6; t += 0.3) { const q = s.samples.slice(find(s.samples, t - w / 2 - 0.2), find(s.samples, t + w / 2)); if (q.every((k) => k.gear === q[0].gear && !k.pose[15] && k.thr > 0.05) && Math.max(...q.map((k) => k.rpm)) / Math.min(...q.map((k) => k.rpm)) < 1.03) o.push({ t, rpm: s.samples[find(s.samples, t)].rpm }); } return o; };

/** Clicks are jumps no filter in here could make: the largest bend between neighbouring samples, against what the sound does anyway just before and after. */
export const bend = (x: Float32Array, from: number, to: number) => { let m = 0; for (let i = Math.max(4, Math.round(from * SR)); i < Math.min(x.length, to * SR); i++) m = Math.max(m, Math.abs(x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4])); return m; };
export const clicks = (x: Float32Array, at: number, w = 0.1) => bend(x, at - 0.004, at + w) / Math.max(1e-5, bend(x, at - 0.4, at - 0.02), bend(x, at + w + 0.02, at + 0.5));
