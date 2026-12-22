import { mrt, vec4 } from 'three/tsl';

/** For see-through things: leaves the surface and motion data behind them alone, which the picture smoothing depends on. */
export const overlay = () => mrt({ normal: vec4(0), velocity: vec4(0) });
