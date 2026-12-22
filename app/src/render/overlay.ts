import { mrt, vec4 } from 'three/tsl';

/** For see-through things: leaves the surface, colour and motion data behind them alone, which the light bouncing and picture smoothing depend on. */
export const overlay = () => mrt({ normal: vec4(0), albedo: vec4(0), velocity: vec4(0) });
