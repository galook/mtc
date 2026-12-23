import * as THREE from 'three/webgpu';
import { diffuseContribution, normalView, positionViewDirection, specularColor, specularColorBlended, specularF90, vec3 } from 'three/tsl';
import { slim, usual } from '../world/crowns';
import type { Plant } from '../world/vegetation';

/** The trees that tools/blender/grow.py grows. Each stands for a height and a place: A in a closed wood, B in the open, C young. */
export const TREES = ['spruceA', 'spruceB', 'spruceC', 'beechA', 'beechB', 'beechC', 'bushA', 'bushB'] as const;
export type TreeName = (typeof TREES)[number];
/** One grown tree at a height of one. */
export interface Tree { name: TreeName; conifer: boolean; /** Crown width as a share of the height */ wide: number; /** Width and height of its picture, as shares of the height */ frame: [number, number]; /** Crown radius in sixteen steps from the ground up, as a share of the height */ profile: number[]; leaves: THREE.BufferGeometry; wood: THREE.BufferGeometry }
export type Trees = Record<TreeName, Tree>;
type Hang = [picture: number, fold: number, bend: number];
interface Head { scale: number; spruce: Hang[]; beech: Hang[]; trees: { name: TreeName; kind: 'spruce' | 'beech'; h: number; wide: number; frame: [number, number]; at: number; boughs: number; wood: number; limbs: number[]; profile: number[] }[] }
/** Numbers in the file for each bough: root, direction, side, length, which picture and fold, and how open its nine corners are to the sky. */
const EACH = 20;

/** Makes shapes of the file: a folded picture of a bough on each place, and round wood. */
export function readTrees(file: ArrayBuffer): Trees {
  const n = new DataView(file).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))) as Head, data = new Int16Array(file, 4 + n), out = {} as Trees;
  for (const t of head.trees) out[t.name] = { name: t.name, conifer: t.kind === 'spruce', wide: t.wide, frame: t.frame, profile: t.profile, leaves: boughs(data, t.at, t.boughs, head[t.kind], t.kind === 'spruce' ? 0.25 : 0.5, head.scale), wood: limbs(data, t.wood, t.limbs, t.h, head.scale) };
  return out;
}
function boughs(d: Int16Array, at: number, n: number, hang: Hang[], half: number, scale: number): THREE.BufferGeometry {
  const pos = new Float32Array(n * 27), nor = new Float32Array(n * 27), uvs = new Float32Array(n * 18), open = new Float32Array(n * 9), index = new Uint16Array(n * 24), root = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const o = at + i * EACH, f = (k: number) => d[o + k] / scale, L = f(9), [pic, fold, bend] = hang[d[o + 10]], c = Math.cos(fold), s = Math.sin(fold); root.set(f(0), f(1), f(2)); dir.set(f(3), f(4), f(5)); side.set(f(6), f(7), f(8)); up.crossVectors(dir, side);
    for (let k = 0; k < 9; k++) {
      const u = ((k / 3) | 0) / 2, v = (k % 3) - 1, y = v * half, e = i * 9 + k; p.copy(root).addScaledVector(dir, u * L).addScaledVector(side, y * c * L).addScaledVector(up, (-Math.abs(y) * s - bend * u * u) * L); p.toArray(pos, e * 3);
      // half the bough's own surface, half the crown's, so a tree is lit as one body with some life in it
      q.set(p.x, p.y, 0); const r = q.length(); q.multiplyScalar(Math.min(1, r * 12) / Math.max(1e-6, r)); q.z = 0.35; q.normalize().addScaledVector(up, c * 0.7).addScaledVector(side, v * s * 0.7).normalize(); q.toArray(nor, e * 3);
      uvs[e * 2] = (pic & 1) * 0.5 + 0.002 + u * 0.496; uvs[e * 2 + 1] = (pic >> 1) * 0.5 + 0.002 + (v * 0.5 + 0.5) * 0.496; open[e] = f(11 + k);
    }
    for (let k = 0; k < 4; k++) { const b = i * 9 + (k >> 1) * 3 + (k & 1); index.set([b, b + 3, b + 1, b + 1, b + 3, b + 4], i * 24 + k * 6); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setAttribute('open', new THREE.BufferAttribute(open, 1)); g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
}
/** Bark repeats about every metre and a quarter. */
const BARK = 1.25;
function limbs(d: Int16Array, at: number, counts: number[], h: number, scale: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], index: number[] = [], P = (o: number) => new THREE.Vector3(d[o] / scale, d[o + 1] / scale, d[o + 2] / scale), t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(); let o = at;
  for (const K of counts) {
    const thick = (d[o + 3] / scale) * h, sides = thick > 0.12 ? 10 : thick > 0.045 ? 6 : 4, round = Math.max(1, Math.round((thick * 6.28) / BARK)), first = pos.length / 3; let along = 0;
    for (let k = 0; k < K; k++) {
      const p = P(o + k * 4), r = d[o + k * 4 + 3] / scale; t.copy(P(o + Math.min(K - 1, k + 1) * 4)).sub(P(o + Math.max(0, k - 1) * 4)).normalize(); a.set(Math.abs(t.z) > 0.9 ? 1 : 0, 0, Math.abs(t.z) > 0.9 ? 0 : 1).cross(t).normalize(); b.crossVectors(t, a); if (k) along += p.distanceTo(P(o + (k - 1) * 4)) * h;
      for (let s = 0; s <= sides; s++) { const w = (s / sides) * Math.PI * 2, x = Math.cos(w), y = Math.sin(w), nx = a.x * x + b.x * y, ny = a.y * x + b.y * y, nz = a.z * x + b.z * y; pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r - (at === o && !k ? 0.01 : 0)); nor.push(nx, ny, nz); uvs.push((s / sides) * round, along / BARK); }
      if (k) for (let s = 0; s < sides; s++) { const q = first + (k - 1) * (sides + 1) + s; index.push(q, q + 1, q + sides + 2, q, q + sides + 2, q + sides + 1); }
    }
    o += K * 4;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index); return g;
}

/** Which plants stand at the edge of a wood or alone: a third of the way round them no neighbour takes the light, so their leaves reach the ground. */
export function edges(plants: Pick<Plant, 'x' | 'y' | 'h'>[], reach = 9): Uint8Array {
  const at = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor(x / reach) * 8192 + Math.floor(y / reach), out = new Uint8Array(plants.length); plants.forEach((p, i) => { if (p.h < 4) return; const k = key(p.x, p.y), l = at.get(k); if (l) l.push(i); else at.set(k, [i]); });
  plants.forEach((p, i) => {
    let taken = 0; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const j of at.get(key(p.x + u * reach, p.y + v * reach)) ?? []) { const q = plants[j], x = q.x - p.x, y = q.y - p.y; if (j === i || q.h < p.h * 0.5 || x * x + y * y > reach * reach) continue; const s = Math.floor(((Math.atan2(y, x) / (Math.PI * 2) + 1) * 9) % 9); taken |= 1 << s; }
    for (let s = 0; s < 9; s++) if (!(taken & ((1 << s) | (1 << (s + 1) % 9) | (1 << (s + 2) % 9)))) { out[i] = 1; break; }
  });
  return out;
}

export interface Cut { name: TreeName; /** Height and scale across in metres */ h: number; w: number }
/** Which tree stands in for a plant and how it is stretched to the measured height and crown. `open` is the edge of a wood; `a` and `b` are two dice. */
export function choose(p: Pick<Plant, 'h' | 'r' | 'kind'>, wide: (n: TreeName) => number, open: boolean, a: number, b: number): Cut {
  const { h, r } = p, fit = (name: TreeName, across: number, least: number, most: number) => ({ name, h, w: Math.max(least, Math.min(most, across / wide(name) / h)) * h });
  if (p.kind === 'bush') return { ...fit(b < 0.5 ? 'bushA' : 'bushB', r * 2.4, 0.5, 1.6), h: h * 1.1 };
  if (p.kind === 'conifer') return { name: h < 12 ? 'spruceC' : open || r > usual(h) * 1.15 || b > 0.75 ? 'spruceB' : 'spruceA', h, w: h * (0.95 + a * 0.3) * slim(h, r) };
  if (h < 10.5) return fit('beechC', r * 2.2, 0.75, 1.35); return (2 * r) / h < 0.6 && !open ? fit('beechA', r * 2.2, 0.85, 1.35) : fit('beechB', r * 2.2, 0.75, 1.6);
}

/** Light for leaves: some of the sun comes through from behind, and little of the sky mirrors in them because the crown hides it. */
class LeafLight extends THREE.PhysicalLightingModel {
  constructor(private through: [number, number, number]) { super(); }
  direct(d: any, b: any) {
    super.direct(d, b); const facing = normalView.dot(d.lightDirection) as any, toward = (positionViewDirection as any).dot(d.lightDirection).negate().clamp(); // brightest when looking towards the sun
    d.reflectedLight.directDiffuse.addAssign(d.lightColor.mul(diffuseContribution).mul(vec3(...this.through)).mul(facing.negate().clamp().mul(0.6).add(0.12).add(toward.pow(3).mul(0.5))).div(Math.PI));
  }
}
/** Lets light through a material made of leaves. `through` is what passes, as a share of what they send back, for red, green and blue. */
export function translucent<T extends THREE.MeshStandardNodeMaterial>(m: T, through: [number, number, number]): T {
  const q = m as any; q.setupLightingModel = () => new LeafLight(through); q.setupSpecular = () => { const f = vec3(0.012); specularColor.assign(f); specularColorBlended.assign(f); specularF90.assign(0.25); }; return m;
}
