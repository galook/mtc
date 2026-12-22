import * as THREE from 'three/webgpu';

/** How far the sun's shadows reach in metres, and where each of the three maps ends as a share of that. */
export const REACH = 320, ENDS = [0.04, 0.2, 1];
/** Most frames a map may be kept: the plants sway, so none is kept for long. */
const KEEP = [1, 3, 10];
/** How far in metres the corners of the view may drift before a kept map no longer covers them; the maps are fitted with this much to spare. */
const SPARE = [0, 1.5, 30];
/** A corner of the view lies further off than its middle. */
const CORNER = 1.5;

interface Kept { at: THREE.Vector3; turn: THREE.Quaternion; sun: THREE.Vector3; age: number }
/**
 * Picks the sun's shadow maps to draw again this frame. The ground and the trunks stand still, so only
 * the nearest map is drawn every time; the wider ones take turns, unless the view has moved on or the
 * bike throws its shadow into them.
 */
export class Shade {
  private kept: Kept[] = []; private at = new THREE.Vector3(); private turn = new THREE.Quaternion(); private ahead = new THREE.Vector3();
  choose(maps: { shadow: THREE.LightShadow }[], cam: THREE.Camera, sun: THREE.Vector3, bike: THREE.Vector3 | null): void {
    cam.updateWorldMatrix(true, false); cam.getWorldPosition(this.at); cam.getWorldQuaternion(this.turn); let busy = false;
    const deep = bike ? this.ahead.copy(bike).sub(this.at).dot(new THREE.Vector3(0, 0, -1).applyQuaternion(this.turn)) : -1e9, long = 2.5 + Math.min(40, (1.9 * Math.hypot(sun.x, sun.z)) / Math.max(0.04, sun.y));
    maps.forEach((l, i) => {
      const k = this.kept[i], end = ENDS[i] * REACH, from = i ? ENDS[i - 1] * REACH * 0.95 : 0; if (k) k.age++;
      const must = !i || !k || !k.sun.equals(sun) || k.at.distanceTo(this.at) + k.turn.angleTo(this.turn) * end * CORNER > SPARE[i] || (deep + long > from && deep - long < end);
      const due = must || (k.age >= KEEP[i] && (!busy || k.age > KEEP[i] + 2)); l.shadow.autoUpdate = due; if (!due) return;
      if (i) busy = true; this.kept[i] = { at: this.at.clone(), turn: this.turn.clone(), sun: sun.clone(), age: 0 };
    });
  }
}
