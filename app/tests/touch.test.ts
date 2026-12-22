import { describe, expect, it } from 'vitest';
import { ease, share, tiltOf, tiltSteer } from '../src/app/touch';
import type { PlayerInput } from '../src/sim';
const none = (): PlayerInput => ({ steer: 0, throttle: 0, brake: 0, rear: 0, hang: 0 });
describe('riding with thumbs', () => {
  it('a thumb resting near the middle asks for nothing, full travel for everything', () => { expect(ease(0.07)).toBeCloseTo(0); expect(ease(1)).toBeCloseTo(1); expect(ease(-1)).toBeCloseTo(-1); expect(ease(0.5)).toBeLessThan(0.5); for (let x = 0; x < 1; x += 0.05) expect(ease(x + 0.05)).toBeGreaterThanOrEqual(ease(x)); });
  it('thumbs and keys share one input, and letting go leaves the keys as they were', () => {
    const input = none(), thumbs = none(); share(input, thumbs); input.throttle = 0.12; expect(input.throttle).toBe(0.12); thumbs.throttle = 0.9; input.throttle = 0; expect(input.throttle).toBe(0.9);
    thumbs.steer = -0.8; input.steer = 0.3; expect(input.steer).toBe(-0.8); thumbs.steer = thumbs.throttle = 0; expect(input).toEqual({ ...none(), steer: 0.3 });
  });
  it('tilt: right edge down steers right, upright or on either side', () => {
    expect(tiltOf(50, 0, 0)).toBeCloseTo(0); expect(tiltOf(0, 20, 0)).toBeCloseTo(20); expect(tiltOf(0, -20, 0)).toBeCloseTo(-20);
    // turned a quarter to the left the phone's bottom edge is on the right, and beta tells how far it hangs
    expect(tiltOf(20, -40, 90)).toBeCloseTo(20); expect(tiltOf(-20, -40, 90)).toBeCloseTo(-20); expect(tiltOf(-20, 40, 270)).toBeCloseTo(20);
    expect(tiltSteer(1)).toBeCloseTo(0); expect(tiltSteer(40)).toBeCloseTo(1); expect(tiltSteer(-40)).toBeCloseTo(-1);
  });
});
