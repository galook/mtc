import { describe, expect, it } from 'vitest';
import { ROADS } from './roads';
import { keysRide, pushRide } from './keys';
describe('riding with keys', () => {
  it('no help: pushing right leans the bike right, and left the same amount left', () => { for (const v of [35, 60]) { const r = pushRide(1, v), l = pushRide(-1, v); expect(r).toBeGreaterThan(8); expect(r).toBeLessThan(45); expect(l).toBeCloseTo(-r, 0); } });
  it('assisted: gets round real hairpins with on and off keys', () => { const bad: string[] = []; for (const [i, back] of [[0, false], [4, true], [9, false], [15, false], [18, false], [20, true]] as [number, boolean][]) { const s = keysRide(i, back); if (s.outcome !== 'made it') bad.push(`${ROADS[i].name} ${s.outcome}`); } expect(bad).toEqual([]); }, 60000);
  it('assisted: never braking still ends badly', () => { for (const i of [0, 9, 13]) expect(keysRide(i, false, { flatOut: true }).outcome).not.toBe('made it'); }, 60000);
});
