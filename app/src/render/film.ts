import * as THREE from 'three/webgpu';
import type { Conditions } from '../physics/conditions';
import { plate } from './finish';
import { treeKit } from './plants';
import type { View } from './view';

/** What the exporter needs from the running app. `at` shows the ride at a moment, `dt` seconds after the one before. */
export interface FilmSource { view: View; rig: THREE.Object3D; conditions: Conditions; at: (t: number, dt: number) => void; end: number }
export interface FilmOptions { name?: string; fps?: number; from?: number; to?: number }

/**
 * Hands the ride on screen, with its camera, surroundings and light, to Blender. The file is a line of JSON
 * describing the parts, followed by their numbers; lengths are in metres and z points up, as in Blender.
 */
export async function film(s: FilmSource, o: FilmOptions = {}): Promise<{ file: string; bytes: number; frames: number }> {
  const fps = o.fps ?? 30, from = o.from ?? 0, to = Math.min(o.to ?? s.end, s.end), n = Math.max(1, Math.round((to - from) * fps)), root = s.view.root, parts: ArrayBuffer[] = []; let size = 0; root.updateMatrixWorld(true);
  const put = (a: ArrayBufferView | null | undefined) => { if (!a) return null; const b = a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength) as ArrayBuffer, r = [size, b.byteLength]; parts.push(b); size += b.byteLength; return r; };
  const f32 = (a: any) => { if (!a) return null; if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) return a.array as Float32Array; const r = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) r[i * a.itemSize + k] = a.getComponent(i, k); return r; }, index = (g: THREE.BufferGeometry) => (g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i));
  const picture = async (c: any, type = 'image/jpeg') => { if (!c) return null; const k = new OffscreenCanvas(c.width, c.height); k.getContext('2d')!.drawImage(c, 0, 0); return put(new Uint8Array(await (await k.convertToBlob({ type, quality: 0.95 })).arrayBuffer())); };
  const inv = root.matrixWorld.clone().invert(), here = (m: THREE.Matrix4) => [...inv.clone().multiply(m).elements], shape = (g: THREE.BufferGeometry) => ({ pos: put(f32(g.attributes.position)), uv: put(f32(g.attributes.uv)), hw: put(f32(g.attributes.hw)), color: put(f32(g.attributes.color)), colorSize: g.attributes.color?.itemSize ?? 0, index: put(index(g)) });
  const look = (m: any) => ({ name: m.name ?? '', color: m.color?.toArray() ?? [0.5, 0.5, 0.5], rough: m.roughness ?? 0.8, metal: m.metalness ?? 0, glow: m.emissive ? m.emissive.toArray().map((v: number) => v * (m.emissiveIntensity ?? 1)) : [0, 0, 0], opacity: m.opacity ?? 1 });

  // surroundings
  const still: any[] = []; for (const { mesh, kind } of s.view.pieces()) { const im = (mesh as any).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null, map = (mesh.material as any).map?.image; still.push({ kind, ...shape(mesh.geometry), matrix: here(mesh.matrixWorld), many: im ? put((im.instanceMatrix.array as Float32Array).slice(0, im.count * 16)) : null, tint: im?.instanceColor ? put((im.instanceColor.array as Float32Array).slice(0, im.count * 3)) : null, mat: look(mesh.material), map: kind === 'prop' && map ? await picture(map, 'image/png') : null, repeat: (mesh.material as any).map?.repeat?.toArray() ?? [1, 1] }); }
  const place = s.view.place!, photos = [await picture(place.near.canvas), await picture(place.mid.canvas), await picture(place.far.canvas)], kit = treeKit(), trees = kit ? Object.fromEntries(Object.entries(kit).map(([k, l]) => [k, l.map((t) => ({ leaves: shape(t.leaves), wood: shape(t.wood) }))])) : {}, P = s.view.plants, plants = new Float32Array(P.length * 6); P.forEach((p, i) => plants.set([p.x, p.y, s.view.ground.height(p.x, p.y) - 0.1, p.h, p.r, p.kind === 'conifer' ? 0 : p.kind === 'broadleaf' ? 1 : 2], i * 6));

  // bike and rider: shapes once, then a matrix per part and bone for every frame
  const solid: THREE.Mesh[] = [], skinned: THREE.SkinnedMesh[] = []; s.rig.traverse((m: any) => { if (m.isSkinnedMesh) skinned.push(m); else if (m.isMesh) solid.push(m); });
  const bike = solid.map((m) => ({ ...shape(m.geometry), mat: look(m.material), name: m.name })), rider = skinned.map((m) => ({ ...shape(m.geometry), mat: look(m.material), name: m.name, bone: put(Uint16Array.from(m.geometry.attributes.skinIndex.array)), weight: put(f32(m.geometry.attributes.skinWeight)), bones: m.skeleton.bones.length }));
  const B = skinned.reduce((a, m) => a + m.skeleton.bones.length, 0), stride = 17 + solid.length * 16 + B * 16, move = new Float32Array(n * stride), T = new THREE.Matrix4(); for (let i = 45; i > 0; i--) s.at(from, 1 / 30); // let the camera settle
  for (let f = 0; f < n; f++) { s.at(from + f / fps, 1 / fps); root.updateMatrixWorld(true); s.view.cam.updateMatrixWorld(true); let w = f * stride; move.set(here(s.view.cam.matrixWorld), w); move[w + 16] = s.view.cam.fov; w += 17; for (const m of solid) { move.set(here(m.matrixWorld), w); w += 16; } for (const m of skinned) m.skeleton.bones.forEach((b, i) => { move.set(T.multiplyMatrices(b.matrixWorld, m.skeleton.boneInverses[i]).premultiply(inv).elements, w); w += 16; }); if (f % 20 === 19) await new Promise((r) => setTimeout(r)); }
  const d = s.view.air.dir, head = { version: 1, fps, frames: n, stride, aspect: s.view.cam.aspect, sun: [d.x, -d.z, d.y], conditions: { hour: s.conditions.hour, water: s.conditions.water, fog: s.conditions.fog, surface: s.conditions.surface }, tone: [0, 0, 0], credit: place.credit, plate: await picture(plate().image, 'image/png'), still, photos, trees, plants: put(plants), bike, rider, move: put(move) }; head.tone = s.view.tone;
  const name = (o.name ?? `ride-${place.frame.lat.toFixed(4)}-${place.frame.lon.toFixed(4)}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), text = new TextEncoder().encode(JSON.stringify(head) + '\n'), r = await fetch(`/film?name=${name}`, { method: 'POST', body: new Blob([new Uint8Array(new Uint32Array([text.length]).buffer), text, ...parts]) }); if (!r.ok) throw new Error(await r.text()); return { ...(await r.json()), frames: n };
}
