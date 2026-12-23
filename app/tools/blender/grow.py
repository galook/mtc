"""Grows spruces, beeches and bushes out of nothing but numbers. Needs numpy.

    python3 grow.py ../../public/scans/trees.bin

A tree is a skeleton of round wood and a list of boughs. The app hangs a picture of a bough on each place, and
trees.py hangs the bough itself there, with every needle and leaf, to take the pictures of whole trees seen from
afar. So a tree looks the same from near and far. Lengths are metres, boughs are one long, z points up.
"""
import json, math, sys
import numpy as np

UP = np.array([0., 0., 1.])
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
mix = lambda a, b, t: a + (b - a) * t
rad = math.radians

class Mesh:
    """Quads with a material (0 wood, 1 leaf or needle), a brightness and, on leaves, a place along and across the blade."""
    def __init__(s): s.v, s.q, s.m, s.t, s.uv, s.n = [], [], [], [], [], 0
    def add(s, v, q, m, t, uv=None): s.v.append(v); s.q.append(q + s.n); s.m.append(np.full(len(q), m, np.int32)); s.t.append(np.broadcast_to(np.asarray(t, float), (len(v),)).copy()); s.uv.append(np.zeros((len(v), 2)) if uv is None else uv); s.n += len(v)
    def done(s): return [np.concatenate(a) for a in (s.v, s.q, s.m, s.t, s.uv)]

def tube(m, pts, r0, r1, sides=4, tint=1.):
    pts = np.asarray(pts, float); K = len(pts); d = unit(np.gradient(pts, axis=0)); a = unit(np.cross(d, np.where(np.abs(d[:, 2:]) > 0.9, [[1., 0, 0]], [[0, 0, 1.]]))); b = np.cross(d, a); w = np.arange(sides) / sides * 2 * np.pi
    r = np.linspace(r0, r1, K)[:, None, None] if np.isscalar(r0) else np.asarray(r0)[:, None, None]; v = pts[:, None] + (a[:, None] * np.cos(w)[None, :, None] + b[:, None] * np.sin(w)[None, :, None]) * r
    i = np.arange(K - 1)[:, None] * sides; j = np.arange(sides)[None]; n = (j + 1) % sides; m.add(v.reshape(-1, 3), np.stack([i + j, i + n, i + n + sides, i + j + sides], -1).reshape(-1, 4), 0, tint)

def needles(m, seg, real, R, per=1900, long=0.016, wide=0.0019):
    """Needles all around thin shoots. `seg` holds start, end and brightness of each shoot; `real` is how many metres the bough is long."""
    a, b, t = seg[:, :3], seg[:, 3:6], seg[:, 6]; n = np.maximum(2, (np.linalg.norm(b - a, axis=1) * real * per).astype(int)); i = np.repeat(np.arange(len(seg)), n); N = len(i); f = R.random(N); ax = unit(b - a)[i]
    p = a[i] + (b - a)[i] * f[:, None]; g = unit(np.cross(ax, UP)); h = np.cross(g, ax); w = R.uniform(-0.5, np.pi + 0.5, N); out = g * np.cos(w)[:, None] + h * np.sin(w)[:, None] * 0.8; k = rad(52) + R.normal(0, 0.16, N); d = ax * np.cos(k)[:, None] + out * np.sin(k)[:, None]
    L = long / real * (0.75 + 0.4 * R.random(N)) * np.where(f > 0.9, 0.8, 1); s = unit(np.cross(d, UP + R.normal(0, 0.5, (N, 3)))) * (wide / real / 2); e = p + d * L[:, None]; v = np.stack([p - s, p + s, e + s * 0.35, e - s * 0.35], 1)
    m.add(v.reshape(-1, 3), np.arange(4 * N).reshape(-1, 4), 1, np.repeat(t[i] * (0.82 + 0.3 * R.random(N)) * (0.9 + 0.22 * f), 4))

def spruce_bough(seed, real, start, thick):
    """Seen from above: a limb with side twigs in one plane, those with twigs of their own, and gaps between them. Half as wide as long."""
    R = np.random.default_rng(seed); m = Mesh(); seg = []; xs = np.linspace(0, 0.985, 14); wob = np.cumsum(R.normal(0, 0.004, 14)); axis = lambda x: np.array([x, np.interp(x, xs, wob), 0.]); tube(m, [axis(x) for x in xs], 0.0062 * thick, 0.0011, 5, 0.9)
    for side in (1, -1):
        x = start + R.random() * 0.02
        while x < 0.975:
            env = 0.225 * min(1, 0.45 + (x - start) / 0.22) * (1 - x) ** 0.55 + 0.022; L = env * (0.62 + 0.5 * R.random()) * (0.45 if R.random() < 0.12 else 1); k = rad(62 - 22 * x + R.normal(0, 7)); z = R.normal(0, 0.05); p0 = axis(x); d0 = np.array([math.cos(k), side * math.sin(k), z]); d1 = unit(d0 + [0.45, 0, 0]); pts = [p0, p0 + d0 * L * 0.5, p0 + d0 * L * 0.5 + d1 * L * 0.5]; tube(m, pts, 0.0019 * thick, 0.0006, 3, 0.8)
            q0 = 0.02; at = lambda t: mix(pts[0], pts[1], t * 2) if t < 0.5 else mix(pts[1], pts[2], t * 2 - 1); [seg.append([*at(u), *at(v), mix(0.8, 1.25, max(0, (v - 0.6) / 0.4))]) for u, v in zip(np.linspace(q0, 1, 6)[:-1], np.linspace(q0, 1, 6)[1:])]
            t = 0.05
            while t < 0.94:
                for s2 in (1, -1):
                    if R.random() < 0.1: continue
                    l = min(0.34 * L, 0.2 / real) * (1 - t) ** 0.5 * (0.6 + 0.6 * R.random()) + 0.012; d = unit(d0 if t < 0.5 else d1); n = np.array([-d[1], d[0], 0]) * s2; w = rad(50 + R.normal(0, 9)); e = d * math.cos(w) + n * math.sin(w) + [0, 0, R.normal(0, 0.18)]; o = at(t); seg.append([*o, *(o + unit(e) * l * 0.62), 0.92]); seg.append([*(o + unit(e) * l * 0.62), *(o + unit(e) * l), 1.28])
                t += 0.034 / (L * real) * (0.8 + 0.4 * R.random())
            x += 0.046 / real * (0.75 + 0.5 * R.random())
    for u, v in zip(np.linspace(start, 0.985, 12)[:-1], np.linspace(start, 0.985, 12)[1:]): seg.append([*axis(u), *axis(v), mix(0.8, 1.3, max(0, (v - 0.85) / 0.15))])
    needles(m, np.array(seg), real, R); return m.done()

def leaves(m, o, d, n, L, t, R, half=0.32):
    """Blades with a fold along the middle and a wavy edge."""
    K = 7; s = np.linspace(0, 1, K); w = half * np.sin(np.pi * np.clip(s, 0, 1) ** 0.86) ** 0.75; w[0] = w[-1] = 0.012; N = len(o); sd = np.cross(n, d); wave = R.random((N, 1)) * 6; v = np.zeros((N, K, 3, 3)); fold = 0.16 + 0.22 * R.random((N, 1, 1)); sag = (R.random((N, 1)) - 0.25) * 0.4
    for j, y in enumerate((-1, 0, 1)): up = np.abs(y) * w[None] * fold[:, :, 0] - sag * s[None] ** 2 + np.abs(y) * 0.02 * np.sin(s[None] * 17 + wave + y); v[:, :, j] = o[:, None] + (d[:, None] * s[None, :, None] + sd[:, None] * (y * w)[None, :, None] + n[:, None] * up[..., None]) * L[:, None, None]
    i = np.arange(K - 1)[:, None] * 3 + np.arange(2)[None]; q = np.stack([i, i + 1, i + 4, i + 3], -1).reshape(-1, 4); uv = np.stack(np.broadcast_arrays(s[None, :, None], (np.array([-1, 0, 1])[None, None] * w[None, :, None] / half)), -1); m.add(v.reshape(-1, 3), (q[None] + np.arange(N)[:, None, None] * K * 3).reshape(-1, 4), 1, np.repeat(t, K * 3), np.broadcast_to(uv, (N, K, 3, 2)).reshape(-1, 2))

def beech_bough(seed, size=0.056):
    """Seen from above: flat sprays with leaves in two rows, one layer over a sparser and darker one. As wide as long."""
    R = np.random.default_rng(seed); m = Mesh(); O, D, N, S, T = [], [], [], [], []
    def spray(p, d, L, z, dark, r):
        n = max(2, int(L / 0.031)); pts = [np.array(p, float)]; dirs = []; turn = 1 if R.random() < 0.5 else -1
        for k in range(n):
            d = unit(d + np.array([-d[1], d[0], 0]) * (turn * 0.1 + R.normal(0, 0.05)) + [0, 0, R.normal(0, 0.03)]); pts.append(pts[-1] + d * L / n); f = (k + 1) / n; y = np.array([-d[1], d[0], 0]) * turn; a = rad(52 - 25 * f + R.normal(0, 10)); e = unit(d * math.cos(a) + y * math.sin(a) + [0, 0, R.normal(-0.12, 0.16)]); nn = unit(np.array([0, 0, 1.]) + R.normal(0, 0.3, 3)); nn = unit(nn - e * (nn @ e)); O.append(pts[-1] + e * 0.006); D.append(e); N.append(nn); S.append(size * (0.7 + 0.45 * R.random()) * (0.75 if k < 2 else 1)); T.append(dark * (0.8 + 0.35 * R.random() + 0.15 * f)); dirs.append(d); turn = -turn
        O.append(pts[-1]); D.append(unit(d + [0, 0, -0.1])); N.append(UP + 0); S.append(size); T.append(dark * 1.15); tube(m, np.array(pts) + [0, 0, z * 0], r, 0.0009, 3, 0.8); return pts, dirs
    for z, dark, a0, k in ((-0.10, 0.72, 0.02, 0.8), (0, 1, 0, 1)):
        main, dirs = spray([0, 0, z], unit(np.array([1, R.normal(0, 0.1), 0.02])), 0.9 * k, z, dark, 0.0075); side = 1 if R.random() < 0.5 else -1; j = 2
        while j < len(dirs) - 1:
            f = j / len(dirs); L = k * 0.5 * min(1, 0.55 + f * 1.8) * (1 - f) ** 0.55 * (0.7 + 0.4 * R.random()); w = rad(56 - 16 * f + R.normal(0, 7)); d = dirs[j]; y = np.array([-d[1], d[0], 0]) * side; e = unit(d * math.cos(w) + y * math.sin(w) + [0, 0, R.normal(0, 0.06)])
            if L > 0.06:
                sub, sd = spray(main[j], e, L, z, dark, 0.003)
                for i in range(3, len(sd) - 2, 3):
                    c = 1 if R.random() < 0.5 else -1; g = np.array([-sd[i][1], sd[i][0], 0]) * c; l = 0.42 * L * (1 - i / len(sd)) ** 0.6
                    if l > 0.05: spray(sub[i], unit(sd[i] * 0.65 + g * 0.75), l, z, dark, 0.0016)
            side = -side; j += 2 if R.random() < 0.7 else 1
    O, D, N, S, T = map(np.array, (O, D, N, S, T)); ok = (np.abs(O[:, 1] + D[:, 1] * S) < 0.485) & (O[:, 0] + D[:, 0] * S < 0.985) & (O[:, 0] > 0); leaves(m, O[ok], D[ok], unit(N[ok]), S[ok], T[ok], R); return m.done()

# A bough on a tree: which picture, how far its sides hang (radians), how much its tip hangs (share of its length)
SPRUCE = [(0, 1.0, -0.14), (1, 0.85, -0.04), (0, 0.72, 0.04), (1, 0.55, -0.06), (2, 0.5, -0.1), (3, 0.35, -0.12)]
BEECH = [(k, f, b) for f, b in ((0.3, 0.1), (0.12, 0.04)) for k in range(4)]
WIDE = {'spruce': 0.5, 'beech': 1.0}
def bent(p, fold, bend):
    """Hangs a flat bough: its sides fold down along the limb and its tip bends."""
    y = np.abs(p[..., 1]); return np.stack([p[..., 0], p[..., 1] * math.cos(fold), p[..., 2] * math.cos(fold) - y * math.sin(fold) - bend * p[..., 0] ** 2], -1)

class Tree:
    def __init__(s, name, kind, h): s.name, s.kind, s.h, s.at, s.wood = name, kind, h, [], []
    def hang(s, root, d, up, L, cls): d = unit(np.asarray(d, float)); side = unit(np.cross(up, d)); s.at.append((np.asarray(root, float), d, side, float(L), int(cls)))
    def limb(s, pts, r): s.wood.append((np.asarray(pts, float), np.asarray(r, float)))
    def grid(s):
        """The nine corners of each bough's picture, as the app draws them."""
        c = SPRUCE if s.kind == 'spruce' else BEECH; W = WIDE[s.kind] / 2; g = np.array([[u, y, 0.] for u in (0, 0.5, 1) for y in (-W, 0, W)]); out = []
        for p, d, side, L, k in s.at: q = bent(g, *c[k][1:]) * L; out.append(p + q[:, :1] * d + q[:, 1:2] * side + q[:, 2:] * np.cross(d, side))
        return np.array(out)
    def frame(s):
        """Width and height of the picture trees.py takes of it."""
        g = s.grid(); return 2.05 * float(np.quantile(np.hypot(g[..., 0], g[..., 1]), 0.995)), s.h * 1.015
    def light(s):
        """How open each corner is to the sky, 0 to 1: every bough above or outside it takes some."""
        g = s.grid(); mid = g[:, 4]; area = np.array([a[3] ** 2 for a in s.at]) * WIDE[s.kind] * 0.55; ax = np.array([0, 0, 1.]); out = np.zeros(g.shape[:2])
        for j in range(9): p = g[:, j]; o = p * [1, 1, 0]; aim = unit(ax + 0.9 * o / np.maximum(1e-3, np.linalg.norm(o, axis=1).max())); r = mid[None] - p[:, None]; d2 = (r ** 2).sum(-1); c = np.maximum(0, (r * aim[:, None]).sum(-1) / np.sqrt(d2 + 1e-6)); np.fill_diagonal(c, 0); out[:, j] = (area[None] * c / (d2 + area[None] * 0.6)).sum(1)
        return np.exp(-out / np.median(out) * 0.75), g

def spruce(name, seed, h, base, wide, whorl=0.43):
    R = np.random.default_rng(seed); t = Tree(name, 'spruce', h); z = np.linspace(0, h * 0.985, 14); lean = np.cumsum(R.normal(0, 0.012, (14, 2)), 0) * [1, 1]; lean -= lean[0]; r = 0.0125 * h * (1 - z / h) ** 0.85 + 0.008; r[0] *= 1.35; t.limb(np.c_[lean, z], r); ax = lambda q: np.array([np.interp(q, z, lean[:, 0]), np.interp(q, z, lean[:, 1]), q]); odd = R.random(4) * 6.28; q = base * h; a0 = R.random() * 6.28
    while q < h * 0.965:
        f = (q / h - base) / (1 - base); reach = wide * (1 - f) ** 0.72 * min(1, 0.62 + f * 2.6) + 0.28; n = 6 if f < 0.8 else 5; a0 += 0.9 + R.random() * 0.8
        for k in range(n + (4 if f < 0.9 else 2)):
            inner = k >= n; a = a0 + (k / n if not inner else R.random()) * 6.2832 + R.normal(0, 0.16); out = 1 + 0.13 * math.sin(a + odd[0] + f * 3) + 0.08 * math.sin(2 * a + odd[1]); L = reach * out * (0.7 + 0.45 * R.random()) * (0.5 + 0.4 * R.random() if inner else 1)
            if R.random() < 0.06: continue
            e = rad(mix(-24, 50, f ** 1.5) + R.normal(0, 7.5) + (8 if inner else 0)); d = np.array([math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)]); up = unit(np.array([-math.cos(a) * math.sin(e), -math.sin(a) * math.sin(e), math.cos(e)]) + np.array([-math.sin(a), math.cos(a), 0]) * R.normal(0, 0.16)); cls = (4 if R.random() < 0.5 else 5) if L < 1.15 else (0 if R.random() < 0.5 else 1) if f < 0.4 else (2 if R.random() < 0.5 else 3)
            t.hang(ax(q + (R.random() - 0.5) * whorl * (0.9 if inner else 0.2)), d, up, L, cls)
        q += whorl * mix(1, 0.82, f) * (0.75 + 0.5 * R.random())
    for a in (0.3, 1.9, 3.4): t.hang(ax(h * 0.955), np.array([math.cos(a) * 0.12, math.sin(a) * 0.12, 1]), [math.cos(a), math.sin(a), 0], h * 0.045 + 0.05, 4)
    for q in np.arange(1.2, base * h - 0.2, 0.55): a = R.random() * 6.28; L = 0.35 + 1.1 * R.random(); d = np.array([math.cos(a), math.sin(a), -0.25 + 0.3 * R.random()]); p = ax(q); t.limb([p, p + d * L * 0.5, p + d * L + [0, 0, -0.12 * L]], [0.014, 0.009, 0.004])  # dead limbs in the shade
    return t

def beech(name, seed, h, base, wide, fat, bough, count, stems=1, lead=0.7, step=0.42):
    """Grows towards free light: points in the crown's outline pull the nearest twig until they are reached."""
    R = np.random.default_rng(seed); t = Tree(name, 'beech', h); lump = [(R.random() * 6.28, R.random() * 6.28, k) for k in (1, 2, 3)]
    outline = lambda f, a: wide * np.clip(np.sin(np.pi * np.clip(f, 0, 1) ** fat), 0, 1) ** 0.62 * (1 + sum(0.1 * np.sin(k * a + p + q * f) for p, q, k in lump)); n = 5200; f, a = R.random(n), R.random(n) * 6.2832; keep = R.random(n) < (outline(f, a) / wide) ** 2; f, a = f[keep], a[keep]; r = outline(f, a) * R.random(len(f)) ** 0.36; z0 = base * h; pull = np.c_[r * np.cos(a), r * np.sin(a), z0 + f * (h * 0.985 - z0)]
    pos, par, dirs = [], [], []
    def node(p, k, d): pos.append(np.asarray(p, float)); par.append(k); dirs.append(unit(np.asarray(d, float))); return len(pos) - 1
    for s in range(stems):
        a = s * 2.4 + R.random(); tilt = 0 if stems == 1 else 0.25 + 0.3 * R.random(); d = np.array([math.cos(a) * tilt, math.sin(a) * tilt, 1.]); k = node([0.12 * tilt * math.cos(a), 0.12 * tilt * math.sin(a), 0], -1, d); top = h * (lead if s == 0 else lead * (0.5 + 0.4 * R.random())); p = pos[k]
        while p[2] < top: d = unit(d + np.r_[R.normal(0, 0.05, 2), 0.05]); p = p + d * step; k = node(p, k, d)
    kill, near = step * 1.9, wide * 1.1 + 1; best = np.full(len(pull), 1e9); who = np.zeros(len(pull), int); seen = 0; live = np.ones(len(pull), bool)
    for _ in range(170):
        for k in range(seen, len(pos)): d = np.linalg.norm(pull - pos[k], axis=1) + (9 if pos[k][2] < z0 * 0.9 else 0); b = d < best; best[b] = d[b]; who[b] = k
        seen = len(pos); live &= best > kill; ok = live & (best < near)
        if not ok.any() or len(pos) > 4200: break
        g = np.zeros((len(pos), 3)); np.add.at(g, who[ok], unit(pull[ok] - np.array(pos)[who[ok]]))
        for k in np.unique(who[ok]): d = unit(unit(g[k]) + 0.35 * dirs[k] + R.normal(0, 0.12, 3) + [0, 0, 0.12]); node(pos[k] + d * step, k, d)
    P, par, dirs = np.array(pos), np.array(par), np.array(dirs); n = len(P); kids = [[] for _ in range(n)]; [kids[p].append(i) for i, p in enumerate(par) if p >= 0]; r = np.zeros(n)
    for i in range(n - 1, -1, -1): r[i] = 0.005 if not kids[i] else sum(r[c] ** 2.25 for c in kids[i]) ** (1 / 2.25)
    r *= (0.0115 * h / (stems ** 0.5)) / max(r[0], 1e-6); r = np.maximum(r, 0.004); depth = np.zeros(n, int); [depth.__setitem__(par[i], max(depth[par[i]], depth[i] + 1)) for i in range(n - 1, 0, -1) if par[i] >= 0]
    for i in range(n):  # a limb runs from its fork along the thickest wood
        if par[i] >= 0 and i == max(kids[par[i]], key=lambda c: r[c]) and par[i] >= 0: continue
        c = [i] if par[i] < 0 else [par[i], i]; j = i
        while kids[j]: j = max(kids[j], key=lambda c: r[c]); c.append(j)
        q = r[c].copy(); q[0] = min(q[0], q[1] * 1.25) if par[i] >= 0 else q[0] * 1.35; t.limb(P[c], q)
    spots = [i for i in range(n) if depth[i] <= 7 and P[i][2] > z0 * 0.92]; tips = [i for i in spots if depth[i] == 0]; rest = [i for i in spots if depth[i]]; R.shuffle(rest); R.shuffle(tips); use = (tips + rest)[:count]; mid = np.array([0, 0, z0 + (h - z0) * 0.42])
    for i in use:
        o = unit((P[i] - mid) * [1, 1, 0.8]); d = unit(dirs[i] * (0.8 if depth[i] == 0 else 0.2) + o * 0.55 + np.r_[R.normal(0, 0.45, 2), R.normal(-0.08, 0.2)]); up = unit(UP * 0.75 + o * 0.6 + R.normal(0, 0.33, 3)); up = unit(up - d * (up @ d)); L = bough * (0.72 + 0.5 * R.random()); t.hang(P[i] - d * L * 0.3, d, up, L, R.integers(8))
    t.h = max(h, float(t.grid()[..., 2].max())); return t  # the topmost leaves are the height that surveys measure

TREES = {
    'spruceA': lambda: spruce('spruceA', 3, 26, 0.36, 2.8, 0.36), 'spruceB': lambda: spruce('spruceB', 5, 22, 0.05, 3.6, 0.4), 'spruceC': lambda: spruce('spruceC', 11, 9, 0.04, 1.8, 0.21),
    'beechA': lambda: beech('beechA', 7, 25, 0.4, 4.3, 0.8, 1.9, 640, lead=0.72, step=0.5), 'beechB': lambda: beech('beechB', 4, 20, 0.07, 4.9, 0.66, 1.75, 800, lead=0.62, step=0.48), 'beechC': lambda: beech('beechC', 9, 8, 0.24, 2.2, 0.66, 1.05, 460, lead=0.78, step=0.24),
    'bushA': lambda: beech('bushA', 15, 3, 0.02, 1.7, 0.62, 0.72, 300, 5, 0.45, 0.13), 'bushB': lambda: beech('bushB', 19, 3, 0.02, 1.5, 0.75, 0.72, 280, 4, 0.55, 0.13),
}
BOUGHS = {'spruce': [lambda: spruce_bough(1, 2.7, 0.13, 1), lambda: spruce_bough(2, 2.7, 0.10, 1), lambda: spruce_bough(3, 1.3, 0.05, 1), lambda: spruce_bough(4, 1.3, 0.04, 1)], 'beech': [lambda k=k: beech_bough(k) for k in (31, 32, 33, 34)]}

if __name__ == '__main__':
    head, data = [], []; at = 0
    def put(a, scale): global at; b = np.clip(np.round(np.asarray(a, float).ravel() * scale), -32767, 32767).astype('<i2'); data.append(b); at += len(b); return len(b)
    for name, make in TREES.items():
        t = make(); open_, g = t.light(); r = np.hypot(g[..., 0], g[..., 1]); f = g[..., 2] / t.h; prof = [round(float(np.quantile(r[(f >= k / 16) & (f < (k + 1) / 16)], 0.9)) / t.h, 4) if ((f >= k / 16) & (f < (k + 1) / 16)).sum() > 12 else 0 for k in range(16)]; h, S = t.h, 16000
        thick = [(p, q) for p, q in t.wood if q.max() > (0.009 if t.h < 5 else 0.02) or t.kind == 'spruce']; cut = [(p[: max(2, (q > 0.006).sum())], q[: max(2, (q > 0.006).sum())]) for p, q in thick]; start = at
        for (p, d, s, L, c), o in zip(t.at, open_): put(np.r_[p / h, d, s, L / h, 0, o], S); data[-1][10] = c
        n1 = at; [put(np.c_[p / h, q / h], S) for p, q in cut]; head.append({'name': name, 'kind': t.kind, 'h': h, 'wide': round(float(np.quantile(r, 0.97)) * 2 / h, 4), 'frame': [round(v / h, 4) for v in t.frame()], 'at': start, 'boughs': len(t.at), 'wood': n1, 'limbs': [len(p) for p, _ in cut], 'profile': prof}); print(name, len(t.at), 'boughs', len(cut), 'limbs', sum(len(p) for p, _ in cut), 'rings, as wide as', head[-1]['wide'], 'of its height; open', np.round(np.quantile(open_, [0.05, 0.5, 0.95]), 2))
    j = json.dumps({'scale': 16000, 'spruce': SPRUCE, 'beech': BEECH, 'trees': head}, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); b = np.concatenate(data).tobytes(); open(sys.argv[1], 'wb').write(np.array([len(j)], '<u4').tobytes() + j + b); print(round((len(j) + len(b)) / 1e3), 'kB')
