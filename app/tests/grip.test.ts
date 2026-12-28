import { describe, expect, it } from 'vitest';
import { defaults, type Conditions } from '../src/physics/conditions';
import { Simulation, type PlayerInput } from '../src/sim';
import { bend } from './bend';

/** A place as wide as an airfield, ridden with no help. `input` says what the hands do at a time. */
const ride = (c: Partial<Conditions>, secs: number, input: (t: number) => Partial<PlayerInput>, each?: (s: Simulation) => void) => { const { road, at } = bend(400, 40, true, 0, 80), s = new Simulation(road, () => 0, { ...defaults(), ...c }, at); s.mode = 'raw'; s.reset(); while (s.time < secs && !s.finished) { Object.assign(s.input, { steer: 0, throttle: 0, brake: 0, rear: 0, hang: 0 }, input(s.time)); s.tick(0.001); each?.(s); } return s; };
/** Full lean, and after two seconds of that the brake. */
const braking = (c: Partial<Conditions>, brake: number) => ride(c, 5, (t) => ({ steer: t > 0.5 ? -1 : 0, throttle: t < 2.5 ? 0.15 : 0, brake: t > 2.5 ? brake : 0 }));

// Steering is like in a game, and nothing else is. A player's bike once had grip of its own and could not fall, which nobody had asked for.
describe('the easy steering leaves the physics alone', () => {
  it.each([['dry', {}, 0.4, 0.7], ['dry without ABS', { abs: false }, 0.4, 0.7], ['wet', { water: 0.6 }, 0.3, 0.55], ['on gravel', { surface: 'gravel' }, 0.15, 0.4]] as [string, Partial<Conditions>, number, number][])('braking at full lean, %s: the front holds up to where it held when the rider balanced the bike', (_, c, holds, falls) => {
    expect(braking(c, holds).down).toBe(false); const s = braking(c, falls); expect(s.down).toBe(true); expect(s.outcome).toMatch(/let go|grounded/);
  });
  it('a front wheel that locks throws the bike down on a straight too', () => { expect(ride({ abs: false }, 5, (t) => ({ brake: t > 0.5 ? 1 : 0 })).outcome).toBe('low-side: front tyre let go'); });
  it.each([['dry', {}, 1.17], ['wet', { water: 0.6 }, 0.91], ['on gravel', { surface: 'gravel' }, 0.5]] as [string, Partial<Conditions>, number][])('a steady bend, %s: turns as much as the lean is good for, with the grip of the road', (_, c, most) => {
    let n = 0, g = 0, lean = 0, use = 0, peak = 0; ride(c, 5, (t) => ({ steer: t > 0.5 ? -1 : 0, throttle: 0.15 }), ({ bike: b, time }) => { peak = Math.max(peak, b.front.peak, b.rear.peak); if (time > 2) { n++; g += (b.speed * b.u[5]) / 9.81; lean -= b.lean; use += Math.max(b.front.use, b.rear.use); } });
    expect(Math.abs(g / n - Math.tan((0.87 * lean) / n))).toBeLessThan(0.05); expect(use / n).toBeLessThan(0.68); expect(peak).toBeLessThan(most + 0.03);
  });
});
