"""Builds an R 1200 GS style boxer to the physics model's dimensions and writes public/bike.glb.
Metres, x forward, y left, z up, origin on the ground under the rear axle.
Each object name starts with the moving part it belongs to: main_, steer_, fork_, fwheel_, swing_, rwheel_."""
import bpy, bmesh, math, sys, os
from mathutils import Vector as V, Matrix
bpy.ops.wm.read_factory_settings(use_empty=True)
OUT = sys.argv[sys.argv.index('--') + 1]
FA, RA, RAKE = V((1.507, 0, .32)), V((0, 0, .312)), math.radians(25.5)
AX = V((-math.sin(RAKE), 0, math.cos(RAKE)))
mats = {}
def mat(n, c, m=0., r=.5, coat=0., a=1., e=None):
    if n in mats: return mats[n]
    k = bpy.data.materials.new(n); k.use_nodes = True; b = k.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = m; b.inputs['Roughness'].default_value = r; b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .05; b.inputs['Alpha'].default_value = a
    if e: b.inputs['Emission Color'].default_value = (*e, 1); b.inputs['Emission Strength'].default_value = 2
    mats[n] = k; return k
PAINT = lambda: mat('paint', (.42, .012, .010), .15, .3, 1); PAINT2 = lambda: mat('paint2', (.75, .76, .78), .1, .35, 1); BLACK = lambda: mat('gloss_black', (.012, .012, .014), 0, .28, .8)
PLAST = lambda: mat('plastic', (.018, .018, .02), 0, .62); ALU = lambda: mat('alu', (.55, .56, .58), .95, .34); CAST = lambda: mat('cast', (.12, .12, .125), .8, .52); STEEL = lambda: mat('steel', (.62, .62, .64), 1, .22); GOLD = lambda: mat('gold', (.62, .42, .12), 1, .26); RUB = lambda: mat('rubber', (.02, .02, .021), 0, .88); TI = lambda: mat('ti', (.42, .38, .35), 1, .3); DISC = lambda: mat('disc', (.5, .5, .52), 1, .3); SEAT = lambda: mat('seat', (.022, .022, .024), 0, .78); RIM = lambda: mat('rim', (.02, .02, .022), .6, .3, .6); GLASS = lambda: mat('glass', (.03, .035, .04), 0, .04, 0, .3); LAMP = lambda: mat('lamp', (.9, .93, 1), 0, .1, 0, 1, (.9, .95, 1)); TAIL = lambda: mat('tail', (.6, .01, .01), 0, .2, 0, 1, (1, .02, .01)); AMBER = lambda: mat('amber', (.8, .3, .02), 0, .2); TYRE = lambda: mat('tyre', (.022, .022, .023), 0, .82); MIRROR = lambda: mat('mirror', (.9, .9, .92), 1, .03); SCREEN = lambda: mat('dash', (.01, .03, .04), 0, .1, 0, 1, (.1, .35, .5)); SPRING = lambda: mat('spring', (.6, .04, .03), .1, .35, .5); PLATE = lambda: mat('plate', (.8, .8, .78), 0, .4)

def obj(name, verts, faces, m, sub=0, solid=0., bevel=0., smooth=True, offset=-1):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.validate(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(m)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if solid: k = o.modifiers.new('s', 'SOLIDIFY'); k.thickness = solid; k.offset = offset; k.use_even_offset = True
    if bevel: k = o.modifiers.new('b', 'BEVEL'); k.width = bevel; k.segments = 3; k.limit_method = 'ANGLE'; k.angle_limit = .6; k.harden_normals = False
    if sub: k = o.modifiers.new('u', 'SUBSURF'); k.levels = k.render_levels = sub
    for p in me.polygons: p.use_smooth = smooth
    return o
def loft(name, secs, m, closed=True, caps=True, **k):
    n = len(secs[0]); v = [p for s in secs for p in s]; f = []
    for i in range(len(secs) - 1):
        for j in range(n if closed else n - 1): a, b = i * n + j, i * n + (j + 1) % n; f.append((a, b, b + n, a + n))
    if caps and closed: f.append(tuple(range(n))); f.append(tuple(reversed(range((len(secs) - 1) * n, len(secs) * n))))
    return obj(name, v, f, m, **k)
def both(fn):
    for s in (1, -1): fn(s, 'L' if s > 0 else 'R')
def cat(p, t):
    """Catmull-Rom through points with parameter 0..1."""
    n = len(p) - 1; x = min(n - 1e-6, max(0, t * n)); i = int(x); u = x - i; g = lambda j: V(p[max(0, min(n, j))]); a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
    return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3)
def tube(name, path, r, m, seg=14, n=None, caps=True, sub=0):
    n = n or max(2, len(path) * 5); P = [cat(path, i / n) for i in range(n + 1)]; secs = []; up = V((0, 1, .01))
    for i, p in enumerate(P):
        t = (P[min(n, i + 1)] - P[max(0, i - 1)]).normalized(); a = t.cross(up).normalized() if abs(t.dot(up)) < .98 else t.cross(V((0, 0, 1))).normalized(); b = t.cross(a); q = r(i / n) if callable(r) else r; secs.append([p + (a * math.cos(w) + b * math.sin(w)) * q for w in [j / seg * 2 * math.pi for j in range(seg)]])
    return loft(name, secs, m, caps=caps, sub=sub)
def cyl(name, a, b, r, m, r2=None, seg=28, bevel=.002): 
    a, b = V(a), V(b); t = (b - a).normalized(); u = t.orthogonal().normalized(); w = t.cross(u); L = (b - a).length; bv = min(bevel, L * .3, r * .3); r2 = r if r2 is None else r2; rs = [(0, r - bv), (bv, r), (L - bv, r2), (L, r2 - bv)]
    return loft(name, [[a + t * d + (u * math.cos(q) + w * math.sin(q)) * k for q in [j / seg * 2 * math.pi for j in range(seg)]] for d, k in rs], m)
def rbox(name, c, s, m, rot=None, bevel=.006, taper=1.):
    x, y, z = [q / 2 for q in s]; v = [V((sx * x * (taper if sz > 0 else 1), sy * y * (taper if sz > 0 else 1), sz * z)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]; M = (rot or Matrix.Identity(3)); v = [V(c) + M @ p for p in v]
    return obj(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], m, bevel=bevel)
def ry(a): return Matrix.Rotation(a, 3, 'Y')
def revolve(name, prof, c, m, seg=96, closed=False):
    """prof: (radius, y) pairs spun about the axle."""
    n = len(prof); v = [V((c.x + r * math.cos(a), c.y + y, c.z + r * math.sin(a))) for a in [i / seg * 2 * math.pi for i in range(seg)] for r, y in prof]; f = []
    for i in range(seg):
        for j in range(n if closed else n - 1): a, b = i * n + j, i * n + (j + 1) % n; k = ((i + 1) % seg) * n; f.append((a, b, k + (j + 1) % n, k + j))
    return obj(name, v, f, m)

# ---------------------------------------------------------------- wheels
def wheel(pre, c, R, wid, crown, rimw, disc, r00, off=0.):
    prof = []; half = wid / 2; # rounded sport profile: crown radius in the middle, tighter shoulders
    for i in range(33):
        u = -1 + 2 * i / 32; y = half * math.sin(u * 1.36) / math.sin(1.36); dz = crown - math.sqrt(max(1e-6, crown ** 2 - min(abs(y), crown * .98) ** 2)); prof.append((R - dz * (.86 if wid > .15 else .8), y))
    e = prof[-1][0]; rb = r00 + .008; side = [(e - (e - rb) * t, half * (1 - .03 * t) - (half - rimw / 2) * t ** 2.2) for t in (.12, .3, .5, .7, .86, 1)]
    prof = [(r, -y) for r, y in reversed(side)] + prof + side; o = revolve(f'{pre}_tyre', prof, c, TYRE(), 144)
    uv = o.data.uv_layers.new(name='UVMap'); n = len(prof)
    for p in o.data.polygons:
        for li in p.loop_indices: co = o.data.vertices[o.data.loops[li].vertex_index].co; a = math.atan2(co.z - c.z, co.x - c.x) / (2 * math.pi) % 1; uv.data[li].uv = (a, (co.y - c.y) / wid + .5)
        us = [uv.data[li].uv[0] for li in p.loop_indices]
        if max(us) - min(us) > .5:
            for li in p.loop_indices:
                if uv.data[li].uv[0] < .5: uv.data[li].uv[0] += 1
    w = rimw / 2; r0 = r00; revolve(f'{pre}_rim', [(r0 + .011, -w), (r0 + .012, -w + .004), (r0, -w + .010), (r0 - .006, -w + .03), (r0 - .022, -w * .3), (r0 - .022, w * .3), (r0 - .006, w - .03), (r0, w - .010), (r0 + .012, w - .004), (r0 + .011, w), (r0 - .004, w), (r0 - .012, w - .012), (r0 - .03, w * .35), (r0 - .034, 0), (r0 - .03, -w * .35), (r0 - .012, -w + .012), (r0 - .004, -w)], c, RIM(), 96, True)
    hub = .036 if wid < .15 else .046; cyl(f'{pre}_hub', c - V((0, hub * 1.35, 0)), c + V((0, hub * 1.35, 0)), hub, RIM(), bevel=.005); cyl(f'{pre}_axle', c - V((0, w + .05, 0)), c + V((0, w + .05, 0)), .012, STEEL())
    for k in range(5):
        for q in (-1, 1):
            a0 = k * 2 * math.pi / 5; secs = []
            for t in [0, .15, .35, .6, .85, 1]:
                r = hub * .8 + (r0 - .026 - hub * .8) * t; a = a0 + q * (.13 + .17 * t ** 1.3); d = V((math.cos(a), 0, math.sin(a))); tn = V((-math.sin(a), 0, math.cos(a))); hw = .0125 - .004 * t + .006 * t ** 4; hy = .017 - .003 * t; y = off * (1 - t ** 1.5)
                secs.append([c + d * r + tn * (hw * cx) + V((0, y + hy * cy, 0)) for cx, cy in [(-1, -.55), (-.5, -1), (.5, -1), (1, -.55), (1, .55), (.5, 1), (-.5, 1), (-1, .55)]])
            loft(f'{pre}_spoke{k}{q}', secs, RIM(), sub=1)
    for y, rd in disc:
        s = 1 if y > 0 else -1; revolve(f'{pre}_disc{y}', [(rd, y - .0025), (rd, y + .0025), (rd - .036, y + .0025), (rd - .036, y - .0025)], c, DISC(), 96, True)
        for k in range(8):
            a = k * math.pi / 4 + .2; d = V((math.cos(a), 0, math.sin(a))); cyl(f'{pre}_bob{y}{k}', c + d * (rd - .037) + V((0, y - .005, 0)), c + d * (rd - .037) + V((0, y + .005, 0)), .0075, ALU(), seg=12); tube(f'{pre}_arm{y}{k}', [c + d * .03 + V((0, y * .92, 0)), c + d * (rd - .04) + V((0, y, 0))], .0055, PLAST(), 8, 3)
wheel('fwheel', FA, .324, .120, .062, .076, [(.062, .1525), (-.062, .1525)], .2413)
wheel('rwheel', RA, .316, .170, .088, .114, [(.052, .138)], .2159, -.035)
cyl('rwheel_hubcap', RA + V((0, -.075, 0)), RA + V((0, -.03, 0)), .062, RIM(), .05, 40, .006)
for k in range(5): q = k * 2 * math.pi / 5; cyl(f'rwheel_bolt{k}', RA + V((.036 * math.cos(q), -.082, .036 * math.sin(q))), RA + V((.036 * math.cos(q), -.07, .036 * math.sin(q))), .009, STEEL(), seg=6)

# ---------------------------------------------------------------- fork, Telelever, handlebar
UP = lambda d, y=0, f=0: FA + AX * d + V((math.cos(RAKE), 0, math.sin(RAKE))) * f + V((0, y, 0)); GREY = lambda: mat('grey', (.10, .105, .11), .35, .45, .3); SILV = lambda: mat('silver', (.42, .43, .44), .75, .38, .3)
def fork(s, n):
    y = .104 * s; cyl(f'fork_slider{n}', UP(.02, y), UP(.37, y), .0275, GREY(), .026); cyl(f'fork_foot{n}', UP(-.032, y), UP(.05, y), .03, CAST(), .027); cyl(f'fork_pinch{n}', FA + V((0, y - .02 * s, 0)), FA + V((0, y + .034 * s, 0)), .022, CAST()); cyl(f'fork_seal{n}', UP(.365, y), UP(.385, y), .029, PLAST())
    cyl(f'tube_leg{n}', UP(.12, y), UP(.715, y), .0185, STEEL()); cyl(f'tube_cap{n}', UP(.715, y), UP(.726, y), .015, CAST())
    c = FA + V((-.112, .064 * s, .068)); M = ry(-.42); rbox(f'fork_caliper{n}', c + V((0, .022 * s, 0)), (.05, .034, .12), GREY(), M, .008); rbox(f'fork_caliperb{n}', c + V((0, -.02 * s, 0)), (.046, .022, .114), GREY(), M, .006); rbox(f'fork_bracket{n}', c + V((.04, .032 * s, .005)), (.06, .014, .08), CAST(), M, .004)
    for k in (-.028, .028): cyl(f'fork_piston{n}{k}', c + M @ V((0, .04 * s, k)), c + M @ V((0, .046 * s, k)), .013, STEEL(), seg=16)
    tube(f'fork_hose{n}', [c + V((-.01, .03 * s, .06)), c + V((-.035, .05 * s, .16)), UP(.40, y * .8, -.05)], .0035, PLAST(), 8)
    # tapered bar, grip, lever, hand guard, mirror
    tube(f'steer_bar{n}', [V((1.105, 0, 1.055)), V((1.104, s * .09, 1.056)), V((1.092, s * .19, 1.10)), V((1.07, s * .31, 1.108)), V((1.038, s * .455, 1.100))], lambda t: .0145 - .0035 * min(1, t * 1.6), PLAST(), 14, 24); g0, g1 = V((1.066, s * .33, 1.1075)), V((1.0385, s * .452, 1.1)); d = (g1 - g0).normalized(); cyl(f'steer_grip{n}', g0, g1, .0172, RUB(), bevel=.004); cyl(f'steer_weight{n}', g1, g1 + d * .02, .0165, ALU(), .014); rbox(f'steer_switch{n}', g0 - d * .03, (.042, .046, .046), PLAST(), None, .008); cyl(f'steer_riser{n}', V((1.128, s * .045, .985)), V((1.106, s * .045, 1.055)), .017, CAST())
    tube(f'steer_lever{n}', [g0 - d * .03 + V((.03, 0, 0)), g0 + V((.062, 0, -.004)), g0 + d * .06 + V((.064, 0, -.010)), g0 + d * .115 + V((.056, 0, -.010))], lambda t: .0065 - .0015 * t, ALU(), 10, 14); rbox(f'steer_master{n}', g0 - d * .025 + V((.034, 0, .02)), (.04, .05, .034), PLAST(), None, .009)
    loft(f'steer_guard{n}', [[g0 + d * q + V((.105 - .075 * max(0, u) ** 2 * 1.2 - .02 * abs(z) * 10, 0, z * k)) for z in (-.055, -.04, -.012, .016, .044, .06)] for q, u, k in ((-.045, 0, .55), (-.01, 0, .9), (.04, .1, 1.), (.09, .45, .95), (.128, .85, .7), (.142, 1.12, .4))], GREY(), closed=False, solid=.004, sub=2); tube(f'steer_guardarm{n}', [g1 + d * .012, g1 + d * .02 + V((.045, 0, 0)), g0 + d * .10 + V((.085, 0, 0))], .006, PLAST(), 8)
    st = g0 - d * .045 + V((.0, 0, .016)); hd = V((1.095, s * .405, 1.27)); tube(f'steer_mirrorstem{n}', [st, st + V((.02, .02 * s, .07)), hd - V((-.008, s * .035, .035))], .0055, PLAST(), 10)
    el = [(math.cos(q) * (1 + .1 * math.cos(q)), math.sin(q)) for q in [i / 20 * 2 * math.pi for i in range(20)]]; loft(f'steer_mirror{n}', [[hd + V((dx, s * a * wy, b_ * wz)) for a, b_ in el] for dx, wy, wz in ((.03, .03, .018), (.02, .058, .04), (.0, .068, .050), (-.01, .069, .051))], PLAST(), sub=1); loft(f'steer_mirrorglass{n}', [[hd + V((dx, s * a * .064, b_ * .046)) for a, b_ in el] for dx in (-.0105, -.0115)], MIRROR())
both(fork)
def yoke(name, z, th, w0, m, y1=.135):
    secs = []; f = V((math.cos(RAKE), 0, math.sin(RAKE)))
    for y in (-y1, -y1 + .02, -.075, -.03, 0, .03, .075, y1 - .02, y1): w = w0 * (1.12 if abs(y) > .06 else 1); back = -.034 if abs(y) < .06 else 0; e = .55 if abs(y) > y1 - .01 else 1; secs.append([UP(z, y, back + w * a * e) + AX * (th / 2 * b) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    loft(name, secs, m, bevel=.006)
yoke('steer_top', .70, .024, .032, CAST()); yoke('fork_bridge', .405, .042, .034, CAST()); cyl('fork_ball', UP(.385, 0, -.048), UP(.445, 0, -.048), .024, STEEL())
BJ = UP(.415, 0, -.048)
def aarm(s, n): loft(f'aarm_arm{n}', [[V((x, s * y + hy * a, z + hz * b)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for x, y, z, hy, hz in ((.955, .135, .545, .018, .026), (1.06, .125, .575, .016, .024), (1.17, .075, .615, .018, .022), (BJ.x - .01, .012, BJ.z - .03, .022, .016))], CAST(), bevel=.007, sub=1)
both(aarm); cyl('aarm_pivot', (.955, -.16, .545), (.955, .16, .545), .016, STEEL()); rbox('aarm_brace', (1.13, 0, .60), (.06, .15, .03), CAST(), ry(-.35), .01)
T, Bq = V((1.115, 0, .87)), V((1.165, 0, .62)); cyl('strut_body', T, T.lerp(Bq, .5), .023, CAST()); cyl('strut_rod', T.lerp(Bq, .45), Bq, .009, STEEL()); tube('strut_spring', [T.lerp(Bq, .1 + .78 * i / 90) + V((math.cos(i * .5) * .033, math.sin(i * .5) * .033, 0)) for i in range(91)], .0052, SPRING(), 8, 270)
secs = []
for i in range(17):
    a = math.radians(30 + i * 7.4); r = .343; t = i / 16; hw = .070 * (1 - .28 * abs(2 * t - 1) ** 3); d = V((math.cos(a), 0, math.sin(a))); secs.append([FA + d * (r - dz) + V((0, y * hw, 0)) for y, dz in ((-1, .05), (-.97, .022), (-.72, .004), (-.35, -.003), (0, -.005), (.35, -.003), (.72, .004), (.97, .022), (1, .05))])
loft('fork_mudguard', secs, PLAST(), closed=False, solid=.003, sub=1); both(lambda s, n: rbox(f'fork_guardstay{n}', FA + V((-.10, .084 * s, .25)), (.12, .008, .06), PLAST(), ry(-.42), .003))

# ---------------------------------------------------------------- shaft drive, single-sided arm on the left
P = V((.53, 0, .395)); loft('swing_tube', [[V((x, y + hy * math.cos(q), z + hz * math.sin(q))) for q in [i / 16 * 2 * math.pi for i in range(16)]] for x, y, z, hy, hz in ((.575, .085, .395, .036, .05), (.53, .10, .395, .046, .062), (.45, .118, .39, .044, .056), (.33, .130, .372, .040, .050), (.20, .134, .350, .040, .050), (.10, .130, .330, .046, .062), (.045, .122, .318, .048, .074))], SILV(), sub=1)
cyl('swing_drive', RA + V((0, .068, 0)), RA + V((0, .158, 0)), .092, SILV(), .070, 48, .016); cyl('swing_drivecap', RA + V((0, .156, 0)), RA + V((0, .168, 0)), .034, CAST()); cyl('swing_cross', P - V((0, .13, 0)), P + V((0, .13, 0)), .03, CAST()); rbox('swing_yoke', (.49, .02, .395), (.09, .20, .07), SILV(), None, .02)
for k in range(8): q = k * math.pi / 4; cyl(f'swing_dbolt{k}', RA + V((.066 * math.cos(q), .15, .066 * math.sin(q))), RA + V((.066 * math.cos(q), .163, .066 * math.sin(q))), .0055, STEEL(), seg=6)
tube('swing_torquearm', [V((.02, .135, .222)), V((.27, .142, .262)), V((.50, .135, .305))], .011, CAST(), 10); rbox('swing_brake', RA + V((.085, .068, .095)), (.075, .05, .06), GREY(), ry(-.8), .01)
A0, B0 = V((.425, .035, .70)), V((.365, .055, .415)); cyl('shock_body', A0, A0.lerp(B0, .5), .024, CAST()); cyl('shock_rod', A0.lerp(B0, .45), B0, .010, STEEL()); tube('shock_spring', [A0.lerp(B0, .1 + .78 * i / 90) + V((math.cos(i * .5) * .036, math.sin(i * .5) * .036, 0)) for i in range(91)], .006, SPRING(), 8, 270); cyl('main_reservoir', A0 + V((.02, -.075, -.02)), A0 + V((.02, -.075, -.13)), .024, ALU())

# ---------------------------------------------------------------- boxer engine
loft('main_crankcase', [[V((x, w * math.copysign(abs(math.cos(q)) ** .55, math.cos(q)), z + h * math.copysign(abs(math.sin(q)) ** .6, math.sin(q)))) for q in [i / 28 * 2 * math.pi for i in range(28)]] for x, w, z, h in ((1.075, .10, .43, .10), (1.05, .135, .43, .145), (.98, .155, .435, .17), (.80, .162, .435, .175), (.68, .155, .425, .165), (.58, .13, .42, .14), (.53, .105, .415, .11))], CAST(), sub=1)
cyl('main_front_cover', (1.06, 0, .45), (1.10, 0, .45), .085, GREY(), .07, 40, .01); rbox('main_starter', (.76, 0, .635), (.22, .15, .08), CAST(), None, .02)
for k in range(6): z = .30 + .05 * k; rbox(f'main_rib{k}', (.86, 0, z), (.30, .333, .008), CAST(), None, .003)
def pot(s, n):
    x = .915 if s > 0 else .885; z = .50; rr = lambda q, e: math.copysign(abs(q) ** e, q)
    sec = lambda y, wx, wz, dx=0, dz=0, e=.55: [V((x + dx + wx * rr(math.cos(q), e), s * y, z + dz + wz * rr(math.sin(q), e))) for q in [i / 28 * 2 * math.pi for i in range(28)]]
    loft(f'main_barrel{n}', [sec(.12, .082, .082), sec(.20, .082, .082), sec(.262, .084, .084)], CAST(), sub=1)
    for k in range(6): y = .172 + .0145 * k; loft(f'main_fin{n}{k}', [sec(y, .093, .093), sec(y + .005, .093, .093)], CAST())
    loft(f'main_head{n}', [sec(.258, .098, .094), sec(.268, .102, .098), sec(.315, .102, .098), sec(.325, .099, .095)], SILV(), sub=1)
    loft(f'main_valvecover{n}', [sec(.324, .100, .094), sec(.336, .104, .097), sec(.362, .099, .090), sec(.382, .083, .073), sec(.389, .062, .054), sec(.390, .02, .018)], mat('cover', (.30, .305, .31), .6, .42, .2), sub=2)
    for k in (-1, 0, 1): rbox(f'main_coverrib{n}{k}', (x + k * .034, s * .386, z), (.007, .012, .10), SILV(), None, .002)
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)): cyl(f'main_cbolt{n}{a}{b}', V((x + .08 * a, s * .33, z + .076 * b)), V((x + .08 * a, s * .368, z + .072 * b)), .0075, STEEL(), seg=6)
    tube(f'main_intake{n}', [V((x - .015, s * .285, z + .085)), V((x - .05, s * .275, z + .15)), V((x - .13, s * .20, z + .19)), V((x - .20, s * .11, z + .20))], lambda t: .031 - .003 * t, PLAST(), 18); cyl(f'main_injector{n}', V((x - .06, s * .30, z + .13)), V((x - .03, s * .315, z + .175)), .011, CAST()); tube(f'main_lead{n}', [V((x + .06, s * .35, z + .03)), V((x + .10, s * .30, z + .12)), V((x + .06, s * .17, z + .19))], .006, PLAST(), 8)
    tube(f'main_header{n}', [V((x + .01, s * .285, z - .08)), V((x + .02, s * .275, z - .165)), V((x + .0, s * .21, z - .235)), V((x - .11, s * .12, z - .268)), V((x - .25, s * .07 - .02, z - .275)), V((.52, -.075, .232))], .0215, mat('header', (.36, .30, .25), 1, .33), 16)
both(pot)
loft('main_sumpguard', [[V((x, y, z + .02 * abs(y / .15) ** 3)) for y in (-.15, -.10, -.05, 0, .05, .10, .15)] for x, z in ((1.135, .40), (1.115, .33), (1.07, .262), (.99, .222), (.88, .208), (.72, .206))], ALU(), closed=False, solid=.004, sub=1)
tube('main_collector', [V((.60, -.07, .228)), V((.50, -.09, .235)), V((.42, -.145, .275)), V((.35, -.172, .315))], .03, TI(), 16); m0, m1 = V((.40, -.170, .285)), V((-.075, -.205, .475)); D_ = (m1 - m0).normalized(); u_ = D_.cross(V((0, 1, 0))).normalized(); w_ = D_.cross(u_); LL = (m1 - m0).length
hexa = lambda c, r, k=1.: [c + u_ * r * k * math.copysign(abs(math.cos(q)) ** .72, math.cos(q)) + w_ * r * .78 * math.copysign(abs(math.sin(q)) ** .72, math.sin(q)) for q in [i / 24 * 2 * math.pi for i in range(24)]]
loft('main_silencer', [hexa(m0 + D_ * LL * t, r) for t, r in ((0, .034), (.06, .055), (.16, .074), (.5, .080), (.86, .080), (.95, .076))], SILV(), sub=1); loft('main_endcap', [hexa(m0 + D_ * LL * t, r) for t, r in ((.945, .077), (.99, .072), (1.02, .058))], PLAST(), sub=1); cyl('main_outlet', m1 + D_ * .006, m1 + D_ * .016, .026, mat('soot', (.004, .004, .004), 0, .95)); loft('main_heatshield', [[m0 + D_ * LL * t + w_ * (.066 + .003) * -1 + u_ * y for y in (-.05, -.03, 0, .03, .05)] for t in (.22, .3, .6, .78)], PLAST(), closed=False, solid=.004, sub=1)

# ---------------------------------------------------------------- bridge frame, footrests, stand
FR = lambda: mat('frame', (.045, .046, .05), .5, .42, .3)
def frm(s, n):
    H = V((1.165, .0, .925)); L_ = V((1.215, 0, .80)); t = lambda k, pts, r=.0155: tube(f'main_frame{k}{n}', pts, r, FR(), 12)
    t(0, [H, V((1.08, s * .085, .865)), V((.90, s * .125, .765)), V((.68, s * .135, .665)), V((.54, s * .135, .545))]); t(1, [L_, V((1.10, s * .10, .735)), V((.96, s * .13, .655)), V((.80, s * .13, .62))]); t(2, [V((.90, s * .125, .765)), V((.96, s * .13, .655))], .012); t(3, [V((.68, s * .135, .665)), V((.80, s * .13, .62))], .012); t(4, [V((.54, s * .135, .545)), V((.52, s * .14, .45)), V((.54, s * .135, .36))], .02)
    t(5, [V((.60, s * .13, .60)), V((.34, s * .125, .70)), V((.02, s * .11, .80)), V((-.24, s * .08, .835))], .013); t(6, [V((.66, s * .13, .67)), V((.45, s * .125, .74)), V((.18, s * .12, .79)), V((-.05, s * .11, .815))], .013); t(7, [V((.34, s * .125, .70)), V((.45, s * .125, .74))], .010)
    loft(f'main_hanger{n}', [[V((x, s * (y + a * .006), z + h * b)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for x, y, z, h in ((.60, .150, .425, .03), (.54, .160, .385, .038), (.50, .172, .335, .026))], CAST(), bevel=.004)
    rbox(f'main_peg{n}', (.50, s * .243, .305), (.044, .105, .018), CAST(), None, .005); rbox(f'main_pegrubber{n}', (.50, s * .245, .3175), (.036, .092, .010), RUB(), None, .004); tube(f'main_pedal{n}', [V((.53, s * .176, .315)), V((.60, s * .185, .285)), V((.665, s * .195, .325))], .0068, ALU(), 8); cyl(f'main_toe{n}', V((.665, s * .188, .327)), V((.665, s * .245, .33)), .009, RUB(), seg=12)
    loft(f'main_pillionpeg{n}', [[V((x, s * (y + a * .005), z + h * b)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for x, y, z, h in ((.34, .135, .68, .02), (.24, .165, .55, .016), (.21, .18, .475, .012))], CAST(), bevel=.003); cyl(f'main_ppeg{n}', V((.21, s * .18, .475)), V((.17, s * .19, .485)), .011, RUB(), seg=12)
both(frm); cyl('main_headtube', V((1.150, 0, .955)), V((1.222, 0, .79)), .032, FR()); tube('main_stand', [V((.60, .15, .30)), V((.47, .165, .255)), V((.33, .175, .25))], .011, FR(), 10)

# ---------------------------------------------------------------- bodywork
def ring(x, w, zt, zb, e=2.4, n=20, flat=0.):
    c, h = (zt + zb) / 2, (zt - zb) / 2; o = []
    for j in range(n): a = j / n * 2 * math.pi; ca, sa = math.cos(a), math.sin(a); y = w * math.copysign(abs(ca) ** (2 / e), ca); z = h * math.copysign(abs(sa) ** (2 / e), sa); y *= 1 - flat * max(0, -sa); o.append(V((x, y, c + z)))
    return o
loft('main_tank', [ring(x, w, t, b, e, 20, f) for x, w, t, b, e, f in ((1.145, .075, .975, .84, 2.4, 0), (1.12, .115, .995, .80, 2.6, .1), (1.04, .142, 1.008, .77, 2.8, .1), (.92, .150, 1.004, .75, 2.9, .1), (.80, .142, .965, .74, 2.8, .15), (.70, .122, .905, .74, 2.6, .2), (.62, .104, .845, .745, 2.4, .2), (.585, .09, .815, .75, 2.2, .2))], BLACK(), sub=2)
cyl('main_cap', (.955, 0, 1.003), (.953, 0, 1.016), .037, ALU(), .032, 32, .004); loft('main_tankpad', [[V((x, y, z - abs(y / .06) ** 2.4 * .008)) for y in (-.06, -.03, 0, .03, .06)] for x, z in ((.845, .988), (.79, .963), (.72, .922), (.66, .879))], RUB(), closed=False, solid=.003, sub=1)
SP = [(1.300, (.062, .985), (.085, .965), (.098, .930), (.092, .895), (.075, .880)), (1.235, (.098, 1.000), (.150, .975), (.176, .920), (.170, .855), (.140, .820)), (1.150, (.118, 1.010), (.190, .985), (.224, .905), (.222, .805), (.186, .745)), (1.050, (.128, 1.012), (.200, .985), (.240, .895), (.236, .785), (.196, .720)), (.940, (.130, 1.002), (.186, .975), (.218, .885), (.212, .800), (.178, .752)), (.820, (.122, .962), (.160, .935), (.182, .868), (.176, .812), (.152, .778)), (.715, (.104, .908), (.132, .888), (.146, .846), (.142, .812), (.126, .790)), (.650, (.092, .868), (.112, .852), (.118, .828), (.114, .808), (.104, .795))]
def flank(s, n):
    M_, H = 12, 3; g = [[(lambda p: V((x, s * p.x, p.y)))(cat([V((*q, 0)) for q in pts], j / M_)) for j in range(M_ + 1)] for x, *pts in SP]; G = []
    for i in range(len(g) - 1):
        lo = max(0, i - 1); hi = min(len(g), i + 3)
        for t in range(H): G.append([cat([g[k][j] for k in range(lo, hi)], (i - lo + t / H) / (hi - lo - 1)) for j in range(M_ + 1)])
    G.append(g[-1]); W = M_ + 1; v = [p for r in G for p in r]; hi_, lo_ = [], []
    for i in range(len(G) - 1):
        for j in range(M_): q = (i * W + j, i * W + j + 1, (i + 1) * W + j + 1, (i + 1) * W + j); (lo_ if j >= 8 or (j == 7 and i > 9) else None if 6 <= j < 8 and 6 <= i < 10 else hi_).append(q) if not (6 <= j < 8 and 6 <= i < 10) else None
    obj(f'main_flank{n}', v, hi_, PAINT(), solid=.005, sub=1); obj(f'main_flanklow{n}', v, lo_, SILV(), solid=.004, sub=1); rbox(f'main_radiator{n}', (1.075, s * .172, .80), (.045, .10, .17), mat('core', (.03, .03, .033), .6, .75), None, .006)
    # radiator shroud and turn signal
    loft(f'main_shroud{n}', [[V((x, s * y, z)) for y, z in p] for x, p in ((1.245, ((.115, .80), (.165, .81), (.155, .73), (.120, .70))), (1.16, ((.12, .78), (.205, .775), (.20, .675), (.13, .645))), (1.04, ((.12, .76), (.205, .755), (.195, .665), (.13, .64))), (.97, ((.13, .75), (.18, .745), (.175, .69), (.14, .675))))], PLAST(), bevel=.01, sub=1); rbox(f'main_ind{n}', (1.235, s * .235, .875), (.05, .04, .022), AMBER(), None, .008); tube(f'main_indstem{n}', [V((1.23, s * .16, .885)), V((1.232, s * .222, .877))], .007, PLAST(), 8)
    loft(f'main_sidecover{n}', [[V((x, s * (w + a * .004), z + h * b)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for x, w, z, h in ((.665, .135, .74, .03), (.58, .142, .725, .05), (.46, .146, .73, .052), (.34, .148, .765, .034), (.24, .145, .80, .016))], PLAST(), bevel=.005, sub=1)
both(flank)
# beak: painted upper deck over a dark lower lip
loft('main_beak', [[V((x, w * u, z + c * (1 - abs(u) ** 2.2))) for u in (-1, -.8, -.4, 0, .4, .8, 1)] for x, w, z, c in ((1.290, .105, .905, .030), (1.38, .120, .896, .032), (1.48, .108, .880, .030), (1.58, .083, .857, .026), (1.66, .058, .832, .020), (1.705, .036, .814, .012), (1.722, .016, .806, .006))], PAINT(), closed=False, solid=.006, sub=2)
loft('main_beaklip', [[V((x, w * u, z - c * (1 - abs(u) ** 2.6))) for u in (-1, -.8, -.4, 0, .4, .8, 1)] for x, w, z, c in ((1.27, .110, .885, .04), (1.38, .114, .878, .035), (1.50, .098, .860, .028), (1.60, .070, .838, .020), (1.67, .046, .816, .012))], PLAST(), closed=False, solid=.005, sub=2)
# asymmetric twin lamps
loft('main_lamphousing', [ring(x, w, t, b, 3.2) for x, w, t, b in ((1.29, .10, 1.02, .905), (1.36, .142, 1.035, .915), (1.415, .138, 1.022, .920), (1.435, .125, 1.010, .925))], BLACK(), sub=2)
for y, r, m in ((.062, .050, LAMP()), (-.066, .044, LAMP())):
    cyl(f'main_bezel{y}', (1.405, y, .967), (1.447, y, .964), r + .006, PLAST(), r + .003, 36, .004); cyl(f'main_lens{y}', (1.4435, y, .9645), (1.449, y, .964), r, mat('screen', (.55, .60, .62), 0, .04, 0, .16), r - .006, 36, .002); cyl(f'main_reflector{y}', (1.41, y, .966), (1.436, y, .9645), r * .62, STEEL(), r * .9); cyl(f'main_bulb{y}', (1.43, y, .965), (1.443, y, .964), r * .42, m)
secs = []
for x, w, z, bow in ((1.395, .128, 1.018, .055), (1.365, .148, 1.085, .06), (1.325, .156, 1.165, .06), (1.280, .150, 1.245, .055), (1.238, .132, 1.315, .045), (1.210, .108, 1.355, .03), (1.200, .08, 1.367, .02)): secs.append([V((x - bow * abs(u) ** 2, w * u, z - .012 * abs(u) ** 3)) for u in [i / 8 - 1 for i in range(17)]])
loft('main_screen', secs, mat('screen', (.55, .60, .62), 0, .04, 0, .16), closed=False, solid=.003, sub=1); both(lambda s, n: tube(f'main_screenstay{n}', [V((1.31, s * .085, 1.03)), V((1.265, s * .10, 1.12)), V((1.262, s * .115, 1.22))], .006, PLAST(), 8))
rbox('main_dashpod', (1.262, 0, 1.075), (.05, .24, .10), PLAST(), ry(-.55), .014); rbox('main_dash', (1.238, -.045, 1.082), (.003, .10, .072), SCREEN(), ry(-.55), .003)
for y in (.035, .085): cyl(f'main_dial{y}', V((1.246, y, 1.083)), V((1.234, y, 1.076)), .024, mat('dialring', (.5, .5, .5), .9, .3), seg=28); cyl(f'main_dialface{y}', V((1.2352, y, 1.0767)), V((1.2330, y, 1.0755)), .021, SCREEN(), seg=28)
# seats, rack, tail
loft('main_seat', [ring(x, w, t, b, 3) for x, w, t, b in ((.665, .070, .842, .775), (.63, .088, .838, .765), (.54, .118, .818, .755), (.44, .152, .806, .755), (.33, .162, .808, .765), (.27, .150, .822, .775), (.245, .130, .822, .785))], SEAT(), sub=2); loft('main_pillion', [ring(x, w, t, b, 3) for x, w, t, b in ((.262, .120, .862, .800), (.235, .138, .882, .795), (.12, .142, .884, .805), (.0, .130, .886, .820), (-.10, .110, .888, .840), (-.125, .095, .882, .850))], SEAT(), sub=2)
loft('main_tailbox', [ring(x, w, t, b, 2.8) for x, w, t, b in ((.25, .125, .80, .74), (.05, .120, .825, .755), (-.15, .10, .855, .79), (-.30, .075, .868, .82), (-.345, .06, .864, .835))], PLAST(), sub=1); rbox('main_taillight', (-.348, 0, .852), (.022, .10, .026), TAIL(), None, .007)
both(lambda s, n: tube(f'main_rack{n}', [V((.14, s * .148, .825)), V((.06, s * .165, .872)), V((-.10, s * .160, .892)), V((-.27, s * .125, .900)), V((-.36, s * .055, .902)), V((-.365, 0, .902))], .0125, SILV(), 12)); loft('main_rackplate', [[V((x, w * u, .905)) for u in (-1, -.5, 0, .5, 1)] for x, w in ((-.15, .115), (-.22, .125), (-.30, .10), (-.35, .06))], CAST(), closed=False, solid=.012, sub=1)
tube('main_plateholder', [V((-.28, 0, .80)), V((-.37, 0, .74)), V((-.45, 0, .62))], .014, PLAST(), 10); loft('main_spray', [[V((x, w * u, z)) for u in (-1, 0, 1)] for x, z, w in ((-.32, .79, .05), (-.42, .69, .07), (-.485, .55, .085))], PLAST(), closed=False, solid=.004, sub=1); rbox('main_plate', (-.476, 0, .60), (.004, .18, .14), PLATE(), ry(.42), .002); both(lambda s, n: (tube(f'main_rindstem{n}', [V((-.36, 0, .765)), V((-.365, s * .11, .77))], .006, PLAST(), 8), rbox(f'main_rind{n}', (-.365, s * .135, .77), (.024, .05, .02), AMBER(), None, .007)))
rbox('main_airbox', (.86, 0, .72), (.36, .20, .10), PLAST(), None, .03); rbox('main_innerfender', (.40, 0, .60), (.02, .16, .22), PLAST(), ry(.2), .008); rbox('main_battery', (.60, 0, .66), (.16, .17, .14), PLAST(), None, .02)

# ---------------------------------------------------------------- join per part and material, then export
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); groups = {}
for o in list(bpy.data.objects):
    if o.type != 'MESH': continue
    k = (o.name.split('_')[0], o.data.materials[0].name); ev = o.evaluated_get(dg); me = bpy.data.meshes.new_from_object(ev); groups.setdefault(k, []).append(me)
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
tot = 0
for (part, m), l in groups.items():
    os_ = []
    for me in l: o = bpy.data.objects.new('t', me); bpy.context.collection.objects.link(o); os_.append(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in os_: o.select_set(True)
    bpy.context.view_layer.objects.active = os_[0]
    if len(os_) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = f'{part}_{m}'; o.data.name = o.name; o.data.materials.clear(); o.data.materials.append(mats[m])
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.shade_auto_smooth(angle=.7) if m not in ('paint', 'tyre', 'screen', 'glass') else None; tot += sum(len(p.vertices) - 2 for p in o.data.polygons)
print('OBJECTS', len(bpy.data.objects), 'TRIS', tot)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=False, export_apply=True, export_texcoords=True, export_normals=True)
if '--shot' in sys.argv:
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 10; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 1100, 700; pf = bpy.context.preferences.addons['cycles'].preferences; pf.compute_device_type = 'METAL'; pf.get_devices(); [setattr(d, 'use', True) for d in pf.devices]; sc.cycles.device = 'GPU'
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.75, .82, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .8; sc.world = w; L = bpy.data.lights.new('s', 'SUN'); L.energy = 4; L.angle = .02; lo = bpy.data.objects.new('s', L); lo.rotation_euler = (.6, .3, .5); bpy.context.collection.objects.link(lo); bpy.ops.mesh.primitive_plane_add(size=30); bpy.context.object.data.materials.append(mat('floor', (.18, .18, .18), 0, .9)); sc.view_settings.view_transform = 'AgX'
    cd = bpy.data.cameras.new('c'); cd.lens = 60; co = bpy.data.objects.new('c', cd); bpy.context.collection.objects.link(co); sc.camera = co
    for nm, p, t in (('side', (.65, 5.0, 1.0), (.62, 0, .68)), ('front', (4.0, 2.3, 1.45), (.72, 0, .66)), ('rear', (-2.7, -2.6, 1.6), (.6, 0, .65))): co.location = p; co.rotation_euler = (V(t) - V(p)).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = sys.argv[sys.argv.index('--shot') + 1] + f'/bike_{nm}.png'; bpy.ops.render.render(write_still=True)
