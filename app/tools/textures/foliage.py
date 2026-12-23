"""Packs the pictures of plants into sheets. Needs Pillow and numpy.

    python3 foliage.py <folder with the pictures> ../../public/scans [tufts] [boughs] [trees]

`tufts` come from tools/blender/foliage.py, `boughs` and `trees` from tools/blender/trees.py.
"""
import os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]; POOL = ThreadPoolExecutor(4)
load = lambda n: np.asarray(Image.open(f'{src}/{n}.png').convert('RGBA')).astype(np.float32) / 255
def bleed(im):  # carry colour out past the edges, so smaller mips do not turn dark
    h, w = im.shape[:2]; k = im[..., 3:]; q = np.dstack([im[..., :3] * k, k]).astype(np.float32); size = lambda a, w, h, how: np.dstack([np.asarray(Image.fromarray(a[..., j]).resize((w, h), how)) for j in range(a.shape[2])]); fill = np.zeros((h, w, 3), np.float32); left = np.ones((h, w, 1), np.float32)
    for r in (4, 16, 64, 256): b = size(size(q, max(1, w // r), max(1, h // r), Image.BOX), w, h, Image.BILINEAR); g = np.clip(b[..., 3:] * 20, 0, 1) * left; fill += b[..., :3] / np.maximum(b[..., 3:], 1e-4) * g; left = left - g
    fill += left * q[..., :3].sum((0, 1)) / max(q[..., 3].sum(), 1); a = np.clip(k * 1.5, 0, 1); return np.clip(np.dstack([im[..., :3] * a + fill * (1 - a), k]), 0, 1)
def save(name, im, q=88): p = f'{out}/{name}'; i = Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)); i.save(p, quality=q, method=4, exact=True) if name.endswith('webp') else i.convert('RGB').save(p, quality=q, subsampling=0); print(name, i.size, round(os.path.getsize(p) / 1e6, 2), 'MB')
def clear(a):  # the grass scan leaves black where its leaf shapes should be cut out
    l = a[..., :3].max(2); r = a.copy(); r[..., 3] *= np.clip((l - 0.1) / 0.08, 0, 1); return r
grid = lambda cells, cols: np.vstack([np.hstack(cells[i:i + cols]) for i in range(0, len(cells), cols)][::-1])  # picture 0 ends up bottom left, where uv starts
which = set(sys.argv[3:]) or {'tufts', 'boughs', 'trees'}
def fit(a, w, h):  # colour counts by how much it covers, so empty parts do not darken the edges
    k = a[..., 3:]; q = np.dstack([a[..., :3] * k, k]); r = np.dstack([np.asarray(Image.fromarray(q[..., j].astype(np.float32)).resize((w, h), Image.LANCZOS)) for j in range(4)]).clip(0, 1); return np.dstack([(r[..., :3] / np.maximum(r[..., 3:], 1e-3)).clip(0, 1), r[..., 3]])
def pack(name, rows, w, h, small=1):  # `small`: directions keep this share of the size
    for tag, ext, z in (('c', '.webp', 1), ('n', '_n.jpg', small)): cells = [list(POOL.map(lambda p: bleed(fit(load(f'{p}_{tag}'), int(w * z), int(h * z))), r)) for r in rows][::-1]; im = np.vstack([np.hstack(r) for r in cells]); save(name + ext, im if tag == 'c' else im[..., :3], 80 if tag == 'c' else 85)
if 'tufts' in which: save('tufts.webp', grid([bleed(clear(load(f'tuft{k}_0_c'))) for k in range(8)], 4))
if 'boughs' in which: pack('bough', [['spruce0', 'spruce1'], ['spruce2', 'spruce3']], 1024, 512); pack('leaves', [['beech0', 'beech1'], ['beech2', 'beech3']], 768, 768, 2 / 3)
if 'trees' in which:  # rows as in src/render/plants.ts, from the bottom up
    tall, broad = ['spruceA', 'spruceB', 'spruceC', 'beechA', 'beechB'], ['beechC', 'bushA', 'bushB']; sides = lambda l: [[f'{n}{k}' for k in range(8)] for n in l]; pack('tall', sides(tall), 320, 1024, 0.5); pack('broad', sides(broad), 512, 512, 0.5)
