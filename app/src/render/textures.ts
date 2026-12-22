import * as THREE from 'three/webgpu';
import { detail } from '../quality';

/** Textures are computed here rather than downloaded, so they carry no licence and tile exactly. */
const hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function rng(seed: number) { let s = seed | 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519); s = Math.imul(s ^ (s >>> 13), 3266489917); s ^= s >>> 16; return (s >>> 0) / 4294967296; }; }
const mod = (a: number, n: number) => ((a % n) + n) % n;
function vnoise(x: number, y: number, p: number, s: number) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), h = (m: number, n: number) => hash(mod(m, p), mod(n, p), s); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; }
export function fbm(u: number, v: number, p: number, oct: number, s = 1) { let a = 0.5, t = 0, w = 0; for (let o = 0; o < oct; o++) { t += a * vnoise(u * p, v * p, p, s + o * 17); w += a; a *= 0.5; p *= 2; } return t / w; }
/** Distance to the nearest and second nearest cell centre, and the nearest cell's random value. */
function worley(u: number, v: number, p: number, s: number, o: number[]) { const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9, id = 0; for (let m = -1; m <= 1; m++) for (let n = -1; n <= 1; n++) { const cx = mod(i + m, p), cy = mod(j + n, p), dx = i + m + 0.15 + 0.7 * hash(cx, cy, s) - x, dy = j + n + 0.15 + 0.7 * hash(cx, cy, s + 5) - y, d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; id = hash(cx, cy, s + 9); } else if (d < b) b = d; } o[0] = a; o[1] = b; o[2] = id; return o; }

export interface Maps { color: THREE.DataTexture; normal: THREE.DataTexture }
function finish(data: Uint8Array, n: number, srgb: boolean) { const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; }
/** h in millimetres over a tile of `size` metres; alpha of the normal map carries roughness. */
function normalFrom(h: Float32Array, rough: Float32Array, n: number, size: number, gain = 1) { const d = new Uint8Array(n * n * 4), k = (gain * n) / (2000 * size); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * k, dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * k, l = 1 / Math.hypot(dx, dy, 1), i = (y * n + x) * 4; d[i] = (-dx * l * 0.5 + 0.5) * 255; d[i + 1] = (-dy * l * 0.5 + 0.5) * 255; d[i + 2] = (l * 0.5 + 0.5) * 255; d[i + 3] = rough[y * n + x] * 255; } return finish(d, n, false); }

/** Asphalt: 8 mm aggregate in dark binder. Tile is 1.2 m. */
export function asphalt(): Maps {
  const n = 1024, c = new Uint8Array(n * n * 4), h = new Float32Array(n * n), r = new Float32Array(n * n), w = [0, 0, 0];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, i = y * n + x; worley(u, v, 128, 3, w); const edge = Math.min(1, (w[1] - w[0]) * 3.2), id = w[2], fine = hash(x, y, 77), big = fbm(u, v, 5, 4, 21), top = edge * (id > 0.22 ? 1 : 0.25); h[i] = top * (1.1 + id * 0.7) + fine * 0.16; const g = 60 + top * (30 + id * 62) + (fine - 0.5) * 20 + (big - 0.5) * 26, warm = (hash((id * 9999) | 0, 3, 5) - 0.5) * 12; c[i * 4] = g + warm; c[i * 4 + 1] = g + warm * 0.4; c[i * 4 + 2] = g - warm * 0.7; c[i * 4 + 3] = 255; r[i] = 0.97 - top * 0.16; }
  return { color: finish(c, n, true), normal: normalFrom(h, r, n, 1.2, 1) };
}
/** Granite setts in offset rows. Tile is 1.2 m, ten by ten stones; colour alpha is stone (1) or joint (0). */
export function sett(): Maps {
  const n = 1024, c = new Uint8Array(n * n * 4), h = new Float32Array(n * n), r = new Float32Array(n * n), K = 10;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, i = y * n + x, wob = (fbm(u, v, 14, 2, 4) - 0.5) * 0.22, fy = v * K + wob, row = mod(Math.floor(fy), K), fx = u * K + (row % 2) * 0.5 + (fbm(v, u, 14, 2, 9) - 0.5) * 0.22, col = mod(Math.floor(fx), K), id = hash(col, row, 41), a = Math.abs(mod(fx, 1) - 0.5) * 2, b = Math.abs(mod(fy, 1) - 0.5) * 2, q = Math.pow(Math.pow(a, 5) + Math.pow(b, 5), 0.2), stone = Math.max(0, Math.min(1, (0.9 - q) * 11)), dome = 1 - q * q * 0.55, grain = hash(x >> 1, y >> 1, 8), big = fbm(u, v, 30, 3, 31); h[i] = stone * (9 + dome * 7 + id * 3 + big * 2.5) + grain * 0.5; const g = stone * (88 + id * 52 + (grain - 0.5) * 34 + (big - 0.5) * 40) + (1 - stone) * (58 + grain * 24), t = (hash(col, row, 44) - 0.5) * 16; c[i * 4] = g + t; c[i * 4 + 1] = g + t * 0.3; c[i * 4 + 2] = g - t * 0.5; c[i * 4 + 3] = stone * 255; r[i] = 0.95 - stone * 0.32; }
  return { color: finish(c, n, true), normal: normalFrom(h, r, n, 1.2, 0.55) };
}
/** Brushed concrete with a faint transverse texture. */
export function concrete(): Maps {
  const n = 512, c = new Uint8Array(n * n * 4), h = new Float32Array(n * n), r = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, i = y * n + x, br = hash(x >> 1, y >> 6, 5) * 0.6 + hash(x, y, 6) * 0.4, big = fbm(u, v, 4, 5, 3), pit = hash(x >> 1, y >> 1, 12) > 0.985 ? 1 : 0; h[i] = br * 0.8 - pit * 1.4; const g = 148 + (big - 0.5) * 60 + (br - 0.5) * 16 - pit * 40; c[i * 4] = g + 3; c[i * 4 + 1] = g; c[i * 4 + 2] = g - 9; c[i * 4 + 3] = 255; r[i] = 0.92; }
  return { color: finish(c, n, true), normal: normalFrom(h, r, n, 1.2) };
}
/**
 * Close-up detail multiplied over the aerial photo. Red: turf, green: gravel, blue: rock,
 * each averaging one half so the photo keeps its brightness. Alpha: height for the normal.
 */
export function ground(): { detail: THREE.DataTexture; normal: THREE.DataTexture } {
  const n = 1024, c = new Uint8Array(n * n * 4), h = new Float32Array(n * n), r = new Float32Array(n * n).fill(0.95), turf = new Float32Array(n * n).fill(0.25), R = rng(5), w = [0, 0, 0];
  for (let b = 0; b < 26000; b++) { let x = R() * n, y = R() * n, a = R() * 6.283; const L = 14 + R() * 30, lum = 0.25 + R() * 0.75, cv = (R() - 0.5) * 0.09; for (let t = 0; t < L; t++) { x += Math.cos(a); y += Math.sin(a); a += cv; const i = mod(y | 0, n) * n + mod(x | 0, n), k = lum * (0.55 + (0.45 * t) / L); turf[i] = Math.max(turf[i] * 0.35, k); if (t < L * 0.6) { const j = mod((y | 0) + 1, n) * n + mod(x | 0, n); turf[j] = Math.max(turf[j] * 0.5, k * 0.85); } } }
  let m = [0, 0, 0]; const G = new Float32Array(n * n), K = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, i = y * n + x; worley(u, v, 46, 3, w); const s1 = Math.min(1, (w[1] - w[0]) * 2.6) * (0.45 + w[2] * 0.55); worley(u, v, 110, 8, w); const s2 = Math.min(1, (w[1] - w[0]) * 2.6) * (0.4 + w[2] * 0.6); G[i] = Math.max(s1, s2 * 0.75) * 0.8 + hash(x, y, 4) * 0.2; const f = fbm(u, v, 6, 6, 60), rid = 1 - Math.abs(fbm(u, v, 9, 5, 90) - 0.5) * 6; K[i] = f * 0.8 + Math.max(0, rid) * -0.25 + 0.25; h[i] = G[i] * 5; m[0] += turf[i]; m[1] += G[i]; m[2] += K[i]; }
  m = m.map((q) => q / (n * n)); for (let i = 0; i < n * n; i++) { c[i * 4] = Math.min(255, (turf[i] / m[0]) * 127); c[i * 4 + 1] = Math.min(255, (G[i] / m[1]) * 127); c[i * 4 + 2] = Math.max(0, Math.min(255, (K[i] / m[2]) * 127)); c[i * 4 + 3] = 255; h[i] = h[i] * 0.6 + turf[i] * 3; }
  return { detail: finish(c, n, false), normal: normalFrom(h, r, n, 1.6, 0.8) };
}
/** Low-frequency tileable noise in four channels, for breaking up repeats, puddles, dirt and cracks. */
export function clouds(): THREE.DataTexture {
  const n = 512, c = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, i = (y * n + x) * 4; c[i] = fbm(u, v, 4, 6, 2) * 255; c[i + 1] = fbm(u, v, 9, 5, 40) * 255; const e = Math.abs(fbm(u, v, 5, 6, 80) - 0.5); c[i + 2] = Math.max(0, 1 - e * 150) * 255; c[i + 3] = fbm(u, v, 24, 4, 120) * 255; } return finish(c, n, false);
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, mips = true): THREE.CanvasTexture { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = mips; return t; }
/** Fill transparent texels with the average colour so mipmaps do not pick up dark edges. */
function bleed(g: CanvasRenderingContext2D, w: number, h: number, col: [number, number, number]) { const d = g.getImageData(0, 0, w, h), a = d.data; for (let i = 0; i < a.length; i += 4) if (a[i + 3] < 8) { a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2]; a[i + 3] = 1; } g.putImageData(d, 0, 0); }

/** One spruce bough seen from above: main twig along +x with needled side twigs and open gaps. */
export const spruceBough = () => canvasTex(1024, 512, (g) => {
  const R = rng(9), needle = (x: number, y: number, a: number, l: number, s: number) => { g.strokeStyle = `rgb(${34 + s * 44 | 0},${58 + s * 56 | 0},${30 + s * 24 | 0})`; g.lineWidth = 2.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); };
  const twig = (x: number, y: number, a: number, L: number, w: number, dense: number) => { const c = (R() - 0.5) * 0.004; g.strokeStyle = '#54432f'; let px = x, py = y; for (let t = 0; t < L; t += 4) { const q = a + c * t, nx = px + Math.cos(q) * 4, ny = py + Math.sin(q) * 4; g.lineWidth = Math.max(1, w * (1 - t / L)); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); for (let k = 0; k < dense; k++) for (const s of [1, -1]) needle(px, py, q + s * (0.55 + R() * 0.6), 11 + R() * 9, R()); px = nx; py = ny; } };
  for (let t = 60; t < 980; t += 46) for (const s of [1, -1]) { const L = (1 - t / 1060) * 232 * (0.7 + R() * 0.45) + 26, a = s * (0.7 + R() * 0.3), x = t + R() * 14; twig(x, 256, a, L, 4, 2); for (let u = 0.35; u < 0.9; u += 0.3) if (L > 90) twig(x + Math.cos(a) * L * u, 256 + Math.sin(a) * L * u, a - s * (0.5 + R() * 0.4), L * 0.34, 2, 2); } twig(4, 256, 0, 1006, 8, 2); bleed(g, 1024, 512, [50, 82, 42]);
});
/** Sprigs with separate leaves, so light and background show through the crown. */
export const leafCluster = () => canvasTex(1024, 1024, (g) => {
  const R = rng(23), leaf = (x: number, y: number, a: number, l: number) => { const s = R(); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `rgb(${60 + s * 66 | 0},${92 + s * 66 | 0},${34 + s * 30 | 0})`; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.45, -l * 0.42, l, 0); g.quadraticCurveTo(l * 0.45, l * 0.42, 0, 0); g.fill(); g.fillStyle = 'rgba(20,40,10,.22)'; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.45, l * 0.42, l, 0); g.lineTo(0, 0); g.fill(); g.restore(); };
  const sprig = (x: number, y: number, a: number, L: number, d: number) => { const c = (R() - 0.5) * 0.006; g.lineCap = 'round'; for (let t = 0; t < L; t += 6) { a += c * 6; const nx = x + Math.cos(a) * 6, ny = y + Math.sin(a) * 6; g.strokeStyle = '#5b4a33'; g.lineWidth = Math.max(1.5, (d ? 3 : 7) * (1 - t / L)); g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); x = nx; y = ny; if (t > 24 && (t / 6) % 3 < 1) for (const s of [1, -1]) if (R() < 0.86) leaf(x, y, a + s * (0.6 + R() * 0.6), 34 + R() * 24); if (!d && t > 60 && (t / 6) % 9 < 1) sprig(x, y, a + (R() < 0.5 ? 1 : -1) * (0.6 + R() * 0.4), L * (0.3 + R() * 0.2), 1); } leaf(x, y, a, 46); };
  for (let i = 0; i < 9; i++) sprig(512 + (R() - 0.5) * 60, 512 + (R() - 0.5) * 60, (i / 9) * 6.283 + R() * 0.4, 330 + R() * 110, 0); bleed(g, 1024, 1024, [84, 118, 48]);
});
/** Grass blades on a card, white so the instance colour decides the hue. */
export const grassCard = () => canvasTex(256, 256, (g) => {
  const R = rng(31); for (let i = 0; i < 62; i++) { const x = 14 + R() * 228, l = 90 + R() * 150, b = (R() - 0.5) * 90, w = 3 + R() * 4, s = 150 + R() * 105 | 0, gr = g.createLinearGradient(0, 256, 0, 256 - l); gr.addColorStop(0, `rgb(${s * 0.45 | 0},${s * 0.45 | 0},${s * 0.42 | 0})`); gr.addColorStop(1, `rgb(${s},${s},${s * 0.86 | 0})`); g.fillStyle = gr; g.beginPath(); g.moveTo(x - w, 256); g.quadraticCurveTo(x - w * 0.6 + b * 0.25, 256 - l * 0.6, x + b, 256 - l); g.quadraticCurveTo(x + w * 0.8 + b * 0.25, 256 - l * 0.6, x + w, 256); g.fill(); } bleed(g, 256, 256, [180, 180, 160]);
});
export const bark = () => canvasTex(128, 256, (g) => { const d = g.createImageData(128, 256); for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) { const f = fbm(x / 128, (y / 256) * 0.5, 14, 4, 3), q = 52 + f * 78, i = (y * 128 + x) * 4; d.data[i] = q * 1.06; d.data[i + 1] = q * 0.92; d.data[i + 2] = q * 0.78; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); });
/** Rendered wall with rows of windows. One tile is a 3 m by 2.8 m bay. */
export const facade = (seed: number) => canvasTex(256, 256, (g) => {
  const R = rng(seed + 3), pal = ['#e8e0d0', '#d9cdb4', '#efeae0', '#cfc3ab', '#e3d3b0', '#b9a88c'], base = pal[Math.floor(R() * pal.length)]; g.fillStyle = base; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '60,50,40'},.045)`; g.fillRect(R() * 256, R() * 256, 5, 5); }
  g.fillStyle = '#7d6b55'; g.fillRect(84, 66, 88, 124); g.fillStyle = '#f2f0ea'; g.fillRect(90, 72, 76, 108); const s = g.createLinearGradient(90, 72, 166, 180); s.addColorStop(0, '#3d4a55'); s.addColorStop(1, '#1b2228'); g.fillStyle = s; g.fillRect(96, 78, 30, 96); g.fillRect(130, 78, 30, 96); g.fillStyle = seed % 2 ? '#5d3a22' : '#3f5a3c'; g.fillRect(48, 70, 34, 114); g.fillRect(174, 70, 34, 114); g.fillStyle = '#9d9484'; g.fillRect(80, 188, 96, 8);
});
export const roofTile = (seed: number) => canvasTex(256, 256, (g) => { const R = rng(seed + 50), hue = [['120', '62', '44'], ['84', '80', '78'], ['104', '72', '52']][seed % 3].map(Number); for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) { const k = 0.78 + R() * 0.34; g.fillStyle = `rgb(${hue.map((v) => (v * k) | 0)})`; g.fillRect(c * 21.4 + (r % 2) * 10.7 - 10, r * 21.4, 21, 20.6); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, r * 21.4 + 19, 256, 2.4); } });
export const chevron = () => canvasTex(256, 256, (g) => { g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#c3161c'; g.beginPath(); g.moveTo(60, 18); g.lineTo(130, 18); g.lineTo(206, 128); g.lineTo(130, 238); g.lineTo(60, 238); g.lineTo(136, 128); g.fill(); g.strokeStyle = '#c3161c'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 246); });
/** The photo at a size this device can hold. The original stays as it is: the road's width was measured from it. */
const fitted = (c: OffscreenCanvas) => { const k = detail.photo / Math.max(c.width, c.height); if (k >= 1) return c; const s = new OffscreenCanvas(Math.round(c.width * k), Math.round(c.height * k)), g = s.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, s.width, s.height); return s; };
export function orthoTexture(full: OffscreenCanvas): THREE.Texture { const c = fitted(full), t = new THREE.CanvasTexture(c as unknown as HTMLCanvasElement); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; }
