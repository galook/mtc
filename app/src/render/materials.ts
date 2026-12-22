import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, float, Fn, fract, length, max, min, mix, normalMap, positionGeometry, positionView, positionWorld, smoothstep, step, texture, time, uniform, uniformArray, uv, vec2, vec3, vec4, normalWorldGeometry, sin, exp, dot, floor } from 'three/tsl';
import type { Material } from '../physics/conditions';
import { scan, stack, type Scan, type ScanStack } from './assets';
import * as tex from './textures';

/** Values the conditions editor changes while the scene is running. */
export const U = { water: uniform(0), wet: uniform(0), wind: uniform(new THREE.Vector2()), rain: uniform(0), patches: uniformArray(Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -1, -1)), 'vec4'), kinds: uniformArray([0, 0, 0, 0, 0, 0], 'float'), tone: uniform(new THREE.Color(0.12, 0.12, 0.12)), /** Towards the sun, in world axes */ sun: uniform(new THREE.Vector3(0, 1, 0)) };
export type Lib = Awaited<ReturnType<typeof makeLib>>;
export async function makeLib() { const [asphalt, cracked, setts, ground] = await Promise.all([scan('asphalt'), scan('cracked'), scan('setts'), stack(['turf', 'meadow', 'gravel', 'litter', 'rock'])]); return { asphalt, cracked, setts, ground, concrete: tex.concrete(), clouds: tex.clouds() }; }

type V3 = ReturnType<typeof vec3>; type V2 = ReturnType<typeof vec2>; type F = ReturnType<typeof float>;
const CHROMA = vec3(0.3, 0.55, 0.15);
/** The haze below the plane turns what grows there teal in the photo. Leaves send back little blue and some red. */
const leafy = (c: any) => vec3(max(c.r, c.g.mul(0.8)), c.g, min(c.b, c.g.mul(0.58)));
/** One layer of the ground scans as a multiplier that averages one, and its normal with height in blue. */
function layerOf(g: ScanStack, name: string) { const l = g.layer[name], at = (p: V2, k = 1) => (p as any).div(l.size * k); return { /* mostly light and dark: a scan's own reds and blues, laid over the photo, show as pink and violet specks */ tint: (p: V2, k = 1) => { const t = (texture(g.color, at(p, k)) as any).depth(l.at).rgb.div(vec3(...l.mean)); return mix(vec3(dot(t, CHROMA)), t, 0.18) as unknown as V3; }, plain: (p: V2, k = 1) => (texture(g.color, at(p, k)) as any).depth(l.at).rgb as V3, bump: (p: V2, k = 1) => (texture(g.normal, at(p, k)) as any).depth(l.at).rgb as V3 }; }

/** Terrain: aerial photo for colour, scanned turf, gravel, leaf litter and rock for what the photo cannot resolve. */
export function groundMaterial(lib: Lib, photo: THREE.Texture, o: { detail: boolean; mask?: THREE.Texture; /** Red where the ground is paved, green where something grows */ kinds?: THREE.Texture }): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 }), p = positionGeometry.xy as unknown as V2, far = positionView.z.negate(), c0 = texture(photo, uv()).rgb;
  if (!o.detail) { m.colorNode = Fn(() => { const c = max(c0, vec3(0.012, 0.014, 0.008)).toVar(); c.assign(mix(c, leafy(c), smoothstep(0.09, 0.03, dot(c, CHROMA)).mul(0.75))); /* woods, dark and blue in the photo */ return vec4(mix(c, vec3(dot(c, CHROMA)), 0.08).mul(U.wet.mul(-0.3).add(1)), 1); })(); m.roughnessNode = float(0.96).sub(U.wet.mul(0.35)); return m; }
  const cl = texture(lib.clouds, p.div(37)), c2 = texture(lib.clouds, p.div(5.3)), turf = layerOf(lib.ground, 'turf'), mead = layerOf(lib.ground, 'meadow'), grav = layerOf(lib.ground, 'gravel'), lit = layerOf(lib.ground, 'litter'), rock = layerOf(lib.ground, 'rock');
  const q = vec2(p.x.mul(0.83).sub(p.y.mul(0.55)), p.x.mul(0.55).add(p.y.mul(0.83))) as unknown as V2, wall = vec2(p.x.add(p.y), positionGeometry.z.mul(1.2)) as unknown as V2;
  // what covers the ground here: green in the photo, under trees, or too steep for soil
  const what = o.kinds ? texture(o.kinds, uv()) : null, hard = (what ? smoothstep(0.35, 0.65, what.r) : float(0)) as F, veg = max(smoothstep(-0.012, 0.012, c0.g.sub(max(c0.r, c0.b)).add(c2.a.sub(0.5).mul(0.02))), what ? what.g.mul(0.9) : float(0)).mul(hard.oneMinus()), wood = o.mask ? smoothstep(0.25, 0.75, texture(o.mask, uv()).r.add(c2.r.sub(0.5).mul(0.5))) : float(0), steep = smoothstep(0.7, 0.5, normalWorldGeometry.y.add(c2.g.sub(0.5).mul(0.16))), pick = smoothstep(0.38, 0.62, cl.r);
  m.colorNode = Fn(() => {
    const c = max(c0, vec3(0.012, 0.014, 0.008)).toVar(), lum = dot(c, CHROMA).toVar(); /* the photo burns out on pale stone, which no dry ground is */ const calm = float(1).div(max(lum.sub(0.2), 0).mul(2.6).add(1)); c.mulAssign(calm); lum.mulAssign(calm); c.assign(mix(c, vec3(lum), 0.08)); c.assign(mix(c, leafy(c), veg.mul(0.65)));
    const green = mix(turf.tint(p), mead.tint(p), pick).mul(mix(vec3(1), mead.tint(q, 4.7), 0.45)), bare = grav.tint(p).mul(mix(vec3(1), grav.tint(q, 5.9), 0.4)), k = mix(mix(bare, green, veg), vec3(dot(grav.tint(p), CHROMA)).mul(0.6).add(0.4), hard);
    const hue = mix(vec3(1), mix(vec3(1.06, 1, 0.9), vec3(0.95, 1.04, 0.86), cl.a), veg.mul(0.6)); c.assign(c.mul(k).mul(hue).mul(cl.g.mul(0.35).add(0.825)));
    // a photo from above shows the crowns, not the floor beneath them
    c.assign(mix(c, lit.plain(p).mul(1.15).mul(lit.tint(q, 3.1).mul(0.4).add(0.6)), wood.mul(hard.mul(-0.85).add(1)).mul(0.9)));
    const grey = vec3(dot(rock.tint(wall), CHROMA)).mul(mix(vec3(1), rock.tint(wall, 4.3), 0.5)); c.assign(mix(c, vec3(lum.mul(0.5).add(0.09)).mul(vec3(1.05, 1, 0.94)).mul(grey), steep.mul(0.92)));
    return vec4(c.mul(U.wet.mul(-0.38).add(1)), 1);
  })();
  m.roughnessNode = float(0.96).sub(U.wet.mul(0.35));
  m.normalNode = normalMap(Fn(() => { const n = mix(grav.bump(p), mix(turf.bump(p), mead.bump(p), pick), veg).toVar(); n.assign(mix(n, lit.bump(p), wood)); n.assign(mix(n, vec3(0.5, 0.5, 0.5), hard.mul(0.55))); n.assign(mix(n, rock.bump(wall), steep)); return vec3(n.xy, 1); })(), vec2(smoothstep(140, 4, far).mul(1.0))); return m;
}

/** Paved surface in road coordinates: uv.x is distance along the road, uv.y the offset to the left. */
export function roadMaterial(lib: Lib, kind: Material, o: { centre: boolean; edge: boolean; main: boolean }): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 }), sett = kind === 'sett', slab = kind === 'concrete', loose = kind === 'gravel', stone = layerOf(lib.ground, 'gravel');
  const s = uv().x, d = uv().y, hw = attribute<'float'>('hw', 'float'), a = abs(d), far = positionView.z.negate(), near = smoothstep(90, 6, far);
  const P = vec2(s, d) as unknown as V2, cl = texture(lib.clouds, P.div(vec2(31, 17))), c2 = texture(lib.clouds, P.div(6.3)), gv = vec4(float(0.5), dot(stone.tint(P), CHROMA).mul(0.5), float(0.5), stone.bump(P).b);
  // scanned paving at its true size: colour as a multiplier averaging one, normal in road axes, height in blue
  const grab = (q: Scan, at: V2, turn: (n: V3) => V3 = (n) => n) => ({ c: texture(q.color, at).rgb.div(vec3(...q.mean)) as unknown as V3, n: turn(texture(q.normal, at).rgb as unknown as V3) }), blend = (a: { c: V3; n: V3 }, b: { c: V3; n: V3 }, k: F) => ({ c: mix(a.c, b.c, k) as unknown as V3, n: mix(a.n, b.n, k) as unknown as V3 });
  const T = (() => {
    if (slab) return { c: texture(lib.concrete.color, P.div(1.2)).rgb.div(0.3) as unknown as V3, n: vec3(texture(lib.concrete.normal, P.div(1.2)).xy, 0.5) as unknown as V3 };
    if (sett) return grab(lib.setts, vec2(d, s).div(lib.setts.size) as unknown as V2, (n) => vec3(n.g, n.r, n.b) as unknown as V3);
    // two copies, one turned a quarter, swapped in large patches so the repeat never lines up; old cracked paving in places
    const A = lib.asphalt, K = lib.cracked, a1 = grab(A, P.div(A.size) as unknown as V2), a2 = grab(A, vec2(d, s.negate()).div(A.size).add(vec2(0.37, 0.61)) as unknown as V2, (n) => vec3(n.g.oneMinus(), n.r, n.b) as unknown as V3), old = grab(K, vec2(d, s).div(K.size).add(vec2(0.2, 0)) as unknown as V2, (n) => vec3(n.g, n.r, n.b) as unknown as V3);
    return blend(blend(a1, a2, smoothstep(0.42, 0.58, cl.g) as unknown as F), old, smoothstep(0.5, 0.62, cl.r) as unknown as F);
  })();
  // polished wheel paths, one pair per lane
  const lane = abs(a.sub(hw.mul(0.5))), track = exp(lane.sub(0.72).pow(2).div(-0.075)).mul(kind === 'sett' || loose ? 0 : 1), oil = exp(lane.pow(2).div(-0.11)).mul(kind === 'sett' || loose ? 0 : 1);
  const dirt = smoothstep(0.55, 0.0, hw.sub(a).sub(c2.g.mul(0.5).sub(0.12))).toVar();
  // loose material, oil and standing water the user placed
  const spots = Fn(() => { const r = vec4(0).toVar(); for (let i = 0; i < 6; i++) { const q = U.patches.element(i) as unknown as ReturnType<typeof vec4>, k = U.kinds.element(i) as unknown as ReturnType<typeof float>, on = step(0, q.z), e = length(vec2(s.sub(q.x).div(max(q.z, 0.01)), d.sub(q.y).div(max(q.w, 0.01)))), v = smoothstep(1.08, 0.8, e.add(c2.a.sub(0.5).mul(0.5))).mul(on); r.x.assign(max(r.x, v.mul(step(abs(k.sub(1)), 0.5)))); r.y.assign(max(r.y, v.mul(step(abs(k.sub(2)), 0.5)))); r.z.assign(max(r.z, v.mul(step(abs(k.sub(3)), 0.5)))); r.w.assign(max(r.w, v.mul(step(abs(k.sub(4)), 0.5)))); } return r; })().toVar();
  const stones = smoothstep(0.35, 0.62, gv.g.add(spots.x.mul(0.5)).sub(0.25)).mul(spots.x), grit = max(stones, dirt.mul(smoothstep(0.42, 0.66, gv.g)).mul(loose ? 0 : 0.8));
  // water: a film everywhere, collecting where the noise says the road dips
  const dip = cl.g.mul(0.6).add(c2.r.mul(0.4)), wet = clamp(U.wet.add(spots.w), 0, 1), depth = clamp(max(U.water.mul(0.42).add(dip.sub(0.64).mul(2.6)), spots.w.mul(1.6)).mul(wet).sub(T.n.b.mul(0.22)), 0, 1).toVar(), puddle = smoothstep(0.08, 0.7, depth);
  const cMark = o.centre ? smoothstep(0.075, 0.06, a).mul(step(fract(s.div(9)), 0.3333)) : float(0), eMark = o.edge ? smoothstep(0.075, 0.06, abs(a.sub(hw.sub(0.22)))) : float(0), paint = max(cMark, eMark).mul(smoothstep(0.2, 0.42, c2.a.mul(0.6).add(T.n.b.mul(0.5)).add(0.04))).mul(0.92).toVar();
  m.colorNode = Fn(() => {
    const c = T.c.mul((sett ? vec3(0.15, 0.143, 0.132) : slab ? vec3(0.3) : U.tone) as unknown as V3).toVar(); if (loose) c.assign(vec3(0.21, 0.19, 0.155).mul(gv.g.mul(1.7).add(0.15)));
    c.mulAssign(cl.r.mul(0.36).add(0.82)); c.mulAssign(track.mul(0.13).add(1)); c.mulAssign(oil.mul(cl.a.mul(-0.32)).add(1));
    c.assign(mix(c, vec3(0.55, 0.55, 0.52), paint)); c.assign(mix(c, vec3(0.2, 0.175, 0.135).mul(gv.g.mul(1.6).add(0.2)), grit)); c.assign(mix(c, vec3(0.24, 0.24, 0.25).mul(gv.g.mul(0.6).add(0.3)), spots.z)); c.assign(mix(c, vec3(0.008, 0.009, 0.012), spots.y.mul(0.85)));
    return vec4(c.mul(mix(float(1), float(0.5), wet)).mul(mix(float(1), float(0.72), puddle)), 1);
  })();
  m.roughnessNode = Fn(() => { const r = float(sett ? 0.86 : 0.95).sub(T.n.b.mul(sett ? 0.26 : 0.12)).sub(track.mul(0.08)).toVar(); r.assign(mix(r, 0.55, paint)); r.assign(mix(r, 0.93, grit)); r.assign(mix(r, r.mul(0.42), wet.mul(grit.oneMinus()))); r.assign(mix(r, 0.16, spots.y)); return mix(r, U.rain.mul(0.14).add(0.04), puddle); })();
  // raindrops: short-lived rings spreading from random spots, two sizes on top of each other
  const ring = (cell: number, seed: number) => { const q = (vec2(s, d) as any).div(cell), id = floor(q).add(seed) as any, h0 = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5)) as any, cyc = time.mul(1.5).add(h0) as any, age = fract(cyc) as any, n = floor(cyc).mul(17.3) as any, c = vec2(fract(sin(dot(id, vec2(269.5, 183.3)).add(n)).mul(43758.5)), fract(sin(dot(id, vec2(419.2, 371.9)).add(n)).mul(43758.5))).sub(0.5).mul(0.5), v = fract(q).sub(0.5).sub(c) as any, r = v.length().max(0.001), e = r.sub(age.mul(0.42)) as any; return v.div(r).mul(sin(e.mul(70))).mul(smoothstep(0.09, 0, e.abs())).mul(age.oneMinus()) as any; };
  const ripple = (ring(0.16, 0).add(ring(0.27, 31)) as any).mul(0.22).mul(U.rain).mul(puddle);
  const flat = vec3(0.5, 0.5, 1), nn = mix(vec3(mix(T.n, stone.bump(P), grit).xy, 1), flat, max(puddle, max(paint.mul(0.55), spots.y.mul(0.8)))).add(vec3(ripple, 0)); m.normalNode = normalMap(nn, vec2(near.mul(sett ? 1.2 : 1)));
  void min; void positionWorld; return m;
}
export function patchKind(m: Material | 'water') { return m === 'gravel' ? 1 : m === 'oil' ? 2 : m === 'grass' ? 3 : 4; }
