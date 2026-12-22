import * as THREE from 'three/webgpu';
import { attribute, fract, positionView, smoothstep, step, uniform } from 'three/tsl';
import type { Line } from '../physics/autopilot';
import type { Zone } from '../app/cues';
import type { RoadPath } from '../world/road';
import { overlay } from './overlay';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
/** The same three colours as the cue on the screen, see coach.css. */
export const TINT = { brake: rgb('#ff4a3a'), hold: rgb('#f4f1e8'), throttle: rgb('#3fd07a') };

/** What the plan does at a place on the line. */
export function phaseAt(l: Pick<Line, 'v' | 'n'>, zones: Zone[], i: number): keyof typeof TINT { const z = zones.find((q) => i <= q.end); if (z && i >= z.from) return i < z.at ? 'brake' : 'hold'; const j = Math.min(l.n - 1, i + 4); return l.v[j] - l.v[i] > 0.12 ? 'throttle' : 'hold'; }

/** The computer rider's line on the road, a red band where the brakes are needed, and a board beside it with the speed for the bend. */
export class Markers {
  group = new THREE.Group(); /** Metres along the road the player has done; the line behind the bike is not drawn */ done = uniform(0); private light = uniform(1); private paint: THREE.MeshBasicNodeMaterial; private post = new THREE.MeshBasicMaterial({ color: '#d9d9d4' }); private boards: THREE.MeshBasicMaterial[] = [];
  constructor() {
    const c = attribute('tint', 'vec3') as any, r = attribute('run', 'vec2') as any, m = (this.paint = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide }));
    // braking is dashed as well as red, so the colour is not the only difference; soft edges keep the thin line from flickering far away
    const kind = r.y, braking = step(0.5, kind) as any, band = step(1.5, kind) as any, dash = smoothstep(0.62, 0.56, fract(r.x.div(1.6))) as any, ahead = smoothstep(this.done.add(1), this.done.add(5), r.x) as any, close = smoothstep(4, 16, positionView.z.negate()).mul(0.5).add(0.3) as any, line = braking.mul(dash).add(braking.oneMinus()).mul(ahead).mul(close); m.colorNode = c.mul(this.light); m.opacityNode = line.mul(band.oneMinus()).add(band.mul(0.72)) as any; m.mrtNode = overlay(); this.group.visible = false; this.group.name = 'markers';
  }
  /** Keeps the marks equally visible by day and at dusk. */
  bright(k: number) { this.light.value = k; for (const m of [...this.boards, this.post]) m.color.setScalar(k); this.post.color.multiplyScalar(0.8); }
  clear() { for (const o of [...this.group.children] as any[]) { this.group.remove(o); o.traverse((q: any) => { q.geometry?.dispose(); if (q.material && q.material !== this.paint && q.material !== this.post) { q.material.map?.dispose(); q.material.dispose(); } }); } this.boards = []; }
  set(line: Line, zones: Zone[], road: RoadPath, start: number, end: number, height: (x: number, y: number) => number, traffic: 'right' | 'left') {
    this.clear(); const p: number[] = [], t: number[] = [], u: number[] = [], ix: number[] = [], ds = road.ds, a = Math.max(1, start), b = Math.min(line.n - 2, end), mixAt = (A: ArrayLike<number>, i: number) => { const k = Math.floor(i), f = i - k; return A[k] + (A[Math.min(line.n - 1, k + 1)] - A[k]) * f; };
    const quad = (n: number) => { const k = n * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); }; let n = 0;
    // the line itself, 16 cm wide; `run` is metres along the road and 0 for solid, 1 for dashed, 2 for a band across the lane
    for (let i = a; i <= b; i += 0.5 / ds) { const x = mixAt(line.x, i), y = mixAt(line.y, i), h = mixAt(line.hdg, i), nx = -Math.sin(h) * 0.08, ny = Math.cos(h) * 0.08, ph = phaseAt(line, zones, Math.round(i)); p.push(x + nx, y + ny, height(x + nx, y + ny) + 0.014, x - nx, y - ny, height(x - nx, y - ny) + 0.014); t.push(...TINT[ph], ...TINT[ph]); for (let q = 0; q < 2; q++) u.push(i * ds, ph === 'brake' ? 1 : 0); if (n) quad(n); n++; }
    const place = (i: number, d: number) => { const x = mixAt(road.x, i), y = mixAt(road.y, i), h = mixAt(road.hdg, i); return [x - Math.sin(h) * d, y + Math.cos(h) * d]; }, side = traffic === 'right' ? -1 : 1;
    const band = (i: number, long: number, c: RGB) => { const hw = road.hw[Math.round(i)], two = hw > 2.3 && !road.oneway, d0 = two ? 0.12 : -hw + 0.2, d1 = hw - 0.2, m = Math.max(2, Math.ceil((d1 - d0) / 0.4)); for (let q = 0; q <= m; q++) { const d = side * (d0 + ((d1 - d0) * q) / m); for (const e of [long / 2, -long / 2]) { const [x, y] = place(Math.min(line.n - 1.01, Math.max(0, i + e / ds)), d); p.push(x, y, height(x, y) + 0.016); t.push(...c); u.push(i * ds, 2); } if (q) quad(n); n++; } };
    for (const z of zones) { if (z.from < a || z.from > b) continue; band(z.from, 0.9, TINT.brake); if (z.at < b) band(z.at, 0.3, TINT.hold); this.board(z, place(z.from, side * (road.hw[z.from] + 0.55)), road.z[z.from] + side * (road.hw[z.from] + 0.55) * road.bank[z.from], road.hdg[z.from], height); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); g.setAttribute('tint', new THREE.Float32BufferAttribute(t, 3)); g.setAttribute('run', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); const m = new THREE.Mesh(g, this.paint); m.frustumCulled = false; m.renderOrder = 2; this.group.add(m);
  }
  private board(z: Zone, [x, y]: number[], road: number, hdg: number, height: (x: number, y: number) => number) {
    const c = document.createElement('canvas'), W = (c.width = 256), H = (c.height = 288), g = c.getContext('2d')!, font = (px: number) => `600 ${px}px 'Barlow Semi Condensed', Barlow, sans-serif`; g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, W, H); g.fillStyle = '#d8301f'; g.fillRect(0, 0, W, 84); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = font(60); g.fillText('Brake', W / 2, 45); g.fillStyle = '#17171a'; g.font = font(150); g.fillText(String(Math.round(z.v * 3.6)), W / 2, 172); g.font = font(36); g.fillText('km/h', W / 2, 258);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }); this.boards.push(m);
    // upright, facing the rider who comes along the road; the group is z-up
    const o = new THREE.Group(), face = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.81), m), foot = Math.min(0, height(x, y) - road), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5 - foot, 8), this.post); face.position.set(0, 0, 1.5); face.rotation.set(Math.PI / 2, 0, 0); pole.rotation.x = Math.PI / 2; pole.position.set(0, 0.03, (1.5 + foot) / 2); o.add(face, pole); o.position.set(x, y, road); o.rotation.z = hdg - Math.PI / 2; this.group.add(o);
  }
}
