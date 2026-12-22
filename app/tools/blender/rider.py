"""Builds a rider in textile touring kit around a skeleton in the riding position and writes public/rider.glb.
Same frame as the bike. Bones are plain two-point joints; the app bends them with inverse kinematics."""
import bpy, bmesh, math, sys
from mathutils import Vector as V, Matrix, kdtree
bpy.ops.wm.read_factory_settings(use_empty=True); OUT = sys.argv[sys.argv.index('--') + 1]
J = dict(pelvis=(.415, 0, .925), waist=(.425, 0, 1.075), chest=(.475, 0, 1.255), neck=(.535, 0, 1.415), head=(.565, 0, 1.485), top=(.575, 0, 1.665),
  shoulder=(.512, .190, 1.355), elbow=(0, .30, 0), wrist=(.985, .378, 1.142), fingers=(1.063, .386, 1.108),
  hip=(.43, .095, .905), knee=(0, .20, 0), ankle=(.425, .235, .405), toe=(.575, .252, .338))
P = {k: V(v) for k, v in J.items()}; side = lambda k, s: V((P[k].x, P[k].y * s, P[k].z))
def bend(a, c, la, lb, pole):
    """Where a two-bone limb puts its middle joint."""
    a, c = P[a], P[c]; L = (c - a).length; d = (c - a) / L; t = (la * la - lb * lb + L * L) / (2 * L); q = V(pole); q = (q - d * q.dot(d)).normalized(); return a + d * t + q * math.sqrt(max(1e-6, la * la - t * t))
P['elbow'] = bend('shoulder', 'wrist', .305, .275, (0, .55, -.8)); P['knee'] = bend('hip', 'ankle', .435, .425, (1, .05, .1))
def capsule(a, b, ra, rb, sq=(1, 1), up=V((0, 0, 1)), n=20, m=8):
    """Round-ended cone between two points; sq flattens the section across and along `up`."""
    a, b = V(a), V(b); t = (b - a).normalized(); u = t.cross(up).normalized(); w = u.cross(t); L = (b - a).length; ring = []
    for i in range(m + 1): q = -math.pi / 2 + math.pi / 2 * i / m; ring.append((ra * math.sin(q), ra * math.cos(q)))
    for i in range(1, 6): ring.append((L * i / 6, ra + (rb - ra) * i / 6))
    for i in range(m + 1): q = math.pi / 2 * i / m; ring.append((L + rb * math.sin(q), rb * math.cos(q)))
    vs = [a + t * d + (u * math.cos(k / n * 2 * math.pi) * sq[0] + w * math.sin(k / n * 2 * math.pi) * sq[1]) * max(r, 1e-4) for d, r in ring for k in range(n)]; fs = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(ring) - 1) for k in range(n)]; return vs, fs + [tuple(range(n))[::-1], tuple(range((len(ring) - 1) * n, len(ring) * n))]
def blob(c, r, rot=None): 
    vs, fs = capsule(V((0, 0, -1e-3)), V((0, 0, 1e-3)), 1, 1, up=V((0, 1, 0))); M = rot or Matrix.Identity(3); return [V(c) + M @ V((p.x * r[0], p.y * r[1], p.z * r[2])) for p in vs], fs
parts, legs = [], []
A = parts.append; T_ = legs.append; Y = V((0, 1, 0)); BKW = V((-1, 0, .15))
# jacket: a boxy torso with sloping shoulders and loose sleeves
A(capsule(P['pelvis'] + V((-.005, 0, -.03)), P['waist'], .158, .142, (1.20, 1), BKW)); A(capsule(P['waist'], P['chest'], .142, .150, (1.26, 1), BKW)); A(capsule(P['chest'], P['chest'] + V((.03, 0, .08)), .150, .118, (1.42, 1), BKW)); A(capsule(P['neck'] - V((.03, 0, .06)), P['neck'] + V((.012, 0, .012)), .082, .072))
T_(blob(P['pelvis'] + V((-.01, 0, -.01)), (.140, .172, .120))); T_(capsule(P['pelvis'], P['waist'], .128, .118, (1.2, 1), BKW))
for s in (1, -1):
    S = lambda k: side(k, s)
    A(capsule(P['neck'] + V((-.03, .035 * s, -.062)), S('shoulder') + V((-.004, .004 * s, -.002)), .082, .076)); A(capsule(P['chest'] + V((.0, .09 * s, .02)), S('shoulder') + V((0, -.02 * s, -.02)), .115, .078)); A(blob(S('shoulder') + V((.0, .014 * s, .004)), (.080, .072, .080)))
    A(capsule(S('shoulder'), S('elbow'), .076, .064)); A(blob(S('elbow') + V((-.008, .006 * s, -.010)), (.064, .062, .064))); A(capsule(S('elbow'), S('elbow').lerp(S('wrist'), .4), .064, .060)); A(capsule(S('elbow').lerp(S('wrist'), .4), S('wrist').lerp(S('elbow'), .10), .060, .049))
    T_(blob(S('hip') + V((-.05, .008 * s, -.005)), (.115, .100, .108))); T_(capsule(S('hip'), S('hip').lerp(S('knee'), .45), .103, .092)); T_(capsule(S('hip').lerp(S('knee'), .45), S('knee'), .092, .074)); T_(blob(S('knee') + V((.008, .002 * s, .006)), (.074, .072, .076)))
    c = S('knee').lerp(S('ankle'), .34); bk = V((-.014, 0, -.010)); T_(capsule(S('knee'), c + bk, .070, .074)); T_(capsule(c + bk, S('ankle').lerp(S('knee'), .28), .074, .068))
def mk(name, vs, fs):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in vs], [], fs); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT'); return o
def apply(o, t, **k): m = o.modifiers.new('m', t); [setattr(m, a, b) for a, b in k.items()]; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='m')
# leather folds where joints bend, seams along the limbs
import random; from mathutils import noise
JT = [(side(k, s), r, side(a, s), side(b, s)) for s in (1, -1) for k, r, a, b in (('elbow', .10, 'shoulder', 'wrist'), ('knee', .11, 'hip', 'ankle'), ('hip', .13, 'waist', 'knee'))] + [(P['waist'], .15, P['pelvis'], P['chest'])]
def cloth(name, items):
    vs, fs = [], []
    for v, f in items: o = len(vs); vs += v; fs += [tuple(i + o for i in q) for q in f]
    o = mk(name, vs, fs); apply(o, 'REMESH', mode='VOXEL', voxel_size=.0088, use_smooth_shade=True); apply(o, 'SMOOTH', factor=.5, iterations=8); bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    for v in bm.verts:
        d = 0
        for c, r, a, b in JT:
            e = (v.co - c).length; r *= 1.35
            if e > r: continue
            ax = (b - a).normalized(); inner = max(0, -(v.normal.dot(((c - (a + b) / 2)).normalized())) * .7 + .5); d += (1 - e / r) * inner * .0075 * math.sin((v.co - c).dot(ax) * 190 + noise.noise(v.co * 16) * 6)
        q = v.co * 9 + V((0, 0, v.co.z * 5)); d += (1 - abs(noise.noise(q))) ** 4 * .0065 - .002 + noise.noise(v.co * 24) * .0014; v.co += v.normal * d
    bm.to_mesh(o.data); bm.free(); apply(o, 'DECIMATE', ratio=.36); return o
def cut(o, co, no, near=None, clear=False):
    """Slice a mesh along a plane so a colour change can follow a clean line; optionally drop what lies beyond it."""
    bm = bmesh.new(); bm.from_mesh(o.data); f = [q for q in bm.faces if near is None or near(q.calc_center_median())]; g = f + list({e for q in f for e in q.edges}) + list({v for q in f for v in q.verts}); r = bmesh.ops.bisect_plane(bm, geom=g, plane_co=co, plane_no=no, clear_outer=clear, dist=1e-6)
    if clear: bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bm.to_mesh(o.data); bm.free()
def tint(o, fn):
    """One colour per face, so edges stay as sharp as the cuts."""
    a = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for q in o.data.polygons:
        c = (*fn(q.center, q.normal), 1)
        for i in q.loop_indices: a.data[i].color = c
seg = lambda p, a, b: max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared)); dist = lambda p, a, b: (p - a.lerp(b, seg(p, a, b))).length
jacket, trousers = cloth('jacket', parts), cloth('trousers', legs)
BK, WH, AC = (.022, .023, .026), (.36, .345, .31), (.34, .035, .022)
arm_ = lambda p: min(dist(p, side('shoulder', q), side('elbow', q)) for q in (1, -1) if q * p.y > 0) if p.y else 9
sleeve = lambda p: abs(p.y) > .19 and p.x > .44
cut(jacket, V((0, 0, .945)), V((-.10, 0, -1)), clear=True)
YK = V((.25, 0, 1)).normalized(); cut(jacket, V((.48, 0, 1.352)), YK); torso = lambda p: abs(p.y) < .22
for z in (1.262, 1.286): cut(jacket, V((0, 0, z)), V((0, 0, 1)), lambda p: torso(p) and p.x < .47)
for z in (1.02, 1.032): cut(jacket, V((0, 0, z)), V((0, 0, 1)), torso)
for y in (.011, -.011): cut(jacket, V((0, y, 0)), V((0, 1, 0)), lambda p: p.x > .5)
AR = {}
for s in (1, -1):
    a, e, w = side('shoulder', s), side('elbow', s), side('wrist', s); mine = lambda p: p.y * s > .19 and p.x > .44
    for t in (.50, .56): cut(jacket, a.lerp(e, t), (e - a).normalized(), lambda p: mine(p) and dist(p, a, e) < .12)
    for t in (.10, .16, .62): cut(jacket, e.lerp(w, t), (w - e).normalized(), lambda p: mine(p) and dist(p, e, w) < .10)
def jcol(p, n):
    s = 1 if p.y > 0 else -1; a, e, w = side('shoulder', s), side('elbow', s), side('wrist', s); tu, tf = (p - a).dot(e - a) / (e - a).length_squared, (p - e).dot(w - e) / (w - e).length_squared; du, df, dt = dist(p, a, e), dist(p, e, w), dist(p, P['pelvis'], P['neck'])
    if abs(p.y) > .19 and p.x > .44 and min(du, df) < dt:
        if tf > .10 and df <= du + .02: return AC if tf < .16 else BK if tf > .62 else WH
        return AC if .50 < tu < .56 else BK if (p - V((.48, 0, 1.352))).dot(YK) > 0 else WH
    if (p - V((.48, 0, 1.352))).dot(YK) > 0: return BK
    if p.x < .47 and 1.262 < p.z < 1.286: return (.62, .63, .65)
    if 1.02 < p.z < 1.032 or (p.x > .5 and abs(p.y) < .011): return BK
    return WH
tint(jacket, jcol)
def tcol(p, n): s = 1 if p.y > 0 else -1; return (.07, .07, .074) if (p - side('knee', s)).length < .125 and n.dot(V((.75, 0, .6))) > .35 else BK
tint(trousers, tcol)

def extra(name, items, col, sub=0, smooth=.0, voxel=.0055):
    vs, fs = [], []
    for v, f in items: o = len(vs); vs += v; fs += [tuple(i + o for i in q) for q in f]
    o = mk(name, vs, fs); apply(o, 'REMESH', mode='VOXEL', voxel_size=voxel, use_smooth_shade=True); apply(o, 'SMOOTH', factor=.5, iterations=5); apply(o, 'DECIMATE', ratio=.5); tint(o, col if callable(col) else lambda p, n: col); return o
objs = [jacket, trousers]
for s, n in ((1, 'L'), (-1, 'R')):
    S = lambda k: side(k, s); w, f = S('wrist'), S('fingers'); d = (f - w).normalized(); palm = w.lerp(f, .55); g = [capsule(w - d * .035, w + d * .01, .044, .041), capsule(w, palm, .038, .040, (1.15, .75))]; bar = V((-.22, s * .974, -.06)).normalized()
    for k in range(4): b = palm + bar * (.032 - .0215 * k) + d * .026 + V((0, 0, .008)); c = b + d * .036 + V((0, 0, -.012)); e = c + V((-.012, 0, -.036)); h = e + V((-.032, 0, -.002)); r = .0108 - .0006 * k; g += [capsule(b - d * .03, c, r + .001, r), capsule(c, e, r, r), capsule(e, h, r, r - .001)]
    t0 = palm - bar * .034 + V((-.02, 0, -.01)); g += [capsule(t0 - d * .02, t0 + d * .02 + V((0, 0, -.016)), .014, .0125), capsule(t0 + d * .02 + V((0, 0, -.016)), t0 + d * .034 + V((.0, s * .012, -.036)), .0125, .011)]
    objs.append(extra(f'hand{n}', g, lambda p, nn: WH if nn.z > .55 and (p - palm).length < .035 else BK, voxel=.0036))
    a, t = S('ankle'), S('toe'); d = (t - a); fwd = V((d.x, d.y, 0)).normalized(); up = (S('knee') - a).normalized(); heel = a + V((-.045, 0, -.062)); g = [capsule(a + up * .235, a + up * .1, .067, .061), capsule(a + up * .1, a, .061, .055), capsule(a, a + V((.02, 0, -.045)), .05, .048), capsule(heel, heel + fwd * .11 + V((0, 0, -.004)), .036, .040), capsule(a + V((.02, 0, -.035)), t + V((-.02, 0, .006)), .047, .034), capsule(t + V((-.045, 0, -.004)), t + V((.045, 0, -.004)), .040, .033, (1.12, .8))]
    objs.append(extra(f'foot{n}', g, (.030, .027, .025)))
# helmet: shaped sphere looking along +x, then tilted back so the rider sees the road
HC = P['head'] + V((.035, 0, .085)); nu, nv = 72, 48; hv, hf, vf = [], [], []
def shape(th, ph):
    x, y, z = math.cos(ph) * math.cos(th), math.cos(ph) * math.sin(th), math.sin(ph); r = V((x * .148, y * .122, z * .138)); chin = max(0, x) ** 2.2 * max(0, -z + .12) ** .8; r.x += .058 * chin; r.z -= .012 * chin
    if z < -.55: r *= 1 - (-.55 - z) * .28
    r.x -= .024 * max(0, -x) * max(0, z + .1); r.z += .01 * max(0, z) * max(0, -x); r.y *= 1 - .10 * max(0, -z) ; return r
for i in range(nv + 1):
    for j in range(nu): hv.append(shape(j / nu * 2 * math.pi, -1.25 + (math.pi / 2 + 1.25) * i / nv))
for i in range(nv):
    for j in range(nu):
        q = (i * nu + j, i * nu + (j + 1) % nu, (i + 1) * nu + (j + 1) % nu, (i + 1) * nu + j); th = ((j + .5) / nu * 2 * math.pi + math.pi) % (2 * math.pi) - math.pi; (vf if abs(th) < 1.2 and 18 <= i < 33 else hf).append(q)
R = Matrix.Rotation(.04, 3, 'Y'); hv = [HC + R @ p for p in hv]
HL = V((-.30, 0, 1)).normalized()
def hcol(p, n): q = R.transposed() @ (p - HC); k = q.dot(HL); return AC if (abs(q.y) < .038 and q.z > .0) or -.066 < k < -.052 else (.02, .02, .022) if k < -.066 else (.55, .55, .54)
def shell(name, f, col, push, th):
    o = mk(name, hv, f); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bm.normal_update()
    for v in bm.verts: v.co += (v.co - HC).normalized() * push
    bm.to_mesh(o.data); bm.free(); apply(o, 'SOLIDIFY', thickness=th, offset=-1); apply(o, 'BEVEL', width=.0016, segments=2, limit_method='ANGLE', angle_limit=.7); [cut(o, HC + R @ V(c), R @ V(m)) for c, m in (((0, .038, 0), (0, 1, 0)), ((0, -.038, 0), (0, 1, 0)), (HL * -.066, HL), (HL * -.052, HL))] if name == 'helmet' else 0; [setattr(p, 'use_smooth', True) for p in o.data.polygons]; tint(o, col); return o
helm = shell('helmet', hf, hcol, 0, .012); vis = shell('visor', vf, lambda p, n: (.01, .011, .013), -.0025, .003); pk = [[HC + R @ V((x, w * u, z + c * (1 - abs(u) ** 2.4))) for u in [i / 8 - 1 for i in range(17)]] for x, w, z, c in ((.055, .112, .070, .058), (.11, .106, .068, .048), (.165, .094, .066, .038), (.215, .078, .060, .028), (.245, .060, .054, .020))]
pv = [p for r in pk for p in r]; fin = mk('helmetfin', pv, [(i * 17 + j, i * 17 + j + 1, (i + 1) * 17 + j + 1, (i + 1) * 17 + j) for i in range(4) for j in range(16)]); apply(fin, 'SOLIDIFY', thickness=.004, offset=-1); apply(fin, 'SUBSURF', levels=1); [setattr(q, 'use_smooth', True) for q in fin.data.polygons]; tint(fin, lambda p, n: AC if abs(p.y) < .04 else (.55, .55, .54)); lining = extra('lining', [blob(HC + V((0, 0, -.01)), (.118, .098, .112))], (.012, .012, .012)); objs += [helm, vis, fin, lining]

# skeleton
arm = bpy.data.objects.new('rig', bpy.data.armatures.new('rig')); bpy.context.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm; bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); eb = arm.data.edit_bones
def bone(n, a, b, par=None): e = eb.new(n); e.head, e.tail = a, b; e.parent = eb[par] if par else None; e.use_deform = True
bone('pelvis', P['pelvis'], P['waist']); bone('spine', P['waist'], P['chest'], 'pelvis'); bone('chest', P['chest'], P['neck'], 'spine'); bone('head', P['neck'], P['top'], 'chest')
for s, n in ((1, 'L'), (-1, 'R')):
    S = lambda k: side(k, s); bone(f'upper{n}', S('shoulder'), S('elbow'), 'chest'); bone(f'fore{n}', S('elbow'), S('wrist'), f'upper{n}'); bone(f'hand{n}', S('wrist'), S('fingers'), f'fore{n}'); bone(f'thigh{n}', S('hip'), S('knee'), 'pelvis'); bone(f'shin{n}', S('knee'), S('ankle'), f'thigh{n}'); bone(f'foot{n}', S('ankle'), S('toe'), f'shin{n}')
bpy.ops.object.mode_set(mode='OBJECT'); B = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm.data.bones}
RAD = dict(pelvis=.15, spine=.13, chest=.14, head=.07); RAD.update({f'{k}{n}': r for n in 'LR' for k, r in (('upper', .06), ('fore', .05), ('hand', .04), ('thigh', .09), ('shin', .06), ('foot', .05))})
def skin(o, only=None):
    g = {n: o.vertex_groups.new(name=n) for n in B}
    for v in o.data.vertices:
        if only: g[only].add([v.index], 1, 'REPLACE'); continue
        w = {}
        for n, (a, b) in B.items():
            if n[-1] in 'LR' and n[-1] != ('L' if v.co.y > 0 else 'R'): continue
            if n[:4] in ('hand', 'foot'): continue
            d = dist(v.co, a, b) / RAD[n]; w[n] = math.exp(-max(0, d - .4) ** 2 * 5.5) * (1 if n != 'head' else .5)
        t = sorted(w.items(), key=lambda q: -q[1])[:4]; tot = sum(q for _, q in t) or 1; [g[n].add([v.index], q / tot, 'REPLACE') for n, q in t if q / tot > .02]
    # even out the weights so joints bend softly
    if not only: bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.mode_set(mode='WEIGHT_PAINT'); bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=.5, repeat=6); bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False); bpy.ops.object.mode_set(mode='OBJECT')
def m_(n, r, m=0., coat=0.):
    k = bpy.data.materials.new(n); k.use_nodes = True; t = k.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = m; b.inputs['Coat Weight'].default_value = coat; c = t.nodes.new('ShaderNodeVertexColor'); c.layer_name = 'Color'; t.links.new(c.outputs[0], b.inputs['Base Color']); return k
LEATHER, HARD, GLOSS, VIS = m_('leather', .82), m_('hard', .42), m_('helmet', .16, 0, 1), m_('visor', .03, .2, 1)
WHO = dict(helmet='head', visor='head', helmetfin='head', lining='head')
for n in 'LR': WHO.update({f'hand{n}': f'hand{n}', f'foot{n}': f'foot{n}'})
tris = 0
for o in objs:
    o.data.materials.clear(); o.data.materials.append(LEATHER if o.name[:4] in ('jack', 'trou', 'hand', 'foot') else VIS if o.name == 'visor' else GLOSS if o.name.startswith('helmet') else HARD); skin(o, WHO.get(o.name)); md = o.modifiers.new('arm', 'ARMATURE'); md.object = arm; o.parent = arm; tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
print('OBJECTS', len(objs), 'TRIS', tris)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=False, export_skins=True, export_vertex_color='MATERIAL', export_animations=False, export_apply=False)
if '--shot' in sys.argv:
    bpy.ops.import_scene.gltf(filepath=OUT.replace('rider', 'bike')); 
    for o in bpy.context.selected_objects: o.rotation_mode = 'XYZ'; o.rotation_euler = (o.rotation_euler.x - math.pi / 2 if o.parent is None else o.rotation_euler.x, o.rotation_euler.y, o.rotation_euler.z)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 8; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 800, 720; pf = bpy.context.preferences.addons['cycles'].preferences; pf.compute_device_type = 'METAL'; pf.get_devices(); [setattr(d, 'use', True) for d in pf.devices]; sc.cycles.device = 'GPU'
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.75, .82, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .8; sc.world = w; L = bpy.data.lights.new('s', 'SUN'); L.energy = 4; L.angle = .02; lo = bpy.data.objects.new('s', L); lo.rotation_euler = (.6, .3, .5); bpy.context.collection.objects.link(lo); bpy.ops.mesh.primitive_plane_add(size=30); sc.view_settings.view_transform = 'AgX'
    cd = bpy.data.cameras.new('c'); cd.lens = 60; co = bpy.data.objects.new('c', cd); bpy.context.collection.objects.link(co); sc.camera = co
    for nm, p, t in (('front', (4.4, 2.6, 1.6), (.62, 0, .88)), ('rear', (-3.2, -2.6, 2.1), (.55, 0, .88))): co.location = p; co.rotation_euler = (V(t) - V(p)).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = sys.argv[sys.argv.index('--shot') + 1] + f'/rider_{nm}.png'; bpy.ops.render.render(write_still=True)
