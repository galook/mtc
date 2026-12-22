import * as THREE from 'three/webgpu';
import { cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cross, float, Fn, fract, hash, instanceIndex, normalize, positionGeometry, smoothstep, uniform, uv, varying, vec3, vec4 } from 'three/tsl';

import { overlay } from './overlay';
const BOX = [34, 18, 34], N = 9000;
/** Falling rain around the camera. Each drop is drawn as the streak it leaves during one exposure, so it slants with wind and with your own speed. */
export class Rain {
  mesh: THREE.Mesh; private shift = uniform(new THREE.Vector3()); private rel = uniform(new THREE.Vector3(0, -8, 0)); private light = uniform(new THREE.Color()); private amount = uniform(0); private last: THREE.Vector3 | null = null; private cv = new THREE.Vector3();
  constructor() {
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.attributes.position = q.attributes.position; g.attributes.uv = q.attributes.uv; g.instanceCount = N;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), id = instanceIndex as any, box = vec3(...(BOX as [number, number, number])), seed = vec3(hash(id), hash(id.add(20011)), hash(id.add(47017))) as any;
    const near = varying(float(0), 'rainNear') as any;
    m.vertexNode = Fn(() => {
      const p = fract(seed.add(this.shift.div(box) as any)).sub(0.5).mul(box).add(cameraPosition), size = hash(id.add(9001)).mul(0.5).add(0.75), a = (cameraViewMatrix as any).mul(vec4(p, 1)).xyz.toVar(), b = (cameraViewMatrix as any).mul(vec4(p.sub(this.rel.mul(0.016).mul(size) as any), 1)).xyz.toVar(), d = a.length();
      const side = normalize(cross(b.sub(a), a) as any) as any, w = d.mul(0.0011).add(0.0011).mul(size); near.assign(smoothstep(0.6, 2.2, d).mul(smoothstep(17, 9, d)));
      return (cameraProjectionMatrix as any).mul(vec4(a.mul(float(1).sub((uv() as any).y)).add(b.mul((uv() as any).y)).add(side.mul((positionGeometry as any).x).mul(w)), 1));
    })() as any;
    (m as any).colorNode = this.light; m.opacityNode = near.mul(this.amount).mul(smoothstep(0.5, 0.1, (uv() as any).x.sub(0.5).abs())).mul(smoothstep(0, 0.25, (uv() as any).y)).mul(smoothstep(1, 0.6, (uv() as any).y)) as any;
    m.mrtNode = overlay();
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.name = 'rain'; this.mesh.renderOrder = 5;
  }
  /** `wind` in m/s, world axes (x east, z south); `cut` when the camera jumped. */
  update(dt: number, cam: THREE.Vector3, amount: number, wind: { x: number; z: number }, light: number) {
    this.mesh.visible = amount > 0.02; if (!this.mesh.visible) { this.last = null; return; }
    if (this.last && dt > 0) { const v = cam.clone().sub(this.last).divideScalar(dt); if (v.length() < 70) this.cv.lerp(v, 1 - Math.exp(-dt * 12)); } else if (!this.last) this.cv.set(0, 0, 0); (this.last ??= new THREE.Vector3()).copy(cam);
    const f = new THREE.Vector3(wind.x, -7.6, wind.z), s = this.shift.value; s.addScaledVector(f, dt).sub(cam.clone().sub(this.prev)); this.prev.copy(cam); for (const [k, i] of [['x', 0], ['y', 1], ['z', 2]] as const) s[k] = ((s[k] % BOX[i]) + BOX[i]) % BOX[i];
    this.rel.value.copy(f).sub(this.cv); this.amount.value = 0.16 + 0.32 * amount; this.light.value.setRGB(light * 0.95, light, light * 1.05);
  }
  private prev = new THREE.Vector3();
}
