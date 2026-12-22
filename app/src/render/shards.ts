import * as THREE from 'three/webgpu';
import { shardAt, type Shard, type ShardKind } from '../ride/wreck';

const MAX = 480, TINT: Record<ShardKind, [number, number, number]> = { plastic: [0.02, 0.02, 0.022], paint: [0.3, 0.02, 0.02], glass: [0.5, 0.57, 0.6], amber: [0.8, 0.22, 0.01], stone: [0.3, 0.28, 0.25], dirt: [0.12, 0.085, 0.052] };
/** Broken plastic, glass, stones and clods. Every one is placed from its recorded flight, so it is right at any moment of the ride. */
export class Shards {
  mesh: THREE.InstancedMesh; paint = new THREE.Color(); private src: Shard[] | null = null; private known = 0; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private a = new THREE.Vector3();
  constructor() {
    // a crooked chip: a tetrahedron with uneven corners
    const g = new THREE.BufferGeometry(), v = [[-0.5, -0.4, -0.2], [0.6, -0.25, -0.1], [-0.05, 0.6, -0.25], [0.05, 0.02, 0.5]], f = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]]; g.setAttribute('position', new THREE.Float32BufferAttribute(f.flat().flatMap((i) => v[i]), 3)); g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }), MAX); this.mesh.setColorAt(0, this.paint); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.name = 'shards'; this.mesh.visible = false;
  }
  update(list: Shard[] | null, t: number) {
    if (list !== this.src) { this.src = list; this.known = 0; } if (!list) { this.mesh.count = 0; this.mesh.visible = false; return; }
    if (this.known < list.length) { const c = new THREE.Color(); for (; this.known < Math.min(MAX, list.length); this.known++) { const s = list[this.known], k = 0.7 + ((this.known * 0.618) % 1) * 0.6; if (s.kind === 'paint') c.copy(this.paint).multiplyScalar(k); else c.setRGB(...TINT[s.kind]).multiplyScalar(k); this.mesh.setColorAt(this.known, c); } this.mesh.instanceColor!.needsUpdate = true; }
    const o = [0, 0, 0]; let n = 0; for (; n < Math.min(MAX, list.length); n++) { const s = list[n], spun = shardAt(s, t, o); if (spun < 0) break; const flat = s.kind === 'dirt' || s.kind === 'stone' ? 0.8 : 0.3; this.p.set(o[0], o[1], o[2]); this.q.setFromAxisAngle(this.a.set(...s.spin).normalize(), s.rate * spun); this.s.set(s.size, s.size * 0.75, s.size * flat); this.mesh.setMatrixAt(n, this.m.compose(this.p, this.q, this.s)); }
    this.mesh.count = n; this.mesh.visible = n > 0; if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
