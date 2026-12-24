import * as THREE from 'three/webgpu';
import { abs, dot, float, normalView, positionViewDirection, uniform } from 'three/tsl';
import { ownPlan } from '../app/cues';
import { Simulation } from '../sim';
import type { BikeParams } from '../physics/params';
import { overlay } from './overlay';
import { Rig } from './rig';
import { toWorld } from './view';

/** One recorded moment of a ride: when, how far along the road, and the 16 numbers that pose the bike. */
export interface Moment { t: number; s: number; pose: ArrayLike<number> }

/** The computer's ride on the same road in the same conditions, worked out a little at a time so the picture does not stop for it. */
export class Shadow {
  sim: Simulation; done = false; private tail = 0;
  constructor(of: Simulation) {
    // sets off exactly like the player, but keeps to the rider's own choice of speed even when one is set for the bend
    this.sim = new Simulation(of.road, of.surface.ground, { ...of.c }, of.corner.apex); this.sim.corner = of.corner; Object.assign(this.sim, { extent: (of as { extent?: string }).extent }); /* how much of the road is ridden, where that can be chosen */ this.sim.solids = of.solids; this.sim.mode = 'auto'; this.sim.reset(); this.sim.line.v.set(ownPlan(this.sim).v);
  }
  get track(): Moment[] { return this.sim.samples; }
  get fell() { return this.sim.down; }
  /** Rides on for at most `ms` of computing, and no further than `until` on the ride's clock. */
  ride(ms: number, until: number) {
    const s = this.sim, t0 = performance.now(); while (!this.done && s.time < until && performance.now() - t0 < ms) for (let k = 0; k < 20; k++) { s.tick(0.001); if (s.finished) this.tail += 0.001; if (this.tail > 3 || s.time > 300) { this.done = true; break; } }
  }
}

/** A second bike and rider you can see through. It never hides the road, and fades out when it is where your own bike is or right in front of the camera. */
export class Ghost {
  group = new THREE.Group(); private rig: Rig | null = null; private wait: Promise<void> | null = null; private alpha = uniform(0); private light = uniform(1); private p = new Float32Array(16); private fade = 0; private w = new THREE.Vector3();
  constructor() { this.group.visible = false; this.group.name = 'ghost'; }
  /** Loads the models the first time they are needed. */
  load(p: BikeParams): Promise<void> {
    if (this.rig) this.rig.setup(p); return (this.wait ??= (async () => {
      const r = new Rig(); await r.load(p); r.group.traverse((o) => { if (o.name === 'rig') o.name = ''; }); r.group.name = 'ghost bike'; /* the view finds your own bike by its name, which the rider's skeleton has as well, and its mirrors must not follow this one */ r.group.remove(r.beam, r.beam.target); const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), rim = float(1).sub(abs(dot(normalView, positionViewDirection))) as any;
      m.colorNode = uniform(new THREE.Color('#a8d8ff')).mul(this.light) as any; m.opacityNode = rim.pow(1.5).mul(0.62).add(0.07).mul(this.alpha) as any; m.mrtNode = overlay();
      r.group.traverse((o: any) => { if (o.isMesh) { o.material = m; o.castShadow = o.receiveShadow = false; o.renderOrder = 5; } }); this.group.add(r.group); this.rig = r;
    })().catch((e) => { this.wait = null; throw e; }));
  }
  hide() { this.group.visible = false; this.fade = 0; }
  /** Puts the ghost where it was at time t. `x`, `y` is your own bike, `bright` the light level of the scene, `eye` the camera. */
  show(track: Moment[], t: number, x: number, y: number, dt: number, bright: number, eye: THREE.Vector3) {
    const n = track.length, r = this.rig; if (!r || n < 2) { this.group.visible = false; return; } let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (track[m].t <= t) a = m; else b = m; }
    const A = track[a], B = track[b], f = Math.max(0, Math.min(1, (t - A.t) / (B.t - A.t || 1))), P = A.pose, Q = B.pose, sg = P[3] * Q[3] + P[4] * Q[4] + P[5] * Q[5] + P[6] * Q[6] < 0 ? -1 : 1; for (let k = 0; k < 16; k++) this.p[k] = P[k] + ((k > 2 && k < 7 ? sg : 1) * Q[k] - P[k]) * f;
    const over = t > track[n - 1].t + 0.1 || P[15] > 0; this.fade += ((over ? 0 : 1) - this.fade) * (1 - Math.exp(-dt * 4)); const far = Math.hypot(this.p[0] - x, this.p[1] - y), close = toWorld(this.p[0], this.p[1], this.p[2] + 0.8, this.w).distanceTo(eye), k = Math.max(0, Math.min(1, (far - 1.2) / 3, (close - 3.5) / 3)); this.alpha.value = this.fade * k; this.light.value = bright; this.group.visible = this.alpha.value > 0.01; if (this.group.visible) r.set(this.p, null, 0, 0, 0);
  }
}
