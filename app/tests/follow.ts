import { brakePoint, Cues, type Act, type Asked } from '../src/app/cues';
import type { Conditions } from '../src/physics/conditions';
import { sim } from './roads';
/**
 * Someone who has never ridden the bend and only does what the cues say, with the keys a player has: on or off.
 * `delay` is how late they act on what they see [s], `late` how many metres past the braking point they first touch the brakes. `pull` is how hard they brake. `steer` holds a steering key: 1 right, -1 left.
 */
export function follow(i: number, back: boolean, o: { c?: Partial<Conditions>; delay?: number; late?: number; pull?: number; steer?: number; log?: (s: string) => void } = {}) {
  const s = sim(i, back, o.c); s.mode = 'assist'; s.reset(); const cues = new Cues(s.line, s.startIndex, s.road.ds), seen: { t: number; act: Act }[] = [], asked: Asked[] = [], delay = o.delay ?? 0.3; let next = 0, was = '', braked = false;
  while (!s.finished && s.time < 60) {
    if (s.time >= next) {
      next += 1 / 60; const at = s.time ? s.auto.near.i + s.auto.near.t : s.startIndex, c = cues.step(at, s.bike.speed, 1 / 60, (s as any).letGo); let act = c.act;
      if (act === 'brake' && o.late && !braked) { if ((at - brakePoint(s.line, cues.zones[Math.max(0, c.zone)], s.bike.speed, s.road.ds)) * s.road.ds < o.late) act = 'hold'; else braked = true; } seen.push({ t: s.time, act });
      while (seen.length > 1 && seen[1].t <= s.time - delay) seen.shift(); const now = seen[0].t <= s.time - delay ? seen[0].act : 'hold'; s.input.brake = now === 'brake' ? o.pull ?? 0.55 : 0; s.input.throttle = now === 'throttle' ? 0.75 : 0; s.input.steer = o.steer ?? 0; asked.push({ t: s.time, brake: now === 'brake', gas: now === 'throttle' });
      if (o.log && c.act !== was) o.log(`${s.time.toFixed(1)} s, ${Math.round(s.station - s.corner.start)} m, ${Math.round(s.bike.speed * 3.6)} km/h: ${(was = c.act)} to ${Math.round(c.to * 3.6)}`);
    }
    s.tick(0.001);
  }
  return { s, cues, asked };
}
