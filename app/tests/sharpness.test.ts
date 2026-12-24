import { describe, expect, it } from 'vitest';
import { Sharpness } from '../src/render/sharpness';

/** Rides on for some seconds with pictures `gap` ms apart, and counts how often the picture had to be set up again. */
const ride = (s: Sharpness, gap: number, seconds: number, from = 0) => { let n = 0, t = from; for (; t < from + seconds * 1000; t += gap) if (s.drawn(gap, t)) n++; return n; };

describe('sharpness', () => {
  it('never changes during a ride that keeps up, however long', () => { const s = new Sharpness(1.5, () => 2); expect(ride(s, 16.7, 600)).toBe(0); expect(s.now).toBe(1.5); });
  it('is measured before the ride: more where there is time left over, less where there is not', () => {
    const quick = new Sharpness(1.5, () => 2), even = new Sharpness(1.5, () => 2), slow = new Sharpness(1.5, () => 2);
    expect(quick.measured(8, 0)).toBe(true); expect(quick.now).toBe(2); expect(even.measured(17, 0)).toBe(false); expect(slow.measured(30, 0)).toBe(true); expect(slow.now).toBeGreaterThan(0.75); expect(slow.now).toBeLessThan(1.1);
  });
  it('goes down once a ride stutters, in a few steps and not below the least', () => {
    const s = new Sharpness(2, () => 2); expect(ride(s, 25, 1.4)).toBe(0); expect(ride(s, 25, 2, 1400)).toBe(1); expect(s.now).toBeLessThan(1.8); for (let ms = 60, k = 0; k < 6; k++, ms *= 0.85) ride(s, ms, 10, 5000 + k * 10e3); expect(s.now).toBeGreaterThanOrEqual(0.75); expect(s.now).toBeLessThan(1);
  });
  it('does not go on giving up pixels where that does not help, and takes them back at the next jump', () => {
    const s = new Sharpness(1.6, () => 2); expect(ride(s, 33.4, 60)).toBe(1); expect(s.now).toBeLessThan(1.6); expect(s.jump(60e3)).toBe(true); expect(s.now).toBeCloseTo(1.6); expect(ride(s, 33.4, 60, 60e3)).toBe(0);
  });
  it('is not fooled by one long picture', () => { const s = new Sharpness(1.5, () => 2); for (let i = 0; i < 6000; i++) expect(s.drawn(i % 100 ? 16.7 : 110, i * 17)).toBe(false); });
  it('tries for more only when the picture jumps, and not again soon after that was too much', () => {
    const s = new Sharpness(1.5, () => 2); expect(s.jump(0)).toBe(false); ride(s, 16.7, 10); expect(s.jump(10e3)).toBe(true); expect(s.now).toBeCloseTo(1.65);
    ride(s, 24, 5, 10e3); const now = s.now; expect(now).toBeLessThan(1.65); ride(s, 16.7, 10, 15e3); s.jump(25e3); expect(s.now).toBeLessThanOrEqual(1.65 * 0.95 + 1e-9); ride(s, 16.7, 100, 25e3); s.jump(125e3); expect(s.now).toBeGreaterThan(1.65);
  });
  it('follows the window to a screen with fewer pixels', () => { let most = 2; const s = new Sharpness(2, () => most); most = 1; ride(s, 16.7, 10); expect(s.jump(10e3)).toBe(true); expect(s.now).toBe(1); });
});
