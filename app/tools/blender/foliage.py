"""Renders scanned clumps of grass (polyhaven.com, CC0) into small pictures for the app. Trees come from trees.py.

    blender -b --python foliage.py -- <model.gltf> <object index> <out prefix>

Each picture comes as _c (colour lit by an even sky, so depth shows) and _n (normal seen from the camera, softened towards the crown's shape).
"""
import bpy, sys, numpy as np
from mathutils import Vector, Matrix
path, which, out = sys.argv[sys.argv.index('--') + 1:][:3]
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
lo, hi = co.min(0), co.max(0); W = float(max(hi[0] - lo[0], hi[2] - lo[2])) * 1.02; c = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, max(lo[2], 0) + W / 2); print('SIZE', which, round(W, 3)); shoot('0', c, (0, 1, 0), (0, 0, 1), W, W, (512, 512), shade((c[0], c[1], -W), (1, 1, 1)))
print('DONE', out)
