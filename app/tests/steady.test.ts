import { describe, expect, it } from 'vitest';
import { PACE, shake } from '../tools/shake';
import { ride, SCENES } from './scenes';

const q = SCENES.find((s) => s.name === 'Furka Pass 1')!, s = ride(q), riding = (a: { t: number; pose: Float32Array }) => a.t > 0.5 && !a.pose[15], part = (m: ReturnType<typeof shake>, n: string) => { const r = m.get(n)!, l = [...r.off].sort((a, b) => a - b); return { n: r.n, back: r.back / r.n, off: l[Math.floor(l.length * 0.95)] }; };

describe('things that do not shake stay steady on the screen', () => {
  // the camera ahead of the bike once moved from sample to sample, and shook at 120 pictures a second
  it.each(['front', 'tripod', 'wheel'])('in the %s shot of the replay', (shot) => {
    let n = 0; for (const c of [q, SCENES.find((p) => p.name === 'Stelvio 2')!]) { const r = c === q ? s : ride(c); for (const pace of ['60', '120']) { const m = shake(c, r, 'replay', PACE[pace], riding, { shot }); if (!m.has('tank')) continue; for (const name of ['tank', 'mountains']) { const p = part(m, name); n += p.n; expect(p.back, `${name}, ${pace} a second`).toBeLessThan(0.05); expect(p.off, `${name}, ${pace} a second`).toBeLessThan(1); } } } expect(n).toBeGreaterThan(100);
  });
  // following with a lag that depended on the time between two pictures made the bike jump back and forth
  it.each(['chase', 'roadside', 'drone'] as const)('from %s, when pictures come at uneven times', (view) => { const p = part(shake(q, s, view, PACE.mixed, riding), 'tank'); expect(p.back).toBeLessThan(0.03); expect(p.off).toBeLessThan(0.8); });
  it('in a ride of your own, whose clock counts in milliseconds', () => {
    const r = ride(q); r.mode = 'assist'; r.reset(); let last = r.clock; for (let k = 0; k < 240; k++) { r.advance(1 / 120); expect(r.clock - last).toBeCloseTo(1 / 120, 9); last = r.clock; const T = r.clock - 0.0177; if (T > 0.02) expect(r.samples.at(-1)!.t).toBeGreaterThanOrEqual(T); }
  });
});
