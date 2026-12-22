import * as THREE from 'three/webgpu';
import { cameraProjectionMatrix, cameraViewMatrix, float, instanceIndex, instancedBufferAttribute, mix, mx_noise_float, positionGeometry, select, smoothstep, uv, vec2, vec4 } from 'three/tsl';
import { overlay } from './overlay';
import { RUB, type Burst, type Rub } from '../ride/wreck';

const N = 2600, K = 16;
// numbers kept per particle
const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, LIFE = 6, SPAN = 7, SIZE = 8, GROW = 9, FALL = 10, ALPHA = 11, FLOOR = 12, GX = 13, GY = 14, SPARK = 15;
export interface Scene {
  /** Rubbing on the ground now, and knocks since the last frame */ rubs: Rub[]; knocks: Burst[]; /** 0 dry .. 1 wet */ wet: number; wind: { x: number; y: number };
  /** Rear wheel, how fast the bike goes, and whether it runs on loose ground, for spray and dust while riding; null once it is down */ wheel: { x: number; y: number; z: number; vx: number; vy: number; loose: boolean } | null;
  /** Where a broken cooler steams */ steam: { x: number; y: number; z: number } | null; ground: number[];
}
/** Sparks, dust, tyre smoke, steam and spray, all from one pool of camera-facing cards. Sparks are stretched along their flight the way a camera would catch them. */
export class Effects {
  mesh: THREE.Mesh; private d = new Float32Array(N * K); private rgb = new Float32Array(N * 3); private next = 0;
  private A = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); private C = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); private S = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
  /** Colour scale for things lit by daylight, and for things that glow by themselves */ light = 1; glow = 1;
  constructor() {
    const geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); geo.index = q.index; geo.attributes.position = q.attributes.position; geo.attributes.uv = q.attributes.uv; geo.instanceCount = N; for (const a of [this.A, this.C, this.S]) a.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), a = instancedBufferAttribute(this.A) as any, c = instancedBufferAttribute(this.C) as any, s = instancedBufferAttribute(this.S) as any, view = cameraViewMatrix as any, card = (positionGeometry as any).xy;
    // the card sits at its place in the camera's own frame, so its size is exactly a.w metres; s is velocity and the time the streak covers
    const run = view.mul(vec4(s.xyz, 0)).xy.mul(s.w), len = run.length(), dir = (select as any)(len.greaterThan(1e-4), run.div(len.max(1e-4)), vec2(0, 1)), off = vec2(dir.y, dir.x.negate()).mul(card.x.mul(a.w)).add(dir.mul(card.y.mul(a.w.add(len)).sub(len.mul(0.5))));
    m.vertexNode = (cameraProjectionMatrix as any).mul(view.mul(vec4(a.xyz, 1)).add(vec4(off as any, 0, 0)));
    const w = uv() as any, r = w.sub(0.5).length().mul(2), id = (instanceIndex as any).toFloat(), lump = (mx_noise_float as any)(w.mul(2.6).add(id.mul(7.3))).mul(0.75).add((mx_noise_float as any)(w.mul(6.5).add(id.mul(3.1))).mul(0.35)).add(0.72).clamp(0, 1.3), puff = smoothstep(1, 0.05, r).mul(lump), line = smoothstep(1, 0.2, w.x.sub(0.5).abs().mul(2)).mul(smoothstep(0, 0.75, w.y)).mul(smoothstep(1, 0.93, w.y)), streak = s.w.greaterThan(0);
    (m as any).colorNode = select(streak, c.rgb, c.rgb.mul(mix(float(0.72), float(1.12), smoothstep(0.15, 0.85, w.y) as any))); m.opacityNode = c.a.mul(select(streak, line, puff)); m.mrtNode = overlay();
    this.mesh = new THREE.Mesh(geo, m); this.mesh.frustumCulled = false; this.mesh.name = 'effects';
  }
  private add(p: number[], v: number[], life: number, size: number, grow: number, fall: number, c: number[], alpha: number, spark = false, gx = 0, gy = 0, up = 0) { const i = this.next; this.next = (i + 1) % N; this.d.set([...p, ...v, life, life, size, grow, fall, alpha, p[2] - up, gx, gy, spark ? 1 : 0], i * K); this.rgb.set(c, i * 3); }
  clear() { this.d.fill(0); for (let i = 0; i < N; i++) this.A.setW(i, 0); this.A.needsUpdate = true; }

  update(dt: number, s: Scene) {
    const R = (k = 1) => (Math.random() - 0.5) * k, some = (rate: number) => Math.floor(rate * dt + Math.random()), k = this.light, earth = s.ground.map((v) => v * k), grey = [0.5 * k, 0.49 * k, 0.47 * k], dry = 1 - s.wet;
    const sparks = (n: number, x: number, y: number, z: number, vx: number, vy: number, gx: number, gy: number, wild: number, up = 0) => { for (let i = 0; i < n; i++) { const f = 0.35 + Math.random() * 0.7; this.add([x + R(0.08), y + R(0.08), z + 0.015], [vx * f + R(3.2 * wild), vy * f + R(3.2 * wild), 0.4 + Math.random() ** 2 * 3.6 * wild], 0.16 + Math.random() ** 2 * 0.75, 0.007 + Math.random() * 0.011, 0, -9.8, [1, 1, 1], 1, true, gx, gy, up); } };
    const dust = (n: number, x: number, y: number, z: number, vx: number, vy: number, soft: boolean, big = 1) => { for (let i = 0; i < n; i++) this.add([x + R(0.4), y + R(0.4), z + 0.06], [vx * (0.12 + Math.random() * 0.3) + R(1.4 * big), vy * (0.12 + Math.random() * 0.3) + R(1.4 * big), (0.2 + Math.random() * (soft ? 1.3 : 0.6)) * big], (soft ? 1.3 : 0.8) + Math.random() * (soft ? 1.7 : 0.9), 0.12 + Math.random() * 0.14 * big, (soft ? 1.15 : 0.75) * (0.6 + Math.random() * 0.8), 0, soft ? earth : grey, (soft ? 0.26 : 0.2) * dry); };
    for (const q of s.rubs) {
      const sp = Math.hypot(q.vx, q.vy), f = Math.min(1.5, q.force / 1500);
      if (q.k === RUB.tyre || q.k === RUB.tyre + 1) { if (q.soft) dust(some(sp * 3 * f), q.x, q.y, q.z, q.vx, q.vy, true); else for (let n = some(34 * f * dry * Math.min(1, sp / 8)); n > 0; n--) this.add([q.x + R(0.12), q.y + R(0.12), q.z + 0.05], [q.vx * 0.16 + R(0.7), q.vy * 0.16 + R(0.7), 0.25 + Math.random() * 0.6], 0.9 + Math.random() * 1.3, 0.13, 1.1 + Math.random() * 0.7, 0.12, [0.72 * k, 0.72 * k, 0.75 * k], 0.17); continue; }
      if (sp < 1.2) continue;
      if (q.metal && !q.soft && sp > 2) sparks(some(Math.min(1500, 260 + q.force * 0.35) * Math.min(1, sp / 11) * (1 - 0.7 * s.wet)), q.x, q.y, q.z, q.vx, q.vy, q.gx, q.gy, 1, q.up);
      const part = q.k >= RUB.piece ? 0.25 : q.k >= RUB.rider ? 0.35 : 1; dust(some((q.soft ? Math.min(70, sp * 6.5) : Math.min(34, sp * 2.6)) * part), q.x, q.y, q.z, q.vx, q.vy, q.soft);
    }
    for (const b of s.knocks) { if (!b.soft && b.metal) sparks(Math.round(320 * b.power * (1 - 0.7 * s.wet)), b.x, b.y, b.z, b.vx, b.vy, 0, 0, 1.6, b.up); dust(Math.round((b.soft ? 34 : 12) * (0.35 + b.power)), b.x, b.y, b.z, b.vx, b.vy, b.soft, 1 + b.power); }
    if (s.steam) for (let n = some(11); n > 0; n--) this.add([s.steam.x + R(0.2), s.steam.y + R(0.2), s.steam.z + 0.05], [R(0.25), R(0.25), 0.55 + Math.random() * 0.5], 1.6 + Math.random() * 1.6, 0.1, 0.42, 0.1, [0.95 * k, 0.96 * k, 0.98 * k], 0.085);
    if (s.wheel) { // riding: dust off loose ground, spray off a wet road
      const w = s.wheel, sp = Math.hypot(w.vx, w.vy); if (w.loose && sp > 3 && s.wet < 0.2) for (let n = some(Math.min(60, sp * 5)); n > 0; n--) this.add([w.x + R(0.5), w.y + R(0.5), w.z + 0.05], [w.vx * 0.25 + R(), w.vy * 0.25 + R(), 0.3 + Math.random() * 0.5], 1 + Math.random() * 1.2, 0.18, 1.1, 0.1, earth, 0.26);
      if (s.wet > 0.05 && sp > 5) for (let n = some(sp * Math.min(1, s.wet) * 5); n > 0; n--) this.add([w.x + R(0.15), w.y + R(0.15), w.z + 0.06], [w.vx * (0.45 + Math.random() * 0.25) + R(1.2), w.vy * (0.45 + Math.random() * 0.25) + R(1.2), 0.8 + Math.random() * 1.8], 0.35 + Math.random() * 0.4, 0.12, 1.4, -3.5, [0.55 * k, 0.6 * k, 0.65 * k], 0.16);
    }
    this.move(dt, s.wind);
  }
  private move(dt: number, wind: { x: number; y: number }) {
    const { d, rgb, A, C, S } = this, slow = Math.exp(-dt * 2.2), air = Math.exp(-dt * 0.5), g = this.glow;
    for (let i = 0; i < N; i++) {
      const o = i * K; if (d[o + LIFE] <= 0) { A.setW(i, 0); continue; } d[o + LIFE] -= dt; const f = Math.max(0, d[o + LIFE] / d[o + SPAN]), spark = d[o + SPARK] > 0; d[o + VZ] += d[o + FALL] * dt;
      if (spark) { d[o + VX] *= air; d[o + VY] *= air; } else { d[o + VX] = wind.x * 0.5 + (d[o + VX] - wind.x * 0.5) * slow; d[o + VY] = wind.y * 0.5 + (d[o + VY] - wind.y * 0.5) * slow; d[o + VZ] *= Math.exp(-dt * 0.9); d[o + SIZE] += d[o + GROW] * dt * (0.35 + 0.65 * f); }
      const mx = d[o + VX] * dt, my = d[o + VY] * dt; d[o + X] += mx; d[o + Y] += my; d[o + Z] += d[o + VZ] * dt;
      if (spark) { d[o + FLOOR] += mx * d[o + GX] + my * d[o + GY]; if (d[o + Z] < d[o + FLOOR] && d[o + VZ] < 0) { d[o + Z] = d[o + FLOOR]; d[o + VZ] *= -0.42; d[o + VX] = d[o + VX] * 0.75 + (Math.random() - 0.5) * 1.2; d[o + VY] = d[o + VY] * 0.75 + (Math.random() - 0.5) * 1.2; } }
      A.setXYZW(i, d[o + X], d[o + Z], -d[o + Y], d[o + SIZE]); S.setXYZW(i, d[o + VX], d[o + VZ], -d[o + VY], spark ? 0.026 : 0);
      if (spark) { const h = f * f; C.setXYZW(i, g * (1.6 + 9 * h), g * (0.3 + 6.2 * h * f), g * (0.02 + 2.6 * h * h), Math.min(1, f * 4)); } // white-hot, then orange, then dull red
      else C.setXYZW(i, rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], d[o + ALPHA] * Math.min(1, (1 - f) * 9) * Math.min(1, f * 1.7) ** 1.3);
    }
    A.needsUpdate = C.needsUpdate = S.needsUpdate = true;
  }
}
