import * as THREE from 'three/webgpu';
import { attribute, texture, uv, varying } from 'three/tsl';
import type { Ground } from '../world/ground';
import type { Line, Look } from '../world/street';
import { Skin, skins } from './houses';
import { U } from './materials';
import { rng } from './textures';
import { WALL } from './walls';

type V3 = [number, number, number];
/** One picture is a panel between two posts, this wide [m] */
const PANEL = 2.5, W = 512, H = 256;
const lin = (s: string): V3 => [1, 3, 5].map((i) => Math.pow(parseInt(s.slice(i, i + 2), 16) / 255, 2.2)) as V3;
/** Usual colours of each kind; the picture is multiplied by them, as light and not as screen values */
const TINT: Record<Look, V3[]> = { planks: ['#6b4a33', '#59402f', '#7d6048', '#4a3f37', '#8a7660'].map(lin), pales: ['#3b3f3e', '#4a3a30', '#36473a', '#5a5c5a'].map(lin), mesh: ['#3f5a45', '#4a4e4c'].map(lin), plaster: ['#d9d1bd', '#c9c2b0', '#dcd8cc', '#cdb990'].map(lin), brick: ['#9a5a43', '#8a4f3c', '#7d4a3a'].map(lin) }, CONCRETE = lin('#a5a19a');

const drawn = new Map<Look, THREE.MeshStandardNodeMaterial>();
/** Picture and material of a see-through or boarded kind. They serve every place, like those of the houses. */
function panel(look: 'planks' | 'pales' | 'mesh'): THREE.MeshStandardNodeMaterial {
  const old = drawn.get(look); if (old) return old; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, R = rng(look.length), post = (w: number) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w / 2, H); g.fillRect(W - w / 2, 0, w / 2, H); };
  if (look === 'planks') { const n = 9, h = H / n; for (let k = 0; k < n; k++) { const v = 205 + R() * 50; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, k * h, W, h); for (let q = 0; q < 26; q++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},.07)`; g.fillRect(R() * W, k * h + R() * h, 60 + R() * 200, 1 + R() * 2); } g.fillStyle = 'rgba(0,0,0,.72)'; g.fillRect(0, (k + 1) * h - 4, W, 4); } g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(16, 0, 5, H); post(28); }
  else if (look === 'pales') { g.fillStyle = '#fff'; for (let x = 10; x < W; x += 26) g.fillRect(x, 8, 9, H - 8); g.fillRect(0, 22, W, 10); g.fillRect(0, H - 40, W, 10); post(16); }
  else { g.fillStyle = 'rgba(255,255,255,.95)'; for (let x = 5; x < W; x += 10.2) g.fillRect(x, 0, 2, H); for (let y = 3; y < H; y += 34) g.fillRect(0, y, W, 3); post(12); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; const solid = look === 'planks', m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: solid ? 0.85 : 0.5, metalness: solid ? 0 : 0.35 }), tint = varying(attribute<'vec3'>('color', 'vec3'));
  // from afar pales and wire blend into a veil instead of vanishing
  if (!solid) { m.transparent = true; m.alphaTest = 0.06; m.depthWrite = look === 'pales'; } const p = texture(t, uv()) as any, shade = (tint as any).mul(U.wet.mul(-0.3).add(1)); m.colorNode = solid ? p.rgb.mul(shade) : shade; if (!solid) m.opacityNode = p.a; drawn.set(look, m); return m;
}

/** The garden fences: boards or pales on a low concrete foot, wire panels, plastered or brick walls. */
export function fences(lines: Line[], gr: Ground): THREE.Group {
  const G = new THREE.Group(), wall = new Skin(), thin: Record<'planks' | 'pales' | 'mesh', Skin> = { planks: new Skin(), pales: new Skin(), mesh: new Skin() };
  for (const l of lines) {
    if (!l.look) continue; const [x0, y0] = l.pts[0], tints = TINT[l.look], tint = tints[Math.abs(Math.round(x0 * 5 + y0 * 11)) % tints.length], mass = l.look === 'plaster' || l.look === 'brick', T = mass ? 0.13 : 0.07, foot = mass ? l.h : l.look === 'mesh' ? 0 : 0.28, layer = l.look === 'brick' ? WALL.brickPlain : WALL.plain, body = mass ? tint : CONCRETE; let run = 0;
    const slab = (a: V3, b: V3, nx: number, ny: number, t: number, high: number, col: V3, deep: number) => { for (const o of [1, -1]) wall.poly([[a[0] + nx * t * o, a[1] + ny * t * o, a[2] - deep], [b[0] + nx * t * o, b[1] + ny * t * o, b[2] - deep], [b[0] + nx * t * o, b[1] + ny * t * o, b[2] + high], [a[0] + nx * t * o, a[1] + ny * t * o, a[2] + high]], [nx * o, ny * o, 0], [[run / 3, 0], [(run + Math.hypot(b[0] - a[0], b[1] - a[1])) / 3, 0], [(run + Math.hypot(b[0] - a[0], b[1] - a[1])) / 3, (high + deep) / 3], [run / 3, (high + deep) / 3]], col, layer); wall.poly([[a[0] + nx * t, a[1] + ny * t, a[2] + high], [a[0] - nx * t, a[1] - ny * t, a[2] + high], [b[0] - nx * t, b[1] - ny * t, b[2] + high], [b[0] + nx * t, b[1] + ny * t, b[2] + high]], [0, 0, 1], [[0, 0], [0.1, 0], [0.1, 0.4], [0, 0.4]], mass ? CONCRETE : col, WALL.plain); };
    const on = l.pts.map(([x, y]): V3 => [x, y, gr.height(x, y)]), total = l.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l.pts[i - 1][0], p[1] - l.pts[i - 1][1]) : 0), 0), stretch = Math.max(1, Math.round(total / PANEL)) / total;
    for (let i = 1; i < on.length; i++) {
      const a = on[i - 1], b = on[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.02) continue; const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; if (foot) slab(a, b, nx, ny, T, foot, body, 0.35);
      if (!mass) thin[l.look as 'planks'].poly([[a[0], a[1], a[2] + foot - 0.03], [b[0], b[1], b[2] + foot - 0.03], [b[0], b[1], b[2] + l.h], [a[0], a[1], a[2] + l.h]], [nx, ny, 0], [[run * stretch, 0], [(run + L) * stretch, 0], [(run + L) * stretch, 1], [run * stretch, 1]], tint, 0); run += L;
    }
    // a pillar where the fence begins and ends
    if (l.look !== 'mesh') for (const [e, q] of [[0, 1], [on.length - 1, on.length - 2]]) { const p = on[e], o = on[q], L = Math.hypot(o[0] - p[0], o[1] - p[1]) || 1, ux = (o[0] - p[0]) / L, uy = (o[1] - p[1]) / L, s = mass ? 0.19 : 0.13; slab([p[0] - ux * s, p[1] - uy * s, p[2]], [p[0] + ux * s, p[1] + uy * s, p[2]], -uy, ux, s, l.h + 0.08, body, 0.35); for (const k of [1, -1]) { const x = p[0] + ux * s * k, y = p[1] + uy * s * k; wall.poly([[x - uy * s, y + ux * s, p[2] - 0.35], [x + uy * s, y - ux * s, p[2] - 0.35], [x + uy * s, y - ux * s, p[2] + l.h + 0.08], [x - uy * s, y + ux * s, p[2] + l.h + 0.08]], [ux * k, uy * k, 0], [[0, 0], [0.12, 0], [0.12, 0.6], [0, 0.6]], body, layer); } }
  }
  if (wall.p.length) G.add(wall.mesh(skins().wall)); for (const k of ['planks', 'pales', 'mesh'] as const) if (thin[k].p.length) { const o = thin[k].mesh(panel(k)); o.castShadow = k !== 'mesh'; G.add(o); } return G;
}
