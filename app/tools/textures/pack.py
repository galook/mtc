"""Packs CC0 surface scans from polyhaven.com for the app. Needs Pillow and numpy.

    python3 pack.py <folder with *_diff.jpg, *_nor.jpg, *_disp.jpg> ../../public/scans

Colour: uneven light is taken out so the repeat does not show, and the mean is written to src/render/scans.json.
Normal: red and green hold the OpenGL normal, blue the height.
"""
import json, os, sys
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]; META = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/render/scans.json')
# name: (scan, pixels, metres across, how much of the slow brightness change to remove)
SCANS = {'asphalt': ('asphalt_04', 2048, 4.04, 0.85), 'cracked': ('asphalt_02', 2048, 3.0, 0.7), 'setts': ('patterned_cobblestone', 2048, 2.5, 0.5),
         'turf': ('leafy_grass', 1024, 2.0, 0.85), 'meadow': ('forrest_ground_01', 1024, 2.0, 0.8), 'gravel': ('gravel_floor_02', 1024, 2.0, 0.85), 'rock': ('rock_face_03', 1024, 2.7, 0.6), 'litter': ('forest_leaves_03', 1024, 2.3, 0.7), 'bark': ('pine_bark', 1024, 2.0, 0.6)}
lin = lambda v: np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.clip(v, 0, None) ** (1 / 2.4) - 0.055)
def blur(a, r):  # wraps round the edges, like the texture does
    f = np.fft.fftfreq(a.shape[0]); g = np.exp(-2 * (np.pi * r * f) ** 2); return np.fft.ifft2(np.fft.fft2(a) * g[:, None] * g[None]).real.astype(np.float32)
info = json.load(open(META)) if os.path.exists(META) else {}
for name, (scan, n, size, flat) in SCANS.items():
    if not os.path.exists(f'{src}/{scan}_diff.jpg'): print('missing', scan); continue
    load = lambda k, m: np.asarray(Image.open(f'{src}/{scan}_{k}.jpg').convert(m).resize((n, n), Image.LANCZOS)).astype(np.float32) / 255
    c = lin(load('diff', 'RGB')); y = c @ np.array([0.2126, 0.7152, 0.0722]); s = blur(y, n / 9); c = c * ((y.mean() / np.maximum(s, 1e-3)) ** flat)[..., None]
    top = np.quantile(c, 0.999); c = np.clip(c * min(1, 0.95 / top), 0, 1); mean = c.reshape(-1, 3).mean(0)
    h = load('disp', 'L'); h = h - blur(h, n / 9) * flat; lo, hi = np.quantile(h, [0.005, 0.995]); h = np.clip((h - lo) / (hi - lo), 0, 1); q = load('nor', 'RGB')
    Image.fromarray((srgb(c) * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}_c.jpg', quality=88, subsampling=0); Image.fromarray((np.dstack([q[..., 0], q[..., 1], h]) * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}_n.jpg', quality=88, subsampling=0)
    info[name] = {'size': size, 'mean': [round(float(v), 4) for v in mean], 'from': f'https://polyhaven.com/a/{scan}'}; print(name, info[name], round((os.path.getsize(f'{out}/{name}_c.jpg') + os.path.getsize(f'{out}/{name}_n.jpg')) / 1e6, 2), 'MB', 'h mean', round(float(h.mean()), 2))
json.dump(info, open(META, 'w'), indent=1)
