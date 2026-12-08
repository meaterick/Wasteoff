"""Build the Peace Plaza bronze bear, granite pedestal and fluted column template.

blender --background --factory-startup --python-exit-code 1 --python scripts/model-peace-monument.py -- /tmp/peace-monument-raw.glb
"""
import json
import sys
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parents[1]
SITE = json.loads((ROOT / 'src/market/peacePlazaSite.json').read_text())
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)


def group(name):
    node = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(node)
    return node


def finish(name, s_rgb, roughness, metallic=0, mottled=False):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = tuple(
        v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in s_rgb
    ) + (1,)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metallic
    if mottled:
        colors = nodes.new('ShaderNodeVertexColor')
        colors.layer_name = 'Patina'
        material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])
    return material


granite = finish('Honed grey granite', (.76, .75, .71), .82, mottled=True)
limestone = finish('Warm limestone', (.83, .80, .71), .78)
joint = finish('Granite mortar', (.47, .46, .42), .94)
bronze = finish('Cast bronze patina', (.34, .26, .17), .64, .36, mottled=True)
relief = finish('Aged brass plaque', (.40, .31, .19), .61, .41)
plaque_texture = relief.node_tree.nodes.new('ShaderNodeTexImage')
# A core glTF PNG remains a standard texture source after meshopt packing.
plaque_texture.image = bpy.data.images.load(str(ROOT / 'public/textures/campus/peace-plaque.png'), check_existing=True)
relief.node_tree.links.new(plaque_texture.outputs['Color'], relief.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
dark = finish('Bronze in shadow', (.17, .135, .105), .66, .29)
bear = group('PeaceBear')
column = group('PeaceColumn')


def mesh(name, vertices, faces, material, parent=None, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    obj.parent = parent
    for polygon in data.polygons:
        polygon.use_smooth = smooth
    return obj


def bevel(obj, size, segments=2):
    modifier = obj.modifiers.new('Soft stone arris', 'BEVEL')
    modifier.width = size
    modifier.segments = segments
    normal = obj.modifiers.new('Weighted stone normals', 'WEIGHTED_NORMAL')
    normal.keep_sharp = True


def slab(name, low, high, bottom, top, material, parent, bevel_size=.024):
    vertices = [(x * w / 2, y * d / 2, h) for (w, d), h in [(low, bottom), (high, top)]
                for x, y in [(-1,-1), (1,-1), (1,1), (-1,1)]]
    faces = [(3,2,1,0), (4,5,6,7)] + [(i, (i+1)%4, (i+1)%4+4, i+4) for i in range(4)]
    obj = mesh(name, vertices, faces, material, parent)
    bevel(obj, bevel_size)
    return obj


def patina(obj, base, strength, scale):
    layer = obj.data.color_attributes.new(name='Patina', type='FLOAT_COLOR', domain='POINT')
    for vertex in obj.data.vertices:
        p = obj.matrix_basis @ vertex.co
        shade = .62 * noise.noise_vector(p * scale)[0] + .38 * noise.noise_vector(p * scale * 4.7)[1]
        green = max(0.0, noise.noise_vector(p * 2.9 + Vector((4.6, 0, 2.3)))[2]) * strength
        layer.data[vertex.index].color = [max(.016, base[0] + shade * strength - green * .21),
            max(.016, base[1] + shade * strength + green * .19), max(.016, base[2] + shade * strength + green * .32), 1]


def loft(name, profiles, material=None, parent=None, samples=20):
    centres = [Vector(row[0]) for row in profiles]
    vertices = []
    for i, (origin, width, height) in enumerate(profiles):
        tangent = (centres[min(i + 1, len(centres) - 1)] - centres[max(0, i - 1)]).normalized()
        side = Vector((0, 1, 0))
        if abs(tangent.dot(side)) > .96:
            side = Vector((1, 0, 0))
        side = (side - tangent * side.dot(tangent)).normalized()
        up = tangent.cross(side)
        vertices += [tuple(Vector(origin) + side * width * cos(j * 2 * pi / samples) + up * height * sin(j * 2 * pi / samples))
                     for j in range(samples)]
    faces = [tuple(reversed(range(samples)))]
    for ring in range(len(profiles) - 1):
        start = ring * samples
        for j in range(samples):
            a, b = start + j, start + (j + 1) % samples
            faces.append((a, b, b + samples, a + samples))
    faces.append(tuple(range(len(vertices) - samples, len(vertices))))
    return mesh(name, vertices, faces, material, parent, True)


def orb(name, location, size, material=None, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    for vertex in obj.data.vertices:
        for axis in range(3):
            vertex.co[axis] *= size[axis]
    if material:
        obj.data.materials.append(material)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


# The source photographs show a forward-leaning bear with a raised shoulder and one advanced paw.
parts = [
    loft('Back, ribcage and shoulders', [
        ((-1.02,0,2.18),.09,.16), ((-.81,0,2.17),.33,.40), ((-.50,0,2.15),.40,.47),
        ((-.06,0,2.21),.38,.49), ((.35,0,2.32),.42,.53), ((.61,0,2.48),.32,.38),
        ((.82,0,2.56),.22,.26),
    ]),
    loft('Sloping skull and muzzle', [
        ((.55,0,2.55),.27,.30), ((.82,0,2.61),.272,.285), ((1.03,0,2.64),.237,.23),
        ((1.23,0,2.58),.169,.16), ((1.43,0,2.52),.114,.096), ((1.53,0,2.52),.076,.052),
    ]),
    loft('Lower jaw', [((1.00,0,2.51),.17,.125), ((1.23,0,2.47),.117,.081), ((1.45,0,2.471),.079,.040)]),
]
# Each sweep describes shoulder/hip, elbow/hock, wrist, then rounded toes.
for x, y, points in [
    (.41,-.27,[(.37,-.11,2.38,.255,.24),(.54,-.16,2.04,.174,.207),(.80,-.10,1.77,.132,.156),(1.03,-.08,1.51,.13,.155),(1.27,-.08,1.48,.136,.081)]),
    (.51,.25,[(.37,.21,2.36,.219,.225),(.59,.20,2.05,.156,.184),(.53,.24,1.77,.111,.126),(.58,.25,1.48,.123,.119),(.80,.25,1.47,.119,.066)]),
    (-.71,-.23,[(-.68,-.22,2.18,.254,.31),(-.72,-.35,1.91,.162,.21),(-.84,-.32,1.71,.129,.132),(-.83,-.29,1.47,.112,.128),(-.63,-.27,1.461,.101,.06)]),
    (-.61,.24,[(-.61,.19,2.15,.233,.24),(-.48,.29,1.91,.157,.18),(-.58,.27,1.70,.115,.122),(-.62,.31,1.47,.119,.133),(-.41,.31,1.46,.109,.071)]),
]:
    parts.append(loft(f'Leg {x:.2f}/{y:.2f}', [((a, b, c), w, h) for a, b, c, w, h in points]))
for side in [-1, 1]:
    ear = orb('Rounded upright ear', (.84, side * .186, 2.884), (.102, .073, .148))
    ear.rotation_euler.x = side * .23
    parts.append(ear)
    parts.append(orb('Eyebrow ridge', (1.128, side * .171, 2.669), (.129, .071, .051)))
parts.append(orb('Short tail', (-1.00, .025, 2.18), (.129, .103, .123)))

bpy.ops.object.select_all(action='DESELECT')
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
sculpt = bpy.context.object
sculpt.name = 'Unified bronze casting'
remesh = sculpt.modifiers.new('Join the anatomical masses', 'REMESH')
remesh.mode = 'VOXEL'
remesh.voxel_size = .020
bpy.ops.object.modifier_apply(modifier=remesh.name)
soft = sculpt.modifiers.new('Smooth the casting seams', 'SMOOTH')
soft.factor = .82
soft.iterations = 5
bpy.ops.object.modifier_apply(modifier=soft.name)
for vertex in sculpt.data.vertices:
    texture = .66 * noise.noise_vector(vertex.co * 26)[0] + .34 * noise.noise_vector(vertex.co * 55)[2]
    vertex.co += vertex.normal * texture * .010
for face in sculpt.data.polygons:
    face.use_smooth = True
sculpt.data.materials.append(bronze)
patina(sculpt, (.164, .112, .069), .112, 4)
casting = group('Casting facing the road')
casting.parent = bear
casting.rotation_euler.z = -pi / 2
sculpt.parent = casting
orb('Bronze nose', (1.48, 0, 2.540), (.081, .101, .052), dark, casting)
for side in [-1, 1]:
    orb('Recessed bronze eye', (1.145, side * .188, 2.644), (.047, .024, .033), dark, casting)
    orb('Small nostril', (1.515, side * .060, 2.551), (.028, .023, .016), dark, casting)

# Stepped base with the inset plaque on the road side.
w, d, cap = (SITE['bearBase'][key] for key in ('width', 'depth', 'height'))
for name, size_low, size_high, low, high, material in [
    ('Ground plinth', (w,d), (w-.09,d-.12), -.18,.235,granite),
    ('Shadow joint', (3.86,4.11), (3.86,4.11), .224,.277,joint),
    ('Chamfered foot', (3.82,4.05), (3.58,3.82), .272,.405,granite),
    ('Pedestal lower tier', (3.23,3.44), (3.01,3.23), .405,.754,granite),
    ('Pedestal upper tier', (3.001,3.223), (2.58,2.80), .754,1.31,granite),
    ('Pedestal crown', (2.68,2.92), (2.58,2.82), 1.309,cap,granite),
]:
    obj = slab(name, size_low, size_high, low, high, material, bear)
    if material == granite:
        patina(obj, (.55, .54, .49), .105, 3)

plate = [(-.75,-1.658,.667), (.75,-1.658,.667), (.65,-1.449,1.227), (-.65,-1.449,1.227)]
mesh('Plaque frame', plate, [(0,1,2,3)], dark, bear)
plaque = mesh('Raised bronze plaque', [(-.685,-1.666,.70),(.685,-1.666,.70),(.599,-1.478,1.197),(-.599,-1.478,1.197)],
              [(0,1,2,3)], relief, bear)
for loop, uv in zip(plaque.data.uv_layers.new().data, [(0,0),(1,0),(1,1),(0,1)]):
    loop.uv = uv
rock = orb('Weathered casting footing', (.03,-.105,1.415), (.84,1.28,.145), bronze, bear)
for vertex in rock.data.vertices:
    vertex.co += vertex.normal * noise.noise_vector(vertex.co * 17)[0] * .071
patina(rock, (.14, .103, .065), .103, 4.5)

# Road-facing Corinthian column, instanced at its four surveyed positions by the scene.
for name, size_low, size_high, low, high in [
    ('Square limestone plinth', (.89,.89), (.80,.80), -.09,.175),
    ('Column base moulding', (.76,.76), (.63,.63), .17,.27),
    ('Capital abacus', (.71,.71), (.75,.75), 3.71,3.83),
]:
    slab(name, size_low, size_high, low, high, limestone, column, .028)

profile = [
    (.235,.295,0),(.269,.316,0),(.306,.278,0),(.355,.252,0),(.400,.267,0),(.446,.257,.009),
    (.53,.245,.018),(.82,.242,.025),(1.43,.231,.027),(2.14,.218,.023),(2.87,.202,.020),
    (3.20,.197,.014),(3.26,.200,0),(3.303,.232,0),(3.375,.236,0),(3.459,.267,.01),
    (3.58,.298,.012),(3.68,.329,.01),(3.74,.345,0),
]
n = 96
vertices = []
for h, radius, flute in profile:
    for j in range(n):
        angle = j * 2 * pi / n
        r = radius - flute * (.5 - .5 * cos(angle * 16)) ** 1.1
        vertices.append((r * cos(angle), r * sin(angle), h))
faces = [(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(len(profile)-1) for j in range(n)]
mesh('Fluted limestone shaft', vertices, faces, limestone, column, smooth=True)
for i in range(8):
    angle = i * pi / 4
    for height, reach, width in [(3.37,.28,.081), (3.52,.348,.084)]:
        def at(r, y, a=angle):
            return (r*cos(a),r*sin(a),y)
        loft('Acanthus capital relief', [(at(.213,height),.035,.019),(at(reach-.035,height+.096),width,.041),
             (at(reach,height+.16),.057,.029),(at(reach+.014,height+.166),.015,.008)], limestone, column, 12)

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = Path(argv[0]) if argv else ROOT / 'public/models/campus/peace-monument.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_apply=True, export_animations=False)
