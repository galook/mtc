import { keyPush } from '../src/sim';
import type { Conditions } from '../src/physics/conditions';
import { sim } from './roads';
/** Works the throttle and brake like a person: looks 0.7 s up the road, reacts 0.15 s late, only knows on and off, and moves across the lane now and then. */
export function keysRide(i: number, back: boolean, o: { c?: Partial<Conditions>; move?: boolean; flatOut?: boolean; log?: (s: string) => void } = {}) {
  const s = sim(i, back, o.c); s.mode = 'assist'; s.reset(); let push = 0, key = 0, thr = 0, brk = 0, next = 0; const lag: number[] = [], L = s.line, b = s.bike;
  for (let q = 0; q < 60000 && !s.down && s.outcome === 'riding'; q++) {
    if (s.time >= next) { next = s.time + 0.05; lag.push(L.v[Math.min(L.n - 1, s.auto.near.i + Math.round(b.speed * 0.7))]); if (lag.length > 3) { const e = lag.shift()! - b.speed; thr = o.flatOut || e > 0.3 ? 1 : 0; brk = !o.flatOut && e < -0.6 ? 1 : 0; } const w = Math.floor(s.time / 0.35) % 8; key = !o.move ? 0 : w === 0 ? 1 : w === 4 ? -1 : 0; }
    push = keyPush(push, key, 0.001); Object.assign(s.input, { steer: push, throttle: thr * 0.75, brake: brk * 0.55, rear: 0, hang: 0 }); s.tick(0.001);
    if (o.log && q % 200 === 0) o.log(`${s.time.toFixed(1)} v ${(b.speed * 3.6).toFixed(0)} plan ${(L.v[s.auto.near.i] * 3.6).toFixed(0)} off ${s.auto.near.d.toFixed(1)} lean ${(b.lean * 57.3).toFixed(0)}`);
  }
  return s;
}
/** Lean [degrees] after a short push on one side, no help, on level asphalt without edges. */
export function pushRide(dir: number, kmh: number) {
  const s = sim(0, false, { roughness: 0 }); (s.surface as any).height = () => 0; (s.surface as any).materialAt = () => 'sma'; s.mode = 'raw'; s.reset(); const b = s.bike; b.reset(b.pos[0], b.pos[1], 0, 0, kmh / 3.6); let push = 0;
  for (let i = 0; i < 1000; i++) { push = keyPush(push, i > 200 && i < 600 ? dir : 0, 0.001); Object.assign(s.input, { steer: push, throttle: 0.15, brake: 0, rear: 0, hang: 0 }); s.tick(0.001); }
  return b.lean * 57.3;
}
