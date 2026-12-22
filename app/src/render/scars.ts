import * as THREE from 'three/webgpu';
import { attribute, float, mx_noise_float, smoothstep, vec2, abs as tabs, vec3 } from 'three/tsl';
import { overlay } from './overlay';
import { RUB, type Rub } from '../ride/wreck';
import type { Sample } from '../sim';

const MAX = 5200;
/** Half width [m], colour, strength and how streaky the mark is. */
type Look = [number, [number, number, number], number, number];
function look(r: Rub): Look | null {
  const f = Math.min(1, r.force / 900); if (r.k >= RUB.wall && r.k < RUB.tyre) return null; // that one is on the rail, not on the ground
  if (r.k >= RUB.piece) return r.soft ? null : [0.007, [0.36, 0.35, 0.34], 0.5, 0.8];
  if (r.k >= RUB.rider) return r.soft ? [0.13, [0.1, 0.075, 0.05], 0.3, 0.3] : null;
  if (r.k >= RUB.tyre) return r.soft ? [0.07, [0.075, 0.055, 0.036], 0.75 * f, 0.35] : [r.k === RUB.tyre ? 0.045 : 0.065, [0.012, 0.012, 0.013], 0.3 + 0.5 * f, 0.4];
  if (r.soft) return [r.metal ? 0.075 : 0.11, [0.08, 0.058, 0.038], 0.4 + 0.45 * f, 0.4];
  return r.metal ? [0.014 + 0.014 * f, [0.5, 0.49, 0.47], 0.45 + 0.45 * f, 1] : [0.035, [0.3, 0.29, 0.28], 0.2 + 0.25 * f, 1];
}
/** What the crash leaves on the ground: rubber from sliding tyres, bright scrapes from metal and furrows in the verge. Drawn only up to the moment on screen. */
export class Scars {
  mesh: THREE.Mesh; private pos = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3).setUsage(THREE.DynamicDrawUsage); private tint = new THREE.BufferAttribute(new Float32Array(MAX * 16), 4).setUsage(THREE.DynamicDrawUsage); private run = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3).setUsage(THREE.DynamicDrawUsage);
  private src: Sample[] | null = null; private read = 0; private n = 0; private when: number[] = []; private last = new Map<number, { t: number; x: number; y: number; e: number[] | null; d: number; a: number }>();
  constructor() {
    const g = new THREE.BufferGeometry(), ix = new Uint32Array(MAX * 6), up = new Float32Array(MAX * 12); for (let i = 0; i < MAX; i++) { ix.set([0, 1, 2, 1, 3, 2].map((k) => k + i * 4), i * 6); for (let k = 0; k < 4; k++) up[i * 12 + k * 3 + 2] = 1; }
    g.setAttribute('position', this.pos); g.setAttribute('normal', new THREE.BufferAttribute(up, 3)); g.setAttribute('tint', this.tint); g.setAttribute('run', this.run); g.setIndex(new THREE.BufferAttribute(ix, 1));
    // `run` is where we are across the mark (-1..1), how far along it [m], and how streaky it is
    const c = attribute('tint', 'vec4') as any, r = attribute('run', 'vec3') as any, m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10, side: THREE.DoubleSide, roughness: 0.8 });
    const streak = (mx_noise_float(vec2(r.x.mul(3.4), r.y.mul(1.3))) as any).mul(0.9).add(0.55).clamp(0, 1), grain = (mx_noise_float(vec2(r.x.mul(5), r.y.mul(38))) as any).mul(0.5).add(0.75).clamp(0, 1), edge = smoothstep(float(1), float(0.55), tabs(r.x).add((mx_noise_float(vec2(r.y.mul(9), r.x.sign().mul(4))) as any).mul(0.22)));
    (m as any).colorNode = vec3(c.rgb); m.opacityNode = c.a.mul(edge).mul(grain).mul(float(1).sub(r.z.mul(float(1).sub(streak)))); m.mrtNode = overlay();
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.visible = false; this.mesh.name = 'scars';
  }
  update(sm: Sample[], t: number, height: (x: number, y: number) => number, wet: number) {
    if (sm !== this.src || sm.length < this.read) { this.src = sm; this.read = this.n = 0; this.when = []; this.last.clear(); } const from = this.n;
    for (; this.read < sm.length; this.read++) for (const r of sm[this.read].rubs) this.add(r, sm[this.read].t, height, wet);
    if (this.n > from) for (const a of [this.pos, this.tint, this.run]) { a.addUpdateRange(from * 4 * a.itemSize, (this.n - from) * 4 * a.itemSize); a.needsUpdate = true; }
    let a = 0, b = this.n; while (a < b) { const k = (a + b) >> 1; if (this.when[k] <= t) a = k + 1; else b = k; } this.mesh.visible = a > 0; this.mesh.geometry.setDrawRange(0, a * 6);
  }
  private add(r: Rub, t: number, height: (x: number, y: number) => number, wet: number) {
    const l = look(r); if (!l || this.n >= MAX) return; const q = this.last.get(r.k), lift = r.soft ? 0.03 : 0.012, a = l[2] * (r.soft ? 1 : 1 - 0.45 * wet); if (!q || t - q.t > 0.06) { this.last.set(r.k, { t, x: r.x, y: r.y, e: null, d: (r.k * 7.3) % 40, a: 0 }); return; }
    const dx = r.x - q.x, dy = r.y - q.y, s = Math.hypot(dx, dy); if (s < 0.05) { q.t = t; return; } const nx = (-dy / s) * l[0], ny = (dx / s) * l[0], ends = (x: number, y: number) => [x + nx, y + ny, height(x + nx, y + ny) + lift, x - nx, y - ny, height(x - nx, y - ny) + lift], e0 = q.e ?? ends(q.x, q.y), e1 = ends(r.x, r.y), i = this.n++;
    this.pos.array.set(e0, i * 12); this.pos.array.set(e1, i * 12 + 6); for (let k = 0; k < 4; k++) { this.tint.array.set([...l[1], k < 2 ? q.a : a], (i * 4 + k) * 4); this.run.array.set([k % 2 ? -1 : 1, k < 2 ? q.d : q.d + s, l[3]], (i * 4 + k) * 3); }
    this.when.push(t); this.last.set(r.k, { t, x: r.x, y: r.y, e: e1, d: q.d + s, a });
  }
}
