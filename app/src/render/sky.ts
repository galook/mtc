import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { dot, exp, float, Fn, fog, max, mix, normalize, positionView, positionWorld, cameraPosition, pow, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import type { Conditions } from '../physics/conditions';

/** Sun direction (x east, y north, z up) from place, month and clock time. Good to about a degree. */
export function sunAt(lat: number, lon: number, month: number, hour: number): THREE.Vector3 {
  const day = Math.round((month - 1) * 30.4 + 15), B = (2 * Math.PI * (day - 81)) / 364, eot = (9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B)) / 60, dst = lat > 0 && month >= 4 && month <= 10 ? 1 : 0, zone = lon > -10 && lon < 20 && lat > 35 ? 1 : Math.round(lon / 15);
  const solar = hour - zone - dst + lon / 15 + eot, H = ((solar - 12) * Math.PI) / 12, dec = 0.4093 * Math.sin(B), f = (lat * Math.PI) / 180; return new THREE.Vector3(-Math.cos(dec) * Math.sin(H), Math.cos(f) * Math.sin(dec) - Math.sin(f) * Math.cos(dec) * Math.cos(H), Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H)).normalize();
}

/** Share of the sun's and the sky's light that reaches the scene. In photos of dry roads the sun is five to eight times as bright as open shade. */
const SUN = 1, SKY = 0.95, /** How thick the layer of haze or fog is that one looks through to see the sky [m] */ LAYER = 260, /** The film curve in post.ts wants more light than the middle grey aimed for here */ LIFT = 2.1;
export class Atmosphere {
  sky = new SkyMesh(); sun = new THREE.DirectionalLight(0xffffff, 1); dir = new THREE.Vector3(0.3, 0.8, 0.2); exposure = 1; dark = 0; /** 0 while the sun is up, 1 once it is properly dark */ night = 0; /** How far the camera corrects the colour of the light */ balance = new THREE.Vector3(1, 1, 1);
  private envScene = new THREE.Scene(); private envSky = new SkyMesh(); private floor: THREE.Mesh; private pm: THREE.PMREMGenerator; private env: THREE.CubeRenderTarget | null = null;
  private haze = uniform(new THREE.Color(0.6, 0.7, 0.85)); private glow = uniform(new THREE.Color(1, 0.9, 0.7)); private dens = uniform(0.00005); private mist = uniform(0); private mistE = uniform(0); private airE = uniform(0); private sunU = uniform(new THREE.Vector3(0, 1, 0)); private grey = uniform(0); private greyC = uniform(new THREE.Color(0.5, 0.53, 0.57)); private probe = new THREE.RenderTarget(32, 32, { type: THREE.HalfFloatType });
  constructor(private r: THREE.WebGPURenderer, private scene: THREE.Scene) {
    this.pm = new THREE.PMREMGenerator(r as any); this.floor = new THREE.Mesh(new THREE.CircleGeometry(4000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial()); this.floor.position.y = -30; this.envScene.add(this.envSky, this.floor);
    for (const s of [this.sky, this.envSky]) { const m = s.material as THREE.NodeMaterial, base = m.colorNode as any; m.colorNode = Fn(() => { const c0 = vec4(base).rgb, c = s === this.sky ? c0 : mix(vec3(dot(c0, vec3(0.3, 0.5, 0.2))), c0, 0.55), up = normalize(positionWorld.sub(s === this.sky ? cameraPosition : vec3(0))).y; const g = this.greyC.mul(mix(float(0.78), float(1.15), smoothstep(-0.05, 0.9, up))); const /* the air that greys the land lies in front of the sky as well, and lower down there is more of it */ air = float(1).sub(exp((this.dens as any).mul(LAYER).div(max(up, 0.03)).negate())), veil = max(exp(max(up, 0).mul(-14)).mul(s === this.sky ? this.mist : this.mistE), air.mul(s === this.sky ? 1 : this.airE)) as any; return vec4(mix(mix(c, g, this.grey), this.haze, veil), 1); })(); m.fog = false; }
    this.sky.scale.setScalar(38000); this.envSky.scale.setScalar(9000); this.envSky.showSunDisc.value = 0; this.sky.cloudElevation.value = 0.6; scene.add(this.sky, this.sun, this.sun.target);
    const d = positionView.length(), v = normalize(positionWorld.sub(cameraPosition)), low = smoothstep(260, -40, positionWorld.y).mul(0.6).add(0.4); const f = float(1).sub(exp(d.mul(this.dens).mul(low).negate())); (scene as any).fogNode = (fog as any)(mix(this.haze, this.glow, pow(max(dot(v, this.sunU), 0), 6).mul(0.55)), f);
  }
  /** How much of the view a metre of air takes away */ get murk() { return this.dens.value; }
  /** Colour of the sky just above the horizon */ get horizon() { return this.haze.value; }
  private turn = 0; private lens = new THREE.PerspectiveCamera(50, 1, 1, 60000);
  private async look(dir: THREE.Vector3, fov: number): Promise<THREE.Color> {
    const cam = this.lens; cam.fov = fov; cam.updateProjectionMatrix(); cam.up.set(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0); cam.lookAt(dir); cam.updateMatrixWorld(); ((this.r as any)._nodes ?? (this.r as any).nodes)?.nodeFrame?.update(); const old = this.r.getRenderTarget(), tm = this.r.toneMapping; this.r.toneMapping = THREE.NoToneMapping; this.r.setRenderTarget(this.probe); this.r.render(this.envScene, cam); this.r.setRenderTarget(old); this.r.toneMapping = tm;
    const px = (await this.r.readRenderTargetPixelsAsync(this.probe, 0, 0, 32, 32)) as unknown as Uint16Array, c = [0, 0, 0]; const n = 32 * 32; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += Math.min(60, THREE.DataUtils.fromHalfFloat(px[i * 4 + k])) / n; return new THREE.Color(c[0], c[1], c[2]);
  }
  /** Matches sun, sky, haze and exposure to the conditions. Sun and sky keep their real brightness ratio. */
  async set(c: Conditions, lat: number, lon: number, albedo: THREE.Color): Promise<void> {
    const turn = ++this.turn, s = sunAt(lat, lon, c.month, c.hour), up = s.z, W = new THREE.Vector3(s.x, s.z, -s.y); this.dir.copy(W); this.sunU.value.copy(W);
    const rain = Math.min(1, c.water / 0.5), over = Math.max(rain, Math.min(1, c.fog * 6.5)); this.grey.value = over; this.mist.value = Math.min(1, 0.35 + c.fog * 1.6 + rain * 0.3);
    for (const k of [this.sky, this.envSky]) { k.sunPosition.value.copy(W); k.rayleigh.value = 1.15; k.mieCoefficient.value = 0.0055 * (1 + rain * 2 + c.fog * 3); k.mieDirectionalG.value = 0.8; k.cloudCoverage.value = 0.36 + 0.4 * over; k.cloudDensity.value = 0.42; k.cloudScale.value = 0.00022; }
    const day = Math.max(0.02, Math.min(1, (up + 0.06) * 3.2)); this.greyC.value.setRGB(0.42 * day, 0.455 * day, 0.5 * day);
    const g = this.floor.material as THREE.MeshBasicNodeMaterial; g.color.setRGB(0.1, 0.1, 0.09);
    /* measure the clear sky, without the haze that is about to be worked out from it */ this.mistE.value = this.airE.value = 0; const h1 = await this.look(new THREE.Vector3(-W.z, 0.05, W.x), 14), z = await this.look(new THREE.Vector3(0.01, 1, 0), 110), h2 = await this.look(new THREE.Vector3(W.x, 0.06, W.z), 16); if (turn !== this.turn) return; const L = (z.r + z.g + z.b) / 3, warm = Math.max(0, 1 - up * 2.6);
    // direct light through more air near the horizon: dimmer and redder
    const air = 1 / Math.max(0.045, up + 0.03), T = [0.062, 0.105, 0.23].map((k) => Math.exp(-k * air * (1 + rain))), E = up > -0.02 ? 6.4 * Math.PI * Math.max(L, 0.05) * (1 - over * 0.97) * Math.min(1, (up + 0.02) * 14) : 0, mx = Math.exp(-0.105 * 1.2);
    this.sun.color.setRGB(T[0] / mx, T[1] / mx, T[2] / mx); this.sun.intensity = E * SUN; const day2 = Math.max(0, up);
    g.color.copy(albedo).multiplyScalar(((this.sun.intensity * day2) / Math.PI + L) * 0.9); this.haze.value.copy(h1).lerp(new THREE.Color(L, L * 1.03, L * 1.08), 0.25 + over * 0.6); this.glow.value.copy(h2).lerp(h1, 0.35 + over * 0.6);
    const cap = L * 7; for (const q of [this.haze.value, this.glow.value]) { const m = Math.max(q.r, q.g, q.b); if (m > cap) q.multiplyScalar(cap / m); }
    this.dens.value = 0.000022 + rain * 0.0006 + c.fog * c.fog * 0.11; const lit = ((this.sun.intensity * Math.max(0.12, day2)) / Math.PI + L * 0.85) * 0.16; this.exposure = Math.min(9, 0.15 / Math.max(0.004, lit));
    // a camera also meters the sky: with a low sun it is far brighter than the ground, so settle half way between the two
    const mean = (q: THREE.Color) => (q.r + q.g + q.b) / 3, sky = 0.75 / Math.max(0.004, 0.6 * mean(h1) + 0.4 * Math.min(mean(h2), 6 * mean(h1))); if (sky < this.exposure) this.exposure = Math.sqrt(sky * this.exposure);
    // in fog the camera meters the fog itself, which is much brighter than the road
    const H = this.haze.value, bright = 0.52 / Math.max(0.01, (H.r + H.g + H.b) / 3), foggy = Math.min(1, c.fog * 2.5); if (bright < this.exposure) this.exposure *= (bright / this.exposure) ** foggy; this.exposure *= LIFT; this.dark = Math.max(c.fog * 0.5, rain * 0.45, Math.min(1, Math.max(0, 1 - up * 5)));void warm;
    this.night = Math.max(0, Math.min(1, 0.12 - up * 6)); const il = [z.r, z.g, z.b].map((k, i) => (this.sun.intensity * day2 * [this.sun.color.r, this.sun.color.g, this.sun.color.b][i]) / Math.PI + k), im = (il[0] + il[1] + il[2]) / 3, w = il.map((k) => Math.max(0.7, Math.min(1.5, (im / Math.max(1e-5, k)) ** 0.5))), wl = 0.25 * w[0] + 0.6 * w[1] + 0.15 * w[2]; this.balance.set(w[0] / wl, w[1] / wl, w[2] / wl);

    this.mistE.value = this.mist.value; this.airE.value = 1; /* always the same texture: a new one makes the renderer build every material again, a third of a second */ this.env = this.pm.fromScene(this.envScene, 0, 1, 20000, { renderTarget: this.env }); this.scene.environment = this.env.texture; this.scene.environmentIntensity = SKY;
  }
}
