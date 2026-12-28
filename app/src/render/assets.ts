import * as THREE from 'three/webgpu';
import { ask } from '../net';
import { detail } from '../quality';
import info from './scans.json';
import { readTrees, type Trees } from './trees';

/** Surface scans from polyhaven.com (CC0), packed by tools/textures/pack.py. */
export type ScanName = keyof typeof info;
export interface Scan { color: THREE.Texture; normal: THREE.Texture; size: number; mean: [number, number, number] }
/** Several ground scans in one texture, so the terrain shader stays within the sampler limit. */
export interface ScanStack { color: THREE.Texture; normal: THREE.Texture; layer: Record<string, { at: number; size: number; mean: [number, number, number] }> }

const url = (f: string) => `${import.meta.env.BASE_URL}scans/${detail.scans}${f}`;
/** The app's own files asked for so far and how much of each has arrived, from 0 to 1. `told` hears of every change. */
export const files = { got: new Map<string, number>(), told: () => {}, set(url: string, share: number) { this.got.set(url, Math.max(share, this.got.get(url) ?? 0)); this.told(); } };
/** Files of the app itself. Without one of them there is no picture. */
export async function part<T>(url: string, read: (b: Blob) => Promise<T>): Promise<T> { files.set(url, 0); const got = await ask(url, async (b) => { const v = await read(b); files.set(url, 1); return v; }, { got: (share) => files.set(url, share * 0.95) /* the rest is unpacking it */ }).catch((e) => { console.error(e); return null; }); if (got === null) throw new Error('The ride did not load completely. Check your connection and try again.'); return got; }
const picture = (f: string): Promise<ImageBitmap> => part(url(f), (b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' }));
function dress<T extends THREE.Texture>(t: T, srgb: boolean): T { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; }
const about = (n: ScanName) => ({ size: info[n].size, mean: info[n].mean as [number, number, number] });

export async function scan(n: ScanName): Promise<Scan> {
  const [c, q] = await Promise.all([picture(`${n}_c.jpg`), picture(`${n}_n.jpg`)]), one = (b: ImageBitmap, s: boolean) => { const t = new THREE.Texture(b as any); t.flipY = false; return dress(t, s); };
  return { color: one(c, true), normal: one(q, false), ...about(n) };
}
export async function stack(names: ScanName[], n = 1024 * detail.scale): Promise<ScanStack> {
  const g = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!, join = async (k: 'c' | 'n') => {
    const d = new Uint8Array(n * n * 4 * names.length); for (const [i, b] of (await Promise.all(names.map((m) => picture(`${m}_${k}.jpg`)))).entries()) { g.drawImage(b, 0, 0, n, n); d.set(g.getImageData(0, 0, n, n).data, i * n * n * 4); b.close(); }
    const t = new THREE.DataArrayTexture(d, n, n, names.length); t.format = THREE.RGBAFormat; return dress(t, k === 'c');
  };
  const [color, normal] = await Promise.all([join('c'), join('n')]); return { color, normal, layer: Object.fromEntries(names.map((m, i) => [m, { at: i, ...about(m) }])) };
}

export interface Pair { color: THREE.Texture; normal: THREE.Texture }
/** Grass scanned (tools/textures/foliage.py) and trees grown (tools/blender/grow.py and trees.py): two sheets of pictures of boughs, two of whole trees, and the shapes of the trees. */
export interface Foliage { bough: Pair; leaves: Pair; tufts: THREE.Texture; bark: Scan; tall: Pair; broad: Pair; trees: Trees }
export async function foliage(): Promise<Foliage> {
  const one = async (f: string, srgb: boolean) => { const t = new THREE.Texture((await picture(f)) as any); t.flipY = false; dress(t, srgb); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; return t; }, [bc, bn, lc, ln, tufts, bark, fc, fn, cc, cn, trees] = await Promise.all([one('bough.webp', true), one('bough_n.jpg', false), one('leaves.webp', true), one('leaves_n.jpg', false), one('tufts.webp', true), scan('bark'), one('tall.webp', true), one('tall_n.jpg', false), one('broad.webp', true), one('broad_n.jpg', false), part(`${import.meta.env.BASE_URL}scans/trees.bin`, async (b) => readTrees(await b.arrayBuffer()))]);
  return { bough: { color: bc, normal: bn }, leaves: { color: lc, normal: ln }, tufts, bark, tall: { color: fc, normal: fn }, broad: { color: cc, normal: cn }, trees };
}
