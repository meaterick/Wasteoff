"""Build the Beomjeong Hall frontage for the operator's WebGL tour with Blender.

Run from the repository root:
    blender --background --factory-startup --python scripts/model-beomjeong.py

Dimensions are in metres. The origin is the midpoint of the surveyed front
edge at lobby level, with the plaza facing Blender's negative Y axis.
"""
from collections import defaultdict
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
TEXTURES = ROOT / 'public' / 'textures' / 'campus'
MODEL = ROOT / 'public' / 'models' / 'campus' / 'beomjeong.glb'
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

# Faces are grouped by finish so that depth detail adds geometry without adding
# thousands of draw calls. Each face carries metre-scaled texture coordinates.
surfaces = defaultdict(list)
stone = 'Granite panels'
paving = 'Granite paving'
aluminum = 'Dark aluminum'
joints = 'Stone joints'
wood = 'Lobby ceiling'
glass = ('Clear glazing', 'Shadowed glazing', 'Glazing with blinds')
roof = 'Tiled roof'


def linear(value):
    value /= 255
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def finish(name, color, roughness, metal=0, texture=None):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    graph = material.node_tree
    output = graph.nodes.get('Principled BSDF')
    output.inputs['Roughness'].default_value = roughness
    output.inputs['Metallic'].default_value = metal
    rgba = tuple(linear(int(color[i:i+2], 16)) for i in (0, 2, 4)) + (1,)
    material.diffuse_color = rgba
    if texture:
        image = graph.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(TEXTURES / texture), check_existing=True)
        graph.links.new(image.outputs['Color'], output.inputs['Base Color'])
    else:
        output.inputs['Base Color'].default_value = rgba
    return material


materials = {
    stone: finish(stone, 'd5d1c7', .85, texture='beomjeong-granite.webp'),
    paving: finish(paving, 'b0ada1', .89, texture='plaza-granite.webp'),
    aluminum: finish(aluminum, '737f77', .43, .41),
    joints: finish(joints, '69675d', .87),
    wood: finish(wood, 'a19780', .91),
    glass[0]: finish(glass[0], '43625d', .19, .17),
    glass[1]: finish(glass[1], '263c3a', .22, .15),
    glass[2]: finish(glass[2], '7e8a79', .37, .09),
    roof: finish(roof, '534b3e', .72, texture='beomjeong-roof.webp'),
    'Roof edges': finish('Roof edges', '514b3e', .59, .18),
    'Lobby panels': finish('Lobby panels', 'cbc6b6', .83),
    'Painted steel': finish('Painted steel', '959b90', .53, .29),
    'Lobby lintel': finish('Lobby lintel', '234864', .65),
}


def face(name, points):
    surfaces[name].append([Vector(point) for point in points])


def block(name, x0, x1, y0, y1, z0, z1):
    corners = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
               (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    for corner_ids in [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
                       (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
        face(name, [corners[i] for i in corner_ids])


def window(x, width, bottom, top, depth, index, front=-.03):
    left, right = x - width / 2, x + width / 2
    block(joints, left, right, depth, depth + .065, bottom, top)
    frame = .069
    block(glass[index % 3], left + frame, right - frame, depth - .037, depth,
          bottom + frame, top - frame)
    for a, b in [(left, left + frame), (right - frame, right)]:
        block(aluminum, a, b, depth - .08, depth, bottom, top)
    for a in [bottom, top - frame, bottom + (top - bottom) * .31]:
        block(aluminum, left, right, depth - .085, depth - .035, a, a + frame)
    block(stone, left - .08, right + .08, front - .145, depth + .012, bottom - .12, bottom)


# Three rows of separate granite wall sections, with reveals cut into the façade.
left, right = -40.66, 43.49
lobby_top = 5.13
story = 3.26
wall_face = -.024
block(stone, left, right, wall_face, .64, 14.91, 17.25)
block(stone, left, right, -.19, .52, 16.13, 16.40)
for level in range(3):
    base = lobby_top + level * story
    bottom, top = base + .63, base + 2.60
    interval = 2.4
    centers = [-32.4 + i * interval for i in range(28)]
    width = 1.32
    block(stone, left, right, wall_face, .56, base, bottom)
    block(stone, left, right, wall_face, .56, top, base + story + .011)
    piers = [left] + [bound for x in centers for bound in (x - width / 2, x + width / 2)] + [right]
    for x0, x1 in zip(piers[::2], piers[1::2]):
        block(stone, x0, x1, wall_face, .58, bottom, top)
    for i, x in enumerate(centers):
        window(x, width, bottom, top, .31, (i * 5 + level * 7) % 13 // 5)
    block(stone, left, right, -.083, .02, base + .383, base + .484)

# The open arcade has a roof slab, an inner wall, support piers and framed doors.
block(paving, left, right, -.82, 5.25, -.73, -.12)
block(stone, left, right, -.36, 5.04, 4.92, 5.23)
block(wood, left, right, 0, 5.02, 4.87, 4.92)
block(joints, left, right, 4.95, 5.32, -.15, 5.04)
for i in range(16):
    x = -37.82 + 5.10 * i
    block(stone, x - .37, x + .37, -.59, .51, -.15, 4.93)
    block(stone, x - .45, x + .45, -.66, .56, -.12, .18)
    if i == 15:
        continue
    right_edge = x + 5.1
    block('Lobby panels', x + .36, right_edge - .36, 4.65, 4.87, -.12, .27)
    block(glass[i % 2], x + .43, right_edge - .43, 4.71, 4.79, .26, 4.23)
    for j in range(5):
        mullion = x + .45 + j * 1.05
        block(aluminum, mullion - .039, mullion + .039, 4.58, 4.72, .25, 4.28)
    for band in (.30, 2.59, 4.21):
        block(aluminum, x + .42, right_edge - .42, 4.57, 4.74, band, band + .065)
    for j in (1, 2, 3):
        x_panel = x + j * 1.05 + .41
        block('Painted steel', x_panel - .033, x_panel + .175, 4.52, 4.58, 1.13, 1.171)
    block(wood, x + 2.41, x + 2.68, 2.11, 2.33, 4.831, 4.880)
for x in (-12.73, 12.73):
    block(stone, x - 5.5, x + 5.5, -.60, -.39, .12, .23)
for z in range(4):
    front = -1.14 - .43 * z
    block(paving, -7.22 - .14 * z, 7.22 + .14 * z, front, front + .47, -.57 - .14 * z, -.20 - .14 * z)
block('Lobby lintel', -3.45, 3.45, 4.33, 4.57, 3.66, 4.31)

# End pavilions step above the cornice and have slit windows and raised ashlar bands.
for x, sign in [(-36.76, -1), (38.56, 1)]:
    block(stone, x - 3.68, x + 3.68, -.52, 10.05, -.88, 21.34)
    block(stone, x - 3.83, x + 3.83, -.59, 10.13, 21.34, 21.68)
    for up in (4.7, 8.04, 11.38, 14.72, 18.06):
        block(stone, x - 3.72, x + 3.72, -.55, -.50, up, up + .062)
    for level in range(5):
        slot = level * 3.12 + 2.83
        block(joints, x - .17, x + .17, -.556, -.525, slot, slot + .85)
        block(glass[1], x - .125, x + .125, -.573, -.546, slot + .07, slot + .78)
    for offset in (-2.3, 0, 2.3):
        block(joints, x + offset - .105, x + offset + .105, -.548, -.52, 20.02, 20.31)
    strip = x - sign * 4.30
    for i in range(5):
        z0 = 4.95 + i * 2.4
        block(glass[0], strip - .53, strip + .53, -.302, .07, z0, z0 + 2.26)
        block(aluminum, strip - .59, strip + .59, -.341, -.28, z0 + 2.23, z0 + 2.36)

# The octagonal drum is continuous with the parapet. Its dark roof has an
# overhanging eave, ridges, cap flashing and a finial.
center_x, center_y = .85, 6.28
angles = [pi / 8 + i * pi / 4 for i in range(8)]


def ring(radius, z):
    return [(center_x + cos(a) * radius, center_y + sin(a) * radius, z) for a in angles]


drum_base, drum_top = ring(8.2, 16.1), ring(8.2, 21.52)
eave, crest = ring(8.7, 21.94), ring(1.0, 24.10)
flashing = ring(8.71, 21.75)
for i in range(8):
    j = (i + 1) % 8
    face(stone, [drum_base[i], drum_base[j], drum_top[j], drum_top[i]])
    face('Roof edges', [flashing[i], flashing[j], eave[j], eave[i]])
    face(roof, [eave[i], eave[j], crest[j], crest[i]])
    a, b = Vector(eave[i]), Vector(crest[i])
    side = Vector((a.y - center_y, center_x - a.x, 0)).normalized() * .046
    rise = Vector((0, 0, .078))
    face('Roof edges', [a - side + rise, a + side + rise, b + side + rise, b - side + rise])
face('Roof edges', crest)
for i in range(-3, 4):
    x = center_x + i * 1.56
    window(x, 1.05, 16.86, 20.1, -1.36 if abs(i) <= 2 else -1.15, (i + 3) % 2, -1.32)
block('Roof edges', center_x - .49, center_x + .49, center_y - .49, center_y + .49, 24.09, 24.73)
block('Roof edges', center_x - .11, center_x + .11, center_y - .11, center_y + .11, 24.71, 25.20)

# Roof terrace guardrail and equipment visible from the aerial camera.
for x0, x1 in [(-31.90, -6.25), (8.25, 34.3)]:
    for i in range(17):
        x = x0 + (x1 - x0) * i / 16
        block('Painted steel', x - .033, x + .033, .22, .29, 17.22, 18.09)
    for z in [17.70, 18.06]:
        block('Painted steel', x0, x1, .212, .298, z, z + .046)
for x, y, w in [(-14.7, 10.2, 4.2), (15.5, 7.2, 5.2), (21.7, 11.4, 2.5)]:
    block('Lobby panels', x - w / 2, x + w / 2, y - 1.42, y + 1.42, 17.25, 18.76)
    block(joints, x - w / 2 - .12, x + w / 2 + .12, y - 1.53, y + 1.53, 18.76, 18.87)


def flatten(faces):
    vertices, polygons = [], []
    for polygon in faces:
        polygons.append(tuple(range(len(vertices), len(vertices) + len(polygon))))
        vertices.extend(polygon)
    return vertices, polygons


# Approximate diffuse contact occlusion on the exported vertices with short
# hemisphere rays. Three.js interpolates it under its live directional shadows.
bvh = BVHTree.FromPolygons(*flatten([f for faces in surfaces.values() for f in faces]))
rays = []
for i in range(20):
    turn = i * 2.3999632297
    z = (i + .5) / 20
    radius = sqrt(1 - z*z)
    rays.append((radius * cos(turn), radius * sin(turn), z))


def occlusion(point, normal, center):
    tangent = normal.cross(Vector((0, 0, 1)) if abs(normal.z) < .95 else Vector((0, 1, 0))).normalized()
    bitangent = normal.cross(tangent)
    origin = point.lerp(center, .048) + normal * .023
    shade = 0
    for u, v, w in rays:
        direction = tangent * u + bitangent * v + normal * w
        _, _, _, distance = bvh.ray_cast(origin, direction, 3.20)
        if distance is not None:
            shade += (1 - distance / 3.20) ** 1.35
    return max(.40, 1 - .65 * shade / len(rays))


for name, faces in surfaces.items():
    vertices, polygons = flatten(faces)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], polygons)
    mesh.materials.append(materials[name])
    mesh.update()
    mesh.uv_layers.new(name='Meters')
    mesh.color_attributes.new(name='Contact shadow', type='FLOAT_COLOR', domain='CORNER')
    coordinates = [0.0] * (len(mesh.loops) * 2)
    shading = [0.0] * (len(mesh.loops) * 4)
    for polygon in mesh.polygons:
        center = polygon.center
        normal = polygon.normal
        for loop in polygon.loop_indices:
            pt = mesh.vertices[mesh.loops[loop].vertex_index].co
            u = pt.x if abs(normal.x) < .76 else pt.y
            v = pt.z if abs(normal.z) < .76 else pt.y
            coordinates[2 * loop:2 * loop + 2] = (u / 2.1, v / 2.0)
            ao = occlusion(pt, normal, center)
            shading[4 * loop:4 * loop + 4] = (ao, ao, ao, 1)
    mesh.uv_layers['Meters'].uv.foreach_set('vector', coordinates)
    mesh.color_attributes['Contact shadow'].data.foreach_set('color', shading)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

MODEL.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(MODEL), export_format='GLB', export_vertex_color='ACTIVE')
