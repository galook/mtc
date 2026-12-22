import { describe, expect, it } from 'vitest';
import { WEATHER } from './weather';
import { wholeRoads } from './whole-road';
describe('the whole road with a passenger and luggage', () => { for (const back of [false, true]) it(`is ridden to its end on all built-in bends, ${back ? 'the other way' : 'as mapped'}`, () => { const m = wholeRoads(back, WEATHER.twoup); expect(m.metres).toBeGreaterThan(740); expect(m.seconds).toBeLessThan(58); }); });
