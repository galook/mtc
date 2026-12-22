import * as THREE from 'three/webgpu';
import { overlay } from './overlay';
import type { Sample } from '../sim';
import type { RoadPath } from '../world/road';
import type { RoadSurface } from '../world/surface';

/** The rear wheel's track painted on the road. */
export class PathLine {
  private base: THREE.Color; /** Keeps the line equally visible by day and at dusk */ bright(k: number) { ((this.mesh.material as any).color as THREE.Color).copy(this.base).multiplyScalar(k); }
  mesh: THREE.Mesh; show = false; ready = false; constructor(color: string) { this.base = new THREE.Color(color); this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide })); (this.mesh.material as THREE.MeshBasicNodeMaterial).mrtNode = overlay(); this.mesh.visible = false; this.mesh.frustumCulled = false; }
  private times: number[] = []; /** Draws the line only as far as the bike had come by then */ upTo(t: number) { if (!this.ready) return; let n = this.times.length; if (t < this.times[n - 1]) { let a = 0; while (a < n) { const m = (a + n) >> 1; if (this.times[m] <= t) a = m + 1; else n = m; } } this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6); this.mesh.visible = this.show && n > 1; }
  clear() { this.ready = this.mesh.visible = false; }
  set(sm: Sample[], surf: RoadSurface, _r: RoadPath) {
    const ts: number[] = (this.times = []), p: number[] = [], ix: number[] = [], w = 0.05; let px = 0, py = 0, n = 0; for (let i = 0; i < sm.length; i += 3) { const q = sm[i].pose; if (q[15]) break; const [W, X, Y, Z] = [q[3], q[4], q[5], q[6]], fx = 1 - 2 * (Y * Y + Z * Z), fy = 2 * (X * Y + W * Z), ux = 2 * (X * Z + W * Y), uy = 2 * (Y * Z - W * X), h = 0.63, x = q[0] - fx * 0.71 - ux * h, y = q[1] - fy * 0.71 - uy * h; if (Math.abs(sm[i].lean) > 1.05) break; const go = Math.hypot(x - px, y - py); if (n && go < 0.3) continue; if (n && go > 4) break; const l = Math.hypot(fx, fy) || 1, sx = (-fy / l) * w, sy = (fx / l) * w; ts.push(sm[i].t); p.push(x + sx, y + sy, surf.height(x + sx, y + sy) + 0.012, x - sx, y - sy, surf.height(x - sx, y - sy) + 0.012); if (n) { const k = n * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); } n++; px = x; py = y; }
    this.mesh.geometry.dispose(); const g = new THREE.BufferGeometry(); if (n > 1) { g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); g.setIndex(ix); } this.mesh.geometry = g; this.ready = n > 1; this.mesh.visible = this.ready && this.show;
  }
}
