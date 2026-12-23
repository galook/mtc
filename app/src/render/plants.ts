import * as THREE from 'three/webgpu';
import { atan, attribute, cameraPosition, cos, deltaTime, dFdx, dFdy, float, Fn, fract, frameId, floor, hash, instanceIndex, log2, max, mix, normalLocal, normalMap, normalWorld, positionGeometry, positionLocal, positionPrevious, positionView, positionWorld, screenCoordinate, sin, smoothstep, texture, time, transformNormalToView, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { BUILT, GREEN, LOOSE, OPEN, PAVED, RAIL, ROAD, WATER, type Cover as Kinds } from '../world/cover';
import type { Ground } from '../world/ground';
import type { Place } from '../world/place';
import { NEAR } from '../world/place';
import { usual } from '../world/crowns';
import type { FarTree } from '../world/slopes';
import type { Plant } from '../world/vegetation';
import type { Foliage, Pair } from './assets';
import { U } from './materials';
import { choose, edges, translucent, type Cut, type Tree, type TreeName } from './trees';
import { detail } from '../quality';
import * as tex from './textures';

interface Parts { p: number[]; n: number[]; uv: number[]; i: number[]; /** Openness to the sky, 0 deep inside the crown */ o: number[] }
const parts = (): Parts => ({ p: [], n: [], uv: [], i: [], o: [] });
function toGeo(a: Parts) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(a.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2)); if (a.o.length) g.setAttribute('open', new THREE.Float32BufferAttribute(a.o, 1)); g.setIndex(a.i); return g; }
/** Bends a unit-height plant in the wind. `positionLocal` already holds the placed instance here, so the height along the plant has to come from the geometry; `tall` is a typical height in metres. */
function swayed(amount: number, tall: number, power = 2) {
  return Fn((_: any, b: any) => {
    const k = positionGeometry.z.max(0).pow(power).mul(amount * tall) as any, ph = hash(instanceIndex).mul(6.28), bent = (t: any) => { const g = sin(t.mul(1.3).add(ph)).mul(0.55).add(sin(t.mul(3.7).add(ph.mul(2.3))).mul(0.3)).add(0.7) as any; return vec3(U.wind as any, 0).mul(k.mul(g)); };
    // Where it was a picture ago. Without this the whole bend counts as movement since then, and leaves smear even in a paused picture.
    if (b.needsPreviousData?.()) (positionPrevious as any).addAssign(bent(time.sub(deltaTime)));
    return vec3(positionLocal.add(bent(time)) as any);
  })();
}
/** How much sharper than usual foliage pictures are sampled; the antialiasing over time smooths out the sparkle */
const CRISP = 1.3;
/** Averaged alpha thins leaves out with distance; push it back up as smaller mips are used. */
const firm = (a: any, size: any) => { const q = uv().mul(size) as any, l = max(dFdx(q).length(), dFdy(q).length()); return a.mul(max(log2(max(l, 0.001)).sub(CRISP), 0).mul(0.22).add(1)); };
/** Tilts the crown's soft surface direction by the baked direction of the single leaf or needle, so each one catches light its own way. */
const leafy3 = (t: THREE.Texture, k: number) => Fn(() => { const N = transformNormalToView(normalLocal).toVar() as any, p0 = dFdx(positionView) as any, p1 = dFdy(positionView) as any, a = dFdx(uv()) as any, b = dFdy(uv()) as any, x1 = p1.cross(N), x0 = N.cross(p0), T = x1.mul(a.x).add(x0.mul(b.x)) as any, B = x1.mul(a.y).add(x0.mul(b.y)) as any, s = max(T.dot(T), B.dot(B)).max(1e-20).inverseSqrt().mul((p0.cross(p1) as any).dot(N).greaterThan(0).select(float(1), float(-1))), n = (texture(t, uv()) as any).bias(float(-CRISP)).rgb.mul(2).sub(1); return N.mul(n.z.max(0.15)).add(T.mul(s).mul(n.x).add(B.mul(s).mul(n.y)).mul(k)).normalize(); })();
/** Autumn-to-spring spread between plants, and rain darkening. */
const vary = (c: any, v: any, v2: any) => c.mul(v.mul(0.4).add(0.8)).mul(mix(vec3(1), vec3(1.14, 1.02, 0.8), v2.mul(v2).mul(0.5))).mul(U.wet.mul(-0.2).add(1));
/** What sunlight keeps on its way through a leaf, as a share of what the leaf sends back */
const THROUGH: Record<'needle' | 'leaf', [number, number, number]> = { needle: [0.35, 0.38, 0.2], leaf: [1.15, 1.1, 0.55] };
function leafMaterial(f: Pair, gain: [number, number, number], through: [number, number, number], sway: number, tall: number) {
  const m = translucent(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }), through), map = f.color, t = (texture(map, uv()) as any).bias(float(-CRISP)), v = varying(hash(instanceIndex.add(7))), v2 = varying(hash(instanceIndex.add(91))), sky = smoothstep(0, 0.95, attribute<'float'>('open', 'float')).mul(0.75).add(0.25) as any;
  /* the crown hides most of the sky from its inside, while the sun has its shadow maps */ m.aoNode = sky; m.colorNode = Fn(() => vec4(vary(t.rgb.mul(vec3(...gain)).mul(sky.sqrt()), v, v2), firm(t.a, (map.image as ImageBitmap).width)))(); m.alphaTest = 0.36; m.normalNode = leafy3(f.normal, 0.9) as any; m.positionNode = swayed(sway, tall);
  /* a leaf in the light from behind must not count as standing in its own shade */ (m as any).receivedShadowPositionNode = positionWorld.add(U.sun.mul(0.25)); return m;
}

const Q = new THREE.Quaternion(), AX = new THREE.Vector3(0, 0, 1), S = new THREE.Vector3(), V = new THREE.Vector3(), MT = new THREE.Matrix4(), COL = new THREE.Color();
interface Spot { x: number; y: number; z: number; h: number; w: number; a: number; /** Metres to the ridden road, for stones */ off?: number; c?: [number, number, number]; /** Row of the picture sheet */ row?: number }
function instanced(g: THREE.BufferGeometry, m: THREE.Material, at: Spot[], shadow: boolean): THREE.InstancedMesh { const o = new THREE.InstancedMesh(g, m, at.length); at.forEach((t, i) => { MT.compose(V.set(t.x, t.y, t.z), Q.setFromAxisAngle(AX, t.a), S.set(t.w, t.w, t.h)); o.setMatrixAt(i, MT); if (t.c) o.setColorAt(i, COL.setRGB(...t.c)); }); o.castShadow = shadow; o.receiveShadow = true; o.computeBoundingSphere(); return o; }
/** Split into tiles so the camera only draws what it can see. */
function tiled<T extends { x: number; y: number }>(at: T[], size: number): T[][] { const m = new Map<string, T[]>(); for (const t of at) { const k = `${Math.floor(t.x / size)}/${Math.floor(t.y / size)}`; (m.get(k) ?? m.set(k, []).get(k)!).push(t); } return [...m.values()]; }

/**
 * Pictures of whole trees that turn to face the camera, eight sides across and a tree per row. The baked normals let
 * the sun light them like the real thing.
 */
function standIn(f: Pair, rows: number, gain: [number, number, number], through: [number, number, number]): THREE.MeshStandardNodeMaterial {
  const m = translucent(new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide }), through), at = attribute<'vec4'>('iAt', 'vec4') as any, raw = attribute<'vec4'>('iHow', 'vec4') as any, /* the sheet row rides along with the angle */ how = vec4(raw.x, raw.y.mod(10), raw.z, raw.w) as any, line = varying(floor(raw.y.div(10))) as any, eye = vec3(cameraPosition.x, cameraPosition.z.negate(), cameraPosition.y) as any;
  const to = varying(eye.xy.sub(at.xy).normalize()) as any, turn = varying(fract(atan(eye.y.sub(at.y), eye.x.sub(at.x)).sub(how.y).div(6.283185).add(2)).mul(8)) as any, v = varying(how.z) as any, v2 = varying(how.w) as any;
  m.positionNode = Fn((_: any, b: any) => { const c = positionGeometry, s = eye.xy.sub(at.xy).normalize(), k = c.y.mul(c.y).mul(at.w).mul(0.02), ph = how.y, g = sin(time.mul(1.3).add(ph)).mul(0.55).add(0.7), p = vec3(at.x.sub(s.y.mul(c.x).mul(how.x)).add(U.wind.x.mul(k).mul(g)), at.y.add(s.x.mul(c.x).mul(how.x)).add(U.wind.y.mul(k).mul(g)), at.z.add(c.y.mul(at.w))).toVar(); if (b.needsPreviousData?.()) (positionPrevious as any).assign(p); return p; })();
  // near the change from one side to the next each pixel takes one of the two at random, and the antialiasing over time mixes them: half the reading, and sharp in between
  const u = uv() as any, sheet = vec2(u.x.mul(0.98).add(0.01).div(8), u.y.mul(0.99).add(0.005).div(rows)) as any, noise = fract(fract(screenCoordinate.xy.add(float(frameId).mod(64).mul(5.588)).dot(vec2(0.06711056, 0.00583715)) as any).mul(52.9829189)), side = floor(turn).add(smoothstep(0.4, 0.6, fract(turn)).greaterThan(noise).select(float(1), float(0))).mod(8) as any;
  const at8 = sheet.add(vec2(side.div(8), floor(line.add(0.5)).div(rows))), sharp = 2 ** -CRISP, view = (t: THREE.Texture) => (texture(t, at8) as any).grad(dFdx(sheet).mul(sharp), dFdy(sheet).mul(sharp)) as any;
  m.colorNode = Fn(() => { const c = view(f.color), q = u.mul(vec2((f.color.image as ImageBitmap).width / 8, (f.color.image as ImageBitmap).height / rows)), l = max(dFdx(q).length(), dFdy(q).length()); return vec4(vary(c.rgb.mul(vec3(...gain)), v, v2), c.a.mul(max(log2(max(l, 0.001)).sub(CRISP), 0).mul(0.25).add(1))); })(); m.alphaTest = 0.4;
  const facing = Fn(() => { const n = view(f.normal).rgb.mul(2).sub(1).toVar(); return vec3(to.y.negate().mul(n.x).add(to.x.mul(n.z)), to.x.mul(n.x).add(to.y.mul(n.z)), n.y.add(0.25)).normalize(); })() as any; m.normalNode = transformNormalToView(facing);
  // a flat picture turned to the light would throw its shadow across itself: look for shade nearer the sun, or behind the crown when the sun stands behind it, and on the round of the crown rather than on the flat picture, so that shade ends in leaves and not in a straight line
  const front = to.x.mul(U.sun.x).sub(to.y.mul(U.sun.z)) as any, reach = (varying(how.x) as any).min(7).mul(smoothstep(-0.45, 0, front).mul(0.85).sub(0.3)); (m as any).receivedShadowPositionNode = positionWorld.add(U.sun.mul(reach)).add(vec3(facing.x, facing.z, facing.y.negate()).mul((varying(how.x) as any).mul(0.35))); return m;
}
const BOARD = (() => { const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); g.deleteAttribute('normal'); return g; })();
function boards(m: THREE.Material, at: Spot[], shadow: boolean): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), a = new Float32Array(at.length * 4), b = new Float32Array(at.length * 4); g.index = BOARD.index; g.setAttribute('position', BOARD.attributes.position); g.setAttribute('uv', BOARD.attributes.uv); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3)); const box = new THREE.Box3();
  at.forEach((t, i) => { a.set([t.x, t.y, t.z, t.h], i * 4); b.set([t.w, (t.a % 6.2832) + (t.row ?? 0) * 10, (Math.sin(t.x * 127.1 + t.y * 311.7) * 43758.5) % 1 * 0.5 + 0.5, (Math.sin(t.x * 269.5 + t.y * 183.3) * 43758.5) % 1 * 0.5 + 0.5], i * 4); box.expandByPoint(V.set(t.x - t.w / 2, t.y - t.w / 2, t.z)); box.expandByPoint(V.set(t.x + t.w / 2, t.y + t.w / 2, t.z + t.h)); });
  g.setAttribute('iAt', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iHow', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = at.length; g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; return o;
}

/** Rows of the two sheets with pictures of whole trees */
const TALL: TreeName[] = ['spruceA', 'spruceB', 'spruceC', 'beechA', 'beechB'], BROAD: TreeName[] = ['beechC', 'bushA', 'bushB'];
export interface Cover { /** Draws trees too far away to need more than a picture */ distant(trees: FarTree[], wide?: number): THREE.Group; group: THREE.Group; mask: THREE.Texture; count: number; spots: { x: number; y: number; r: number; h: number; /** Only bushes say so: they have leaves down to the ground and no trunk */ kind?: 'bush'; /** Metres from the trunk to the outermost leaves in sixteen steps from the ground up */ crown?: number[] }[]; /** The tree each plant is drawn as, for the film */ drawn: { x: number; y: number; z: number; h: number; w: number; a: number; name: TreeName }[] }
/** Within how many metres of the ridden road a plant gets every leaf */
const CLOSE = { conifer: 19, broadleaf: 17, bush: 15 }, /** From the light the pictures were taken in to the light of a ride */ GAIN: [number, number, number] = [2, 1.78, 1.6];
/** Draws the given plants: full trees near the ridden road, pictures of them further out. */
export function plant(place: Place, gr: Ground, corner: number, plants: Plant[], f: Foliage, r: THREE.WebGPURenderer, kinds?: Kinds): Cover {
  const G = new THREE.Group(), N = 560, half = NEAR, cell = (2 * half) / N, small = new OffscreenCanvas(N, N), sg = small.getContext('2d', { willReadFrequently: true })!; sg.imageSmoothingQuality = 'high'; sg.drawImage(place.near.canvas, 0, 0, N, N); const px = sg.getImageData(0, 0, N, N).data, R = tex.rng(77), mask = new Uint8Array(N * N * 4);
  const at = (x: number, y: number) => { const u = Math.max(0, Math.min(N - 1, ((x + half) / cell) | 0)), v = Math.max(0, Math.min(N - 1, ((half - y) / cell) | 0)); return (v * N + u) * 4; }, lumOf = (i: number) => (px[i] + px[i + 1] + px[i + 2]) / 3;
  const way: [number, number][] = []; for (let i = 0; i < place.road.n; i += 5) way.push([place.road.x[i], place.road.y[i]]); const route = (x: number, y: number) => { let b = 1e9; for (const [p, q] of way) { const d = (x - p) ** 2 + (y - q) ** 2; if (d < b) b = d; } return Math.sqrt(b); };
  const T = f.trees, wide = (n: TreeName) => T[n].wide, near: Partial<Record<TreeName, Spot[]>> = {}, tall: Spot[] = [], broad: Spot[] = [], drawn: Cover['drawn'] = [];
  /** A picture of a tree, in the frame it was taken in */
  const board = (c: Cut, at: { x: number; y: number; z: number; a: number }, l = tall, m = broad) => { const [W, H] = T[c.name].frame, t = { ...at, h: c.h * H, w: c.w * W }, row = TALL.indexOf(c.name); if (row >= 0) l.push({ ...t, row }); else m.push({ ...t, row: BROAD.indexOf(c.name) }); };
  const edge = edges(plants); for (const [i, p] of plants.entries()) {
    const r1 = R(), r2 = R(), a = R() * 6.2832, d = route(p.x, p.y), z = gr.height(p.x, p.y) - (p.kind === 'bush' ? 0.05 * p.h : 0.1); if (p.h > 2.5) { const s = Math.max(1, Math.round(p.r / cell)); for (let v = -s; v <= s; v++) for (let u = -s; u <= s; u++) { const q = at(p.x + u * cell, p.y + v * cell); mask[q] = Math.max(mask[q], 255 - Math.hypot(u, v) * (150 / s)); } }
    const c = choose(p, wide, d < 9 || !!edge[i], r1, r2), t = { x: p.x, y: p.y, z, a }; drawn.push({ ...t, h: c.h, w: c.w, name: c.name });
    /* the trees added between the measured ones are mostly hidden behind them: fewer of those get every leaf */ if (d < (p.source === 'estimated' ? Math.min(CLOSE[p.kind], 12) : CLOSE[p.kind])) (near[c.name] ??= []).push({ ...t, h: c.h, w: c.w }); else board(c, t);
  }
  const bark = (tree: Tree, sway: number, high: number) => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }), c = texture(f.bark.color, uv()).rgb as any; /* spruce bark is a greyer brown than the scan, beech bark smooth and grey */ m.colorNode = tree.conifer ? mix(vec3(c.dot(vec3(0.3, 0.6, 0.1))), c, 0.5).mul(0.62) : vec3(0.118, 0.115, 0.1).mul(c.dot(vec3(0.3, 0.6, 0.1)).div(f.bark.mean[1]).pow(0.7)); m.normalNode = normalMap(texture(f.bark.normal, uv()).rgb.mul(vec3(1, 1, 0)).add(vec3(0, 0, 1)), vec2(tree.conifer ? 1 : 0.35)); m.positionNode = swayed(sway, high); return m; };
  const sway = (n: TreeName): [number, number] => (n.startsWith('bush') ? [0.05, 3] : n.startsWith('beech') ? [0.03, 11] : [0.02, 20]), looks = new Map<string, [THREE.Material, THREE.Material]>(), look2 = (t: Tree) => { const [s, high] = sway(t.name), k = `${t.conifer} ${s}`; return looks.get(k) ?? looks.set(k, [leafMaterial(t.conifer ? f.bough : f.leaves, GAIN, t.conifer ? THROUGH.needle : THROUGH.leaf, s, high), bark(t, s, high)]).get(k)!; };
  for (const [n, l] of Object.entries(near) as [TreeName, Spot[]][]) for (const t of tiled(l, 80)) { const [leaf, wood] = look2(T[n]); G.add(instanced(T[n].leaves, leaf, t, true), instanced(T[n].wood, wood, t, true)); }
  const pictures: [THREE.Material, THREE.Material] = [standIn(f.tall, TALL.length, GAIN, THROUGH.needle), standIn(f.broad, BROAD.length, GAIN, THROUGH.leaf)];
  for (const [i, list] of [tall, broad].entries()) for (const t of tiled(list, 150)) { const c = t.reduce((b, q) => Math.min(b, route(q.x, q.y)), 1e9); G.add(boards(pictures[i], t, c < 90)); }
  const mt = new THREE.DataTexture(mask, N, N, THREE.RGBAFormat); mt.flipY = true; mt.magFilter = mt.minFilter = THREE.LinearFilter; mt.needsUpdate = true;
  G.add(grass(place, gr, corner, f, (x, y) => { const i = at(x, y); return { green: px[i + 1] - Math.max(px[i], px[i + 2]), l: lumOf(i), c: [px[i], px[i + 1], px[i + 2]], m: mask[i] }; }, kinds)); G.add(rocks(gr, corner, place, (x, y) => { const i = at(x, y); return { green: px[i + 1] - Math.max(px[i], px[i + 2]), l: lumOf(i) }; }, kinds));
  const distant = (trees: FarTree[], stretch = 1) => {
    const out = new THREE.Group(), l: Spot[] = [], m: Spot[] = []; for (const t of trees) { const c = choose({ h: t.h, r: usual(t.h), kind: t.cone ? 'conifer' : 'broadleaf' }, wide, false, R(), R()); board({ ...c, w: c.w * stretch }, { x: t.x, y: t.y, z: place.dem.height(t.x, t.y) - 0.3, a: R() * 6.2832 }, l, m); }
    for (const [i, s] of [l, m].entries()) if (s.length) { const o = boards(pictures[i], s, false); o.receiveShadow = false; out.add(o); } return out;
  };
  return { distant, drawn, group: G, mask: mt, count: plants.length, spots: plants.map((p, i) => ({ p, c: drawn[i] })).filter(({ p }) => route(p.x, p.y) < 120).map(({ p, c }) => ({ x: p.x, y: p.y, r: p.r, h: p.h, crown: T[c.name].profile.map((q) => q * c.w), ...(p.kind === 'bush' ? { kind: 'bush' as const } : {}) })) };
}

function grass(place: Place, gr: Ground, corner: number, f: Foliage, look: (x: number, y: number) => { green: number; l: number; c: number[]; m: number }, kinds?: Kinds): THREE.Group {
  const G = new THREE.Group(), r = place.road, R = tex.rng(5), o = parts(), up = new THREE.Vector3(0, 0, 1); for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3, s = new THREE.Vector3(Math.cos(a), Math.sin(a), 0), b = o.p.length / 3; for (const [u, v] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { o.p.push(s.x * u * 0.5, s.y * u * 0.5, v); o.n.push(0, 0, 1); o.uv.push(u * 0.5 + 0.5, v); } o.i.push(b, b + 1, b + 3, b, b + 3, b + 2); void up; }
  const g = toGeo(o), m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85 }), pic = varying(floor(hash(instanceIndex.add(3)).mul(8))) as any, q = uv() as any, t = (texture(f.tufts, vec2(pic.mod(4).add(q.x.mul(0.98).add(0.01)).div(4), floor(pic.div(4)).add(q.y.mul(0.98).add(0.01)).div(2))) as any).bias(float(-CRISP)); m.colorNode = Fn(() => vec4((mix(vec3(t.rgb.dot(vec3(0.3, 0.55, 0.15))), t.rgb, 0.3).div(0.13) as any).mul(mix(float(0.55), float(1.05), smoothstep(0, 0.7, q.y))).mul(U.wet.mul(-0.25).add(1)), firm(t.a, 330).mul(1.1)))(); m.alphaTest = 0.4; m.normalNode = transformNormalToView(normalLocal); m.positionNode = swayed(0.5, 0.25, 1.5);
  const lin = (v: number) => Math.pow(v / 255, 2.2), list: Spot[] = [], i0 = 1, i1 = r.n - 2;
  for (let i = i0; i < i1; i++) { const near = Math.abs(i - corner) < 75 ? 1 : 0.5; for (const sg of [1, -1]) for (let k = 0; k < 400 * near * detail.grass; k++) { const q = R(), e = 0.18 + q * q * q * 26 + q * 0.7, t0 = R(), d = sg * (r.hw[i] + e), x = r.x[i] + (r.x[i + 1] - r.x[i]) * t0 - Math.sin(r.hdg[i]) * d, y = r.y[i] + (r.y[i + 1] - r.y[i]) * t0 + Math.cos(r.hdg[i]) * d; const ed = gr.edge(x, y); if (ed && ed.e < 0.12) continue; if (gr.sideEdge(x, y) < 0.3) continue; const on = kinds?.at(x, y) ?? OPEN, city = kinds?.inTown(x, y) ?? false; if (on === PAVED || on === ROAD || on === BUILT || on === WATER || on === RAIL) continue; const s = look(x, y); let c = s.c, want = 0; if ((s.green > 2 || (s.green > -7 && s.c[1] - s.c[2] > 14)) && s.l > 45) want = 0.92; else if (s.green > -5 && s.l > 40 && s.l < 150) want = 0.35; if (on === GREEN) want = Math.max(want, 0.88); else if (city) continue; else if (on === LOOSE) want *= 0.4; if (e < 1.6 && !city) { want = Math.max(want, 0.4 * Math.min(1, e)); } if (s.m > 120) want *= 0.35; if (R() > want) continue; if (s.green < -2 || s.l < 45) c = [92, 98, 58]; const v = 0.8 + R() * 0.5, h = (0.16 + R() * 0.26) * (e < 0.8 ? 0.6 : 1) * (city ? 0.55 : 1); list.push({ x, y, z: gr.height(x, y) - 0.02, h, w: h * (1.15 + R() * 0.5), a: R() * 6.28, c: ((l) => { const [r, g, b] = c.map(lin); /* less teal, as on the ground around */ return [(r * 0.2 + Math.max(r, g * 0.8) * 0.8) * l, g * l, (b * 0.2 + Math.min(b, g * 0.5) * 0.8) * l]; })((v * 1.6) / (1 + Math.max(0, lin(c[1]) - 0.14) * 4)) }); } }
  for (const t2 of tiled(list, 32)) { const im = instanced(g, m, t2, false); im.name = 'grass'; G.add(im); } return G;
}
/** How finely a stone is modelled, by how many times its own height it lies from the road. Of those far off, only the big ones throw a shadow anybody sees. */
const STONES = [{ detail: 3, shadow: true }, { detail: 2, shadow: true }, { detail: 1, shadow: true }, { detail: 1, shadow: false }];
const lookOf = (t: Spot) => { const far = (t.off ?? 0) / Math.max(0.15, t.h); return STONES[far < 8 ? 0 : far < 25 ? 1 : t.h > 0.4 ? 2 : 3]; };
function rocks(gr: Ground, corner: number, place: Place, look: (x: number, y: number) => { green: number; l: number }, kinds?: Kinds): THREE.Group {
  const G = new THREE.Group(), R = tex.rng(12), r = place.road, list: Spot[] = []; for (let k = 0; k < r.n * 24 && list.length < r.n * 7; k++) { const i = 1 + Math.floor(R() * (r.n - 3)), d = (R() < 0.5 ? 1 : -1) * (r.hw[i] + 1.3 + R() * R() * 70), x = r.x[i] - Math.sin(r.hdg[i]) * d, y = r.y[i] + Math.cos(r.hdg[i]) * d, e = gr.edge(x, y); if (Math.abs(x) > NEAR - 3 || Math.abs(y) > NEAR - 3 || (e && e.e < 1.2) || gr.sideEdge(x, y) < 1) continue; const on = kinds?.at(x, y) ?? OPEN; if ((on !== OPEN && on !== LOOSE) || kinds?.inTown(x, y)) continue; const s = look(x, y); if (s.green > 1 || s.l < 95) { if (R() > 0.03) continue; } const h = 0.1 + R() * R() * R() * 1.3; if ((e && e.e < 0.8 + h * 1.4) || Math.hypot(gr.raster.at(x + 1, y) - gr.raster.at(x - 1, y), gr.raster.at(x, y + 1) - gr.raster.at(x, y - 1)) / 2 > 0.9) continue; list.push({ x, y, z: gr.height(x, y) - h * 0.2, h: h * (0.7 + R() * 0.5), w: h * (1 + R() * 0.8), a: R() * 6.28, off: e ? e.e : Math.abs(d) - r.hw[i] }); }
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93 }), n = varying(normalWorld.y); m.colorNode = Fn(() => { const v = hash(instanceIndex).mul(0.12).add(0.17); return vec4(vec3(v.mul(1.04), v, v.mul(0.93)).mul(n.mul(0.3).add(0.75)).mul(U.wet.mul(-0.4).add(1)), 1); })();
  for (const look of STONES) for (let q = 0; q < 3; q++) { const g = new THREE.IcosahedronGeometry(0.5, look.detail), p = g.attributes.position, S2 = tex.rng(q + 3), off = [S2() * 9, S2() * 9], cuts = Array.from({ length: 11 }, () => new THREE.Vector3(S2() - 0.5, S2() - 0.5, S2() - 0.5).normalize()); for (let i = 0; i < p.count; i++) { V.fromBufferAttribute(p, i); let f = 0.8 + (tex.fbm(V.x * 0.5 + 0.5 + off[0], V.y * 0.5 + V.z * 0.37 + 0.5 + off[1], 4, 4, q) - 0.5) * 0.9; for (const c of cuts) { const k = V.dot(c) * f; if (k > 0.3) f *= 0.3 / k; } V.multiplyScalar(f); p.setXYZ(i, V.x, V.y, V.z); } g.computeVertexNormals(); for (const part of tiled(list.filter((t, i) => i % 3 === q && lookOf(t) === look), 120)) { const im = instanced(g, m, part, look.shadow); im.name = 'rocks'; G.add(im); } } return G;
}
