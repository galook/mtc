import * as THREE from 'three/webgpu';
import type { Rig } from './rig';

/** The instruments as the rider sees them: speed and engine speed on dials, and the gear. Drawn only while the view is from the helmet. */
const W = 512, H = 236, TAU = Math.PI * 2, A0 = Math.PI * 0.75, SPAN = Math.PI * 1.5;
export class Dash {
  private cv = document.createElement('canvas'); private g = this.cv.getContext('2d')!; private map = new THREE.CanvasTexture(this.cv); private face: THREE.MeshStandardMaterial; private at = new THREE.Group(); private was = '';
  constructor(rig: Rig) {
    this.cv.width = W; this.cv.height = H; this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 8; this.face = new THREE.MeshStandardMaterial({ map: this.map, emissiveMap: this.map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.35 });
    // sits on the bike's own pod, tipped back towards the rider's eyes; the picture's right is the bike's right
    const n = new THREE.Vector3(-0.8, 0, 0.6), x = new THREE.Vector3(0, -1, 0), pod = new THREE.Mesh(new THREE.BoxGeometry(0.262, 0.128, 0.03), new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.62 })), glass = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.25 * (H / W)), this.face); pod.position.z = -0.0165; pod.castShadow = true;
    this.at.add(pod, glass); this.at.matrixAutoUpdate = false; this.at.matrix.makeBasis(x, n.clone().cross(x), n).setPosition(1.208, 0, 1.112); rig.group.getObjectByName('main')?.add(this.at); this.draw(0, 0, 1);
  }
  private dial(x: number, y: number, r: number, v: number, max: number, step: number, text: string, red = Infinity) {
    const g = this.g, a = (q: number) => A0 + (q / max) * SPAN; g.lineCap = 'butt'; g.strokeStyle = '#8d9298'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 6, 0, TAU); g.stroke();
    for (let q = 0; q <= max + 1e-6; q += step / 2) { const big = Math.abs(q / step - Math.round(q / step)) < 1e-6, c = Math.cos(a(q)), s = Math.sin(a(q)); g.strokeStyle = q >= red ? '#e2392c' : '#e8eaec'; g.lineWidth = big ? 4 : 2; g.beginPath(); g.moveTo(x + c * r, y + s * r); g.lineTo(x + c * (r - (big ? 13 : 7)), y + s * (r - (big ? 13 : 7))); g.stroke(); if (big) { g.fillStyle = '#e8eaec'; g.font = '600 15px "Barlow Semi Condensed", sans-serif'; g.fillText(String(Math.round(q)), x + c * (r - 26), y + s * (r - 26)); } }
    g.fillStyle = '#9aa0a6'; g.font = '500 13px "Barlow Semi Condensed", sans-serif'; g.fillText(text, x, y + r * 0.62); const n = a(Math.min(max, v)); g.strokeStyle = '#ff5a36'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - Math.cos(n) * 12, y - Math.sin(n) * 12); g.lineTo(x + Math.cos(n) * (r - 16), y + Math.sin(n) * (r - 16)); g.stroke(); g.fillStyle = '#17191c'; g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill();
  }
  private draw(kmh: number, rpm: number, gear: number) {
    const g = this.g; g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle'; this.dial(112, H / 2, 92, kmh, 220, 20, 'km/h'); this.dial(400, H / 2, 92, rpm / 1000, 10, 1, '1000 rpm', 9);
    g.fillStyle = '#1b2024'; g.fillRect(216, 40, 80, 156); g.fillStyle = '#dfe6ea'; g.font = '700 84px "Barlow Semi Condensed", sans-serif'; g.fillText(String(gear), 256, 108); g.font = '500 15px "Barlow Semi Condensed", sans-serif'; g.fillStyle = '#9aa0a6'; g.fillText('gear', 256, 172); this.map.needsUpdate = true;
  }
  /** Values of the moment; `dark` is 0 by day and 1 at night. */
  update(on: boolean, v: number, rpm: number, gear: number, dark: number, glow: number) {
    this.at.visible = on; if (!on) return; this.face.emissiveIntensity = (0.05 + 0.5 * dark) * glow; const kmh = Math.round(v * 3.6), r = Math.round(rpm / 60) * 60, k = `${kmh}/${r}/${gear}`; if (k !== this.was) { this.was = k; this.draw(kmh, r, gear); }
  }
}
