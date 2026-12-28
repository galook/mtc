import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { shown } from '../app/dom';
import type { Conditions, Material } from '../physics/conditions';
import type { Tell } from '../progress';
import { Ground } from '../world/ground';
import { MID, NEAR, type Place } from '../world/place';
import { loadCanopy, type Canopy } from '../world/canopy';
import type { OsmArea } from '../world/geo';
import { readCover, type Cover } from '../world/cover';
import { facades } from '../world/facades';
import { layHouses } from '../world/houses';
import { photoOf, placePlants, type Plant } from '../world/vegetation';
import { layStreet, paving, type Line } from '../world/street';
import { FRONT, firm, fronted } from '../world/gardens';
import { loadTiles } from '../world/tiles';
import { region } from '../world/houses';
import { farTrees } from '../world/slopes';
import { detail } from '../quality';
import { houses, skyline } from './houses';
import { street } from './street';
import { groundMaterial, makeLib, patchKind, roadMaterial, U, type Lib } from './materials';
import { foliage, type Foliage } from './assets';
import { plant, type Cover as Planted } from './plants';
import type { Trees } from './trees';
import { lookBack } from './mirrors';
import { P, picture, WET } from './post';
import { roadside } from './props';
import { Solids } from '../ride/solids';
import { ENDS, REACH, Shade } from './shade';
import { Atmosphere } from './sky';
import { nearTerrain, ringTerrain, roadRibbon, verge } from './terrain';
import { kindTexture, orthoTexture } from './textures';

/** Owns the renderer, the scene built from a place, and the picture finishing. */
export class View {
  r: THREE.WebGPURenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(52, 1, 0.12, 42000); root = new THREE.Group(); air!: Atmosphere; ground!: Ground; place: Place | null = null; /** What the ground around is made of */ cover: Cover | null = null;
  private lines: Line[] = []; private lib!: Lib; private leaves!: Foliage; private dry!: THREE.RenderPipeline; private last = 0; private roadMesh: THREE.Group | null = null; private world: THREE.Group | null = null; private albedo = new THREE.Color(0.1, 0.1, 0.07); csm: CSMShadowNode | null = null; shade = new Shade(); private bike = new THREE.Vector3(); spots: { x: number; y: number; r: number }[] = []; /** What a crash can run into */ solids = new Solids();
  constructor(public canvas: HTMLCanvasElement) { this.r = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); this.root.rotation.x = -Math.PI / 2; this.scene.add(this.root); }
  get gpu() { return (this.r.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'; }
  async init() {
    await this.r.init(); this.r.toneMapping = THREE.NoToneMapping; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; [this.lib, this.leaves] = await Promise.all([makeLib(), foliage()]); this.air = new Atmosphere(this.r, this.scene);
    const L = this.air.sun; L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.camera.near = 1; L.shadow.camera.far = 1600; L.shadow.bias = -0.00012; L.shadow.normalBias = 0.05; this.csm = new CSMShadowNode(L, { cascades: 3, maxFar: REACH, mode: 'custom', lightMargin: 260, customSplitsCallback: (_n: number, _a: number, _f: number, o: number[]) => o.push(...ENDS) } as any); this.csm.fade = true; (L.shadow as any).shadowNode = this.csm; (this.csm as any)._init({ camera: this.cam, renderer: this.r }); /* or it would follow the first camera that draws, which may be the mirrors' */
    this.dry = picture(this.r, this.scene, this.cam);
  }
  /** Moves the middle of the picture by `x` and `y` screen pixels, right and down, so that whatever covers a part of it does not cover the bike. Has to be asked for before every frame: the antialiasing clears it. */
  aside(x: number, y: number) { if (!x && !y) return; const s = this.r.getDrawingBufferSize(this.buf), k = this.r.getPixelRatio(); this.cam.setViewOffset(s.x, s.y, -x * k, -y * k, s.x, s.y); }
  private buf = new THREE.Vector2();
  size(w: number, h: number, dpr: number) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); (this.csm as any)?.mainFrustum && this.csm!.updateFrustums(); }
  async build(place: Place, c: Conditions, tell: Tell) {
    const drop = this.world; if (drop) { this.root.remove(drop); drop.traverse((o: any) => { o.geometry?.dispose(); const m = o.material; if (m) {  m.dispose(); } }); } this.place = place; const W = (this.world = new THREE.Group()); this.root.add(W); this.roadMesh = null;
    await shown(); const gr = (this.ground = new Ground(place.dem, place.road, place.side.map((s) => s.path), NEAR).bind(c)), near = orthoTexture(place.near.canvas), mid = orthoTexture(place.mid.canvas), far = orthoTexture(place.far.canvas);
    tell('ground'); await shown(); const survey = await loadCanopy(place.frame, NEAR); tell('survey'); await shown(); const photo = photoOf(place.near), clear = place.near.res < 3 ? photo : undefined, /* a satellite picture shows no single roof or lawn */ cover = (this.cover = readCover({ half: NEAR, osm: place.osm, survey, photo: clear })), built = layHouses({ half: NEAR, lat: place.frame.lat, lon: place.frame.lon, altitude: place.altitude, areas: place.osm.areas, points: place.osm.points, survey, bare: place.dem.height, photo: clear }), homes = houses(built, gr); W.add(homes); const plan = layStreet({ half: NEAR, osm: place.osm, road: place.road, sides: place.side.map((q) => q.path), cover, survey, right: place.traffic === 'right', edge: (x, y) => gr.edge(x, y)?.e ?? 99, sideEdge: (x, y) => gr.sideEdge(x, y), fronts: fronted(place.frame.lat, place.frame.lon) ? { where: region(place.frame.lat, place.frame.lon, place.altitude), roads: [...(FRONT.test(place.cls) ? [place.road] : []), ...place.side.filter((q) => FRONT.test(q.cls)).map((q) => q.path)] } : undefined }), mosaic = ['middle', 'south'].includes(region(place.frame.lat, place.frame.lon, place.altitude)); this.laid = paving(plan.pavements, NEAR); this.lines = plan.lines; this.lay = () => street(plan, gr, cover, this.lib, mosaic); this.street = this.lay(); W.add(this.street); tell('street'); await shown(); const veg = await placePlants(place, gr, survey, photo, cover.inTown, this.laid, tell); tell('trees'); if (veg.credit && !place.credit.includes(veg.credit)) place.credit.push(veg.credit); await shown(); const pl = plant(place, gr, place.cornerAt, veg.plants, this.leaves, this.r, cover); W.add(pl.group); this.spots = pl.spots; pl.group.userData.film = 'plants'; this.plants = veg.plants; this.grown = { drawn: pl.drawn, trees: this.leaves.trees }; this.fine = pl.group.children.filter((o: any) => o.isInstancedMesh && o.castShadow && o.geometry.attributes.open); tell('plants'); await shown(); this.nearMat = groundMaterial(this.lib, near, { detail: true, mask: pl.mask, kinds: kindTexture(cover) }); this.nearMesh = nearTerrain(gr, this.nearMat, place.cornerAt, NEAR, this.laid); this.bank = c.bankScale; W.add(this.nearMesh); this.edges = verge(gr, this.nearMat, place.cornerAt, NEAR, this.laid); W.add(this.edges); for (const [k, m, a, b, d] of [['mid', mid, MID, NEAR, 20], ['far', far, 15000, MID, 100]] as const) { const g = ringTerrain(place.dem.height, groundMaterial(this.lib, m, { detail: false }), a, b, d); g.userData.film = k; W.add(g); }
    const paved = roadMaterial(this.lib, 'sma', { centre: false, edge: false, main: false }), dirt = roadMaterial(this.lib, 'gravel', { centre: false, edge: false, main: false }); this.lanes = { paved, dirt }; this.sides = this.sideRoads(place, gr); W.add(this.sides); const props = roadside(place, gr, place.cornerAt, cover); W.add(props); this.solids = props.userData.solids; for (const t of pl.spots) if (t.h > 3.2 && t.kind !== 'bush') this.solids.add({ x0: t.x, y0: t.y, x1: t.x, y1: t.y, z: gr.height(t.x, t.y), top: 6, r: 0.2, nx: 0, ny: 0, what: 'tree' }); for (const q of firm(this.lines, place.road)) this.solids.add({ ...q, z: gr.height((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2), nx: 0, ny: 0, what: 'fence' }); for (const s of facades(built, (x, y) => gr.height(x, y), (h, x, y) => (gr.edge(x, y)?.e ?? 99) < (h.through ? 0.9 : 0.25))) this.solids.add(s); /* an archway stays open, and so does a wall that the map puts on the road */ tell('land'); await shown(); this.measure(place); await this.apply(c); this.whole = this.beyond(place, W, pl);
  }
  /** Side roads, lying on the same ground that things ride and fall on. Close to the main road that is the shoulder, not the side road's own level; on the main road itself they pass just underneath. */
  private sideRoads(place: Place, gr: Ground): THREE.Group {
    const out = new THREE.Group(); out.userData.film = 'side'; for (const s of place.side) { const r = s.path; out.add(roadRibbon(r, (i, t, d) => { const h = r.hdg[i] + (r.hdg[i + 1] - r.hdg[i]) * t, x = r.x[i] + (r.x[i + 1] - r.x[i]) * t - Math.sin(h) * d, y = r.y[i] + (r.y[i + 1] - r.y[i]) * t + Math.cos(h) * d, e = gr.edge(x, y); return gr.height(x, y) - (e && e.e < 0.05 ? 0.06 : 0); }, s.paved ? this.lanes.paved : this.lanes.dirt, 0.015)); } return out;
  }
  /** Done once the blocks and trees further out stand as well. Only tools that take pictures wait for it. */ whole: Promise<void> = Promise.resolve();
  /** Blocks and trees further out than the detailed square. They arrive a little later, so nobody waits for them. */
  private async beyond(place: Place, W: THREE.Group, near: Planted) { const far = 1500; try { const [o, survey] = await Promise.all([loadTiles(place.frame, far), loadCanopy(place.frame, far, 40000, 2)]); if (this.world !== W) return; const list = layHouses({ half: far, from: NEAR, lat: place.frame.lat, lon: place.frame.lon, altitude: place.altitude, areas: o.areas, survey, bare: place.dem.height, photo: place.mid.res < 3 ? photoOf(place.mid, 2048) : undefined }); if (this.world === W) W.add(skyline(list, place.dem.height)); if (survey) await this.forest(place, W, near, survey, o.areas); } catch { /* the photo alone has to do */ } }
  /** A square of trees for each picture drawn: all at once would hold the ride up for a quarter of a second. */
  private async forest(place: Place, W: THREE.Group, near: Planted, survey: Canopy, areas: OsmArea[]) {
    const G = new THREE.Group(), drawn = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r))), { reach, most, wide } = detail.woods; G.name = 'woods'; await drawn(); W.add(G);
    for (const trees of farTrees({ survey, areas, lat: place.frame.lat, altitude: place.altitude, from: NEAR, reach, most })) { if (this.world !== W) return; G.add(near.distant(trees, wide)); await drawn(); }
  }
  /** Everything around the ride except trees, sorted by what it is, for the film export. */
  pieces(): { mesh: THREE.Mesh; kind: string }[] {
    const out: { mesh: THREE.Mesh; kind: string }[] = [], ring = new Map<THREE.Object3D, string>(); this.world?.children.forEach((g) => { const u = g.userData.film as string | undefined; if (u) ring.set(g, u); if (g === this.roadMesh) ring.set(g, 'road'); if (g === this.nearMesh || g === this.edges) ring.set(g, 'near'); });
    const walk = (o: THREE.Object3D, kind: string) => { const k = ring.get(o) ?? (o.name === 'grass' || o.name === 'rocks' ? o.name : kind); if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).geometry.hasAttribute('iAt') && !(o as THREE.Mesh).geometry.hasAttribute('open') && k !== 'plants') out.push({ mesh: o as THREE.Mesh, kind: k }); o.children.forEach((c) => walk(c, k)); }; this.world?.children.forEach((c) => walk(c, 'prop')); return out;
  }
  get tone(): number[] { return (U.tone.value as THREE.Color).toArray(); }
  /** Colour of this road's surface and of the ground around it, from the photo. */
  private measure(p: Place) { const S = p.near.canvas.width, k = S / (2 * NEAR), g = p.near.canvas.getContext('2d', { willReadFrequently: true })!, lin = (v: number) => Math.pow(v / 255, 2.2), v: number[][] = []; for (let i = 0; i < p.road.n; i += 3) { const d = g.getImageData(Math.max(0, Math.min(S - 1, ((p.road.x[i] + NEAR) * k) | 0)), Math.max(0, Math.min(S - 1, ((NEAR - p.road.y[i]) * k) | 0)), 1, 1).data; if (d[0] + d[1] + d[2] > 200) v.push([d[0], d[1], d[2]]); } v.sort((a, b) => a[1] - b[1]); const m = v[v.length >> 1] ?? [110, 110, 110], l = (lin(m[0]) + lin(m[1]) + lin(m[2])) / 3, t = Math.max(0.055, Math.min(0.17, l * 0.72)); U.tone.value.setRGB((lin(m[0]) / l) * t, (lin(m[1]) / l) * t, (lin(m[2]) / l) * t).lerp(new THREE.Color(t, t, t), lin(m[1]) > lin(m[0]) * 1.04 ? 0.92 : 0.45); /* asphalt is never green: that is grass bleeding in from a coarse photo */ const o = new OffscreenCanvas(1, 1).getContext('2d')!; o.drawImage(p.near.canvas, 0, 0, 1, 1); const a = o.getImageData(0, 0, 1, 1).data; this.albedo.setRGB(lin(a[0]), lin(a[1]), lin(a[2])); }
  /** Trees drawn leaf by leaf */ private fine: THREE.Object3D[] = []; plants: Plant[] = []; /** The same plants as they are drawn, with the shapes of the trees */ grown: { drawn: Planted['drawn']; trees: Trees } | null = null; private paved = ''; private nearMat!: THREE.Material; private nearMesh: THREE.Object3D | null = null; private edges: THREE.Object3D | null = null; private sides: THREE.Object3D | null = null; private street: THREE.Object3D | null = null; private lay!: () => THREE.Object3D; private laid: (x: number, y: number) => boolean = () => false; private lanes!: { paved: THREE.Material; dirt: THREE.Material }; private bank = 1;
  async apply(c: Conditions) {
    const p = this.place!, r = p.road, key = `${c.surface}/${c.bankScale}/${c.roughness}`; this.ground.surface.c = c; this.ground.surface.refresh(); if (this.bank !== c.bankScale && this.nearMesh) { this.bank = c.bankScale; this.world!.remove(this.nearMesh); this.nearMesh.traverse((o: any) => o.geometry?.dispose()); this.nearMesh = nearTerrain(this.ground, this.nearMat as any, p.cornerAt, NEAR, this.laid); this.world!.add(this.nearMesh); if (this.edges) { this.world!.remove(this.edges); this.edges.traverse((o: any) => o.geometry?.dispose()); this.edges = verge(this.ground, this.nearMat, p.cornerAt, NEAR, this.laid); this.world!.add(this.edges); } if (this.sides) { this.world!.remove(this.sides); this.sides.traverse((o: any) => o.geometry?.dispose()); this.sides = this.sideRoads(p, this.ground); this.world!.add(this.sides); } if (this.street) { this.world!.remove(this.street); this.street.traverse((o: any) => o.geometry?.dispose()); this.street = this.lay(); this.world!.add(this.street); } } if (!this.roadMesh || this.paved !== key) { if (this.roadMesh) this.world!.remove(this.roadMesh); const hard = c.surface !== 'sett' && c.surface !== 'gravel'; this.roadMesh = roadRibbon(r, (i, t, d) => this.ground.surface.roadZ(i, t, d) + this.ground.surface.bump((i + t) * r.ds, d), roadMaterial(this.lib, c.surface as Material, { centre: hard && !!r.centre, edge: hard && !!r.edge, main: true })); this.world!.add(this.roadMesh); this.paved = key; }
    U.water.value = c.water; U.wet.value = Math.min(1, c.water / 0.35); U.rain.value = Math.min(1, c.water / 0.8); const a = (c.windFrom * Math.PI) / 180, w = Math.min(1.6, c.windSpeed / 28); U.wind.value.set(-Math.sin(a) * w, -Math.cos(a) * w);
    for (let i = 0; i < 6; i++) { const q = c.patches[i]; (U.patches.array![i] as THREE.Vector4).set(q?.s ?? 0, q?.d ?? 0, q ? q.length / 2 : -1, q ? q.width / 2 : -1); (U.kinds.array as number[])[i] = q ? patchKind(q.material) : 0; } await this.air.set(c, p.frame.lat, p.frame.lon, this.albedo); P.expo.value = this.air.exposure; P.wb.value.copy(this.air.balance); P.sky.value.copy(this.air.horizon); P.murk.value = this.air.murk; U.sun.value.copy(this.air.dir); WET.value = c.water > 0.1 ? 1 : 0;
  }
  /** Starts the next picture outside the renderer's own loop: many parts of a picture are drawn once for each of its frames only. */
  next() { (this.r as any)._nodes.nodeFrame.update(); }
  /** Resolves once the graphics card has drawn everything asked of it so far. Null where nobody can tell. */
  drawn(): Promise<unknown> | null { return (this.r.backend as any).device?.queue?.onSubmittedWorkDone() ?? null; }
  /**
   * Draws everything there is once, also what is out of sight, comes only with rain or falls off in a crash. Otherwise its
   * shaders are built, and its shapes and textures loaded, when it first shows up in a ride, which then stands still for that long.
   * On a first visit the shaders take many seconds. They are built side by side and beside the page: whatever is not ready is left
   * out of a picture, and the next one is drawn when all that was asked for is there. `tell` hears how many are, and of how many.
   */
  async warm(tell: (done: number, of: number) => void): Promise<void> {
    const back: (() => void)[] = [], wet = WET.value; this.scene.traverse((o: any) => {
      if (o.isLight || (o.geometry && !o.geometry.attributes.position)) return; const { visible, frustumCulled, count } = o; o.visible = true; o.frustumCulled = false; if (o.isInstancedMesh && !count) o.count = 1; back.push(() => { o.visible = visible; o.frustumCulled = frustumCulled; if (o.isInstancedMesh) o.count = count; });
    });
    const pipes = (this.r as any)._pipelines, get = pipes.getForRender, open: Promise<unknown>[] = []; let asked = 0, built = 0; pipes.getForRender = (o: unknown) => get.call(pipes, o, open); // given a list, three.js builds without waiting and puts there what to wait for
    try {
      WET.value = 1; this.scene.updateMatrixWorld(); /* the mirrors look where the bars are */
      // building one step of the finishing marks the steps before it to be built again, so it takes a few pictures to settle. Three without anything new hold a look into the mirrors
      for (let i = 0, calm = 0; calm < 5 && i < 30; i++) {
        this.shade = new Shade(); /* or a shadow map drawn while things were missing would be kept */ this.next(); this.render(); const some = open.splice(0); asked += some.length;
        if (some.length) { calm = 0; tell(built, asked); await Promise.all(some.map((p) => p.then(() => tell(++built, asked)))); } else if (++calm === 3) for (const f of back.splice(0)) f(); await this.drawn();
      }
    } finally { delete pipes.getForRender; for (const f of back) f(); WET.value = wet; }
  }
  /** Keep the shadow maps centred on the action. */
  follow(at: THREE.Vector3) { this.bike.copy(at); const s = this.air.sun; s.target.position.copy(at); s.position.copy(at).addScaledVector(this.air.dir, 400); this.air.sky.position.copy(this.cam.position); }
  /** `ms` is how much time passed between the last picture and this one, for the ride and the cameras. The clock says something else when pictures are late. */
  render(ms?: number) { const t = performance.now(), dt = Math.min(100, Math.max(4, ms ?? t - this.last)); this.last = t; P.shutter.value = Math.min(1, (0.5 * 16.7) / dt); const rig = this.root.getObjectByName('rig'), maps = ((this.csm as any)?.lights ?? []) as { shadow: THREE.LightShadow }[]; this.shade.choose(maps, this.cam, this.air.dir, this.bike); lookBack(this.r, this.scene, this.cam, rig?.getObjectByName('steer'), [rig?.getObjectByName('mirrorL'), rig?.getObjectByName('mirrorR')], rig ? [rig, ...this.fine] : [], maps); this.dry.render(); }
}
export const toWorld = (x: number, y: number, z: number, o = new THREE.Vector3()) => o.set(x, z, -y);
