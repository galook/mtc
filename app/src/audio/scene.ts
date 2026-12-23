import type { Conditions, Material } from '../physics/conditions';
import { PIECES, PN, RUB, type Burst, type Shard } from '../ride/wreck';
import type { Sample } from '../sim';
import { DRAGS } from './contact';
import { clamp, ramp } from './dsp';
import { KINDS, type Kind } from './hits';
import { NP, P } from './synth';

/** The parts of a simulation the sound is made from. */
export interface Take { samples: Sample[]; crashAt: number; c: Conditions; wreck: { bursts: Burst[]; shards: Shard[] } | null; surface: { materialAt(s: number, d: number): Material } }
/** Where the picture is taken from: the camera's own axes and position, three.js style (y up, z south). */
export type Ear = ArrayLike<number>;
export interface Moment { take: Take; /** Playhead in seconds */ t: number; /** 1 normal, 0.25 quarter speed */ rate: number; playing: boolean; ear: Ear }

const SOUND = 343, /** Seconds the clutch takes to bring the engine to the new gear's speed */ SHIFT = 0.17;
/** How each surface sounds under a tyre: level, pitch of the hum [Hz], low rumble, metres between cobbles or stones, how much each is heard. Estimates, tuned against each other. */
const GROUND: Record<Material, { roll: number; tone: number; rumble: number; every: number; stones: number; grit: number; loose: boolean }> = {
  sma: { roll: 1, tone: 820, rumble: 0.35, every: 1, stones: 0, grit: 0, loose: false }, hra: { roll: 1.15, tone: 760, rumble: 0.45, every: 1, stones: 0, grit: 0, loose: false },
  concrete: { roll: 1.3, tone: 1050, rumble: 0.45, every: 5, stones: 0.12, grit: 0, loose: false }, sett: { roll: 1.1, tone: 560, rumble: 1.2, every: 0.13, stones: 1, grit: 0, loose: false },
  gravel: { roll: 0.8, tone: 620, rumble: 1.1, every: 0.05, stones: 0.25, grit: 1, loose: true }, grass: { roll: 0.45, tone: 330, rumble: 1.4, every: 0.35, stones: 0.4, grit: 0.12, loose: true },
  paint: { roll: 0.75, tone: 900, rumble: 0.3, every: 1, stones: 0, grit: 0, loose: false }, oil: { roll: 0.7, tone: 700, rumble: 0.35, every: 1, stones: 0, grit: 0, loose: false },
};
/** Which of DRAGS a hard point of the R 1200 GS belongs to, see `r1200gs()`: peg, two on the cylinder, bar end, two on the body, each side, then nose and tail. */
const PART = [0, 1, 1, 2, 3, 3, 0, 1, 1, 2, 3, 3, 3, 3], RAIL = 4, RIDER = 5, EARTH = 6;
const kind = (k: Kind) => KINDS.indexOf(k);

/** Last sample at or before `t`. */
export function find(sm: Sample[], t: number) { let a = 0, b = sm.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (sm[m].t <= t) a = m; else b = m; } return b > 0 && sm[b].t <= t ? b : a; }

/** Turns the recording at the playhead into what the synthesiser plays. The same moment always sounds the same, whichever way it was reached. */
export class Scene {
  /** What to tell the synthesiser: numbers in the order of `P` */ readonly out = new Float32Array(NP); /** Knocks since the last call: kind, power, seconds from now */ hits: number[] = []; /** The playhead jumped */ jumped = false;
  private take: Sample[] | null = null; private t = 0; private d = 0; private cam = [0, 0, 0]; private vr = 0; private along = 0; private scrub = 0; private rate = 1; private sheds = -9; private lands = -9;

  /** `dt` is the time since the last call, by the clock on the wall. */
  hear(m: Moment, dt: number): boolean {
    const { take, t, ear, playing } = m, sm = take.samples, o = this.out; this.hits.length = 0; if (sm.length < 2) { o[P.open] = 0; return false; }
    const i = find(sm, t), a = sm[i], b = sm[Math.min(sm.length - 1, i + 1)], f = clamp((t - a.t) / (b.t - a.t || 1), 0, 1), mix = (k: number) => a.pose[k] + (b.pose[k] - a.pose[k]) * f, at = [mix(0), mix(2), -mix(1)], dx = at[0] - ear[12], dy = at[1] - ear[13], dz = at[2] - ear[14], d = Math.hypot(dx, dy, dz);
    const step = t - this.t, fresh = this.take !== sm || step < -0.02 || (playing ? step > 0.12 + dt * m.rate * 1.5 : false), moved = Math.hypot(ear[12] - this.cam[0], ear[13] - this.cam[1], ear[14] - this.cam[2]), cut = moved > 2.5 + a.v * Math.max(0, step) * 2;
    this.jumped = playing && fresh; if (!playing && (step || this.take !== sm)) this.scrub = 0.14; else this.scrub = Math.max(0, this.scrub - dt);
    // how fast the bike comes nearer or draws away, from one picture to the next, so any camera works
    if (fresh || !playing) this.vr = 0; else if (!cut && step > 1e-4) { this.vr = clamp((d - this.d) / step, -70, 70); this.along = clamp(moved / step / Math.max(2, a.v), 0, 1); }
    if (playing && !fresh && step > 0) this.knocks(take, this.t, t, m.rate, i);
    this.take = sm; this.t = t; this.d = d; this.cam = [ear[12], ear[13], ear[14]]; this.rate = m.rate;

    const over = t >= sm[sm.length - 1].t - 0.03; o[P.open] = playing || this.scrub > 0 ? 1 : 0; o[P.fade] = playing ? 0.09 : over ? 0.7 : 0.09; // a ride that ends dies away, a pause is just a pause
    this.motor(take, t, i, a, b, f); this.ground(take, sm, i, a); this.scrapes(sm, i, f); this.place(take.c, a, b, d, dx, dy, dz, ear); return o[P.open] > 0;
  }

  /** The engine. The recording changes gear in one step; here the clutch lets the revs fall or rise to meet the new gear, and the throttle closes meanwhile. */
  private motor(take: Take, t: number, i: number, a: Sample, b: Sample, f: number) {
    const o = this.out, sm = take.samples; let rpm = b.gear === a.gear ? a.rpm + (b.rpm - a.rpm) * f : a.rpm, load = a.thr + (b.thr - a.thr) * f, fire = 1;
    for (let k = i; k > 0 && t - sm[k].t < SHIFT; k--) if (sm[k].gear !== sm[k - 1].gear && !sm[k].pose[15]) { const u = (t - sm[k].t) / SHIFT, up = sm[k].gear > sm[k - 1].gear; rpm = sm[k - 1].rpm + (rpm - sm[k - 1].rpm) * ramp(u, 0, 0.9); load = up ? load * ramp(u, 0.45, 1) : Math.max(load, 0.34 * Math.sin(Math.PI * u)); break; } // up: throttle shut; down: a blip
    const down = take.crashAt >= 0 ? t - take.crashAt : -1; if (down >= 0) { const start = sm[Math.max(0, find(sm, take.crashAt) - 1)].rpm; load = 0; fire = 1 - ramp(down, 0.12, 0.4); rpm = Math.max(0, start * (1 - ramp(down, 0.1, 1.5))); } // the bank angle sensor switches it off and it winds down
    o[P.rps] = rpm / 60; o[P.load] = clamp(load, 0, 1); o[P.fire] = fire; o[P.over] = down >= 0 ? 0 : (1 - ramp(load, 0.01, 0.08)) * ramp(rpm, 1700, 3000);
  }

  private ground(take: Take, sm: Sample[], i: number, a: Sample) {
    const o = this.out, G = GROUND[take.surface.materialAt(a.s, a.d)], wet = clamp(take.c.water / 0.4, 0, 1), k = a.v / 25, on = clamp((a.fzF + a.fzR) / 1800, 0, 1), rough = 0.4 + 0.6 * take.c.roughness;
    // 9 to 13 dB more for every doubling of speed is what road tests of tyres find; this gives 10
    const v = Math.pow(k, 1.7) * on; o[P.roll] = 0.36 * G.roll * v; o[P.tone] = G.tone * (0.8 + 0.25 * k); o[P.rumble] = 0.17 * G.rumble * rough * Math.pow(k, 1.2) * on; o[P.beat] = a.v / G.every; o[P.stones] = 0.28 * G.stones * Math.pow(k, 0.8) * on; o[P.grit] = 0.3 * G.grit * Math.pow(k, 0.7) * on; o[P.hiss] = G.loose ? 0 : 0.34 * wet * (0.6 + 0.4 * clamp(take.c.water / 1.5, 0, 1)) * k * k * on;
    // grip: how close the tyres have been to their limit over the last few hundredths of a second, and how much they already slide
    let near = 0, least = 1, slip = 0, front = 0, n = 0; for (let j = i; j >= 0 && j > i - 5; j--) { const q = sm[j]; if (q.pose[15]) continue; n++; const u = ramp(Math.max(q.useF * Math.min(1, q.fzF / 500), q.useR * Math.min(1, q.fzR / 500)), 0.58, 1.04); near += u; least = Math.min(least, u); }
    for (let j = i; j >= 0 && j > i - 4; j--) for (const r of sm[j].rubs) if (r.k === RUB.tyre || r.k === RUB.tyre + 1) { slip += Math.min(1, r.force / 1500) / 4; if (r.k === RUB.tyre) front += r.force; }
    near = n ? Math.pow(0.5 * (near / n + least), 1.3) : 0; /* a bump makes one sample jump, a slide lasts */ slip = Math.min(1.4, slip); const fast = clamp(a.v / 6, 0, 1), hard = G.loose ? 0 : 1, dry = 1 - 0.8 * wet, live = Math.min(1.5, near * 0.85 + slip * 0.9) * fast;
    o[P.scrub] = 2.6 * live * hard * (0.55 + 0.45 * dry); o[P.squeal] = 0.5 * ramp(near + slip, 0.6, 1.7) * hard * dry * fast; o[P.loose] = 0.7 * live * (G.loose ? 1.3 : wet * 0.9); o[P.note] = (front ? 830 : 690) + 130 * slip + 5 * a.v;
  }

  private scrapes(sm: Sample[], i: number, f: number) {
    const o = this.out, n = DRAGS.length; for (let k = 0; k < n * 2; k++) o[P.drag + k] = 0;
    const b = sm[Math.min(sm.length - 1, i + 1)]; for (const [q, w] of [[sm[i], 1 - f], [b, f]] as const) for (const r of q.rubs) {
      if (r.k === RUB.tyre || r.k === RUB.tyre + 1) continue; const v = Math.hypot(r.vx, r.vy); if (v < 0.4) continue;
      const wall = r.k >= RUB.wall && r.k < RUB.tyre, k = r.k >= RUB.piece ? 3 : r.k >= RUB.rider ? RIDER : wall ? (r.metal ? RAIL : EARTH) : r.soft ? EARTH : PART[r.k] ?? 3, j = P.drag + k * 2, e = (r.force / 1500) * Math.min(1.6, v / 11) * (r.soft && !wall ? 0.6 : 1) * w; o[j] += e; o[j + 1] = Math.max(o[j + 1], v);
    }
    for (let k = 0; k < n; k++) { const j = P.drag + k * 2; o[j] = Math.min(1.5, Math.sqrt(o[j])) * [0.36, 0.4, 0.34, 0.3, 0.42, 0.22, 0.2][k]; } // loudness grows with the power rubbed away, so its square root is the amplitude
  }

  /** Distance, direction, slow motion, and the air itself. */
  private place(c: Conditions, a: Sample, b: Sample, d: number, dx: number, dy: number, dz: number, ear: Ear) {
    const o = this.out, near = 1 - ramp(d, 1.5, 2.6), slow = Math.sqrt(this.rate), shift = SOUND / (SOUND + this.vr); // half the slowing goes into the pitch, or a small speaker could not carry the engine at quarter speed
    o[P.pitch] = slow * shift; o[P.airPitch] = slow; o[P.pace] = this.rate * shift;
    const level = near * 1.2 + (1 - near) * Math.min(1.15, 5.2 / d), side = clamp((dx * ear[0] + dy * ear[1] + dz * ear[2]) / Math.max(0.5, d), -1, 1) * (1 - near) * ramp(d, 0.5, 5) * 0.8, turn = ((side + 1) * Math.PI) / 4; o[P.left] = level * Math.cos(turn) * Math.SQRT2; o[P.right] = level * Math.sin(turn) * Math.SQRT2;
    o[P.bright] = near * 1000 + (1 - near) * (17000 / (1 + d / 38)); o[P.bounce] = near > 0.5 ? 0 : clamp((2 * 0.45 * 1.5) / Math.max(2, d) / 0.343, 0.05, 2.5); o[P.echo] = (1 - near) * 0.06 * Math.sqrt(Math.min(1, level)); // the surroundings answer more softly from far away too, but not as much more softly as the bike itself
    // from behind you hear the silencer, from ahead the intake and the valves
    const vx = b.pose[0] - a.pose[0], vy = b.pose[1] - a.pose[1], l = Math.hypot(vx, vy), back = l > 1e-3 ? clamp((dx * vx - dz * vy) / l / Math.max(1, d), -1, 1) * 0.5 + 0.5 : 0.5; o[P.exhaust] = near * 0.62 + (1 - near) * (0.62 + 0.46 * back); o[P.intake] = near * 1 + (1 - near) * (0.85 - 0.5 * back); o[P.mech] = near * 0.8 + (1 - near) * (1.1 - 0.45 * back);
    // wind at the ear: measured under helmets as about 47 dB for ten times the speed
    const wa = (c.windFrom * Math.PI) / 180, gust = 1 + c.gust * (0.6 * Math.sin(a.t * 1.7) + 0.5 * Math.sin(a.t * 4.3 + 1)), ws = (c.windSpeed / 3.6) * gust, h = 1 / Math.max(1e-6, (b.t - a.t) || 1), air = Math.hypot(vx * h * this.ride(near) + Math.sin(wa) * ws, vy * h * this.ride(near) + Math.cos(wa) * ws);
    o[P.wind] = Math.min(1.1, 0.65 * Math.pow(air / 25, 2.35)) * (near + (1 - near) * 0.2 * this.along); o[P.air] = air; o[P.trees] = (1 - 0.75 * near) * (0.012 + 0.0075 * ws);
    const rain = clamp((c.water - 0.25) / 1.2, 0, 1), wet = rain > 0 ? 0.25 + 0.75 * rain : 0; o[P.rain] = 0.085 * wet * (1 + 0.35 * near); o[P.taps] = wet * (near * (26 + air * 2.4) + (1 - near) * 9);
  }
  private ride(near: number) { return near + (1 - near) * this.along; }

  /** What knocked between two moments of the ride. */
  private knocks(take: Take, from: number, to: number, rate: number, i: number) {
    const add = (k: Kind, power: number, at: number) => { if (power > 0.01) this.hits.push(kind(k), power, Math.max(0, at - from) / rate); }, sm = take.samples, w = take.wreck;
    for (const b of w?.bursts ?? []) if (b.t > from && b.t <= to) add(b.up !== undefined ? (b.metal ? 'rail' : b.soft ? 'wood' : 'metal') : b.soft ? 'earth' : b.metal ? 'metal' : 'plastic', Math.min(1.1, 0.12 + 1.1 * b.power) * (b.metal || b.up !== undefined ? 1 : 0.85), b.t);
    for (let j = i; j > 1 && sm[j].t > from; j--) {
      const q = sm[j], p = sm[j - 1], n = sm[Math.min(sm.length - 1, j + 1)]; if (q.gear !== p.gear && !q.pose[15]) add('gear', 0.13 + 0.1 * clamp(Math.abs(q.rpm - p.rpm) / 1500, 0, 1), q.t);
      if (q.bits) PIECES.forEach((d, k) => {
        const z = k * PN + 2, off = k * PN + 7; if (!q.bits![off]) return; if (!p.bits?.[off]) { if (q.t - this.sheds > 0.012) add(d.made === 'glass' ? 'glass' : 'snap', 0.34 + 0.16 * Math.min(1, d.mass), q.t); add('snap', 0.24, q.t); this.sheds = q.t; return; }
        if (n === q) return; const before = (q.bits![z] - p.bits[z]) / (q.t - p.t), after = (n.bits![z] - q.bits![z]) / (n.t - q.t || 1), stop = after - before; if (before < -0.5 && stop > 0.7) add(d.made === 'glass' && d.mass < 0.5 ? 'glass' : 'plastic', clamp(stop / 6, 0.05, 0.6) * (0.35 + 0.65 * Math.min(1, d.mass)), q.t);
      });
      if (q.body && p.body && n.body && n !== q) for (const k of [0, 6, 12]) { const before = (q.body[k + 2] - p.body[k + 2]) / (q.t - p.t), stop = (n.body[k + 2] - q.body[k + 2]) / (n.t - q.t || 1) - before; if (before < -0.8 && stop > 1.1 && q.t - this.lands > 0.09) { this.lands = q.t; add('rider', clamp(stop / 7, 0.08, 0.7), q.t); } }
    }
    let chips = 0; for (const s of w?.shards ?? []) { if (s.t > to || s.kind === 'dirt' || s.kind === 'stone') continue; for (let k = 7; k < s.path.length && chips < 5; k += 7) { const at = s.path[k]; if (at > from && at <= to) { chips++; add('chip', clamp((0.02 + s.size) * Math.hypot(s.path[k + 4], s.path[k + 5]) * (s.kind === 'glass' ? 0.5 : 0.3), 0, 0.2), at); } } }
  }
}
