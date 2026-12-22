import * as THREE from 'three/webgpu';
import type { RoadPath } from '../world/road';
import type { Rig } from './rig';
import { toWorld } from './view';

export type CamMode = 'chase' | 'rider' | 'roadside' | 'drone' | 'orbit';
/** What the cameras need to know once the bike is down: how it slides, where the rider went, and how hard the picture shakes. */
export interface Fall { t: number; vx: number; vy: number; shake: number; rider: { x: number; y: number; z: number } | null }
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** Moves the picture-taking camera. All positions are in the z-up world frame until the last step. */
export class Cameras {
  /** True inside a building, see world/walls.ts */ inside: ((x: number, y: number, z: number) => boolean) | null = null; private near = 1;
  mode: CamMode = 'chase'; yaw = 0; private hdg = 0; private vz = 0; private at = new THREE.Vector3(); private init = false; orbit = { a: 2.4, e: 0.22, d: 5.2 }; private side: THREE.Vector3 | null = null; private lift = 0; private roll = 0; private wide = 0; private face = 0; private trees: { x: number; y: number; r: number }[] = []; private around: { x: number; y: number; r: number }[] | null = null; private dodge = 0; private side2 = 0;
  constructor(private cam: THREE.PerspectiveCamera, private height: (x: number, y: number) => number) {}
  /** Pick a spot by the road with a clear view of the bend: not inside a tree, not behind one, near road level. */
  place(r: RoadPath, start: number, end: number, spots: { x: number; y: number; r: number }[] = []) {
    this.trees = spots.filter((t) => t.r > 0.5); this.around = null;
    const mid = (start + end) / 2, out = r.k[Math.round(mid)] > 0 ? -1 : 1, near = spots.filter((t) => Math.hypot(t.x - r.x[mid | 0], t.y - r.y[mid | 0]) < 90), see = [0, 0.25, 0.5, 0.75, 1].map((f) => cl(Math.round(start + (end - start) * f), 1, r.n - 2)); let best: THREE.Vector3 | null = null, bs = -1e9;
    for (let di = -24; di <= 30; di += 3) for (const o of [1.6, 3, 5, 8, -2.5, -5]) {
      const k = cl(Math.round(mid + di), 1, r.n - 2), d = out * (r.hw[k] + Math.abs(o)) * Math.sign(o), x = r.x[k] - Math.sin(r.hdg[k]) * d, y = r.y[k] + Math.cos(r.hdg[k]) * d, z = this.height(x, y), up = z - r.z[k]; if (Math.min(...see.map((i) => Math.hypot(r.x[i] - x, r.y[i] - y) - r.hw[i])) < 0.8 || this.inside?.(x, y, z + 1.5)) continue;
      let score = -Math.abs(up) * 0.5 + cl(up, 0, 1.5) - (o < 0 ? 0.6 : 0) - Math.abs(di - 5) * 0.03; for (const t of near) { if (Math.hypot(t.x - x, t.y - y) < t.r + 0.7) { score -= 20; continue; } for (const i of see) { const ex = r.x[i] - x, ey = r.y[i] - y, f = cl(((t.x - x) * ex + (t.y - y) * ey) / (ex * ex + ey * ey), 0, 1); if (Math.hypot(x + ex * f - t.x, y + ey * f - t.y) < t.r * 0.75) score -= 1.2; } }
      const ahead = [-30, -15, 15].map((q) => cl(Math.round((q < 0 ? start : end) + q / r.ds), 1, r.n - 2));
      for (const i of [...see, ...ahead]) for (const f of [0.3, 0.6, 0.85]) { const px = x + (r.x[i] - x) * f, py = y + (r.y[i] - y) * f, pz = z + 1.5 + (r.z[i] + 0.6 - z - 1.5) * f; if (this.height(px, py) > pz || this.inside?.(px, py, pz)) score -= 1.5; }
      if (score > bs) { bs = score; best = new THREE.Vector3(x, y, Math.max(z, r.z[k] - 0.4) + 1.5); }
    }
    // walls on both sides: look down from where a street lamp would hang
    if (!best || bs < -14) { const k = cl(Math.round(mid), 1, r.n - 2), d = out * (r.hw[k] - 0.4); best = new THREE.Vector3(r.x[k] - Math.sin(r.hdg[k]) * d, r.y[k] + Math.cos(r.hdg[k]) * d, r.z[k] + 4.6); }
    this.side = best;
  }
  cut() { this.init = false; }
  /** After a crash among trees: how far to swing round so that no crown stands between the camera and the bike. */
  private swing(at: THREE.Vector3, h: number, d: number): number {
    if (!this.around || Math.hypot(at.x - this.near0.x, at.y - this.near0.y) > 25) { this.near0.copy(at); this.around = this.trees.filter((t) => Math.hypot(t.x - at.x, t.y - at.y) < 45); }
    let best = 0, bs = 1e9; for (const a of [0, 0.4, -0.4, 0.8, -0.8, 1.25, -1.25, 1.75, -1.75, 2.4, -2.4, Math.PI]) {
      const ex = -Math.cos(h + a) * d, ey = -Math.sin(h + a) * d; let s = Math.abs(a) * 0.35 + (Math.abs(a - this.side2) < 0.01 ? -0.5 : 0); // staying put beats a slightly better place
      for (const t of this.around) { const f = cl(((t.x - at.x) * ex + (t.y - at.y) * ey) / (d * d), 0, 1), gap = Math.hypot(at.x + ex * f - t.x, at.y + ey * f - t.y) - t.r - 0.3; if (gap < 0) s += f < 0.08 ? 0.3 : 1 + f - gap * 0.3; }
      const g = this.height(at.x + ex, at.y + ey) - at.z; if (g > 1) s += g * 0.4; if (s < bs) { bs = s; best = a; } }
    return (this.side2 = best);
  }
  private near0 = new THREE.Vector3(1e9, 1e9, 0);
  update(rig: Rig, speed: number, dt: number, fall: Fall | null = null) {
    // a bike on its side spins, so then the camera follows where it slides instead of where it points
    const m = rig.head, k = rig.k, R = k.R, f = !fall ? Math.atan2(R[3], R[0]) : Math.hypot(fall.vx, fall.vy) > 1.5 || !this.init ? Math.atan2(fall.vy, fall.vx) : this.hdg, lean = Math.atan2(R[7], R[8]), b = rig.at, P = new THREE.Vector3(), T = new THREE.Vector3(); let fov = 52, roll = 0; const cam = this.cam; if (!this.init) { this.hdg = this.face = f; this.wide = fall ? 1 : 0; this.roll = 0; }
    const e = (r: number) => (this.init ? 1 - Math.exp(-dt * r) : 1); this.hdg += Math.atan2(Math.sin(f - this.hdg), Math.cos(f - this.hdg)) * e(fall ? 2.2 : 4.2); this.face += Math.atan2(Math.sin(f - this.face), Math.cos(f - this.face)) * (fall ? e(2.2) : 1);
    this.wide += ((fall ? 1 : 0) - this.wide) * e(2.5); const mid = b.clone(), gap = fall?.rider ? Math.hypot(fall.rider.x - b.x, fall.rider.y - b.y) : 0; if (fall?.rider) mid.lerp(new THREE.Vector3(fall.rider.x, fall.rider.y, fall.rider.z), 0.42 * this.wide * cl(1.6 - gap / 14, 0, 1)); this.at.lerp(mid, e(26)); this.vz += (this.at.z - this.vz) * e(7); this.roll += (cl(lean, -1, 1) - this.roll) * e(6); rig.firstPerson(this.mode === 'rider');
    // in a narrow street the camera comes closer, or higher when it looks from above, instead of standing inside a house
    const free = (put: (f: number) => void) => { let f = 1; for (; this.inside && f > 0.2; f -= 0.1) { put(f); let ok = true; for (let q = 3; q <= 13 && ok; q++) { const g = q / 12; if (this.inside(this.at.x + (P.x - this.at.x) * g, this.at.y + (P.y - this.at.y) * g, this.at.z + 0.3 + (P.z - this.at.z - 0.3) * g)) ok = false; } if (ok) break; } this.near = Math.min(f, this.near + (f - this.near) * e(2.5)); put(this.near); };
    const clear = (p: THREE.Vector3, h = 0.55) => { const g = this.height(p.x, p.y) + h; if (p.z < g) p.z = g; };
    if (this.mode === 'rider') {
      const o = new THREE.Vector3(0.70, 0, 1.592).applyMatrix4(m), d = new THREE.Vector3(m.elements[0], m.elements[1], m.elements[2]), u = new THREE.Vector3(m.elements[8], m.elements[9], m.elements[10]); d.addScaledVector(u, -0.3); fov = 80; toWorld(o.x, o.y, o.z, cam.position); toWorld(u.x, u.y, u.z, cam.up); cam.lookAt(toWorld(o.x + d.x, o.y + d.y, o.z + d.z)); cam.up.set(0, 1, 0);
    } else {
      if (this.mode === 'chase') { const d = 4.3 + speed * 0.035 + this.wide * (0.9 + cl(gap * 0.55, 0, 5)); this.dodge = fall ? this.dodge + (this.swing(this.at, this.hdg + this.yaw, d) - this.dodge) * e(2.6) : (this.side2 = 0); const h = this.hdg + this.yaw + this.dodge; free((q) => { P.set(this.at.x - Math.cos(h) * d * q, this.at.y - Math.sin(h) * d * q, this.vz + 1.02 + this.wide * (0.75 + cl(gap * 0.12, 0, 1.2))); clear(P); }); const lead = 1.2 * (1 - this.wide); T.set(this.at.x + Math.cos(this.hdg) * lead, this.at.y + Math.sin(this.hdg) * lead, this.at.z + 0.36); fov = 50 + cl(speed * 0.35, 0, 10); roll = this.roll * 0.12; }
      else if (this.mode === 'orbit') { const o = this.orbit, a = o.a + this.face; free((q) => { P.set(b.x + Math.cos(a) * Math.cos(o.e) * o.d * q, b.y + Math.sin(a) * Math.cos(o.e) * o.d * q, b.z + 0.1 + Math.sin(o.e) * o.d * q); clear(P, 0.25); }); T.set(b.x, b.y, b.z + 0.1); fov = 42; }
      else if (this.mode === 'drone') { const h = this.hdg + 0.35; free((q) => { P.set(this.at.x - Math.cos(h) * 13 * q, this.at.y - Math.sin(h) * 13 * q, this.vz + 9.5 + (1 - q) * 5); clear(P, 3); }); T.set(this.at.x + Math.cos(this.hdg) * 4, this.at.y + Math.sin(this.hdg) * 4, this.at.z); fov = 48; }
      else {
        P.copy(this.side ?? this.at); T.copy(this.at); T.z += 0.18;
        // raise the tripod when the ground hides the bike
        let up = 0; for (; up < 9; up += 0.5) { let ok = true; for (let q = 1; q < 14 && ok; q++) { const g = q / 14; if (this.height(P.x + (T.x - P.x) * g, P.y + (T.y - P.y) * g) + 0.25 > P.z + up + (T.z - 0.1 - P.z - up) * g) ok = false; } if (ok) break; } this.lift += (up - this.lift) * e(2.5); P.z += this.lift;
        const d = P.distanceTo(T); fov = cl((2 * Math.atan((2.6 + this.wide * cl(gap * 0.45, 0, 4)) / Math.max(3, d)) * 180) / Math.PI, 9, 58); }
      toWorld(P.x, P.y, P.z, cam.position); cam.up.set(0, 1, 0); cam.lookAt(toWorld(T.x, T.y, T.z)); if (roll) cam.rotateZ(-roll);
    }
    if (fall && fall.shake > 0.004 && this.mode !== 'orbit') { const s = fall.shake * { chase: 0.02, rider: 0.045, roadside: 0.009, drone: 0.006 }[this.mode] * (fov / 52), t = fall.t; cam.rotateX(s * (Math.sin(t * 71) + 0.5 * Math.sin(t * 113 + 1))); cam.rotateY(s * 0.7 * Math.sin(t * 59 + 2)); cam.rotateZ(s * 0.8 * Math.sin(t * 47 + 4)); }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); } this.init = true;
  }
}
