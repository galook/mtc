import * as THREE from 'three/webgpu';
import { part } from './assets';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { atan, float, max, mix, positionGeometry, select, sin, smoothstep, abs as tabs, vec3, mx_noise_float, uniform } from 'three/tsl';
import { Bike, L } from '../physics/bike';
import type { BikeParams } from '../physics/params';
import { FlatSurface } from '../physics/surface';
import { J, NJ, REST, ridingJoints } from '../ride/body';
import { PIECES, PN } from '../ride/wreck';
import { finish } from './finish';
import { breakable } from './pieces';

const M4 = THREE.Matrix4, V = (a: ArrayLike<number>, i = 0) => new THREE.Vector3(a[i], a[i + 1], a[i + 2]);
/** Rotation taking the frame (d, hint) to another one built the same way. */
const frame = (d: THREE.Vector3, hint: THREE.Vector3) => { const x = d.clone().normalize(), y = hint.clone().addScaledVector(x, -hint.dot(x)).normalize(); return new M4().makeBasis(x, y, x.clone().cross(y)); };
const LINK: Record<string, number> = { main: L.main, steer: L.steer, fork: L.fork, fwheel: L.fWheel, swing: L.swing, rwheel: L.rWheel };
const AX = [-Math.sin(0.4451), 0, Math.cos(0.4451)], FA = [1.507, 0, 0.32], up = (d: number, f = 0) => new THREE.Vector3(FA[0] + AX[0] * d + Math.cos(0.4451) * f, 0, FA[2] + AX[2] * d + Math.sin(0.4451) * f);
const YOKE = up(0.7), BALL = up(0.415, -0.048), PIVOT = new THREE.Vector3(0.955, 0, 0.545), STRUT = [new THREE.Vector3(1.115, 0, 0.87), new THREE.Vector3(1.165, 0, 0.62)], SHOCK = [new THREE.Vector3(0.425, 0.035, 0.7), new THREE.Vector3(0.365, 0.055, 0.415)];

/** The R 1200 GS and its rider, posed from a simulation state. Lives in the z-up world group. */
/** Low-beam pattern: brightest just under the cut-off, much weaker close to the wheel, so the road is lit evenly. */
function beamPattern(): THREE.DataTexture {
  const n = 128, d = new Uint8Array(n * n * 4); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = (j + 0.5) / n, u = (i + 0.5) / n, down = 0.0907 - Math.atan((v - 0.5) * 2 * 0.546), side = (u - 0.5) * 2, reach = 1.28 / Math.max(0.03, down), cut = Math.max(0, Math.min(1, (down - 0.012) / 0.03)), w = Math.min(1, reach / 24) ** 1.7 * cut * Math.exp(-((side / 0.52) ** 2)) + 0.012 * Math.exp(-((side / 0.6) ** 2)); d.set([255 * Math.min(1, w), 255 * Math.min(1, w), 255 * Math.min(1, w), 255], (j * n + i) * 4); }
  const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export class Rig {
  private loose = new Map<string, { host: string; group: THREE.Group }>(); group = new THREE.Group(); k!: Bike; head = new THREE.Matrix4(); joints = new Float64Array(NJ * 3); private parts = new Map<string, THREE.Group>(); private bones = new Map<string, THREE.Bone>(); private rest = new Map<string, THREE.Matrix4>(); private restInv = new Map<string, THREE.Matrix4>(); private helmet: THREE.Object3D[] = []; private paint!: THREE.MeshPhysicalMaterial; private tail!: THREE.MeshStandardMaterial; private lamp!: THREE.MeshStandardMaterial; beam = new THREE.SpotLight(0xfff2dd, 0, 90, 0.5, 0.6, 1.6); private beamAt = new THREE.Object3D(); mats: THREE.Material[] = []; /** Headlight strength; only worth anything once it gets dark */ beamPower = 0; /** Lamp brightness against the camera's exposure */ glow = 1;
  wet = uniform(0);
  async load(p: BikeParams, base = import.meta.env.BASE_URL) {
    this.setup(p); const ld = new GLTFLoader(), get = (f: string) => part(base + f, async (b) => ld.parseAsync(await b.arrayBuffer(), base)), [bike, rider] = await Promise.all([get('bike.glb'), get('rider.glb')]);
    const seen = new Set<THREE.Material>();
    for (const o of [...bike.scene.children]) { const n = o.name.split('_')[0]; let g = this.parts.get(n); if (!g) { g = new THREE.Group(); g.matrixAutoUpdate = false; g.name = n; this.parts.set(n, g); this.group.add(g); } g.add(o); o.traverse((m: any) => { if (m.isMesh) seen.add(m.material); }); }
    for (const m of seen as Set<any>) {
      if (m.name === 'paint') { this.paint = m; m.clearcoat = 1; m.clearcoatRoughness = 0.04; m.roughness = 0.38; } if (m.name === 'tail') this.tail = m; if (m.name === 'disc') { m.roughness = 0.5; m.color.multiplyScalar(0.55); } if (m.name === 'lamp') this.lamp = m; if (m.name === 'screen') { m.transparent = true; m.opacity = 0.16; m.depthWrite = false; m.side = THREE.DoubleSide; }
      if (m.name === 'tyre') { // grooves cut at an angle, meeting in the middle, with a worn band along the centre
        const n = new THREE.MeshStandardNodeMaterial(), P = positionGeometry, fw = P.x.greaterThan(0.75), cx = select(fw, float(1.507), float(0)), cz = select(fw, float(0.32), float(0.312)), y = P.y, r = P.xz.sub(vec3(cx, cz, 0).xy).length(), a = atan(P.z.sub(cz), P.x.sub(cx)) as any, w = select(fw, float(0.056), float(0.08)), t = tabs(y).div(w), wob = (a as any).mul(34).add(t.mul(5.2).mul(select(y.greaterThan(0), float(1), float(-1)))), groove = smoothstep(0.80, 0.9, sin(wob)).mul(smoothstep(0.12, 0.2, t)).mul(smoothstep(1.02, 0.8, t)).mul(smoothstep(0.255, 0.275, r)), rain = smoothstep(0.035, 0.02, tabs(t.sub(0.2))).mul(0.8), g = max(groove, rain.mul(smoothstep(0.255, 0.275, r)));
        const nz = mx_noise_float(P.mul(60)).mul(0.5).add(0.5); (n as any).colorNode = mix(vec3(0.026, 0.026, 0.028).mul(nz.mul(0.35).add(0.82)), vec3(0.0035), g); n.roughnessNode = mix(mix(float(0.86), float(0.72), smoothstep(0.7, 0.3, t)), float(0.25), this.wet.mul(0.7)); n.name = 'tyre'; bike.scene.traverse(() => {}); for (const q of this.parts.values()) q.traverse((o: any) => { if (o.material === m) o.material = n; }); }
    }
    this.loose = breakable((n) => { const o = this.group.getObjectByName(n) as THREE.Mesh | undefined; return o?.isMesh ? o : undefined; }); for (const p of this.loose.values()) this.group.add(p.group);
    const R = new THREE.Group(); R.matrixAutoUpdate = false; this.group.add(R); for (const o of [...rider.scene.children]) R.add(o); R.updateMatrixWorld(true); const inv = R.matrixWorld.clone().invert(); R.traverse((o: any) => { if (o.isBone) { this.bones.set(o.name, o); const m = inv.clone().multiply(o.matrixWorld); this.rest.set(o.name, m); this.restInv.set(o.name, m.clone().invert()); o.matrixAutoUpdate = false; } if (o.isMesh) { o.frustumCulled = false; if (/helmet|visor|lining/.test(o.name)) this.helmet.push(o); } }); this.riderGroup = R;
    this.group.traverse((o: any) => { if (o.isMesh) { o.castShadow = o.material.name !== 'screen'; o.receiveShadow = true; if (!o.isSkinnedMesh) o.frustumCulled = false; } }); this.group.add(this.beam, this.beamAt); this.beam.target = this.beamAt; this.beam.map = beamPattern(); this.group.name = 'rig'; finish(this.group, this.wet);
  }
  private riderGroup!: THREE.Group;
  setup(p: BikeParams) { this.k = new Bike({ ...p, shock: { ...p.shock } }, new FlatSurface()); }
  colour(hex: string) { this.paint?.color.set(hex); }
  firstPerson(on: boolean) { for (const h of this.helmet) h.visible = !on; }
  /** `pose` is the 16 numbers the simulation records; `body` holds the rider's joints once they have come off, `bits` the parts that broke loose. */
  set(pose: ArrayLike<number>, body: ArrayLike<number> | null, look: number, brake: number, lights: number, bits: ArrayLike<number> | null = null) {
    const k = this.k; k.pos.set([pose[0], pose[1], pose[2]]); const ql = Math.hypot(pose[3], pose[4], pose[5], pose[6]) || 1; for (let i = 0; i < 4; i++) k.quat[i] = pose[3 + i] / ql; for (let i = 0; i < 7; i++) k.q[6 + i] = pose[7 + i]; k.hang = pose[14]; k.kinematics();
    const link = (l: number) => { const r = l * 9, R = k.R, o = k.point(l, [0, 0, 0]); return new M4().set(R[r], R[r + 1], R[r + 2], o[0], R[r + 3], R[r + 4], R[r + 5], o[1], R[r + 6], R[r + 7], R[r + 8], o[2], 0, 0, 0, 1); }, put = (n: string, m: THREE.Matrix4) => { const g = this.parts.get(n); if (g) { g.matrix.copy(m); g.matrixWorldNeedsUpdate = true; } };
    const about = (c: ArrayLike<number> | THREE.Vector3, a: number) => { const x = (c as any).x ?? (c as any)[0], z = (c as any).z ?? (c as any)[2]; return new M4().makeTranslation(x, 0, z).multiply(new M4().makeRotationY(a)).multiply(new M4().makeTranslation(-x, 0, -z)); };
    for (const [n, l] of Object.entries(LINK)) { let m = link(l); if (n === 'fwheel') m = m.multiply(about([1.507, 0, 0.32], pose[10])); if (n === 'rwheel') m = m.multiply(about([0, 0, 0.312], pose[12])); put(n, m); }
    // Telelever: the wheel's path is steeper than the steering axis, so the stanchions swing a little about the top yoke
    const st = link(L.steer), si = st.clone().invert(), ax = V(k.P, L.fWheel * 3).applyMatrix4(si), d0 = V(FA).sub(YOKE), d1 = ax.clone().sub(YOKE), sw = Math.atan2(d1.x, d1.z) - Math.atan2(d0.x, d0.z), tilt = about(YOKE, sw); put('tube', st.clone().multiply(tilt)); put('fork', link(L.fork).multiply(about(FA, sw)));
    const main = link(L.main), mi = main.clone().invert(), ball = BALL.clone().applyMatrix4(link(L.fork).multiply(about(FA, sw))).applyMatrix4(mi), an = Math.atan2(ball.x - PIVOT.x, ball.z - PIVOT.z) - Math.atan2(BALL.x - PIVOT.x, BALL.z - PIVOT.z), arm = about(PIVOT, an); put('aarm', main.clone().multiply(arm));
    const stretch = (a: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3) => { const u = b0.clone().sub(a), w = b1.clone().sub(a), s = w.length() / u.length(); u.normalize(); w.normalize(); const S = new M4().set(1 + (s - 1) * u.x * u.x, (s - 1) * u.x * u.y, (s - 1) * u.x * u.z, 0, (s - 1) * u.y * u.x, 1 + (s - 1) * u.y * u.y, (s - 1) * u.y * u.z, 0, (s - 1) * u.z * u.x, (s - 1) * u.z * u.y, 1 + (s - 1) * u.z * u.z, 0, 0, 0, 0, 1); return new M4().makeTranslation(a.x, a.y, a.z).multiply(new M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(u, w))).multiply(S).multiply(new M4().makeTranslation(-a.x, -a.y, -a.z)); };
    put('strut', main.clone().multiply(stretch(STRUT[0], STRUT[1], STRUT[1].clone().applyMatrix4(arm)))); put('shock', main.clone().multiply(stretch(SHOCK[0], SHOCK[1], SHOCK[1].clone().applyMatrix4(link(L.swing)).applyMatrix4(mi))));
    PIECES.forEach((d, i) => { const g = this.loose.get(d.name), o = i * PN; if (!g) return; const m = g.group.matrix; if (bits && bits[o + 7]) m.compose(V(bits, o), new THREE.Quaternion(bits[o + 4], bits[o + 5], bits[o + 6], bits[o + 3]).normalize(), new THREE.Vector3(1, 1, 1)).multiply(new M4().makeTranslation(-d.c[0], -d.c[1], -d.c[2])); else m.copy(this.parts.get(g.host)!.matrix); g.group.matrixWorldNeedsUpdate = true; });
    this.pose(body, main, st, look, pose[14]);
    if (this.tail) { this.tail.emissive.set('#ff1408'); this.tail.emissiveIntensity = (brake > 0.03 ? 9 : 1.6 + lights) * this.glow; } if (this.lamp) { this.lamp.emissive.set('#fff4e2'); this.lamp.emissiveIntensity = (6 + lights * 8) * this.glow; }
    this.beam.intensity = this.beamPower; this.beam.visible = this.beamPower > 0.01; this.beam.position.set(1.46, 0, 0.965).applyMatrix4(main); this.beamAt.position.set(16, 0, -0.35).applyMatrix4(main);
  }
  private pose(body: ArrayLike<number> | null, main: THREE.Matrix4, steer: THREE.Matrix4, look: number, hang: number) {
    const j = this.joints; if (body) for (let i = 0; i < NJ * 3; i++) j[i] = body[i]; else ridingJoints(this.k, hang, j);
    const P = (i: number) => V(j, i * 3), R0 = (i: number) => V(REST[i]), rotOf = (a: number, b: number, h0: THREE.Vector3, h1: THREE.Vector3) => frame(P(b).sub(P(a)), h1).multiply(frame(R0(b).sub(R0(a)), h0).transpose());
    const D = new Map<string, THREE.Matrix4>(), bone = (n: string, at: number, rot: THREE.Matrix4) => { const o = R0(at), p = P(at); D.set(n, new M4().makeTranslation(p.x, p.y, p.z).multiply(new M4().extractRotation(rot)).multiply(new M4().makeTranslation(-o.x, -o.y, -o.z))); };
    const hips0 = R0(J.hipL).sub(R0(J.hipR)), hips = P(J.hipL).sub(P(J.hipR)), sh0 = R0(J.shL).sub(R0(J.shR)), sh = P(J.shL).sub(P(J.shR)); bone('pelvis', J.pelvis, rotOf(J.pelvis, J.waist, hips0, hips)); bone('spine', J.waist, rotOf(J.waist, J.chest, sh0.clone().add(hips0), sh.clone().normalize().add(hips.clone().normalize()))); bone('chest', J.chest, rotOf(J.chest, J.neck, sh0, sh));
    let hr: THREE.Matrix4;
    if (body) hr = rotOf(J.neck, J.top, sh0, sh); else { // riders keep their eyes close to level and look through the corner
      const f = new THREE.Vector3(main.elements[0], main.elements[1], main.elements[2]), yaw = Math.atan2(f.y, f.x), lean = Math.atan2(main.elements[6], Math.hypot(main.elements[2], main.elements[10])), roll = Math.max(-0.5, Math.min(0.5, lean * 0.38)), pitch = -Math.asin(Math.max(-1, Math.min(1, f.z))); hr = new M4().makeRotationZ(yaw + look).multiply(new M4().makeRotationY(pitch * 0.7 + 0.04)).multiply(new M4().makeRotationX(roll)); }
    bone('head', J.neck, hr); this.head.copy(D.get('head')!);
    for (const [n, o] of [['L', J.shL], ['R', J.shR]] as const) {
      const cr = (a: number, b: number, c: number, f: (i: number) => THREE.Vector3) => f(b).sub(f(a)).cross(f(c).sub(f(b))), safe = (h: THREE.Vector3, alt: THREE.Vector3) => (h.lengthSq() < 1e-5 ? alt : h);
      const a0 = cr(o, o + 1, o + 2, R0), a1 = safe(cr(o, o + 1, o + 2, P), sh.clone().cross(P(J.neck).sub(P(J.chest)))), l0 = cr(o + 3, o + 4, o + 5, R0), l1 = safe(cr(o + 3, o + 4, o + 5, P), hips.clone()); bone('upper' + n, o, rotOf(o, o + 1, a0, a1)); const fore = rotOf(o + 1, o + 2, a0, a1), shin = rotOf(o + 4, o + 5, l0, l1); bone('fore' + n, o + 1, fore); bone('thigh' + n, o + 3, rotOf(o + 3, o + 4, l0, l1)); bone('shin' + n, o + 4, shin); bone('hand' + n, o + 2, body ? fore : steer); bone('foot' + n, o + 5, body ? shin : main);
    }
    for (const [n, b] of this.bones) { const d = D.get(n); if (!d) continue; const w = d.clone().multiply(this.rest.get(n)!), pn = (b.parent as any)?.isBone ? b.parent!.name : null; if (pn) { const pw = D.get(pn)!.clone().multiply(this.rest.get(pn)!); b.matrix.copy(pw.invert().multiply(w)); } else b.matrix.copy(w); b.matrixWorldNeedsUpdate = true; }
  }
  /** Lowest hard point, where sparks start. */
  contact(): { x: number; y: number; z: number } { let o = [0, 0, 1e9]; for (const h of this.k.p.hard) { const q = this.k.point(h.link, h.p); if (q[2] < o[2]) o = q; } return { x: o[0], y: o[1], z: o[2] }; }
  get at() { return V(this.k.P, 0); }
}
