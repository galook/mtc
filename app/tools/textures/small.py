"""Half-size copies of the scans for phones. Needs Pillow. Run it again after pack.py or foliage.py.

    python3 small.py ../../public/scans
"""
import os, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
src = sys.argv[1]; out = os.path.join(src, 'small'); os.makedirs(out, exist_ok=True)

def half(name):
    im = Image.open(os.path.join(src, name)); size = (im.width // 2, im.height // 2); to = os.path.join(out, name)
    # cut-out plants keep their colour under the transparent part, so scale colour and cover apart
    if im.mode == 'RGBA':
        a = im.getchannel('A').resize(size, Image.BOX); im = im.convert('RGB').resize(size, Image.BOX); im.putalpha(a)
    else: im = im.convert('RGB').resize(size, Image.BOX)
    if name.endswith('.webp'): im.save(to, quality=80, method=5, exact=True)
    else: im.save(to, quality=82, subsampling=0 if name.endswith('_n.jpg') else 2)
    return os.path.getsize(os.path.join(src, name)), os.path.getsize(to)

names = sorted(f for f in os.listdir(src) if f.endswith(('.jpg', '.webp')))
with ThreadPoolExecutor(4) as pool: sizes = list(pool.map(half, names))
print(len(names), 'scans,', round(sum(a for a, _ in sizes) / 1e6, 1), 'MB to', round(sum(b for _, b in sizes) / 1e6, 1), 'MB')
