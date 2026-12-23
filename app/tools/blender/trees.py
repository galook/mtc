"""Takes the pictures of the trees that grow.py makes, for tools/textures/trees.py to pack. No window, no graphics card.

    blender -b --python trees.py -- <out folder> boughs|<tree name>[/<first side>-<last side>]...

Boughs are seen from above, trees from 8 sides. Each picture comes as _c (lit by an even sky, so depth shows) and
_n (which way the surface faces, seen from the camera, softened towards the crown's shape). `look:<tree>` instead
draws one tree in the sun, to judge its shape.
"""
import bpy, math, os, sys
import numpy as np
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import grow
out, *jobs = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 4; sc.cycles.diffuse_bounces = 3; sc.render.film_transparent = True; sc.render.use_persistent_data = True; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.view_settings.look = 'None'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1
# share of light sent back, red green blue: bark, then foliage
PAINT = {'spruce': ((0.062, 0.053, 0.044), (0.044, 0.069, 0.028)), 'beech': ((0.078, 0.080, 0.074), (0.066, 0.118, 0.030))}

def material(kind, leaf, centre, squash, soft):
    """A material with two faces: how it looks, and which way it points."""
    m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); nd = t.nodes.new; L = t.links.new; res = nd('ShaderNodeOutputMaterial')
    def math_(op, a, b=None): n = nd('ShaderNodeMath'); n.operation = op; [(L(v, n.inputs[i]) if hasattr(v, 'links') else setattr(n.inputs[i], 'default_value', v)) for i, v in enumerate((a, b)) if v is not None]; return n.outputs[0]
    def vec(op, a, b=None, s=None): n = nd('ShaderNodeVectorMath'); n.operation = op; L(a, n.inputs[0]); (L(b, n.inputs[1]) if hasattr(b, 'links') else setattr(n.inputs[1], 'default_value', b)) if b is not None else None; setattr(n.inputs['Scale'], 'default_value', s) if s is not None else None; return n.outputs[0]
    tint = nd('ShaderNodeAttribute'); tint.attribute_name = 'tint'; k = tint.outputs['Fac']
    if leaf and kind == 'beech':  # a pale middle rib, and side ribs that run forward to the edge
        uv = nd('ShaderNodeAttribute'); uv.attribute_name = 'blade'; s = nd('ShaderNodeSeparateXYZ'); L(uv.outputs['Vector'], s.inputs[0]); y = math_('ABSOLUTE', s.outputs[1]); rib = math_('MULTIPLY', math_('POWER', math_('SUBTRACT', 1, y), 26), 0.5); side = math_('MULTIPLY', math_('SINE', math_('MULTIPLY', math_('SUBTRACT', s.outputs[0], math_('MULTIPLY', y, 0.2)), 50)), 0.13); k = math_('MULTIPLY', k, math_('ADD', math_('ADD', rib, side), 1))
    col = nd('ShaderNodeVectorMath'); col.operation = 'SCALE'; col.inputs[0].default_value = PAINT[kind][1 if leaf else 0]; L(k, col.inputs['Scale']); dif = nd('ShaderNodeBsdfDiffuse'); L(col.outputs[0], dif.inputs[0]); front = dif
    if leaf: tr = nd('ShaderNodeBsdfTranslucent'); L(col.outputs[0], tr.inputs[0]); front = nd('ShaderNodeMixShader'); front.inputs[0].default_value = 0.4 if kind == 'beech' else 0.2; L(dif.outputs[0], front.inputs[1]); L(tr.outputs[0], front.inputs[2])
    geo = nd('ShaderNodeNewGeometry'); own = geo.outputs['Normal']
    if centre is not None: ball = vec('NORMALIZE', vec('MULTIPLY', vec('SUBTRACT', geo.outputs['Position'], tuple(centre)), squash)); own = vec('ADD', vec('SCALE', own, s=1 - soft), vec('SCALE', ball, s=soft))
    cam = nd('ShaderNodeVectorTransform'); cam.vector_type = 'NORMAL'; cam.convert_from = 'WORLD'; cam.convert_to = 'CAMERA'; L(own, cam.inputs[0]); em = nd('ShaderNodeEmission'); L(vec('ADD', vec('MULTIPLY', vec('NORMALIZE', cam.outputs[0]), (0.5, 0.5, -0.5)), (0.5, 0.5, 0.5)), em.inputs[0])
    return m, lambda n: L((front, em)[n].outputs[0], res.inputs[0])
def body(parts, mats, bend=None):
    v, q, m, t, uv = parts; v = grow.bent(v, *bend) if bend else v; me = bpy.data.meshes.new('b'); me.vertices.add(len(v)); me.vertices.foreach_set('co', v.astype(np.float32).ravel()); me.loops.add(len(q) * 4); me.loops.foreach_set('vertex_index', q.astype(np.int32).ravel()); me.polygons.add(len(q)); me.polygons.foreach_set('loop_start', np.arange(len(q), dtype=np.int32) * 4); me.polygons.foreach_set('material_index', m); [me.materials.append(x) for x in mats]
    a = me.attributes.new('tint', 'FLOAT', 'POINT'); a.data.foreach_set('value', t.astype(np.float32)); b = me.attributes.new('blade', 'FLOAT_VECTOR', 'POINT'); b.data.foreach_set('vector', np.c_[uv, np.zeros(len(uv))].astype(np.float32).ravel()); me.update(calc_edges=True); return me
def place(me, M=None): o = bpy.data.objects.new('o', me); sc.collection.objects.link(o); o.matrix_world = M or Matrix(); return o
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.clip_end = 500
def shoot(name, centre, look, up, width, height, px, faces, samples=(28, 8)):
    z = -Vector(look).normalized(); x = Vector(up).cross(z).normalized(); y = z.cross(x); cam.matrix_world = Matrix.Translation(Vector(centre) + z * 100) @ Matrix((x, y, z)).transposed().to_4x4(); cam.data.ortho_scale = max(width, height); sc.render.resolution_x, sc.render.resolution_y = px; sc.render.pixel_aspect_x, sc.render.pixel_aspect_y = 1, 1
    for k, tag, view, n in ((0, 'c', 'Standard', samples[0]), (1, 'n', 'Raw', samples[1])): [f(k) for f in faces]; sc.cycles.samples = n; sc.view_settings.view_transform = view; sc.render.filepath = f'{out}/{name}_{tag}.png'; bpy.ops.render.render(write_still=True)
def clear(): [bpy.data.objects.remove(o) for o in list(sc.collection.objects) if o is not cam]

for job in jobs:
    clear(); name, _, some = job.split(':')[-1].partition('/'); first, last = map(int, (some or '0-7').split('-'))
    if job == 'boughs':
        for kind, make in grow.BOUGHS.items():
            for k, f in enumerate(make): W = grow.WIDE[kind]; mats = [material(kind, i, (0.45, 0, -0.9), (1, 1, 1), 0.35 if i else 0) for i in (0, 1)]; o = place(body(f(), [m for m, _ in mats])); shoot(f'{kind}{k}', (0.5, 0, 0), (0, 0, -1), (0, 1, 0), 1, W, (1024, int(1024 * W)), [s for _, s in mats], (64, 16)); bpy.data.objects.remove(o)
        continue
    t = grow.TREES[name](); g = t.grid(); W, H = t.frame(); mid = float(np.median(g[..., 2])); squash = (1, 1, 0.35 if t.kind == 'spruce' else 0.8); mats = [material(t.kind, i, (0, 0, mid if t.kind == 'spruce' else mid - t.h * 0.06), squash, 0.58 if i else 0) for i in (0, 1)]; look = [m for m, _ in mats]
    for i, (c, f) in enumerate([(c, f) for c in (grow.SPRUCE if t.kind == 'spruce' else grow.BEECH) for f in [grow.BOUGHS[t.kind][c[0]]]]):
        mine = [a for a in t.at if a[4] == i]
        if mine: me = body(f(), look, c[1:])
        for p, d, s, L, _ in mine: n = np.cross(d, s); M = Matrix(np.r_[np.c_[np.stack([d, s, n], 1) * L, p], [[0, 0, 0, 1]]].tolist()); place(me, M)
    m = grow.Mesh(); [grow.tube(m, p, q, 0, 10 if q.max() > 0.05 else 5) for p, q in t.wood]; place(body(m.done(), look))
    if job.startswith('look:'):
        sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); sc.collection.objects.link(sun); sun.data.energy = 5; sun.data.angle = 0.01; sun.rotation_euler = (rad := math.radians)(48), 0, rad(35); w.node_tree.nodes['Background'].inputs[0].default_value = (0.45, 0.62, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8; mats[0][1](0); mats[1][1](0); sc.render.film_transparent = False
        cam.data.type = 'PERSP'; cam.data.lens = 50; dist = max(H * 1.75, W * 2.2); cam.matrix_world = Matrix.Translation((dist, 0, 1.7)) @ (Vector((0, 0, t.h * 0.5)) - Vector((dist, 0, 1.7))).to_track_quat('-Z', 'Y').to_matrix().to_4x4(); sc.render.resolution_x, sc.render.resolution_y = 560, 760; sc.cycles.samples = 40; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = 1.1; sc.render.filepath = f'{out}/look_{name}.png'; bpy.ops.render.render(write_still=True); continue
    px = (320, 1024) if t.h > 12 or t.kind == 'spruce' else (512, 512); X, Y = px[0] / W, px[1] / H; res = max(X, Y); full = (round(W * res), round(H * res))  # square pixels here, squeezed into the sheet when packed
    for k in range(first, last + 1): a = k * math.pi / 4; shoot(f'{name}{k}', (0, 0, H / 2), (-math.cos(a), -math.sin(a), 0), (0, 0, 1), W, H, full, [s for _, s in mats])
print('DONE', *jobs)
