import { describe, expect, it } from 'vitest';
import { follow } from './follow';
import { ROADS } from './roads';
describe('a player who only does what the cues say', () => {
  for (const back of [false, true]) it(`gets round the bends in the place list, ${back ? 'the other way' : 'as mapped'}`, () => {
    const bad: string[] = []; for (let i = 0; i < ROADS.length; i++) { const { s } = follow(i, back); if (s.outcome !== 'made it') bad.push(`${ROADS[i].name}: ${s.outcome}`); }
    expect(ROADS.length).toBe(22); expect(ROADS.length - bad.length, bad.join(', ')).toBeGreaterThanOrEqual(20);
  }, 120000);
});
