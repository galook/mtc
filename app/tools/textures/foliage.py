"""Packs the pictures from tools/blender/foliage.py into atlases. Needs Pillow and numpy.

    python3 foliage.py <folder with the pictures and logs> ../../public/scans
"""
import glob, json, os, re, sys
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]; META = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/render/foliage.json')
load = lambda n: np.asarray(Image.open(f'{src}/{n}.png').convert('RGBA')).astype(np.float32) / 255
def over(a, b):  # b on top of a, straight alpha
    k = b[..., 3:]; t = k + a[..., 3:] * (1 - k); return np.dstack([(b[..., :3] * k + a[..., :3] * a[..., 3:] * (1 - k)) / np.maximum(t, 1e-4), t])
def bleed(im):  # carry colour out past the edges, so smaller mips do not turn dark
    f = [np.fft.fftfreq(n) for n in im.shape[:2]]; c = im.copy(); fill = np.zeros_like(im[..., :3]); left = np.ones(im.shape[:2])
    for r in (2, 8, 32, 128):
        g = np.exp(-2 * (np.pi * r * f[0]) ** 2)[:, None] * np.exp(-2 * (np.pi * r * f[1]) ** 2)[None]; blur = lambda a: np.fft.ifft2(np.fft.fft2(a) * g).real; w = blur(im[..., 3]); k = np.clip(w * 20, 0, 1) * left
        for j in range(3): fill[..., j] += blur(im[..., j] * im[..., 3]) / np.maximum(w, 1e-4) * k
        left = left * (1 - np.clip(w * 20, 0, 1))
    fill += left[..., None] * (im[..., :3] * im[..., 3:]).sum((0, 1)) / max(im[..., 3].sum(), 1); a = np.clip(im[..., 3:] * 1.5, 0, 1); c[..., :3] = im[..., :3] * a + fill * (1 - a); return np.clip(c, 0, 1)
def save(name, im, q=88): p = f'{out}/{name}'; i = Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)); i.save(p, quality=q, method=6, exact=True) if name.endswith('webp') else i.convert('RGB').save(p, quality=q, subsampling=0); print(name, i.size, round(os.path.getsize(p) / 1e6, 2), 'MB')
def move(im, dx, dy, size, flip=False):  # scaled copy, shifted in pixels, about the left middle
    h, w = im.shape[:2]; i = Image.fromarray((im * 255).astype(np.uint8)); i = i.transpose(Image.FLIP_TOP_BOTTOM) if flip else i; i = i.resize((int(w * size), int(h * size)), Image.LANCZOS); o = Image.new('RGBA', (w, h)); o.paste(i, (int(dx), int(dy + (h - h * size) / 2))); return np.asarray(o).astype(np.float32) / 255
def clear(a):  # the grass scan leaves black where its leaf shapes should be cut out
    l = a[..., :3].max(2); r = a.copy(); r[..., 3] *= np.clip((l - 0.1) / 0.08, 0, 1); return r
grid = lambda cells, cols: np.vstack([np.hstack(cells[i:i + cols]) for i in range(0, len(cells), cols)][::-1])  # picture 0 ends up bottom left, where uv starts
which = set(sys.argv[3:]) or {'bough', 'leaves', 'tufts', 'fir', 'crown'}
big = lambda b, w, h: np.dstack([np.asarray(Image.fromarray((b[..., j] * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)) for j in range(4)]).astype(np.float32) / 255
def facing(n, c, spin=0, flip=False):  # directions turn with the picture, and take the colour picture's outline
    v = n[..., :3] * 2 - 1; r = v.copy()
    if spin % 4: q = spin % 4; x, y = v[..., 0], v[..., 1]; r[..., 0], r[..., 1] = [(x, y), (-y, x), (-x, -y), (y, -x)][q]
    if flip: r[..., 1] = -r[..., 1]
    return np.dstack([r * 0.5 + 0.5, c[..., 3]])
if 'bough' in which:  # a spruce bough is denser than the scanned fir twig, so layer several
    C, N = [load(f'bough_{k}_c') for k in range(4)], [load(f'bough_{k}_n') for k in range(4)]; by = [int(256 - np.average(np.arange(512), weights=b[:, 90:200, 3].sum(1) + 1e-3)) for b in C]
    C, N = [[big(np.roll(b[:, 90:], d, 0), 1024, 512) for b, d in zip(l, by)] for l in (C, N)]; N = [facing(n, c) for n, c in zip(N, C)]; F = [facing(n, c, flip=True) for n, c in zip(N, C)]; cells, dirs = [], []
    plan = [(1, 0, 62, 0.74, True), (2, 0, -62, 0.72, False), (3, 60, 96, 0.6, False), (0, 90, -92, 0.62, True), (3, 120, 14, 0.8, True), (0, 0, 0, 0.99, False)]
    for k in range(4):
        c, n = np.zeros((512, 1024, 4), np.float32), np.zeros((512, 1024, 4), np.float32)
        for j, dx, dy, z, fl in plan: q = (k + j) % 4; c = over(c, move(C[q], dx, dy, z, fl)); n = over(n, move(F[q] if fl else N[q], dx, dy, z, fl))
        cells.append(bleed(c)); dirs.append(bleed(n)[..., :3])
    save('bough.webp', grid(cells, 2)); save('bough_n.jpg', grid(dirs, 2), 85)
if 'leaves' in which:
    L, N = [load(f'leaf_{k}_c') for k in range(4)], [load(f'leaf_{k}_n') for k in range(4)]; turn = lambda a, n: np.rot90(a, n).copy(); pairs = [(k, (k + 1) % 4, k + 1) for k in range(4)]
    save('leaves.webp', grid([bleed(over(turn(L[j], q), L[k])) for k, j, q in pairs], 2)); save('leaves_n.jpg', grid([bleed(over(facing(turn(N[j], q), turn(L[j], q), q), facing(N[k], L[k])))[..., :3] for k, j, q in pairs], 2), 85)
if 'tufts' in which: save('tufts.webp', grid([bleed(clear(load(f'tuft{k}_0_c'))) for k in range(8)], 4))
info = json.load(open(META)) if os.path.exists(META) else {}
def sides(tag): return [load(f'{tag}_{k}_c') for k in range(8)], [load(f'{tag}_{k}_n') for k in range(8)]
fit = lambda a, w=256, h=1024: np.dstack([np.asarray(Image.fromarray((a[..., j] * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)) for j in range(4)]).astype(np.float32) / 255  # the app stretches it back by its stored aspect
def shape(tag): m = re.search(r'SIZE \S+ frame ([\d.]+) ([\d.]+) tree ([\d.]+) ([\d.]+)', open(f'{src}/{tag}.log').read()); w, h, _, t = map(float, m.groups()); return {'aspect': round(w / h, 4), 'pad': round(h / t, 4)}
def normals(ns): r = []; [r.append(np.dstack([bleed(np.dstack([n[..., :3], n[..., 3]]))[..., :3]])) for n in ns]; return r
if 'fir' in which:
    a, an = sides('wholeA'); s, sn = [[fit(x) for x in l] for l in sides('wholeS')]; save('fir.webp', np.vstack([np.hstack([bleed(x) for x in s]), np.hstack([bleed(x) for x in a])])); save('fir_n.jpg', np.vstack([np.hstack(normals(sn)), np.hstack(normals(an))]), 85); info['tall'] = shape('wholeA'); info['young'] = shape('wholeS')
if 'crown' in which:  # the scanned tree is a sparse one: hang more of its own crown, from other sides, around and below it
    c, n = sides('wholeL'); h = 512; C, NN = [], []
    def put(im, dx, dy, z, flip): i = Image.fromarray((im * 255).astype(np.uint8)); i = i.transpose(Image.FLIP_LEFT_RIGHT) if flip else i; m = int(h * z); i = i.resize((m, m), Image.LANCZOS); o = Image.new('RGBA', (h, h)); o.paste(i, (int((h - m) / 2 + dx * h), int(h * 0.36 - m * 0.36 + dy * h))); return np.asarray(o).astype(np.float32) / 255
    def crownonly(a): r = a.copy(); y = np.linspace(0, 1, h)[:, None]; r[..., 3] *= np.clip((0.66 - y) / 0.06, 0, 1); return r
    for k in range(8):
        pic = nor = None
        for (j, dx, dy, z, fl) in ((k, 0, 0, 1, False), (k + 3, 0.0, 0.17, 0.95, True), (k + 5, -0.15, 0.1, 0.85, False), (k + 6, 0.15, 0.09, 0.85, True), (k + 2, 0.02, 0.26, 0.72, False), (k + 1, -0.05, -0.02, 0.9, True), (k + 4, 0.05, 0.06, 0.9, False)):
            q, m = c[j % 8], n[j % 8].copy(); q = q if pic is None else crownonly(q); m[..., 3] = q[..., 3]; q, m = put(q, dx, dy, z, fl), put(m, dx, dy, z, fl)
            if fl: m[..., 0] = 1 - m[..., 0]
            pic, nor = (q, m) if pic is None else (over(pic, q), over(nor, m))
        ys, xs = np.nonzero(pic[..., 3] > 0.3); top = ys.min(); cut = lambda a: np.dstack([np.asarray(Image.fromarray((a[top:, :, j] * 255).astype(np.uint8)).resize((h, h), Image.LANCZOS)) for j in range(4)]).astype(np.float32) / 255; pic, nor = cut(pic), cut(nor); C.append(bleed(pic)); NN.append(bleed(nor)[..., :3])
    save('crown.webp', grid(C, 4)); save('crown_n.jpg', grid(NN, 4), 85); info['broad'] = {'aspect': 1.0, 'pad': 1.0}
json.dump(info, open(META, 'w'), indent=1); print(info)
