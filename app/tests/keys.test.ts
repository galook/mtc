import { describe, expect, it } from 'vitest';
import { digit, isRiding, Keys } from '../src/app/keys';
import { flatRide, keysRide, laneRide, personRide, wild } from './keys';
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
  it('no help: starts with a little on a straight, and gives everything to whoever keeps holding', () => { const s = sim(0, false), K = new Keys(); s.mode = 'raw'; s.reset(); s.line.k.fill(0); K.down(key('KeyD')); const after = (n: number) => { for (let i = 0; i < n; i++) K.read(0.001, s); return s.input.steer; }; const soon = after(500); expect(soon).toBeGreaterThan(0.05); expect(soon).toBeLessThan(0.4); expect(after(1200)).toBeGreaterThan(0.95); });
});

describe('no help', () => {
  it('leans to the side of the key and stands up again, the same both ways', () => {
    for (const v of [35, 60, 90]) { const lean = (c: string) => { let most = 0; const s = flatRide('raw', v, 4, (t) => (t > 0.2 && t < 1 ? [c] : ['KeyW']), (q) => { most = Math.abs(q.bike.lean) > Math.abs(most) ? q.bike.lean : most; }); return [most * 57.3, s.bike.lean * 57.3]; }, [r, r1] = lean('KeyD'), [l] = lean('KeyA'); expect(r, `${v}`).toBeGreaterThan(5); expect(r, `${v}`).toBeLessThan(20); expect(l).toBeCloseTo(-r, 0); expect(Math.abs(r1), `${v} upright`).toBeLessThan(2.5); }
  });
  it('a held key does not throw the bike down', () => { for (const v of [30, 60, 90]) for (const c of ['KeyA', 'KeyD']) expect(flatRide('raw', v, 6, (t) => (t > 0.2 ? [c, 'KeyW'] : ['KeyW'])).down, `${c} at ${v}`).toBe(false); });
  it('neither does pressing left and right at random', () => { for (const v of [35, 60, 90]) for (let q = 0; q < 6; q++) { const k = wild(q); expect(flatRide('raw', v, 8, (t) => { const w = k(t); return [...(w ? [w > 0 ? 'KeyD' : 'KeyA'] : []), 'KeyW']; }).down, `${v} km/h, ${q}`).toBe(false); } }, 60000);
  it('stops upright and waits, rolls back while the brake is held, and sets off again', () => {
    for (const mode of ['raw', 'assist'] as const) { const at: Record<number, number> = {}; let most = 0; const s = (mode === 'raw' ? flatRide : laneRide)(mode, 50, 11, (t) => (t < 0.3 ? [] : t < 2.2 ? ['KeyS'] : t < 5 ? [] : t < 7 ? ['KeyS'] : ['KeyW']), (q) => { const b = q.bike; at[Math.round(q.time * 1000)] = b.u[0] * b.R[0] + b.u[1] * b.R[3]; if (q.time > 2) most = Math.max(most, Math.abs(b.lean)); });
      expect(s.outcome, mode).toBe('riding'); expect(at[300], mode).toBeGreaterThan(13); expect(Math.abs(at[4900]), mode).toBeLessThan(0.3); expect(at[6900], mode).toBeLessThan(-1); expect(at[10900], mode).toBeGreaterThan(8); expect(most, mode).toBeLessThan(0.05); }
  });
  it('a practised player gets round most real bends', () => { const bad: string[] = []; for (const i of all) for (const back of [false, true]) if (personRide(i, back).outcome !== 'made it') bad.push(name(i, back)); console.log('did not make it:', bad.join(', ')); expect(bad.length).toBeLessThan(18); }, 120000);
});

describe('no wobble', () => {
  /** Rides with keys at 60 pictures a second, and says how the lean behaved: how far it was from what the hands wanted, and how many times it swung back and forth by more than `big` degrees. */
  const swings = (lean: number[], big = 0.5) => { let n = 0, dir = 0, far = lean[0]; for (const x of lean) { if (dir >= 0 ? x > far : x < far) { far = x; dir ||= 1; } else if (Math.abs(x - far) > big) { dir = x > far ? 1 : -1; far = x; n++; } } return n; };
  it.each(['raw', 'assist'] as const)('%s: one press is one lean, over and back up', (mode) => {
    for (const v of [30, 60, 90, 130]) for (const c of ['KeyA', 'KeyD']) { const lean: number[] = []; (mode === 'raw' ? flatRide : laneRide)(mode, v, 6, (t) => (t > 0.3 && t < 1 ? [c] : []), (q) => { lean.push(q.bike.lean * 57.3); }); const way = c === 'KeyD' ? 1 : -1, other = Math.max(...lean.map((x) => -x * way)); expect(Math.max(...lean.map((x) => x * way)), `${c} ${v}`).toBeGreaterThan(3); if (mode === 'raw') expect(other, `${c} at ${v}: leaned to the other side`).toBeLessThan(0.6); expect(swings(lean), `${c} at ${v}`).toBeLessThan(mode === 'raw' ? 3 : 5); expect(Math.max(...lean.slice(-1000).map(Math.abs)), `${c} at ${v}: still leaning`).toBeLessThan(0.5); }
  });
  it.each(['raw', 'assist'] as const)('%s: the bike does what the hands want on a real road, however wildly the keys are pressed', (mode) => {
    for (const i of [0, 9, 18]) { const s = sim(i, false); s.mode = mode; s.reset(); const K = new Keys(), w = wild(i), off: number[] = [], bars: number[] = []; for (let f = 0; f < 60 * 8 && !s.finished; f++) { const k = w(s.time); K.up(key('KeyA')); K.up(key('KeyD')); if (k) K.down(key(k > 0 ? 'KeyD' : 'KeyA')); if (f % 120 > 90) K.down(key('KeyS')); else K.up(key('KeyS')); K.read(1 / 60, s); s.advance(1 / 60); if (s.leftAt >= 0) break; off.push(Math.abs(s.bike.lean - (s as any).steady.lean) * 57.3); bars.push(s.bike.q[7] * 57.3); }
      expect(off.length, `${ROADS[i].name}`).toBeGreaterThan(100); const sorted = off.sort((a, b) => a - b); expect(sorted[Math.floor(sorted.length * 0.95)], `${ROADS[i].name}`).toBeLessThan(3); const shake = bars.slice(2).map((x, j) => Math.abs(x - 2 * bars[j + 1] + bars[j])).sort((a, b) => a - b); expect(shake[Math.floor(shake.length * 0.95)], `${ROADS[i].name}: bars`).toBeLessThan(1); }
  });
  // a smooth hand on the throttle, so that only the steering can make it sway
  it('assisted, hands off: follows the road without weaving', () => {
    for (const i of [0, 4, 18]) for (const back of [false, true]) { const s = sim(i, back), lean: number[] = [], I = s.input, L = s.line; s.mode = 'assist'; s.reset(); while (s.time < 14 && !s.finished) { const v = s.bike.speed, e = L.v[Math.min(L.n - 1, s.auto.near.i + Math.round(v * 0.6))] - v; I.throttle = Math.max(0, Math.min(0.7, 0.15 + e * 0.3)); I.brake = Math.max(0, Math.min(0.55, -e * 0.25 - 0.05)); s.advance(1 / 60); lean.push(s.bike.lean * 57.3); } expect(s.leftAt, name(i, back)).toBe(-1); expect(swings(lean, 2) / s.time, name(i, back)).toBeLessThan(0.6); }
  });
});

describe('assisted', () => {
  it('gets round real hairpins with on and off keys', () => { const bad: string[] = []; for (const [i, back] of [[0, false], [4, true], [9, false], [15, false], [18, false], [20, true]] as [number, boolean][]) { const s = keysRide(i, back); if (s.outcome !== 'made it') bad.push(`${name(i, back)} ${s.outcome}`); } expect(bad).toEqual([]); }, 60000);
  it('never braking still ends beside the road', () => { for (const i of [0, 9, 13]) { const s = keysRide(i, false, { flatOut: true }); expect(s.leftAt, name(i)).toBeGreaterThan(0); } }, 60000);
  it('moves across soon after the press, and stays there', () => {
    const at = (steer?: (t: number) => number) => { const d: number[] = [], s = sim(9, false); s.mode = 'assist'; s.reset(); const K = new Keys(); while (s.time < 4) { const k = steer?.(s.time) ?? 0; if (k) K.down(key('KeyD')); else K.up(key('KeyD')); K.read(0.001, s); s.tick(0.001); d.push(s.auto.near.d); } return d; };
    const free = at(), held = at((t) => (t > 0.5 && t < 1.5 ? 1 : 0)), moved = (t: number) => free[Math.round(t * 1000)] - held[Math.round(t * 1000)]; expect(moved(1.5)).toBeGreaterThan(0.25); expect(moved(2)).toBeGreaterThan(0.6); expect(moved(3.9)).toBeGreaterThan(0.6);
  });
  it('a steering key held all the way seldom leaves the road', () => { const bad: string[] = []; for (const i of all) { const back = i % 2 === 0; for (const side of [1, -1]) if (keysRide(i, back, { steer: () => side }).outcome !== 'made it') bad.push(`${name(i, back)} ${side}`); } console.log('did not make it:', bad.join(', ')); expect(bad.length).toBeLessThan(12); }, 120000);
});
