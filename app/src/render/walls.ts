import * as THREE from 'three/webgpu';
import { rng } from './textures';

/**
 * Pictures of one bay of wall, one storey high, in a single texture stack so that a whole town is
 * one material. Colour is what the camera sees; alpha says how much of it takes the colour of the house.
 */
export const WALL = { plain: 0, block: 1, paris: 2, house: 3, shutters: 4, brick: 5, brickPlain: 6, modern: 7, sheet: 8, church: 9, shop: 10, base: 11, door: 12, gate: 13, stone: 14 } as const;
const S = 512, N = Object.keys(WALL).length;
type G = CanvasRenderingContext2D;

function sheets(count: number, draw: (g: G, i: number) => ((p: Uint8ClampedArray) => void)): THREE.DataArrayTexture {
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true })!, d = new Uint8Array(S * S * 4 * count);
  for (let i = 0; i < count; i++) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, S, S); const after = draw(g, i), p = g.getImageData(0, 0, S, S).data; after(p); for (let y = 0; y < S; y++) d.set(p.subarray(y * S * 4, (y + 1) * S * 4), (i * S * S + (S - 1 - y) * S) * 4); }
  const t = new THREE.DataArrayTexture(d, S, S, count); t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
/** A canvas forgets the colour where it is nearly clear, so the share of house colour is kept apart and written into the copy. */
class Bay {
  keep: { x: number; y: number; w: number; h: number; a: number; round?: number }[] = [];
  constructor(public g: G, public R: () => number) {}
  fill(c: string, x: number, y: number, w: number, h: number) { this.g.fillStyle = c; this.g.fillRect(x, y, w, h); }
  /** A part with its own colour, whatever colour the house has */
  own(c: string, x: number, y: number, w: number, h: number) { this.fill(c, x, y, w, h); this.keep.push({ x, y, w, h, a: 0.02 }); }
  grain(k: number, n = 5200) { for (let i = 0; i < n; i++) { this.g.fillStyle = `rgba(${this.R() > 0.5 ? '255,255,255' : '40,34,28'},${k})`; const s = 2 + this.R() * 7; this.g.fillRect(this.R() * S, this.R() * S, s, s); } }
  /** Panes with a dark room behind, a paler sky in the upper half, and the shadow of the reveal */
  glass(x: number, y: number, w: number, h: number, cols: number, rows: number, bar = 7, frame = '#f1efe9') {
    this.own(frame, x, y, w, h); const W = (w - bar * (cols + 1)) / cols, H = (h - bar * (rows + 1)) / rows; for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const px = x + bar + c * (W + bar), py = y + bar + r * (H + bar), q = this.g.createLinearGradient(px, py, px + W * 0.4, py + H); q.addColorStop(0, '#4a5866'); q.addColorStop(0.5, '#323c46'); q.addColorStop(1, '#252c33'); this.g.fillStyle = q; this.g.fillRect(px, py, W, H); }
    if (this.R() < 0.9) { this.g.fillStyle = 'rgba(214,208,194,.20)'; this.g.fillRect(x + bar, y + bar, w - 2 * bar, h * (0.12 + this.R() * 0.2)); } const q = this.g.createLinearGradient(0, y, 0, y + 26); q.addColorStop(0, 'rgba(0,0,0,.55)'); q.addColorStop(1, 'rgba(0,0,0,0)'); this.g.fillStyle = q; this.g.fillRect(x, y, w, 26);
  }
  shade(x: number, y: number, w: number, h: number, a = 0.35) { this.fill(`rgba(30,24,18,${a})`, x, y, w, h); }
  done = (p: Uint8ClampedArray) => { for (let i = 3; i < p.length; i += 4) p[i] = 255; for (const k of this.keep) for (let y = Math.max(0, k.y | 0); y < Math.min(S, k.y + k.h); y++) for (let x = Math.max(0, k.x | 0); x < Math.min(S, k.x + k.w); x++) { if (k.round) { const cx = k.x + k.w / 2, r = k.w / 2; if (y < k.y + r && Math.hypot(x - cx, y - k.y - r) > r) continue; } p[(y * S + x) * 4 + 3] = k.a * 255; } };
}
const joints = (b: Bay, h: number, w: number, a: number) => { for (let r = 0; r * h < S; r++) { b.shade(0, r * h, S, 3, a); for (let c = 0; c * w < S + w; c++) b.shade(c * w - (r % 2 ? w / 2 : 0), r * h, 3, h, a); } };
const bricks = (b: Bay) => { b.fill('#b9b0a6', 0, 0, S, S); const h = S / 40, w = S / 13; for (let r = 0; r < 40; r++) for (let c = -1; c < 14; c++) { const v = 200 + b.R() * 55; b.fill(`rgb(${v | 0},${(v * 0.97) | 0},${(v * 0.94) | 0})`, c * w + (r % 2 ? w / 2 : 0) + 1.5, r * h + 1.5, w - 3, h - 3); } };

/** Bay sizes in metres: how wide one picture is on the wall. */
export const BAY: Record<number, number> = { [WALL.block]: 2.9, [WALL.paris]: 2.6, [WALL.house]: 3.6, [WALL.shutters]: 3.4, [WALL.brick]: 3.1, [WALL.modern]: 3.4, [WALL.church]: 5.5, [WALL.shop]: 4.2, [WALL.base]: 2.9, [WALL.door]: 2.9, [WALL.gate]: 3 };

export const wallSheets = () => sheets(N, (g, i) => {
  const R = rng(i + 11), b = new Bay(g, R); b.fill('#f4f2ee', 0, 0, S, S);
  const lintel = (x: number, y: number, w: number) => { b.fill('#fffdf8', x, y, w, 16); b.shade(x, y + 16, w, 6, 0.3); };
  switch (i) {
    case WALL.plain: b.grain(0.05); break;
    case WALL.block: b.grain(0.045); b.fill('#fffdf8', 128, 92, 256, 330); b.shade(384, 100, 5, 322, 0.22); lintel(112, 70, 288); b.fill('#fffdf8', 112, 418, 288, 18); b.shade(112, 436, 288, 7, 0.32); b.glass(158, 116, 196, 300, 2, 2); b.fill('#faf7f0', 0, S - 22, S, 22); b.shade(0, S - 2, S, 2, 0.3); break;
    case WALL.paris: b.grain(0.035); joints(b, 64, 190, 0.07); b.fill('#fffdf6', 146, 40, 220, 456); b.shade(366, 48, 5, 440, 0.2); lintel(130, 26, 252); b.glass(170, 62, 172, 434, 2, 3); g.strokeStyle = '#15171a'; g.lineWidth = 6; for (let x = 134; x <= 378; x += 17) { g.beginPath(); g.moveTo(x, 356); g.lineTo(x, 488); g.stroke(); } b.own('#15171a', 126, 346, 260, 10); b.own('#15171a', 126, 484, 260, 9); b.fill('#ece6d8', 112, 493, 288, 19); break;
    case WALL.house: b.grain(0.05); b.shade(140, 142, 232, 6, 0.18); b.glass(146, 148, 220, 226, 2, 1, 11); b.fill('#e9e6df', 134, 374, 244, 13); b.shade(134, 387, 244, 8, 0.28); break;
    case WALL.shutters: b.grain(0.05); b.glass(178, 128, 156, 252, 2, 2, 9); b.fill('#ece8de', 166, 380, 180, 13); b.shade(166, 393, 180, 8, 0.28); for (const x of [92, 336]) { b.own('#59694f', x, 124, 84, 260); for (let y = 132; y < 378; y += 13) b.shade(x + 8, y, 68, 5, 0.34); } break;
    case WALL.brick: bricks(b); b.grain(0.03); b.own('#e8e3d8', 160, 106, 192, 26); b.glass(166, 132, 180, 268, 1, 2, 11); b.own('#dcd6c9', 152, 400, 208, 16); b.shade(152, 416, 208, 7, 0.4); break;
    case WALL.brickPlain: bricks(b); b.grain(0.03); break;
    case WALL.modern: b.grain(0.03); b.shade(0, 0, S, 4, 0.3); b.shade(0, 0, 4, S, 0.3); b.glass(74, 142, 364, 236, 3, 1, 10, '#dfe1e1'); b.fill('#d9d9d6', 66, 378, 380, 9); b.shade(66, 387, 380, 7, 0.25); break;
    case WALL.sheet: for (let x = 0; x < S; x += 16) { b.fill('#e3e5e6', x, 0, 6, S); b.fill('#c3c7c9', x + 6, 0, 4, S); b.fill('#f6f7f7', x + 10, 0, 6, S); } b.shade(0, 0, S, 3, 0.4); b.grain(0.025, 2500); break;
    case WALL.church: { joints(b, 40, 96, 0.13); b.grain(0.05); const w = 128, x = (S - w) / 2, y = 120, h = 300; g.fillStyle = '#fbf7ec'; g.beginPath(); g.arc(S / 2, y + w / 2, w / 2 + 20, Math.PI, 0); g.lineTo(S / 2 + w / 2 + 20, y + h); g.lineTo(S / 2 - w / 2 - 20, y + h); g.fill(); g.fillStyle = '#171c22'; g.beginPath(); g.arc(S / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(S / 2 + w / 2, y + h); g.lineTo(S / 2 - w / 2, y + h); g.fill(); g.strokeStyle = '#4b5055'; g.lineWidth = 4; for (let q = 1; q < 4; q++) { g.beginPath(); g.moveTo(x + (w * q) / 4, y + 20); g.lineTo(x + (w * q) / 4, y + h); g.stroke(); } for (let q = y + 40; q < y + h; q += 34) { g.beginPath(); g.moveTo(x, q); g.lineTo(x + w, q); g.stroke(); } b.keep.push({ x, y, w, h, a: 0.02, round: 1 }); break; }
    case WALL.shop: b.grain(0.04); b.own('#6a655c', 22, 86, 468, 426); b.fill('#e9e2d2', 22, 50, 468, 72); b.shade(22, 118, 468, 8, 0.5); b.glass(36, 130, 300, 340, 2, 1, 8, '#837c70'); b.glass(350, 130, 126, 372, 1, 1, 9, '#837c70'); for (let k = 0; k < 16; k++) { b.fill(['rgba(214,190,150,.32)', 'rgba(160,80,60,.30)', 'rgba(120,150,165,.28)', 'rgba(230,226,214,.30)'][k % 4], 50 + R() * 250, 300 + R() * 110, 12 + R() * 26, 24 + R() * 50); } b.own('#c9c4b8', 400, 330, 6, 42); b.own('#5d5a55', 36, 470, 300, 42); break;
    case WALL.base: for (let r = 0; r < 8; r++) { b.shade(0, r * 64, S, 6, 0.2); b.fill('rgba(255,255,255,.5)', 0, r * 64 + 6, S, 3); } b.grain(0.045); b.fill('#fbf8f0', 138, 108, 236, 288); b.glass(158, 128, 196, 262, 2, 2); b.fill('#fbf8f0', 126, 392, 260, 16); b.shade(126, 408, 260, 7, 0.32); break;
    case WALL.door: for (let r = 0; r < 8; r++) { b.shade(0, r * 64, S, 6, 0.2); b.fill('rgba(255,255,255,.5)', 0, r * 64 + 6, S, 3); } b.grain(0.045); b.fill('#fbf8f0', 122, 60, 268, 452); b.glass(148, 86, 216, 62, 3, 1, 7, '#4b3525'); b.own('#4f3826', 148, 148, 216, 364); b.shade(254, 148, 4, 364, 0.6); for (const x of [162, 270]) for (const y of [166, 284, 400]) { b.shade(x, y, 80, 98, 0.22); b.fill('rgba(255,240,220,.08)', x + 6, y + 6, 68, 86); } b.own('#c8b07a', 244, 330, 7, 26); break;
    case WALL.gate: b.grain(0.05); b.own('#8d8f8d', 50, 70, 412, 442); for (let y = 76; y < S; y += 26) b.shade(50, y, 412, 5, 0.28); b.shade(50, 70, 412, 10, 0.4); break;
    case WALL.stone: { joints(b, 85, 170, 0.22); b.grain(0.07); break; }
  } return b.done;
});

/** Roof coverings, each averaging mid grey so that the colour comes from the aerial photo. One picture is 2.4 m wide. */
export const ROOF = { clay: 0, slate: 1, seam: 2, gravel: 3, sheet: 4 } as const;
export const roofSheets = () => sheets(5, (g, i) => {
  const R = rng(i + 71), f = (v: number, x: number, y: number, w: number, h: number) => { const q = Math.max(0, Math.min(255, v)) | 0; g.fillStyle = `rgb(${q},${q},${q})`; g.fillRect(x, y, w, h); }; f(186, 0, 0, S, S);
  if (i === ROOF.clay) { const w = S / 12, h = S / 8; for (let r = 0; r < 8; r++) for (let c = 0; c < 12; c++) { const v = 172 + R() * 46; for (let x = 0; x < w; x += 3) f(v * (0.72 + 0.4 * Math.sin((x / w) * Math.PI)), c * w + x, r * h, 3, h); g.fillStyle = 'rgba(0,0,0,.38)'; g.fillRect(c * w, r * h + h - 7, w, 7); } }
  else if (i === ROOF.slate) { const w = S / 9, h = S / 13; for (let r = 0; r < 13; r++) for (let c = -1; c < 9; c++) { f(160 + R() * 56, c * w + (r % 2 ? w / 2 : 0) + 1, r * h, w - 2, h - 3); } g.fillStyle = 'rgba(0,0,0,.25)'; for (let r = 1; r <= 13; r++) g.fillRect(0, r * h - 3, S, 3); }
  else if (i === ROOF.seam) { for (let c = 0; c < 4; c++) { f(182 + R() * 14, (c * S) / 4, 0, S / 4, S); f(235, (c * S) / 4, 0, 6, S); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect((c * S) / 4 + 6, 0, 5, S); } for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},.025)`; g.fillRect(R() * S, R() * S, 4 + R() * 30, 20 + R() * 90); } }
  else if (i === ROOF.gravel) { for (let k = 0; k < 15000; k++) f(150 + R() * 78, R() * S, R() * S, 2 + R() * 3, 2 + R() * 3); }
  else for (let x = 0; x < S; x += 32) { f(168, x, 0, 10, S); f(208, x + 10, 0, 14, S); f(182, x + 24, 0, 8, S); }
  return (p) => { for (let k = 3; k < p.length; k += 4) p[k] = 255; };
});
