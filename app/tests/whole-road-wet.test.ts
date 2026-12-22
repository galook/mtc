import { describe, expect, it } from 'vitest';
import { wholeRoads } from './whole-road';
describe('the whole road in cold rain', () => { for (const back of [false, true]) it(`is ridden to its end on all built-in bends, ${back ? 'the other way' : 'as mapped'}`, () => { const m = wholeRoads(back, { water: 0.8, airT: 7, roadT: 8, tyreT: 18 }); expect(m.metres).toBeGreaterThan(420); expect(m.seconds).toBeLessThan(55); }); });
