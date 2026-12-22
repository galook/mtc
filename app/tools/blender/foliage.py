"""Renders scanned trees (polyhaven.com, CC0) into small pictures for the app.

    blender -b --python foliage.py -- <model.gltf> <object name or index> <out prefix> <kind>

kind `whole`: the tree from 8 sides. `tuft`: a clump of grass, one side. `bough`: 4 single branches from above. `cluster`: 4 bunches of leaves.
Each picture comes as _c (colour lit by an even sky, so depth shows) and _n (normal seen from the camera, softened towards the crown's shape).
"""
import bpy, sys, math, numpy as np
from mathutils import Vector, Matrix, kdtree
path, which, out, kind = sys.argv[sys.argv.index('--') + 1:][:4]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=path)
sc = bpy.context.scene; obs = [o for o in bpy.data.objects if o.type == 'MESH']; ob = obs[int(which)]
for o in obs:
    if o is not ob: bpy.data.objects.remove(o)
ob.matrix_world = Matrix(); me = ob.data
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.transparent_max_bounces = 24; sc.cycles.max_bounces = 3; sc.cycles.diffuse_bounces = 2; sc.render.film_transparent = True; sc.render.use_persistent_data = True
try:
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d, 'use', d.type == 'METAL') for d in p.devices]; sc.cycles.device = 'GPU'
except Exception as e: print('cpu', e)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.view_settings.look = 'None'

co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
fv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', fv); fv = fv.reshape(-1, 3); mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('material_index', mi); names = [m.name for m in me.materials]

def shade(centre, squash):
    """Two node set-ups per material: plain diffuse, and the camera-space normal."""
    done = []
    for m in me.materials:
        t = m.node_tree; img = next((n for n in t.nodes if n.type == 'TEX_IMAGE' and n.image and 'diff' in n.image.name), None) or next(n for n in t.nodes if n.type == 'TEX_IMAGE'); leafy = any(k in m.name for k in ('twig', 'leaves', 'grass')); nd = t.nodes.new; L = t.links.new; res = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL')
        dif = nd('ShaderNodeBsdfDiffuse'); L(img.outputs[0], dif.inputs[0]); front = dif
        if leafy: tr = nd('ShaderNodeBsdfTranslucent'); L(img.outputs[0], tr.inputs[0]); front = nd('ShaderNodeMixShader'); front.inputs[0].default_value = 0.35; L(dif.outputs[0], front.inputs[1]); L(tr.outputs[0], front.inputs[2])
        geo = nd('ShaderNodeNewGeometry'); vec = lambda op, a, b=None, s=None: (lambda n: (setattr(n, 'operation', op), L(a, n.inputs[0]), (L(b, n.inputs[1]) if hasattr(b, 'links') else setattr(n.inputs[1], 'default_value', b)) if b is not None else None, setattr(n.inputs['Scale'], 'default_value', s) if s is not None else None, n.outputs[0])[-1])(nd('ShaderNodeVectorMath'))
        ball = vec('NORMALIZE', vec('MULTIPLY', vec('SUBTRACT', geo.outputs['Position'], tuple(centre)), squash)); own = vec('ADD', vec('SCALE', geo.outputs['Normal'], s=0.55 if leafy else 1.0), vec('SCALE', ball, s=0.75 if leafy else 0.0)); cam = nd('ShaderNodeVectorTransform'); cam.vector_type = 'NORMAL'; cam.convert_from = 'WORLD'; cam.convert_to = 'CAMERA'; L(own, cam.inputs[0])
        enc = vec('ADD', vec('MULTIPLY', vec('NORMALIZE', cam.outputs[0]), (0.5, 0.5, -0.5)), (0.5, 0.5, 0.5)); em = nd('ShaderNodeEmission'); L(enc, em.inputs[0]); clear = nd('ShaderNodeBsdfTransparent'); outs = []
        for sh in (front, em):
            if leafy and img.outputs.get('Alpha') and m.name and has_alpha(m, img): x = nd('ShaderNodeMixShader'); L(alpha_of(m, img), x.inputs[0]); L(clear.outputs[0], x.inputs[1]); L(sh.outputs[0], x.inputs[2]); sh = x
            outs.append(sh.outputs[0])
        done.append((t, res, outs))
    return lambda k: [t.links.new(o[k], r.inputs[0]) for t, r, o in done]
def alpha_link(m): b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None); return b.inputs['Alpha'].links[0].from_socket if b and b.inputs['Alpha'].links else None
has_alpha = lambda m, i: alpha_link(m) is not None
alpha_of = lambda m, i: alpha_link(m)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.clip_end = 500
def shoot(name, centre, look, up, width, height, px, setup):
    z = -Vector(look).normalized(); x = Vector(up).cross(z).normalized(); y = z.cross(x); cam.matrix_world = Matrix.Translation(Vector(centre) + z * 100) @ Matrix((x, y, z)).transposed().to_4x4(); cam.data.ortho_scale = max(width, height); sc.render.resolution_x, sc.render.resolution_y = px; sc.render.resolution_percentage = 100
    for k, tag, view, n in ((0, 'c', 'Standard', 24), (1, 'n', 'Raw', 8)): setup(k); sc.cycles.samples = n; sc.view_settings.view_transform = view; sc.render.filepath = f'{out}_{name}_{tag}.png'; bpy.ops.render.render(write_still=True)
def keep(faces):
    """A new object holding only some faces."""
    m = me.copy(); import bmesh; b = bmesh.new(); b.from_mesh(m); b.faces.ensure_lookup_table(); bmesh.ops.delete(b, geom=[f for f, k in zip(b.faces, faces) if not k], context='FACES'); b.to_mesh(m); b.free(); o = bpy.data.objects.new('part', m); sc.collection.objects.link(o); return o
def islands():
    e = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); l = np.arange(len(me.vertices))
    while True:
        n = np.minimum(l[e[:, 0]], l[e[:, 1]]); q = l.copy(); np.minimum.at(q, e[:, 0], n); np.minimum.at(q, e[:, 1], n); q = q[q]
        if (q == l).all(): return l
        l = q

if kind == 'tuft':
    lo, hi = co.min(0), co.max(0); W = float(max(hi[0] - lo[0], hi[2] - lo[2])) * 1.02; c = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, max(lo[2], 0) + W / 2); print('SIZE', which, round(W, 3)); shoot('0', c, (0, 1, 0), (0, 0, 1), W, W, (512, 512), shade((c[0], c[1], -W), (1, 1, 1)))
elif kind == 'whole':
    base = co[co[:, 2] < co[:, 2].min() + 0.5].mean(0); ob.location = (-base[0], -base[1], 0); r = np.hypot(co[:, 0] - base[0], co[:, 1] - base[1]); H = float(co[:, 2].max()); W = 2.04 * float(np.quantile(r, 0.9995)); tall = H / W > 1.7; px = (256, 1024) if tall else (512, 512); H *= 1.01; W2 = max(W, H * px[0] / px[1]); H2 = W2 * px[1] / px[0]
    crown = float(np.median(co[:, 2])); setup = shade((0, 0, crown), (1, 1, 0.35 if tall else 0.8)); print('SIZE', which, 'frame', round(W2, 3), round(H2, 3), 'tree', round(W, 3), round(H, 3))
    for k in range(8): a = k * math.pi / 4; shoot(str(k), (0, 0, H2 / 2), (-math.cos(a), -math.sin(a), 0), (0, 0, 1), W2, H2, px, setup)
else:
    lab = islands(); leaf = np.isin(mi, [i for i, n in enumerate(names) if 'twig' in n or 'leaves' in n]); fl = lab[fv[:, 0]]; first = np.unique(fl[leaf]); cent = co[first]; rng = np.random.default_rng(4)
    if kind == 'bough':
        limb = np.isin(mi, [i for i, n in enumerate(names) if n.endswith('branches')]); ids = np.unique(fl[limb]); size = {i: co[lab == i] for i in ids}; ids = [i for i in ids if np.ptp(size[i][:, :2], axis=0).max() > 0.5 and np.ptp(size[i][:, 2]) < 2.5]; tree = kdtree.KDTree(sum(len(size[i]) for i in ids)); own = []
        for i in ids:
            for v in size[i]: tree.insert(v, len(own)); own.append(i)
        tree.balance(); near = {f: own[tree.find(co[f])[1]] for f in first}; belongs = np.array([near.get(f, f) for f in fl[leaf]]); owner = fl.copy(); owner[leaf] = belongs
        reach = sorted(ids, key=lambda i: -np.ptp(size[i][:, :2], axis=0).max() * (belongs == i).sum() ** 0.25)[:4]; print('boughs', [(round(float(np.ptp(size[i][:, :2], axis=0).max()), 2), int((belongs == i).sum())) for i in reach])
        ob.hide_render = True
        for k, i in enumerate(reach):
            o = keep((owner == i) & (leaf | limb)); v = size[i]; r = np.hypot(v[:, 0], v[:, 1]); a, b = v[r.argmin()], v[r.argmax()]; d = Vector(b - a); flat = d.normalized(); side = Vector((0, 0, 1)).cross(flat).normalized(); up = flat.cross(side); pts = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', pts); pts = pts.reshape(-1, 3) - a; u = pts @ np.array(flat); s = pts @ np.array(side); L = float(np.quantile(u, 0.999)) * 1.03; wide = float(np.quantile(np.abs(s), 0.998)) * 2.05; print('bough', k, 'length', round(L, 2), 'wide', round(wide, 2)); L = max(L, wide * 2)
            shoot(str(k), Vector(a) + flat * (L / 2), -up, side, L, L / 2, (1024, 512), shade(Vector(a) + flat * L * 0.4 - up * L * 0.8, (1, 1, 1))); bpy.data.objects.remove(o)
    else:
        mid = np.median(cent, 0); far = np.linalg.norm(cent - mid, axis=1); edge = cent[far > np.quantile(far, 0.6)]; ob.hide_render = True; R = 0.42
        for k in range(4):
            c = edge[rng.integers(len(edge))]; d = Vector(c - mid).normalized(); ok = np.linalg.norm(co[fl] - c, axis=1) < R * (0.75 + 0.35 * rng.random(len(first)))[np.searchsorted(first, fl).clip(0, len(first) - 1)]; o = keep(ok & (leaf | ~np.isin(mi, [i for i, n in enumerate(names) if 'trunk' in n]))); up = Vector((0, 0, 1)) if abs(d.z) < 0.8 else Vector((1, 0, 0)); shoot(str(k), c, -d, up, R * 2.3, R * 2.3, (512, 512), shade(Vector(c) - d * R * 0.9, (1, 1, 1))); bpy.data.objects.remove(o)
print('DONE', out)
