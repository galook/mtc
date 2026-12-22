import type { Grip } from './tyre';

export interface SurfaceSample { z: number; nx: number; ny: number; nz: number; peak: number; slide: number; onRoad: boolean }

/** Anything the bike can ride on. `speed` matters because wet sliding grip falls with speed. */
export interface Surface { sample(x: number, y: number, speed: number, out: SurfaceSample): SurfaceSample }

export class FlatSurface implements Surface {
  constructor(public grip: Grip = { peak: 1.2, slide: 0.8 }, public bank = 0) {}
  sample(_x: number, y: number, _v: number, o: SurfaceSample): SurfaceSample {
    const c = Math.cos(this.bank), s = Math.sin(this.bank);
    o.z = y * Math.tan(this.bank); o.nx = 0; o.ny = -s; o.nz = c;
    o.peak = this.grip.peak; o.slide = this.grip.slide; o.onRoad = true;
    return o;
  }
}
export const newSample = (): SurfaceSample => ({ z: 0, nx: 0, ny: 0, nz: 1, peak: 1.2, slide: 0.8, onRoad: true });
