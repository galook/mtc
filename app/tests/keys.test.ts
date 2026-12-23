import { describe, expect, it } from 'vitest';
import { digit, isRiding, Keys } from '../src/app/keys';
import { flatRide, keysRide, personRide, wild } from './keys';
import { ROADS, sim } from './roads';
const key = (code: string, k = '') => ({ code, key: k }), all = Array.from({ length: ROADS.length }, (_, i) => i), name = (i: number, back = false) => `${ROADS[i].name}${back ? ' back' : ''}`;

describe('the keyboard', () => {
  /** What the keys ask of a bike standing upright on the first road, half a second after the last press. */
  const ask = (K: Keys, mode: 'assist' | 'raw' = 'assist') => { const s = sim(0, false); s.mode = mode; s.reset(); s.time = 5; for (let i = 0; i < 1500; i++) K.read(0.001, s); return s.input; };
  it('goes by the place of a key, so a Czech, French or English one rides the same', () => {
    for (const [code, k, part, sign] of [['KeyW', 'z', 'throttle', 1], ['KeyA', 'q', 'steer', -1], ['KeyD', '∂', 'steer', 1], ['ArrowUp', 'ArrowUp', 'throttle', 1], ['', 's', 'brake', 1]] as const) { const K = new Keys(); K.down(key(code, k)); expect(Math.sign(ask(K)[part]), `${code} ${k}`).toBe(sign); }
    expect([digit(key('Digit2', 'ě')), digit(key('Digit4', "'")), digit(key('Numpad5', '5')), digit(key('', '6'))]).toEqual([2, 4, 5, 6]); expect(digit(key('KeyR', 'r'))).toBeNaN(); expect(isRiding(key('Space', ' '))).toBe(true); expect(isRiding(key('KeyO', 'o'))).toBe(false);
  });
  it('takes the side pressed last, and goes back to the other when that is let go', () => { const K = new Keys(); K.down(key('KeyA')); K.down(key('KeyD')); expect(ask(K).steer).toBeGreaterThan(0.9); K.down(key('KeyA')); /* a repeat of a held key is no new press */ expect(ask(K).steer).toBeGreaterThan(0.9); K.up(key('KeyD')); expect(ask(K).steer).toBeLessThan(-0.9); });
  it('leaves no key stuck after another window or a Mac shortcut', () => { for (const let_ of [(K: Keys) => K.clear(), (K: Keys) => K.up(key('MetaLeft', 'Meta')), (K: Keys) => K.up(key('KeyW', '∑'))]) { const K = new Keys(); K.down(key('KeyW', 'w')); let_(K); expect(ask(K).throttle).toBe(0); } });
  it('no help: brakes less the further the bike leans', () => { const s = sim(0, false), K = new Keys(); s.mode = 'raw'; s.reset(); K.down(key('KeyS')); const at = (lean: number) => { s.auto.lean.ref = lean; for (let i = 0; i < 1500; i++) K.read(0.001, s); return s.input.brake; }; const up = at(0), over = at(0.55); expect(up).toBeGreaterThan(0.25); expect(over).toBeLessThan(up * 0.75); });
});

describe('no help', () => {
  it('leans to the side of the key and stands up again, the same both ways', () => {
    for (const v of [35, 60, 90]) { const lean = (c: string) => { let most = 0; const s = flatRide('raw', v, 4, (t) => (t > 0.2 && t < 1 ? [c] : ['KeyW']), (q) => { most = Math.abs(q.bike.lean) > Math.abs(most) ? q.bike.lean : most; }); return [most * 57.3, s.bike.lean * 57.3]; }, [r, r1] = lean('KeyD'), [l] = lean('KeyA'); expect(r, `${v}`).toBeGreaterThan(5); expect(r, `${v}`).toBeLessThan(20); expect(l).toBeCloseTo(-r, 0); expect(Math.abs(r1), `${v} upright`).toBeLessThan(2.5); }
  });
  it('a held key does not throw the bike down', () => { for (const v of [30, 60, 90]) for (const c of ['KeyA', 'KeyD']) expect(flatRide('raw', v, 6, (t) => (t > 0.2 ? [c, 'KeyW'] : ['KeyW'])).down, `${c} at ${v}`).toBe(false); });
  it('neither does pressing left and right at random', () => { for (const v of [35, 60, 90]) for (let q = 0; q < 6; q++) { const k = wild(q); expect(flatRide('raw', v, 8, (t) => { const w = k(t); return [...(w ? [w > 0 ? 'KeyD' : 'KeyA'] : []), 'KeyW']; }).down, `${v} km/h, ${q}`).toBe(false); } }, 60000);
  it('stops upright when told to', () => { const s = flatRide('raw', 50, 6, (t) => (t > 0.3 ? ['KeyS'] : [])); expect(s.outcome).toBe('stopped'); expect(Math.abs(s.bike.lean)).toBeLessThan(0.05); });
  it('a practised player gets round most real bends', () => { const bad: string[] = []; for (const i of all) for (const back of [false, true]) if (personRide(i, back).outcome !== 'made it') bad.push(name(i, back)); console.log('did not make it:', bad.join(', ')); expect(bad.length).toBeLessThan(18); }, 120000);
});

describe('assisted', () => {
  it('gets round real hairpins with on and off keys', () => { const bad: string[] = []; for (const [i, back] of [[0, false], [4, true], [9, false], [15, false], [18, false], [20, true]] as [number, boolean][]) { const s = keysRide(i, back); if (s.outcome !== 'made it') bad.push(`${name(i, back)} ${s.outcome}`); } expect(bad).toEqual([]); }, 60000);
  it('never braking still ends badly', () => { for (const i of [0, 9, 13]) expect(keysRide(i, false, { flatOut: true }).outcome).not.toBe('made it'); }, 60000);
  it('moves across soon after the press, and stays there', () => {
    const at = (steer?: (t: number) => number) => { const d: number[] = [], s = sim(9, false); s.mode = 'assist'; s.reset(); const K = new Keys(); while (s.time < 4) { const k = steer?.(s.time) ?? 0; if (k) K.down(key('KeyD')); else K.up(key('KeyD')); K.read(0.001, s); s.tick(0.001); d.push(s.auto.near.d); } return d; };
    const free = at(), held = at((t) => (t > 0.5 && t < 1.5 ? 1 : 0)), moved = (t: number) => free[Math.round(t * 1000)] - held[Math.round(t * 1000)]; expect(moved(1.5)).toBeGreaterThan(0.25); expect(moved(2)).toBeGreaterThan(0.6); expect(moved(3.9)).toBeGreaterThan(0.6);
  });
  it('a steering key held all the way seldom leaves the road', () => { const bad: string[] = []; for (const i of all) { const back = i % 2 === 0; for (const side of [1, -1]) if (keysRide(i, back, { steer: () => side }).outcome !== 'made it') bad.push(`${name(i, back)} ${side}`); } console.log('did not make it:', bad.join(', ')); expect(bad.length).toBeLessThan(12); }, 120000);
});
