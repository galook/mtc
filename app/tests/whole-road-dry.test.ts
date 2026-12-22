import { describe, expect, it } from 'vitest';
import { wholeRoads } from './whole-road';
describe('the whole road in the dry', () => { for (const back of [false, true]) it(`is ridden to its end on all built-in bends, ${back ? 'the other way' : 'as mapped'}`, () => { const m = wholeRoads(back, {}); expect(m.metres).toBeGreaterThan(420); expect(m.seconds).toBeLessThan(40); }); });
