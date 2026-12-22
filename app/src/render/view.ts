import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { packNormalToRGB, unpackRGBToNormal, renderOutput, float, mix, mrt, normalView, output, pass, sample, smoothstep, uniform, vec3, vec4, velocity, viewportUV, dot, max, clamp } from 'three/tsl';
import type { Conditions, Material } from '../physics/conditions';
import { Ground } from '../world/ground';
import { MID, NEAR, type Place } from '../world/place';
import { placePlants } from '../world/vegetation';
import { groundMaterial, makeLib, patchKind, roadMaterial, U, type Lib } from './materials';
import { foliage, type Foliage } from './assets';
import { plant } from './plants';
import { roadside } from './props';
import { Solids } from '../ride/solids';
import { Atmosphere } from './sky';
import { nearTerrain, ringTerrain, roadRibbon } from './terrain';
import { orthoTexture } from './textures';

/** Owns the renderer, the scene built from a place, and the picture finishing. */
export class View {
  r: THREE.WebGPURenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(52, 1, 0.12, 42000); root = new THREE.Group(); air!: Atmosphere; ground!: Ground; place: Place | null = null;
  private lib!: Lib; private leaves!: Foliage; private post!: THREE.RenderPipeline; private expo = uniform(1); private sat = uniform(1.2); private wb = uniform(new THREE.Vector3(1, 1, 1)); private roadMesh: THREE.Group | null = null; private world: THREE.Group | null = null; private albedo = new THREE.Color(0.1, 0.1, 0.07); csm: CSMShadowNode | null = null; spots: { x: number; y: number; r: number }[] = []; /** What a crash can run into */ solids = new Solids();
  constructor(public canvas: HTMLCanvasElement) { this.r = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); this.root.rotation.x = -Math.PI / 2; this.scene.add(this.root); }
  get gpu() { return (this.r.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'; }
  async init() {
    await this.r.init(); this.r.toneMapping = THREE.NoToneMapping; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; [this.lib, this.leaves] = await Promise.all([makeLib(), foliage()]); this.air = new Atmosphere(this.r, this.scene);
    const L = this.air.sun; L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.camera.near = 1; L.shadow.camera.far = 1600; L.shadow.bias = -0.00012; L.shadow.normalBias = 0.05; this.csm = new CSMShadowNode(L, { cascades: 3, maxFar: 320, mode: 'custom', lightMargin: 260, customSplitsCallback: (_n: number, _a: number, _f: number, o: number[]) => o.push(0.04, 0.2, 1) } as any); this.csm.fade = true; (L.shadow as any).shadowNode = this.csm;
    const p = pass(this.scene, this.cam); const out = mrt({ output, normal: packNormalToRGB(normalView), velocity }); out.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending)); out.setBlendMode('velocity', new THREE.BlendMode(THREE.MaterialBlending)); p.setMRT(out); p.getTexture('normal').type = THREE.UnsignedByteType; const col = p.getTextureNode('output'), dep = p.getTextureNode('depth'), nor = p.getTextureNode('normal'), vel = p.getTextureNode('velocity');
    const occ = ao(dep, sample((uv: any) => unpackRGBToNormal(nor.sample(uv))) as any, this.cam); occ.resolutionScale = 0.5; occ.radius.value = 0.55; occ.samples.value = 12; const lit = vec4(col.rgb.mul(mix(float(1), occ.getTextureNode().r, 0.8)), 1), aa = traa(lit as any, dep, vel, this.cam), glow = bloom(vec4((aa as any).rgb.mul(this.expo), 1) as any, 0.07, 0.6, 1.1); // after exposure, so only what is bright in the picture glows
    const q = viewportUV.sub(0.5), vig = smoothstep(1.05, 0.25, q.length()).mul(0.2).add(0.8), crisp = (sharpen as any)(aa, 0.35), sum = (crisp.rgb as any).mul(this.expo).add(glow.rgb).mul(this.wb).mul(vig) as ReturnType<typeof vec3>, sh = (renderOutput as any)(vec4(max(sum, vec3(0)), 1), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb as ReturnType<typeof vec3>;
    // AgX keeps highlights natural but flat, so add back contrast and colour in display space
    const l0 = dot(sh, vec3(0.3, 0.55, 0.15)), k0 = sh.sub(0.46).mul(1.22).add(0.455), k = mix(sh.mul(0.84).add(0.004), k0, smoothstep(0.08, 0.42, l0)), g = dot(k, vec3(0.25, 0.6, 0.15)); /* less colour in the dark, or shade under a clear sky turns blue */ this.post = new THREE.RenderPipeline(this.r, vec4(clamp(mix(vec3(g), k, mix(float(0.92), this.sat, smoothstep(0.08, 0.45, l0))), vec3(0), vec3(1)), 1)); this.post.outputColorTransform = false;
  }
  size(w: number, h: number, dpr: number) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); (this.csm as any)?.mainFrustum && this.csm!.updateFrustums(); }
  async build(place: Place, c: Conditions, say: (t: string, f: number) => void) {
    const wait = () => new Promise((r) => setTimeout(r)), drop = this.world; if (drop) { this.root.remove(drop); drop.traverse((o: any) => { o.geometry?.dispose(); const m = o.material; if (m) { m.map?.dispose(); m.dispose(); } }); } this.place = place; const W = (this.world = new THREE.Group()); this.root.add(W); this.roadMesh = null;
    say('Shaping the ground', 0.86); await wait(); const gr = (this.ground = new Ground(place.dem, place.road, place.side.map((s) => s.path), NEAR).bind(c)), near = orthoTexture(place.near.canvas), mid = orthoTexture(place.mid.canvas), far = orthoTexture(place.far.canvas);
    say('Measuring the trees', 0.88); await wait(); const veg = await placePlants(place, gr); if (veg.credit && !place.credit.includes(veg.credit)) place.credit.push(veg.credit); say('Planting trees and grass', 0.92); await wait(); const pl = plant(place, gr, place.cornerAt, veg.plants, this.leaves); W.add(pl.group); this.spots = pl.spots; say('Building the terrain', 0.94); await wait(); this.nearMat = groundMaterial(this.lib, near, { detail: true, mask: pl.mask }); this.nearMesh = nearTerrain(gr, this.nearMat, place.cornerAt, NEAR); this.bank = c.bankScale; W.add(this.nearMesh); W.add(ringTerrain(place.dem.height, groundMaterial(this.lib, mid, { detail: false }), MID, NEAR, 20)); W.add(ringTerrain(place.dem.height, groundMaterial(this.lib, far, { detail: false }), 15000, MID, 100));
    const paved = roadMaterial(this.lib, 'sma', { centre: false, edge: false, main: false }), dirt = roadMaterial(this.lib, 'gravel', { centre: false, edge: false, main: false }); for (const s of place.side) W.add(roadRibbon(s.path, (i, t, d) => { const r = s.path; return r.z[i] + (r.z[i + 1] - r.z[i]) * t + d * r.bank[i] * 0.4; }, s.paved ? paved : dirt, 0.015)); const props = roadside(place, gr, place.cornerAt); W.add(props); this.solids = props.userData.solids; for (const t of pl.spots) if (t.h > 3.2) this.solids.add({ x0: t.x, y0: t.y, x1: t.x, y1: t.y, z: gr.height(t.x, t.y), top: 6, r: 0.2, nx: 0, ny: 0, what: 'tree' }); this.measure(place); await this.apply(c);
  }
  /** Colour of this road's surface and of the ground around it, from the photo. */
  private measure(p: Place) { const S = p.near.canvas.width, k = S / (2 * NEAR), g = p.near.canvas.getContext('2d', { willReadFrequently: true })!, lin = (v: number) => Math.pow(v / 255, 2.2), v: number[][] = []; for (let i = 0; i < p.road.n; i += 3) { const d = g.getImageData(Math.max(0, Math.min(S - 1, ((p.road.x[i] + NEAR) * k) | 0)), Math.max(0, Math.min(S - 1, ((NEAR - p.road.y[i]) * k) | 0)), 1, 1).data; if (d[0] + d[1] + d[2] > 200) v.push([d[0], d[1], d[2]]); } v.sort((a, b) => a[1] - b[1]); const m = v[v.length >> 1] ?? [110, 110, 110], l = (lin(m[0]) + lin(m[1]) + lin(m[2])) / 3, t = Math.max(0.055, Math.min(0.17, l * 0.72)); U.tone.value.setRGB((lin(m[0]) / l) * t, (lin(m[1]) / l) * t, (lin(m[2]) / l) * t).lerp(new THREE.Color(t, t, t), lin(m[1]) > lin(m[0]) * 1.04 ? 0.92 : 0.45); /* asphalt is never green: that is grass bleeding in from a coarse photo */ const o = new OffscreenCanvas(1, 1).getContext('2d')!; o.drawImage(p.near.canvas, 0, 0, 1, 1); const a = o.getImageData(0, 0, 1, 1).data; this.albedo.setRGB(lin(a[0]), lin(a[1]), lin(a[2])); }
  private paved = ''; private nearMat!: THREE.Material; private nearMesh: THREE.Object3D | null = null; private bank = 1;
  async apply(c: Conditions) {
    const p = this.place!, r = p.road, key = `${c.surface}/${c.bankScale}/${c.roughness}`; this.ground.surface.c = c; this.ground.surface.refresh(); if (this.bank !== c.bankScale && this.nearMesh) { this.bank = c.bankScale; this.world!.remove(this.nearMesh); this.nearMesh.traverse((o: any) => o.geometry?.dispose()); this.nearMesh = nearTerrain(this.ground, this.nearMat as any, p.cornerAt, NEAR); this.world!.add(this.nearMesh); } if (!this.roadMesh || this.paved !== key) { if (this.roadMesh) this.world!.remove(this.roadMesh); const hard = c.surface !== 'sett' && c.surface !== 'gravel'; this.roadMesh = roadRibbon(r, (i, t, d) => this.ground.surface.roadZ(i, t, d) + this.ground.surface.bump((i + t) * r.ds, d), roadMaterial(this.lib, c.surface as Material, { centre: hard && !!r.centre, edge: hard && !!r.edge, main: true })); this.world!.add(this.roadMesh); this.paved = key; }
    U.water.value = c.water; U.wet.value = Math.min(1, c.water / 0.35); U.rain.value = Math.min(1, c.water / 0.8); const a = (c.windFrom * Math.PI) / 180, w = Math.min(1.6, c.windSpeed / 28); U.wind.value.set(-Math.sin(a) * w, -Math.cos(a) * w);
    for (let i = 0; i < 6; i++) { const q = c.patches[i]; (U.patches.array![i] as THREE.Vector4).set(q?.s ?? 0, q?.d ?? 0, q ? q.length / 2 : -1, q ? q.width / 2 : -1); (U.kinds.array as number[])[i] = q ? patchKind(q.material) : 0; } await this.air.set(c, p.frame.lat, p.frame.lon, this.albedo); this.expo.value = this.air.exposure; this.wb.value.copy(this.air.balance);
  }
  /** Keep the shadow maps centred on the action. */
  follow(at: THREE.Vector3) { const s = this.air.sun; s.target.position.copy(at); s.position.copy(at).addScaledVector(this.air.dir, 400); this.air.sky.position.copy(this.cam.position); }
  render() { this.post.render(); }
}
export const toWorld = (x: number, y: number, z: number, o = new THREE.Vector3()) => o.set(x, z, -y);
