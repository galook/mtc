import * as THREE from 'three/webgpu';
import { float, positionGeometry, sign, texture, uniform, vec2 } from 'three/tsl';

/** Centre of the left mirror's glass in the bike's own axes; the right one is its reflection. */
const GLASS = new THREE.Vector3(1.075, 0.43, 1.27), W = 512, H = 256;
const shot = new THREE.RenderTarget(W, H, { type: THREE.HalfFloatType }), eye = new THREE.PerspectiveCamera(34, W / H, 0.4, 20000), on = uniform(0);
let turn = 0;

/** What the two mirrors show: one picture looking back from between them, each glass showing its own part of it. */
export function mirrorGlow() {
  const p = positionGeometry, s = sign(p.y) as any, across = (p.y as any).sub(s.mul(GLASS.y)).div(0.052), high = (p.z as any).sub(GLASS.z).div(0.052);
  // the rider's left stays on the left, as in any mirror; targets count rows from the top
  return texture(shot.texture, vec2(across.mul(-0.27).add(0.5).sub(s.mul(0.17)).oneMinus(), float(0.44).sub(high.mul(0.4)))).rgb.mul(on).mul(0.85);
}
export const mirrorOff = () => on.oneMinus();

/** Refreshes the picture every third frame while the camera is close enough to see it. `hidden` is left out: the bike, and trees too detailed for something this small. */
export function lookBack(r: THREE.WebGPURenderer, scene: THREE.Scene, cam: THREE.Camera, steer: THREE.Object3D | undefined, glass: (THREE.Object3D | undefined)[], hidden: THREE.Object3D[], shadows: { shadow: THREE.LightShadow }[]): void {
  if (!steer) return; /* once a mirror has snapped off, the glass goes back to being plain and shiny */ const m = steer.matrixWorld, at = new THREE.Vector3(GLASS.x - 0.1, 0, GLASS.z + 0.05).applyMatrix4(m); if (at.distanceTo(cam.getWorldPosition(new THREE.Vector3())) > 3.2 || glass.some((g) => g && !g.matrix.equals(steer.matrix))) { on.value = 0; turn = 0; return; }
  if (turn++ % 3) return; const e = m.elements, seen = hidden.map((o) => o.visible), auto = shadows.map((l) => l.shadow.autoUpdate), old = r.getRenderTarget();
  eye.position.copy(at); eye.up.set(e[8], e[9], e[10]); eye.lookAt(at.x - e[0] * 10 + e[8] * -0.5, at.y - e[1] * 10 + e[9] * -0.5, at.z - e[2] * 10 + e[10] * -0.5); eye.updateMatrixWorld(true);
  for (const o of hidden) o.visible = false; for (const l of shadows) l.shadow.autoUpdate = false;
  r.setRenderTarget(shot); r.render(scene, eye); r.setRenderTarget(old); on.value = 1;
  hidden.forEach((o, i) => { o.visible = seen[i]; }); shadows.forEach((l, i) => { l.shadow.autoUpdate = auto[i]; });
}
