import { Keys } from '../src/app/keys';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Simulation, type Mode } from '../src/sim';
import { bend } from './bend';
import { sim } from './roads';

/** A keyboard for tests: hold(code, true) presses a key, and stays down until told otherwise. */
export function keyboard(s: Simulation) { const K = new Keys(); return { K, hold: (code: string, down: boolean) => (down ? K.down({ code, key: '' }) : K.up({ code, key: '' })), step: () => { K.read(0.001, s); s.tick(0.001); } }; }
/** The same presses every time, but nobody could guess them: a side or nothing, for 0.1 to 1.2 s each. */
export function wild(seed: number) { let r = seed * 7919 + 13, until = 0, k = 0; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647); return (t: number) => { if (t >= until) { until = t + 0.1 + rnd() * 1.1; k = Math.floor(rnd() * 3) - 1; } return k; }; }

/** Assisted, works the throttle and brake like a person: looks 0.8 s up the road, acts 0.2 s late, only knows on and off. `steer` says which way to press at a time: 1 right, -1 left. */
export function keysRide(i: number, back: boolean, o: { c?: Partial<Conditions>; steer?: (t: number) => number; flatOut?: boolean; log?: (s: string) => void } = {}) {
  const s = sim(i, back, o.c); s.mode = 'assist'; s.reset(); const { hold, step } = keyboard(s), L = s.line, b = s.bike, seen: { t: number; gas: boolean; brake: boolean }[] = []; let next = 0, now = { t: 0, gas: false, brake: false };
  for (let q = 0; q < 60000 && !s.down && s.outcome === 'riding'; q++) {
    if (s.time >= next) { next += 0.05; const e = L.v[Math.min(L.n - 1, s.auto.near.i + Math.round(b.speed * 0.8))] - b.speed; seen.push({ t: s.time + 0.2, gas: !!o.flatOut || e > 0.4, brake: !o.flatOut && e < -0.6 }); }
    while (seen.length && seen[0].t <= s.time) now = seen.shift()!;
    const k = o.steer?.(s.time) ?? 0; hold('KeyD', k > 0); hold('KeyA', k < 0); hold('KeyW', now.gas); hold('KeyS', now.brake); step();
    if (o.log && q % 200 === 0) o.log(`${s.time.toFixed(1)} v ${(b.speed * 3.6).toFixed(0)} plan ${(L.v[s.auto.near.i] * 3.6).toFixed(0)} off ${s.auto.near.d.toFixed(1)} lean ${(b.lean * 57.3).toFixed(0)}`);
  }
  return s;
}

/**
 * No help: a practised player who sees the road, knows about how far a bend needs the bike leaned, and presses, holds and lets go of keys to get there. They act 0.2 s late, keep a key as it is for at least 0.12 s,
 * and ride at 85 % of the speed the computer would.
 */
export function personRide(i: number, back: boolean, o: { c?: Partial<Conditions>; log?: (s: string) => void } = {}) {
  const s = sim(i, back, o.c); s.mode = 'raw'; s.reset(); const { hold, step } = keyboard(s), L = s.line, b = s.bike, seen: { t: number; k: number; gas: boolean; brake: boolean }[] = []; let next = 0, now = { t: 0, k: 0, gas: false, brake: false }, had = 0, since = -1;
  while (!s.finished && s.time < 90) {
    if (s.time >= next) {
      next += 0.05; const at = s.auto.near.i, v = b.speed, hd = Math.atan2(b.u[1], b.u[0]), j = Math.min(L.n - 2, Math.round(at + Math.max(6, v))), x = L.x[j] - b.pos[0], y = L.y[j] - b.pos[1], curve = (2 * (y * Math.cos(hd) - x * Math.sin(hd))) / (x * x + y * y);
      const e = -Math.atan((v * v * curve) / 9.81) - b.lean - b.leanRate * 0.25, dead = had ? 0.03 : 0.08, over = b.lean * e < 0 && Math.abs(b.lean) > 0.05 ? 0.25 : dead, /* leaning too far, people let go first, and only press the other side when that is not enough */ k = s.time - since < 0.12 ? had : Math.abs(e) > over ? Math.sign(e) : 0; if (k !== had) { had = k; since = s.time; }
      let to = 99; for (let m = at; m <= Math.min(L.n - 1, at + Math.round(v)); m++) to = Math.min(to, 0.85 * L.v[m]); seen.push({ t: s.time + 0.2, k, gas: v < to - 0.4, brake: v > to + 0.8 });
    }
    while (seen.length && seen[0].t <= s.time) now = seen.shift()!;
    hold('KeyD', now.k > 0); hold('KeyA', now.k < 0); hold('KeyW', now.gas); hold('KeyS', now.brake); step();
    if (o.log && Math.round(s.time * 1000) % 200 === 0) o.log(`${s.time.toFixed(1)} v ${(b.speed * 3.6).toFixed(0)} off ${s.auto.near.d.toFixed(1)} key ${now.k} lean ${(b.lean * 57.3).toFixed(0)}`);
  }
  return s;
}

/** On level asphalt that bends so little that it is as good as straight, at a speed [km/h]. Here there is a lane to follow. */
export function laneRide(mode: Mode, kmh: number, secs: number, keys: (t: number) => string[], each?: (s: Simulation) => void) {
  const { road, at } = bend(40000, 0.2, true, 0, 6), s = new Simulation(road, () => 0, { ...defaults(), roughness: 0 }, at); s.mode = mode; s.reset(); const b = s.bike, L = s.line, i = s.startIndex, { hold, step } = keyboard(s); b.reset(L.x[i], L.y[i], s.surface.height(L.x[i], L.y[i]), L.hdg[i], kmh / 3.6); let was: string[] = [];
  while (s.time < secs && !s.down) { const now = keys(s.time); for (const c of was) if (!now.includes(c)) hold(c, false); for (const c of now) hold(c, true); was = now; step(); each?.(s); } return s;
}
/** On level asphalt without edges, at a speed [km/h]: presses what `keys` says, which gets the time and gives codes. */
export function flatRide(mode: Mode, kmh: number, secs: number, keys: (t: number) => string[], each?: (s: Simulation) => void) {
  const s = sim(0, false, { roughness: 0 }); (s.surface as any).height = () => 0; (s.surface as any).materialAt = () => 'sma'; s.mode = mode; s.reset(); s.line.k.fill(0); const b = s.bike, { hold, step } = keyboard(s); b.reset(b.pos[0], b.pos[1], 0, 0, kmh / 3.6); let was: string[] = [];
  while (s.time < secs && !s.down) { const now = keys(s.time); for (const c of was) if (!now.includes(c)) hold(c, false); for (const c of now) hold(c, true); was = now; (s as any).offT = 0; /* there is no road here to leave */ step(); each?.(s); }
  return s;
}
