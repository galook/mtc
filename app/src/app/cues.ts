import { planLine, type Line } from '../physics/autopilot';
import type { Conditions } from '../physics/conditions';
import type { Outcome, Sample, Simulation } from '../sim';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export type Act = 'throttle' | 'hold' | 'brake' | 'ease';
/** One place where the plan slows down: brake from `from`, be at speed `v` by `at`, and open the throttle again after `end`. Indices into the line. */
export interface Zone { from: number; at: number; end: number; v: number; /** Speed the plan arrives with [m/s] and how hard it brakes [m/s2] */ v0: number; dec: number }
/** What to do now. `to` is the speed to reach or keep [m/s], `dist` the metres left until the brakes are needed, `zone` the bend it is about. */
export interface Cue { act: Act; to: number; dist: number; /** Share of the grip the road can give that this braking needs */ hard: number; zone: number }

/** Slower than this difference is not worth a braking point of its own [m/s]. */
const DIP = 1.7;
/** How long a person takes to act on what they see [s]. */
const REACT = 0.3;
/** How far above the plan a player may drift before being told to brake [m/s]. */
const OVER = 1.6;
/** Finds the braking points in the speed plan the computer rider follows, so they move with weather, surface, tyres and load. */
export function zonesOf(l: Pick<Line, 'n' | 'v'>, start: number, ds: number): Zone[] {
  const V = l.v, out: Zone[] = []; let hi = start, lo = -1;
  const add = () => {
    // The plan often eases off a little before it really brakes. The braking point is the knee: where speed squared, which falls in a straight line under steady braking, first bulges out. Without a clear knee it is where the speed starts to fall.
    const drop = V[hi] ** 2 - V[lo] ** 2, bulge = (i: number) => V[i] ** 2 - V[hi] ** 2 + (drop * (i - hi)) / Math.max(1, lo - hi); let from = hi, most = 0; for (let i = hi; i <= lo; i++) most = Math.max(most, bulge(i));
    if (most > 0.12 * drop) while (bulge(from) < 0.85 * most) from++; else while (from < lo && V[from + 1] >= V[hi] - 0.35) from++;
    let at = from; while (at < lo && V[at] > V[lo] + 0.35) at++;
    let end = lo; while (end < l.n - 1 && V[end + 1] <= V[lo] + 0.35) end++;
    out.push({ from, at, end, v: V[lo], v0: V[from], dec: clamp((V[from] ** 2 - V[at] ** 2) / (2 * Math.max(1, at - from) * ds), 0.3, 6) });
  };
  for (let i = start; i < l.n; i++) {
    if (lo < 0) { if (V[i] >= V[hi]) hi = i; else if (V[hi] - V[i] > DIP) lo = i; }
    else if (V[i] < V[lo]) lo = i;
    else if (V[i] - V[lo] > DIP) { add(); hi = i; lo = -1; }
  }
  if (lo >= 0) add();
  return out;
}

/** The plan's speed at a place between two samples. */
const at = (V: ArrayLike<number>, i: number) => { const a = clamp(Math.floor(i), 0, V.length - 2), t = clamp(i - a, 0, 1); return V[a] + (V[a + 1] - V[a]) * t; };
/** Where the brakes are needed for this bend when arriving at speed v [m/s]: later for a slower bike, earlier for a faster one. */
export function brakePoint(l: Pick<Line, 'v'>, z: Zone, v: number, ds: number): number {
  if (v >= z.v0) return z.from - (v * v - z.v0 * z.v0) / (2 * z.dec * ds);
  let i = z.from; while (i < z.at && l.v[i + 1] > v) i++; return i;
}

/**
 * The plan of a rider who picks the speed for the conditions, from where and as fast as this ride sets off. It differs
 * from `S.line` only when the user has set a speed for the bend, which is for the computer to try and no advice to a player.
 */
export function ownPlan(S: Pick<Simulation, 'c' | 'line' | 'road' | 'corner' | 'startIndex'>): Line {
  if (!S.c.cornerSpeed) return S.line; const l = planLine(S.road, { ...S.c, cornerSpeed: 0 }, S.corner), v0 = S.line.v[S.startIndex];
  for (let i = S.startIndex; i < l.n; i++) { const m = Math.sqrt(v0 * v0 + 2 * 2.4 * (i - S.startIndex) * S.road.ds); if (m >= l.v[i]) break; l.v[i] = m; } return l;
}

/** Turns the plan into one instruction at a time. Holds on to an instruction until it is done, so it can be followed by a person. */
export class Cues {
  zones: Zone[]; now: Cue; private k = 0; private braking = false; private done = false; private slow = 0; private v = NaN;
  constructor(public line: Pick<Line, 'n' | 'v' | 'mu'>, public start: number, public ds: number) { this.zones = zonesOf(line, start, ds); this.now = { act: 'hold', to: line.v[start], dist: Infinity, hard: 0, zone: -1 }; this.see(start, line.v[start], 0); }
  /** Call once per frame with the place on the line, the speed and the time since the last call. */
  step(i: number, v: number, dt: number, letGo = 6): Cue { if (dt > 1e-4) { if (this.v === this.v) this.slow += ((this.v - v) / dt - this.slow) * Math.min(1, dt * 12); this.v = v; } return this.see(i, v, this.slow, letGo); }
  /** `i` is the place on the line, `v` the speed and `slowing` how hard the bike is slowing down now [m/s2]. `letGo` is how fast the brakes come off once released [m/s3]. */
  private see(i: number, v: number, slowing: number, letGo = 6): Cue {
    const V = this.line.v, Z = this.zones, ds = this.ds, a = Math.max(0, slowing), over = a * REACT + (a * a) / (2 * letGo); while (this.k < Z.length && i > Z[this.k].end) { this.k++; this.braking = this.done = false; }
    let to = Infinity; for (let q = 0; q <= 4; q++) to = Math.min(to, at(V, i + (v * 0.15 * q) / ds)); // the plan a moment ahead
    const z = Z[this.k], c = this.now, was = c.act, before = z && i < z.at + 2 / ds; c.zone = z ? this.k : -1; c.dist = Infinity; c.hard = 0;
    // braking for the next bend: from the braking point until the speed is there, less what the brakes still take off while a person reacts and the lever comes back
    if (before) {
      const left = (brakePoint(this.line, z, v, ds) - i) * ds, fast = v > z.v + (this.done ? 2.2 : 0.8); if (fast) c.dist = Math.max(0, left);
      if (!this.braking && fast && left <= v * REACT) this.braking = true;
      if (this.braking && v <= z.v + 0.25 + over * 1.15) { this.braking = false; this.done = true; }
      if (this.braking) { c.act = 'brake'; c.to = z.v; c.dist = 0; c.hard = clamp((v * v - z.v * z.v) / (2 * Math.max(2, (z.at - i) * ds)) / (this.line.mu * 9.81), 0, 1); return c; }
      if (was === 'brake' || (was === 'ease' && slowing > 1)) { c.act = 'ease'; c.to = z.v; return c; }
      if (left < v * 2.2 && v > z.v - 0.6 && v < to + OVER) { c.act = 'hold'; c.to = this.done ? z.v : Math.max(z.v, Math.min(v, z.v0)); return c; }
    }
    // everywhere else: stay with the plan. With the braking done and the bend close there is no point in speeding up again
    if (before && this.done && (z.at - i) * ds < v * 4) to = Math.min(to, z.v); c.to = to;
    if (v > to + (was === 'brake' ? 0.4 + over : OVER)) c.act = 'brake'; else if (v < to - (was === 'throttle' ? 0.2 : Math.min(0.9, 0.1 * to))) c.act = 'throttle'; else c.act = was === 'brake' || (was === 'ease' && slowing > 1) ? 'ease' : 'hold';
    if (c.act === 'brake') { c.dist = 0; c.hard = 0.2; }
    return c;
  }
}

/** What the words are for each instruction. */
export const SAY: Record<Act, string> = { throttle: 'Throttle', hold: 'Hold', brake: 'Brake', ease: 'Let go' };
export const firmly = (hard: number) => (hard > 0.5 ? 'hard' : hard > 0.22 ? 'firmly' : 'gently');
const kmh = (v: number) => Math.round(v * 3.6), metres = (m: number) => `${Math.max(1, Math.round(m))} m`;

/** What the player pressed, moment by moment. The bike slows by itself too, so only this tells whether someone braked. */
export interface Asked { t: number; brake: boolean; gas: boolean; /** Asked for more lean than is safe */ over?: boolean }
export interface Ridden { samples: Sample[]; asked: Asked[]; line: Pick<Line, 'n' | 'v'>; zones: Zone[]; ds: number; outcome: Outcome; cause: string }
/** One or two sentences on what to do differently, each worked out from the recorded ride against the plan. Says nothing rather than guess. */
export function advise(r: Ridden): string[] {
  const up = r.samples.filter((q) => !q.pose[15]), V = r.line.v, n = up.length, ds = r.ds; if (n < 10) return [];
  const pos = (j: number) => up[j].s / ds, plan = (j: number) => at(V, pos(j)), fell = !/made it|riding/.test(r.outcome), last = up[n - 1], first = (i: number) => { const j = up.findIndex((q) => q.s / ds >= i); return j < 0 ? n - 1 : j; };
  const key = (() => { const A = r.asked; let k = 0; return up.map((q) => { while (k < A.length - 1 && A[k + 1].t <= q.t) k++; return A[k] ?? { brake: false, gas: false }; }); })(), braking = (j: number) => key[j].brake;
  /** How the braking for one zone went: metres late (negative is early), the speed on arrival, and how long before the bend the bike was already slow enough. */
  const look = (k: number) => { const z = r.zones[k], a = first(k ? r.zones[k - 1].end : 0), b = first(z.at); let on = -1; for (let j = a; j <= b && on < 0; j++) if (up[j].v > z.v + 1.2 && braking(j)) on = j; return { z, a, b, on, late: on < 0 ? 0 : (pos(on) - brakePoint(r.line, z, up[on].v, ds)) * ds, came: up[b].v, reached: pos(n - 1) >= z.at - 1, spare: on < 0 ? 0 : (() => { let j = on; while (j < b && up[j].v > z.v + 0.8) j++; return (z.at - pos(j)) * ds; })() }; };
  const out: string[] = [], many = r.zones.filter((z) => z.at <= pos(n - 1)).length > 1, where = (k: number, t: string) => (!many || k < 0 ? t : `${Math.max(0, Math.round(((r.zones[k].at - r.samples[0].s / ds) * ds) / 10) * 10)} m from the start: ${t[0].toLowerCase()}${t.slice(1)}`); // on a long ride, say which bend

  if (fell) {
    const here = pos(n - 1); if (last.v < 1.8 || r.outcome === 'stopped') { const z = r.zones.find((q) => q.end >= here) ?? r.zones.at(-1); const held = key.slice(-150).some((q) => q.brake); return z ? [held ? `You braked until the bike stopped. Let go sooner and keep at least ${kmh(z.v)} km/h.` : `The bike ran out of speed. Use the throttle to keep at least ${kmh(z.v)} km/h.`] : []; }
    let k = r.zones.findIndex((q) => q.end + 10 / ds >= here); if (k < 0) k = r.zones.length - 1; const g = k < 0 ? null : look(k), over = last.v - plan(n - 1);
    if (g) {
      // a fall on the way in is judged by the most the bike was above the plan, and only once the braking point was behind the bike
      const need = kmh(g.z.v), came = kmh(g.came), p = brakePoint(r.line, g.z, g.on < 0 ? last.v : up[g.on].v, ds), most = Math.max(...up.map((q, j) => (pos(j) >= p ? q.v - plan(j) : 0))), fast = here >= p && (g.reached ? g.came - g.z.v : most) > 2.2;
      if (fast && g.on < 0) { out.push(`You did not brake. The bend needs ${need} km/h and you still had ${came}.`, `Brake at the marker: from ${kmh(g.z.v0)} km/h it takes ${metres((g.z.at - g.z.from) * ds)}.`); return out; }
      if (fast && g.late > 3) out.push(`You braked ${metres(g.late)} late and still had ${came} km/h where the bend needs ${need}.`);
      else if (fast) { let off = g.b; while (off > g.on && !braking(off)) off--; out.push((g.b - off) > 12 ? `You let go of the brake ${metres((pos(g.b) - pos(off)) * ds)} too soon and still had ${came} km/h. The bend needs ${need}.` : `You braked in time but too gently: ${came} km/h where the bend needs ${need}.`); }
      else if (over > 2.2) { let j = n - 1; while (j > 0 && up[j].v > plan(j) + 0.8) j--; const gas = key.slice(j).some((q) => q.gas), much = `${kmh(last.v)} km/h where the road allows ${kmh(plan(n - 1))}`; out.push(gas ? `You opened the throttle too much: ${much}.` : `You were too fast: ${much}. It began ${metres((here - pos(j)) * ds)} earlier.`); }
    }
    // what the hands were doing in the half second before it went; the fall itself is not part of it
    let e = n - 1; while (e > 0 && Math.abs(up[e].lean) > 0.8) e--; const near = up.slice(Math.max(0, e - 30), e + 1), lean = Math.round(Math.max(...near.map((q) => Math.abs(q.lean))) * 57.3), brk = key.slice(Math.max(0, e - 30), e + 1).filter((q) => q.brake).length;
    if (brk > near.length * 0.4 && lean > 12) out.push(`You were on the brake while leaning ${lean}°. Finish braking before the bike leans.`);
    // a held key leans the bike further and further
    const hands = key.slice(Math.max(0, e - 30), e + 1), most = (f: (q: Asked | { brake: boolean; gas: boolean }) => boolean | undefined) => hands.filter(f).length > hands.length * 0.4; if (out.length < 2 && most((q) => 'over' in q && q.over)) out.push(`You held the key until the bike leaned further than the tyres hold${!brk && most((q) => q.gas) ? ', with the throttle open' : ''}. Tap it to keep a lean.`);
    const wide = up[e].d; /* recorded from the planned line, not from the middle of the road */ if (!out.length && Math.abs(wide) > 1.1) out.push(`You were ${Math.abs(wide).toFixed(1)} m to the ${wide > 0 ? 'left' : 'right'} of the line.`);
    if (!out.length && last.v < 3.4) out.push(`You were down to ${kmh(last.v)} km/h, too slow to keep a leaning bike up. Keep at least ${kmh(at(V, here))}.`);
    if (!out.length) out.push(`Your speed was within ${Math.max(1, Math.abs(kmh(up[e].v) - kmh(plan(e))))} km/h of the plan, so speed was not the reason.`);
    return out.slice(0, 2);
  }

  // round the bend: where the time went, against the plan
  const lost = (a: number, b: number) => { let s = 0; for (let j = Math.max(1, a + 1); j <= b; j++) s += up[j].t - up[j - 1].t - (up[j].s - up[j - 1].s) / Math.max(1, plan(j)); return s; };
  const costs: { t: number; say: string }[] = [], mean = (a: number, b: number, f: (j: number) => number) => { let q = 0; for (let j = a; j <= b; j++) q += f(j); return q / Math.max(1, b - a + 1); }, short = (a: number, b: number) => { let m = 0; for (let j = a; j <= b; j++) m = Math.max(m, plan(j) - up[j].v); return kmh(m); };
  r.zones.forEach((_, k) => {
    const g = look(k), z = g.z; if (!g.reached) return; const e = first(z.end), next = r.zones[k + 1], till = first(next ? next.from : pos(n - 1)), one = (a: number, b: number, say: (t: number) => string) => { const t = lost(a, b); if (t > 0.25) costs.push({ t, say: where(k, `${say(t)} That cost ${t.toFixed(1)} s.`) }); };
    one(g.a, g.b, () => g.on >= 0 && g.late < -8 ? `You braked ${metres(-g.late)} early.` : g.came < z.v - 1.5 ? `You slowed to ${kmh(g.came)} km/h before a bend that can be taken at ${kmh(z.v)}.` : g.spare > 8 ? `You were down to ${kmh(z.v)} km/h ${metres(g.spare)} before the bend, so you can brake that much later.` : `On the way in you were up to ${short(g.a, g.b)} km/h slower than you could be.`);
    one(g.b + 1, e, () => `In the bend you averaged ${kmh(mean(g.b, e, (j) => up[j].v))} km/h where ${kmh(mean(g.b, e, plan))} is possible.`);
    one(e + 1, till, () => { let j = e; while (j < till && !key[j].gas) j++; const wait = (pos(j) - pos(e)) * ds; return wait > 5 ? `You opened the throttle ${metres(wait)} after the bend opened up.` : `Out of the bend you were up to ${short(e, till)} km/h slower than you could be.`; });
  });
  costs.sort((a, b) => b.t - a.t); for (const c of costs.slice(0, 2)) out.push(c.say);
  // fast enough: say how close it was
  if (!out.length) { const over = Math.max(...up.map((q, j) => (pos(j) > (r.zones[0]?.at ?? 0) ? q.v - plan(j) : 0))); const late = Math.max(0, ...r.zones.map((_, k) => { const g = look(k); return g.reached ? g.late : 0; })); out.push(late > 3 ? `You braked ${metres(late)} late and it still held${over > 1 ? `, at up to ${kmh(over)} km/h more than the computer rider would carry` : ''}.` : over > 1.5 ? `You carried up to ${kmh(over)} km/h more than the computer rider would.` : 'You kept to the plan all the way: brake a little later next time to gain on it.'); }
  return out;
}

/** Everything about the conditions that changes the ride. The time of day and the fog only change the view. */
export function rideKey(place: string, back: boolean, mode: string, c: Conditions): string {
  const { hour: _h, month: _m, fog: _f, patches, ...k } = c, t = JSON.stringify(Object.entries(k).sort(([a], [b]) => (a < b ? -1 : 1))) + JSON.stringify(patches.map((p) => [p.s, p.d, p.length, p.width, p.material])); let a = 5381; for (let i = 0; i < t.length; i++) a = ((a * 33) ^ t.charCodeAt(i)) >>> 0;
  return `${place}|${back ? 'back' : 'there'}|${mode}|${a.toString(36)}`;
}
/** When a ride passes a place on the road, by its recorded samples; null if it never gets there. */
export function timeAt(sm: { t: number; s: number }[], s: number): number | null {
  let a = 0, b = sm.length - 1; if (b < 1 || sm[b].s < s) return null; if (sm[0].s >= s) return sm[0].t; while (b - a > 1) { const m = (a + b) >> 1; if (sm[m].s < s) a = m; else b = m; } const d = sm[b].s - sm[a].s; return sm[a].t + (sm[b].t - sm[a].t) * (d > 1e-6 ? (s - sm[a].s) / d : 1);
}

/** A ride kept for later: the pose ten times or so a second, enough to draw it again. */
export interface Kept { t: number; s: number; pose: Float32Array }
const PER = 17, RATE = 20, LIST = 'turn-sim.best', TRACE = 'turn-sim.ride.', MOST = 24;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
interface Entry { t: number; at: number }
/** Best times and the rides behind them, in the browser's own storage. Times are kept for good, rides only for the last few bends. */
export class Best {
  constructor(private store: Store | null) {}
  private list(): Record<string, Entry> { try { const l = JSON.parse(this.store?.getItem(LIST) ?? '{}'); return l && typeof l === 'object' ? l : {}; } catch { return {}; } }
  time(key: string): number | null { const t = this.list()[key]?.t; return typeof t === 'number' && t > 0 ? t : null; }
  /** Stores the ride if it is the best so far. */
  offer(key: string, t: number, sm: Sample[]): boolean {
    const l = this.list(), was = l[key]?.t; if (!this.store || !(t > 0) || (was && was <= t)) return false; l[key] = { t, at: Date.now() };
    const rows: number[] = []; let next = 0; for (const q of sm) if (q.t >= next) { rows.push(q.s, ...q.pose); next = q.t + 1 / RATE - 0.002; } const b = new Uint8Array(Float32Array.from([sm[0].t, ...rows]).buffer); let bin = ''; for (let i = 0; i < b.length; i += 4096) bin += String.fromCharCode(...b.subarray(i, i + 4096));
    const old = Object.entries(l).filter(([k]) => k !== key && this.store!.getItem(TRACE + k)).sort((a, b) => a[1].at - b[1].at).map(([k]) => k); while (old.length >= MOST) this.store.removeItem(TRACE + old.shift()!);
    try { this.store.setItem(LIST, JSON.stringify(l)); } catch { return false; }
    for (;;) try { this.store.setItem(TRACE + key, btoa(bin)); break; } catch { const k = old.shift(); if (!k) { this.store.removeItem(TRACE + key); break; } this.store.removeItem(TRACE + k); }
    return true;
  }
  ride(key: string): Kept[] | null {
    try { const x = this.store?.getItem(TRACE + key); if (!x) return null; const bin = atob(x), b = new Uint8Array(bin.length); for (let i = 0; i < b.length; i++) b[i] = bin.charCodeAt(i); const f = new Float32Array(b.buffer), t0 = f[0], out: Kept[] = []; if ((f.length - 1) % PER) return null; for (let k = 0, o = 1; o < f.length; k++, o += PER) out.push({ t: t0 + k / RATE, s: f[o], pose: f.subarray(o + 1, o + PER) }); return out.length > 2 ? out : null; } catch { return null; }
  }
}
