"""Renders a ride saved by the app (src/render/film.ts) with Blender's path tracer.

In the app's browser console, on the development server:    await app.film({ name: 'furka', from: 2, to: 8 })
Then, from the app folder:    blender -b --python tools/blender/film.py -- film/furka [--still 40] [--frames 1:60] [--size 1280x720] [--samples 96] [--cpu 6]

Pictures go to film/<name>/frames, and a finished run is joined into film/<name>/film.mp4 when ffmpeg is installed.
A stopped run picks up where it left off; delete the frames folder to start over. Fog and falling rain are not carried over.
"""
import argparse, json, math, os, shutil, struct, subprocess, sys, time
import bpy, numpy as np
from mathutils import Matrix, Vector

ap = argparse.ArgumentParser(); ap.add_argument('folder'); ap.add_argument('--still', type=int); ap.add_argument('--frames'); ap.add_argument('--size', default='1280x720'); ap.add_argument('--samples', type=int, default=96); ap.add_argument('--exposure', type=float); ap.add_argument('--cpu', type=int, metavar='THREADS', help='render on the processor: slower, but without the minutes of preparation before the first GPU picture'); ap.add_argument('--blend', action='store_true', help='also save the Blender file')
A = ap.parse_args(sys.argv[sys.argv.index('--') + 1:]); FOLDER = os.path.abspath(A.folder); APP = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')); SCANS = APP + '/public/scans/'; T0 = time.time()
with open(FOLDER + '/scene.bin', 'rb') as f: RAW = f.read()
n = struct.unpack('<I', RAW[:4])[0]; H = json.loads(RAW[4:4 + n]); BODY = memoryview(RAW)[4 + n:]; INFO = json.load(open(APP + '/src/render/scans.json'))
def arr(r, t=np.float32, k=1): return None if r is None else np.frombuffer(BODY[r[0]:r[0] + r[1]], t).reshape((-1, k) if k > 1 else -1)
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; F = H['frames']; WET = min(1, H['conditions']['water'] / 0.35)
os.makedirs(FOLDER + '/parts', exist_ok=True)

# ---- pictures and shader building
def image(path, data=False): i = bpy.data.images.load(path, check_existing=True); i.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return i
def blob(r, name, ext): p = f'{FOLDER}/parts/{name}.{ext}'; open(p, 'wb').write(BODY[r[0]:r[0] + r[1]]); return p
class Mat:
    """A material; `m(op, a, b)` adds maths, everything returns a socket or a number."""
    def __init__(s, name): s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.b = next(x for x in s.t.nodes if x.type == 'BSDF_PRINCIPLED'); s.out = next(x for x in s.t.nodes if x.type == 'OUTPUT_MATERIAL')
    def node(s, kind, **p):
        x = s.t.nodes.new('ShaderNode' + kind)
        for k, v in p.items(): setattr(x, k, v)
        return x
    def into(s, sock, v):
        if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, sock)
        elif isinstance(v, (int, float)) and sock.type in ('VECTOR', 'RGBA'): sock.default_value = [v] * 3 + ([1] if sock.type == 'RGBA' else [])
        elif not isinstance(v, (int, float)) and sock.type == 'RGBA': sock.default_value = [*v][:3] + [1]
        else: sock.default_value = v
    def __call__(s, op, a, b=0.0, c=0.0):
        x = s.node('Math', operation=op); [s.into(x.inputs[i], v) for i, v in enumerate((a, b, c))]; return x.outputs[0]
    def step(s, v, lo, hi): x = s.node('MapRange', interpolation_type='SMOOTHSTEP'); s.into(x.inputs['Value'], v); flip = lo > hi; x.inputs['From Min'].default_value, x.inputs['From Max'].default_value = (hi, lo) if flip else (lo, hi); x.inputs['To Min'].default_value, x.inputs['To Max'].default_value = (1, 0) if flip else (0, 1); return x.outputs['Result']
    def mix(s, a, b, k): x = s.node('Mix', data_type='RGBA'); s.into(x.inputs[0], k); s.into(x.inputs[6], a); s.into(x.inputs[7], b); return x.outputs[2]
    def times(s, a, b): x = s.node('Mix', data_type='RGBA', blend_type='MULTIPLY', clamp_result=False); x.inputs[0].default_value = 1; s.into(x.inputs[6], a); s.into(x.inputs[7], b); return x.outputs[2]
    def vec(s, a, b, c=0.0): x = s.node('CombineXYZ'); [s.into(x.inputs[i], v) for i, v in enumerate((a, b, c))]; return x.outputs[0]
    def split(s, v): x = s.node('SeparateXYZ'); s.into(x.inputs[0], v); return x.outputs
    def scale(s, v, k): x = s.node('VectorMath', operation='SCALE'); s.into(x.inputs[0], v); x.inputs['Scale'].default_value = k; return x.outputs[0]
    def attr(s, name, where='GEOMETRY'): return s.node('Attribute', attribute_name=name, attribute_type=where)
    def pic(s, img, at=None, extend='REPEAT'): x = s.node('TexImage', image=img, extension=extend); at is not None and s.into(x.inputs[0], at); return x
    def noise(s, at, k, detail=2): x = s.node('TexNoise'); s.into(x.inputs['Vector'], at); x.inputs['Scale'].default_value = k; x.inputs['Detail'].default_value = detail; return x.outputs['Fac'] if 'Fac' in x.outputs else x.outputs[0]
    def bump(s, h, metres, under=None): x = s.node('Bump'); x.inputs['Distance'].default_value = metres; s.into(x.inputs['Height'], h); under is not None and s.into(x.inputs['Normal'], under); return x.outputs[0]
    def set(s, **p):
        for k, v in p.items(): s.into(s.b.inputs[k.replace('_', ' ')], v)
        return s.m
    def lum(s, c): x = s.node('RGBToBW'); s.into(x.inputs[0], c); return x.outputs[0]
def scan(m, name, at, turn=False):
    """Scanned surface in true size: colour divided by its own average, and its relief."""
    i = INFO[name]; v = m.scale(at, 1 / i['size']); c = m.times(m.pic(image(f'{SCANS}{name}_c.jpg'), v).outputs[0], [1 / x for x in i['mean']]); return c, m.lum(c)

# ---- shapes
def shape(name, d, mats, extra=None):
    pos = arr(d['pos'], k=3); idx = arr(d['index'], np.uint32).astype(np.int32); me = bpy.data.meshes.new(name); me.vertices.add(len(pos)); me.vertices.foreach_set('co', pos.ravel()); me.loops.add(len(idx)); me.loops.foreach_set('vertex_index', idx); k = len(idx) // 3; me.polygons.add(k); me.polygons.foreach_set('loop_start', np.arange(k, dtype=np.int32) * 3); me.polygons.foreach_set('use_smooth', np.ones(k, bool))
    if d.get('uv'): me.uv_layers.new(name='UV').data.foreach_set('uv', arr(d['uv'], k=2)[idx].ravel())
    if d.get('hw'): me.attributes.new('hw', 'FLOAT', 'POINT').data.foreach_set('value', arr(d['hw']))
    if d.get('color'): c = arr(d['color'], k=d['colorSize']); me.attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.hstack([c[:, :3], np.ones((len(c), 1), np.float32)]).ravel())
    for m in mats: me.materials.append(m)
    me.update(calc_edges=True); return me
def thing(name, me, matrix=None): o = bpy.data.objects.new(name, me); S.collection.objects.link(o); (matrix is not None) and setattr(o, 'matrix_world', matrix); return o
M4 = lambda a: Matrix(np.asarray(a, float).reshape(4, 4).T.tolist())
def scatter(name, what, at, turn, size, tint=None):
    """Copies of `what` standing at points, each with its own turn, size and colour."""
    if not len(at): return
    me = bpy.data.meshes.new(name); me.vertices.add(len(at)); me.vertices.foreach_set('co', np.asarray(at, np.float32).ravel()); rot = np.zeros((len(at), 3), np.float32); rot[:, 2] = turn
    for a, v in (('rot', rot), ('size', size), ('tint', tint)):
        if v is not None: me.attributes.new(a, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.asarray(v, np.float32).ravel())
    o = thing(name, me); g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry'); N = g.nodes; i, u, p, q = N.new('NodeGroupInput'), N.new('NodeGroupOutput'), N.new('GeometryNodeInstanceOnPoints'), N.new('GeometryNodeObjectInfo'); q.inputs['Object'].default_value = what; L = g.links
    def named(a): x = N.new('GeometryNodeInputNamedAttribute'); x.data_type = 'FLOAT_VECTOR'; x.inputs[0].default_value = a; return x.outputs[0]
    L.new(i.outputs[0], p.inputs['Points']); L.new(q.outputs['Geometry'], p.inputs['Instance']); L.new(named('rot'), p.inputs['Rotation']); L.new(named('size'), p.inputs['Scale']); L.new(p.outputs[0], u.inputs[0]); o.modifiers.new('copies', 'NODES').node_group = g
def model(name, me): o = thing(name, me); o.hide_render = o.hide_viewport = True; o.location.z = -5000; return o

# ---- surfaces
def ground(kind, k):
    m = Mat(kind); c = m.pic(image(blob(H['photos'][k], kind, 'jpg')), None, 'EXTEND').outputs[0]
    if kind != 'near': return m.set(Base_Color=c, Roughness=0.95, Specular_IOR_Level=0.2)
    p = m.node('NewGeometry').outputs['Position']; r, g, b = m.split(c); veg = m.step(m('SUBTRACT', g, m('MAXIMUM', r, b)), -0.012, 0.012); l = m.lum(c); c = m.times(c, m('DIVIDE', 1.0, m('ADD', 1.0, m('MULTIPLY', m('MAXIMUM', m('SUBTRACT', l, 0.2), 0.0), 2.6))))
    (a, ha), (e, he) = scan(m, 'turf', p), scan(m, 'gravel', p); s = m.mix(e, a, veg); h = m('ADD', m('MULTIPLY', ha, veg), m('MULTIPLY', he, m('SUBTRACT', 1.0, veg)))
    return m.set(Base_Color=m.times(m.times(c, s), 1 - WET * 0.38), Roughness=0.95 - WET * 0.35, Specular_IOR_Level=0.25, Normal=m.bump(h, 0.012))
def road(kind, main):
    m = Mat(kind); uv = m.node('UVMap').outputs[0]; s, d, _ = m.split(uv); a = m('ABSOLUTE', d); hw = m.attr('hw').outputs['Fac']; big = m.noise(uv, 0.06, 3); mid = m.noise(uv, 0.4, 3); surface = H['conditions']['surface']; soft = kind == 'side' and False
    if surface == 'sett' and main: c, h = scan(m, 'setts', m.vec(d, s)); base = [0.15, 0.143, 0.132]; deep = 0.02
    elif surface == 'gravel' and main: c, h = scan(m, 'gravel', uv); base = [0.21, 0.19, 0.155]; deep = 0.03
    else:
        (c1, h1), (c2, h2) = scan(m, 'asphalt', uv), scan(m, 'cracked', m.vec(d, s)); k = m.step(big, 0.52, 0.6); c, h = m.mix(c1, c2, k), m('ADD', m('MULTIPLY', h1, m('SUBTRACT', 1.0, k)), m('MULTIPLY', h2, k)); base = H['tone']; deep = 0.006
    c = m.times(m.times(c, base), m('ADD', 0.82, m('MULTIPLY', big, 0.36))); lane = m('ABSOLUTE', m('SUBTRACT', a, m('MULTIPLY', hw, 0.5))); c = m.times(c, m('SUBTRACT', 1.0, m('MULTIPLY', m.step(lane, 0.45, 0.0), 0.22))); rough = m('SUBTRACT', 0.95, m('MULTIPLY', h, 0.1))
    if main and surface not in ('sett', 'gravel'):
        mid_line = m('MULTIPLY', m.step(a, 0.075, 0.06), m('LESS_THAN', m('FRACT', m('DIVIDE', s, 9.0)), 0.3333)); edge = m.step(m('ABSOLUTE', m('SUBTRACT', a, m('SUBTRACT', hw, 0.22))), 0.075, 0.06); worn = m.step(m('ADD', m('MULTIPLY', mid, 0.6), m('MULTIPLY', h, 0.25)), 0.32, 0.5); paint = m('MULTIPLY', m('MAXIMUM', mid_line, edge), m('MULTIPLY', worn, 0.92)); c = m.mix(c, [0.55, 0.55, 0.52], paint); rough = m('ADD', m('MULTIPLY', rough, m('SUBTRACT', 1.0, paint)), m('MULTIPLY', 0.55, paint))
    dirt = m.step(m('SUBTRACT', m('SUBTRACT', hw, a), m('MULTIPLY', mid, 0.5)), 0.3, -0.15); c = m.mix(c, [0.16, 0.14, 0.108], m('MULTIPLY', dirt, 0.8)); lift = m.bump(h, deep)
    if WET > 0:
        pool = m('MULTIPLY', m.step(m('SUBTRACT', m('ADD', m('MULTIPLY', big, 0.7), m('MULTIPLY', mid, 0.3)), m('MULTIPLY', h, 0.06)), 0.5 - H['conditions']['water'] * 0.08, 0.6 - H['conditions']['water'] * 0.08), WET); c = m.times(c, m('SUBTRACT', 1 - 0.5 * WET, m('MULTIPLY', pool, 0.15))); rough = m('ADD', m('MULTIPLY', m('MULTIPLY', rough, 1 - 0.58 * WET), m('SUBTRACT', 1.0, pool)), m('MULTIPLY', pool, 0.03)); g = m.node('Mix', data_type='VECTOR'); m.into(g.inputs[0], pool); m.into(g.inputs[4], lift); m.into(g.inputs[5], m.node('NewGeometry').outputs['Normal']); lift = g.outputs[1]
    return m.set(Base_Color=c, Roughness=rough, Normal=lift)
def leaf(name, picture, gain, through):
    m = Mat(name); t = m.pic(image(SCANS + picture)); info = m.node('ObjectInfo').outputs['Random']; c = m.times(m.times(t.outputs[0], gain), m('ADD', 0.8, m('MULTIPLY', info, 0.4))); cut = m('GREATER_THAN', t.outputs[1], 0.35); m.set(Base_Color=c, Roughness=0.6, Specular_IOR_Level=0.3, Alpha=cut); m.m.use_backface_culling = False
    # leaves let part of the light through
    tl, tr, a, b = m.node('BsdfTranslucent'), m.node('BsdfTransparent'), m.node('MixShader'), m.node('MixShader'); m.into(tl.inputs[0], c); m.b.inputs['Alpha'].default_value = 1; [m.t.links.remove(l) for l in list(m.b.inputs['Alpha'].links)]; a.inputs[0].default_value = through; m.t.links.new(m.b.outputs[0], a.inputs[1]); m.t.links.new(tl.outputs[0], a.inputs[2]); m.into(b.inputs[0], cut); m.t.links.new(tr.outputs[0], b.inputs[1]); m.t.links.new(a.outputs[0], b.inputs[2]); m.t.links.new(b.outputs[0], m.out.inputs[0]); return m.m
def bark(): m = Mat('bark'); uv = m.node('UVMap').outputs[0]; t = m.pic(image(SCANS + 'bark_c.jpg'), uv).outputs[0]; return m.set(Base_Color=m.times(t, 0.75), Roughness=0.95, Normal=m.bump(m.lum(t), 0.02))
def grass():
    m = Mat('grass'); t = m.pic(image(SCANS + 'tufts.webp'), None, 'EXTEND'); c = m.times(m.mix(m.lum(t.outputs[0]), t.outputs[0], 0.4), 1 / 0.13); c = m.times(c, m.attr('tint', 'INSTANCER').outputs['Vector']); m.set(Base_Color=c, Roughness=0.7, Specular_IOR_Level=0.2); tr, b = m.node('BsdfTransparent'), m.node('MixShader'); m.into(b.inputs[0], m('GREATER_THAN', t.outputs[1], 0.4)); m.t.links.new(tr.outputs[0], b.inputs[1]); m.t.links.new(m.b.outputs[0], b.inputs[2]); m.t.links.new(b.outputs[0], m.out.inputs[0]); return m.m
LOOKS = {}
def surface(d, map_=None, repeat=(1, 1)):
    """Bike, rider and roadside: plain colours from the model, with grain, dust and folds worked out from the place on it."""
    key = (d['name'], tuple(np.round(d['color'], 3)), map_)
    if key in LOOKS: return LOOKS[key]
    n = d['name']; m = Mat(n or 'prop'); at = m.attr('rest').outputs['Vector'] if n in ('leather', 'helmet', 'hard', 'visor') else m.node('TexCoord').outputs['Object']; c, r = d['color'], d['rough']
    if n == 'tyre': c, r = [0.022, 0.022, 0.024], 0.8 # drawn by the app's own shader, so it arrives without a colour
    if map_: uv = m.node('UVMap').outputs[0]; x, y, _ = m.split(uv); c = m.times(m.pic(image(map_), m.vec(m('MULTIPLY', x, repeat[0]), m('MULTIPLY', y, repeat[1]))).outputs[0], d['color'])
    m.set(Base_Color=c, Roughness=r, Metallic=min(1, d['metal']))
    if n in ('leather', 'helmet', 'hard', 'visor'): m.set(Base_Color=m.times(m.attr('Col').outputs[0], m('ADD', 0.86, m('MULTIPLY', m.noise(at, 9, 4), 0.28))))
    if n == 'leather': f = m.noise(m.node('VectorMath', operation='MULTIPLY').outputs[0], 1, 3); v = f.node.inputs['Vector'].links[0].from_node; m.into(v.inputs[0], at); v.inputs[1].default_value = (15, 8, 27); m.set(Roughness=0.86 - WET * 0.4, Normal=m.bump(m.noise(at, 900, 1), 0.0004, m.bump(f, 0.022)), Sheen_Weight=0.15)
    if n == 'paint': m.set(Coat_Weight=1.0, Coat_Roughness=0.03, Roughness=0.35)
    if n in ('cast', 'silver', 'cover', 'plastic', 'seat', 'rubber', 'grey', 'tyre'): m.set(Normal=m.bump(m.noise(at, 700, 2), 0.00035), Roughness=m('ADD', r - 0.05, m('MULTIPLY', m.noise(at, 40), 0.1)))
    if n in ('cast', 'silver', 'cover', 'plastic', 'grey', 'frame', 'alu', 'rim', 'paint', 'header', 'plate'): # road dust gathers low down
        z = m.split(at)[2]; k = m('MULTIPLY', m.step(m('ADD', z, m('MULTIPLY', m.noise(at, 14, 3), 0.2)), 0.8, 0.2), 0.0 if WET else 0.55); src = m.b.inputs['Base Color']; m.set(Base_Color=m.mix(src.links[0].from_socket if src.links else list(src.default_value)[:3], [0.17, 0.145, 0.112], k))
    if n == 'plate' and H.get('plate'): _, y, z = m.split(at); m.set(Base_Color=m.pic(image(blob(H['plate'], 'plate', 'png')), m.vec(m('SUBTRACT', 0.5, m('DIVIDE', y, 0.18)), m('DIVIDE', m('SUBTRACT', z, 0.541), 0.119)), 'EXTEND').outputs[0])
    if n == 'screen': tr, b = m.node('BsdfTransparent'), m.node('MixShader'); b.inputs[0].default_value = 0.14; m.set(Roughness=0.03); m.t.links.new(tr.outputs[0], b.inputs[1]); m.t.links.new(m.b.outputs[0], b.inputs[2]); m.t.links.new(b.outputs[0], m.out.inputs[0])
    if n in ('lamp', 'tail'): m.set(Emission_Color=[1, 0.95, 0.88] if n == 'lamp' else [1, 0.03, 0.015], Emission_Strength=25.0 if n == 'lamp' else 4.0)
    LOOKS[key] = m.m; return m.m

# ---- surroundings
near, mid, far = ground('near', 0), ground('mid', 1), ground('far', 2); mats = {'near': near, 'mid': mid, 'far': far, 'road': road('road', True), 'side': road('side', False)}; rng = np.random.default_rng(7)
tuft = []; tm = grass()
for k in range(8):
    p, q, uv = [], [], []
    for j in range(3): a = j * math.pi / 3; b = len(p); p += [(math.cos(a) * u * 0.5, math.sin(a) * u * 0.5, v) for u, v in ((-1, 0), (1, 0), (1, 1), (-1, 1))]; q.append((b, b + 1, b + 2, b + 3)); uv += [((k % 4 + 0.01 + 0.98 * x) / 4, (k // 4 + 0.01 + 0.98 * y) / 2) for x, y in ((0, 0), (1, 0), (1, 1), (0, 1))]
    me = bpy.data.meshes.new(f'tuft{k}'); me.from_pydata(p, [], q); me.uv_layers.new(name='UV').data.foreach_set('uv', np.array(uv, np.float32).ravel()); me.materials.append(tm); tuft.append(model(f'tuft{k}', me))
stone = Mat('stone'); at = stone.node('NewGeometry').outputs['Position']; stone_c, stone_h = scan(stone, 'rock', at); stone.set(Base_Color=stone.times(stone.lum(stone_c), [0.24, 0.23, 0.215]), Roughness=0.93, Normal=stone.bump(stone_h, 0.015)); blades = [[], [], [], []]
for i, d in enumerate(H['still']):
    k = d['kind']; m = mats.get(k) or (stone.m if k == 'rocks' else None if k == 'grass' else surface(d['mat'], blob(d['map'], f'map{i}', 'png') if d['map'] else None, d['repeat']))
    if d['many'] is None: thing(f'{k}{i}', shape(f'{k}{i}', d, [m]), M4(d['matrix'])); continue
    w = arr(d['many'], k=16); at, sx, sz, turn = w[:, 12:15], np.linalg.norm(w[:, 0:3], axis=1), np.linalg.norm(w[:, 8:11], axis=1), np.arctan2(w[:, 1], w[:, 0]); size = np.stack([sx, sx, sz], 1)
    if k == 'grass': [l.append(v) for l, v in zip(blades, (at, turn, size, arr(d['tint'], k=3) if d['tint'] else np.full((len(w), 3), 0.1, np.float32)))]
    elif k == 'rocks': scatter(f'rocks{i}', model(f'rock{i}', shape(f'rock{i}', d, [m])), at, turn, size)
    else: # posts and the like may stand at any angle, so write every copy out
        p, x = arr(d['pos'], k=3), arr(d['index'], np.uint32); W = w.reshape(-1, 4, 4); full = np.einsum('kj,nji->nki', np.hstack([p, np.ones((len(p), 1), np.float32)]), W)[:, :, :3].reshape(-1, 3).astype(np.float32); ix = (x[None] + (np.arange(len(w), dtype=np.uint32) * len(p))[:, None]).ravel().astype(np.uint32); c = {'pos': [0, 0], 'index': [0, 0]}; uv = arr(d['uv'], k=2); old = arr; table = {'P': full, 'I': ix, 'U': np.tile(uv, (len(w), 1)) if uv is not None else None}
        arr = lambda r, t=np.float32, k=1, old=old, table=table: table[r].reshape((-1, k) if k > 1 else -1) if isinstance(r, str) else old(r, t, k); thing(f'{k}{i}', shape(f'{k}{i}', {'pos': 'P', 'index': 'I', 'uv': 'U' if uv is not None else None}, [m]), M4(d['matrix'])); arr = old
if blades[0]:
    at, turn, size, tint = [np.concatenate(b) for b in blades]; w = rng.integers(0, 8, len(at)); [scatter(f'grass{k}', tuft[k], at[w == k], turn[w == k], size[w == k], tint[w == k]) for k in range(8)]
wood = bark(); L = {'firs': leaf('needles', 'bough.webp', [2.0, 2.1, 1.85], 0.3), 'oaks': leaf('leaves', 'leaves.webp', [2.1, 2.1, 1.95], 0.42), 'scrubs': leaf('scrub', 'leaves.webp', [2.1, 2.1, 1.95], 0.42)}; kit = {}
for k, l in H['trees'].items():
    kit[k] = []
    for j, t in enumerate(l): a, b = shape(f'{k}{j}', t['leaves'], [L[k]]), shape(f'{k}{j}w', t['wood'], [wood]); o, q = thing(f'{k}{j}', a), thing(f'{k}{j}w', b); bpy.context.view_layer.objects.active = o; o.select_set(True); q.select_set(True); bpy.ops.object.join(); o.select_set(False); o.hide_render = o.hide_viewport = True; kit[k].append(o)
P = arr(H['plants'], k=6)
if len(P) and kit:
    r, turn, pick = rng.random(len(P)), rng.random(len(P)) * 6.2832, rng.integers(0, 60, len(P)); h, kind = P[:, 3], P[:, 5]; small = h < 11
    slim = np.clip(P[:, 4] / np.where(h < 4, 0.45 + h * 0.3, 1.3 + h * 0.13), 0.6, 1) # like slim() in src/world/crowns.ts
    for name, which, wide, tall in (('firs', (kind == 0) & small, h * 1.15 * (0.9 + r * 0.25) * slim, h), ('firs', (kind == 0) & ~small, h * 0.95 * (0.9 + r * 0.25) * slim, h), ('oaks', kind == 1, P[:, 4] * 3, h), ('scrubs', kind == 2, P[:, 4] * 2.3, h * 1.12)):
        use = kit[name] if name != 'firs' else [kit[name][q] for q in ((0, 3) if which is not None and small[which].all() and which.any() else (1, 2, 4))]
        for j, o in enumerate(use): q = which & (pick % len(use) == j); scatter(f'{name}-{j}-{int(small[q].any()) if q.any() else 0}', o, P[q][:, :3], turn[q], np.stack([wide, wide, tall], 1)[q])

# ---- the ride
move = arr(H['move']).reshape(F, H['stride']); bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'; S.frame_start, S.frame_end = 1, F; S.render.fps = H['fps']
def animate(o, m):
    o.rotation_mode = 'QUATERNION'; last = None
    for f in range(F):
        a, q, s = M4(m[f]).decompose(); last is not None and q.dot(last) < 0 and q.negate(); last = q.copy(); o.location, o.rotation_quaternion, o.scale = a, q, s
        for c in ('location', 'rotation_quaternion', 'scale'): o.keyframe_insert(c, frame=f + 1)
cam = bpy.data.cameras.new('camera'); C = thing('camera', cam); S.camera = C; animate(C, move[:, :16]); cam.sensor_fit = 'VERTICAL'; cam.clip_start, cam.clip_end = 0.1, 50000
for f in range(F): cam.angle = math.radians(float(move[f, 16])); cam.keyframe_insert('lens', frame=f + 1)
w = 17; hosts = []
for i, d in enumerate(H['bike']):
    m = move[:, w:w + 16]; w += 16; host = next((h for q, h in hosts if np.array_equal(q, m)), None)
    if host is None: host = thing(f'part{len(hosts)}', None); animate(host, m); hosts.append((m, host))
    o = thing(d['name'] or f'bike{i}', shape(d['name'] or f'bike{i}', d, [surface(d['mat'])])); o.parent = host
    if d['mat']['name'] == 'lamp' and H['sun'][2] < 0.09: # low sun: the headlight matters
        l = bpy.data.lights.new('beam', 'SPOT'); l.energy = 900; l.spot_size = 1.1; l.spot_blend = 0.7; l.shadow_soft_size = 0.06; b = thing('beam', l); b.parent = host; b.location = (1.5, 0, 0.965); b.rotation_mode = 'QUATERNION'; b.rotation_quaternion = Vector((14.5, 0, -1.31)).to_track_quat('-Z', 'Y')
for i, d in enumerate(H['rider']):
    B = move[:, w:w + 16 * d['bones']].reshape(F, d['bones'], 4, 4); w += 16 * d['bones']; p = arr(d['pos'], k=3); me = shape(f'rider{i}', d, [surface(d['mat'])]); me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', p.ravel()); o = thing(f'rider{i}', me)
    bone, weight = arr(d['bone'], np.uint16, 4), arr(d['weight'], k=4); weight = weight / np.maximum(weight.sum(1, keepdims=True), 1e-6); p1 = np.hstack([p, np.ones((len(p), 1), np.float32)]); path = f'{FOLDER}/parts/rider{i}.pc2'
    with open(path, 'wb') as out: # vertex positions for every frame, bent by the bones
        out.write(struct.pack('<12siiffi', b'POINTCACHE2', 1, len(p), 1.0, 1.0, F))
        for f in range(F): X = np.einsum('vk,vkij->vij', weight, B[f][bone]); out.write(np.einsum('vi,vij->vj', p1, X)[:, :3].astype('<f4').tobytes())
    c = o.modifiers.new('ride', 'MESH_CACHE'); c.cache_format = 'PC2'; c.filepath = path; c.frame_start = 1; c.interpolation = 'LINEAR'

# ---- light and camera
sun = Vector(H['sun']).normalized(); W = bpy.data.worlds.new('sky'); S.world = W; W.use_nodes = True; t = W.node_tree; sky = t.nodes.new('ShaderNodeTexSky')
for kind in ('MULTIPLE_SCATTERING', 'NISHITA'):
    try: sky.sky_type = kind; break
    except TypeError: pass
sky.sun_elevation = max(-0.05, math.asin(sun.z)); sky.sun_rotation = math.atan2(sun.x, sun.y); sky.sun_disc = H['conditions']['water'] < 0.1; bg = next(x for x in t.nodes if x.type == 'BACKGROUND'); bg.inputs[1].default_value = 0.1
if H['conditions']['water'] >= 0.1: h = t.nodes.new('ShaderNodeHueSaturation'); h.inputs['Saturation'].default_value = 0.2; t.links.new(sky.outputs[0], h.inputs['Color']); t.links.new(h.outputs[0], bg.inputs[0])
else: t.links.new(sky.outputs[0], bg.inputs[0])
R = S.render; R.engine = 'CYCLES'; Y = S.cycles; X, Z = map(int, A.size.split('x')); R.resolution_x, R.resolution_y, R.resolution_percentage = X, Z, 100
try:
    pr = bpy.context.preferences.addons['cycles'].preferences
    for kind in () if A.cpu else ('METAL', 'OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try: pr.compute_device_type = kind
        except TypeError: continue
        pr.get_devices(); on = [d for d in pr.devices if d.type == kind]
        if on:
            for d in pr.devices: d.use = d.type == kind
            Y.device = 'GPU'; break
except Exception as e: print('Rendering on the processor:', e)
Y.samples = A.samples; Y.use_adaptive_sampling = True; Y.adaptive_threshold = 0.03; Y.use_denoising = True; Y.max_bounces = 6; Y.diffuse_bounces = 3; Y.glossy_bounces = 3; Y.transparent_max_bounces = 24; Y.caustics_reflective = Y.caustics_refractive = False; Y.sample_clamp_indirect = 6; R.use_motion_blur = True; R.motion_blur_shutter = 0.5; R.use_persistent_data = True; R.use_simplify = True; Y.texture_limit_render = '2048'
if A.cpu: R.threads_mode, R.threads = 'FIXED', A.cpu
V = S.view_settings; V.view_transform = 'AgX'; V.look = 'AgX - Medium High Contrast'
first = A.still or (int(A.frames.split(':')[0]) if A.frames else 1); S.frame_set(first)
if A.exposure is None: # meter the scene from a tiny picture, like a camera would
    keep = (R.resolution_x, R.resolution_y, Y.samples); R.resolution_x, R.resolution_y, Y.samples = 192, 108, 16; R.image_settings.file_format = 'OPEN_EXR'; R.image_settings.color_depth = '32'; R.filepath = FOLDER + '/parts/meter.exr'; bpy.ops.render.render(write_still=True); i = bpy.data.images.load(R.filepath); px = np.empty(192 * 108 * 4, np.float32); i.pixels.foreach_get(px); l = px.reshape(-1, 4)[:, :3] @ np.array([0.2126, 0.7152, 0.0722]); l = l.reshape(108, 192)[:76]; V.exposure = float(np.log2(0.15 / max(1e-5, np.exp(np.log(np.maximum(l, 1e-4)).mean())))); R.resolution_x, R.resolution_y, Y.samples = keep
else: V.exposure = A.exposure
R.image_settings.file_format = 'PNG'; R.image_settings.color_depth = '8'; print(f'READY in {time.time() - T0:.0f} s, exposure {V.exposure:.2f}, {F} frames', flush=True)
if A.blend: bpy.ops.wm.save_as_mainfile(filepath=FOLDER + '/film.blend')
if A.still: R.filepath = f'{FOLDER}/still-{A.still:04d}.png'; t1 = time.time(); bpy.ops.render.render(write_still=True); print(f'STILL {R.filepath} in {time.time() - t1:.0f} s', flush=True); sys.exit()
a, b = map(int, A.frames.split(':')) if A.frames else (1, F); out = FOLDER + '/frames'; os.makedirs(out, exist_ok=True)
for f in range(a, min(b, F) + 1):
    p = f'{out}/{f:04d}.png'
    if os.path.exists(p): continue
    t1 = time.time(); S.frame_set(f); R.filepath = out + '/part.png'; bpy.ops.render.render(write_still=True); os.replace(out + '/part.png', p); print(f'FRAME {f} of {b} in {time.time() - t1:.0f} s', flush=True)
if shutil.which('ffmpeg'): subprocess.run(['ffmpeg', '-y', '-v', 'error', '-framerate', str(H['fps']), '-start_number', str(a), '-i', out + '/%04d.png', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', FOLDER + '/film.mp4'], check=True); print('FILM', FOLDER + '/film.mp4')
else: print('Pictures are ready; install ffmpeg to have them joined into a film.')
