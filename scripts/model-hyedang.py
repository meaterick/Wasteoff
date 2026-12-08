"""Build the photographed Hyedang Hall facade, roof terraces and stair podium.

blender --background --factory-startup --python-exit-code 1 --python scripts/model-hyedang.py -- /tmp/hyedang-raw.glb
Plan coordinates and elevations are in metres, relative to the entrance court.
The building outline is surveyed. Facade and roof dimensions are photo estimates.
"""

import json
import sys
from collections import defaultdict
from math import ceil, cos, hypot, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


ROOT = Path(__file__).resolve().parents[1]
TEXTURES = ROOT / 'public' / 'textures' / 'campus'
OUT = Path(sys.argv[sys.argv.index('--') + 1])
SITE = json.loads((ROOT / 'src' / 'market' / 'hyedangSite.json').read_text())
FLOORS = [-.28, 3.85, 7.52, 11.16, 14.56, 17.91, 21.26]
surfaces = defaultdict(list)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)


def linear(hex_color):
    rgb = [int(hex_color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in rgb)


def finish(name, color, roughness, metal=0, diffuse=None, normal=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    shader = nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*linear(color), 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    if diffuse:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(TEXTURES / diffuse), check_existing=True)
        links.new(image.outputs['Color'], shader.inputs['Base Color'])
    if normal:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(TEXTURES / normal), check_existing=True)
        image.image.colorspace_settings.name = 'Non-Color'
        bump = nodes.new('ShaderNodeNormalMap')
        bump.inputs['Strength'].default_value = .53
        links.new(image.outputs['Color'], bump.inputs['Color'])
        links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    return mat


materials = {
    'Brick': finish('Warm buff brick and mortar', 'b58868', .88, diffuse='engineering-brick.webp', normal='engineering-brick-normal.webp'),
    'Stone': finish('Light granite lower facade', 'd5cbb8', .79, diffuse='history-stone.webp', normal='history-stone-normal.webp'),
    'Tread': finish('Granite stair treads', 'a0a09a', .89, diffuse='plaza-granite.webp'),
    'Limestone': finish('Pale caps and lintels', 'd1c8b8', .68),
    'Joint': finish('Dark backing and tread channels', '555550', .89),
    'Metal': finish('Dark olive window frames', '464e48', .42, .48),
    'Silver': finish('Brushed door rails and stair handrails', 'a6aeac', .31, .59),
    'Glass': finish('Green tinted glass', '58756d', .23, .24),
    'Lit glass': finish('Light reflected in window glass', '8a9d91', .28, .19),
    'Dark glass': finish('Recessed entrance glazing', '374d48', .23, .28),
    'Roof': finish('Weathered grey roof membrane', '929188', .96, normal='history-stone-normal.webp'),
    'Green roof': finish('Green waterproof roof coating', '62826d', .86, normal='history-stone-normal.webp'),
}


def face(material, *points):
    # This reflection compensates for Blender's forward axis when exporting glTF.
    surfaces[material].append([Vector((x, -v, h)) for x, v, h in reversed(points)])


def solid(material, outline, base, cap):
    lower = [(x, v, base) for x, v in outline]
    upper = [(x, v, cap) for x, v in outline]
    face(material, *reversed(lower))
    face(material, *upper)
    for k in range(len(outline)):
        j = (k + 1) % len(outline)
        face(material, lower[k], lower[j], upper[j], upper[k])


def box(material, a, b, c, d, low, high):
    solid(material, [(a, c), (b, c), (b, d), (a, d)], low, high)


def facade(a, b):
    length = hypot(b[0] - a[0], b[1] - a[1])
    ux, uv = (b[0] - a[0]) / length, (b[1] - a[1]) / length

    def at(s, h, outward=0):
        return (a[0] + ux*s + uv*outward, a[1] + uv*s - ux*outward, h)

    def panel(material, left, right, low, high, depth=0):
        if right > left and high > low:
            face(material, at(left, low, depth), at(right, low, depth), at(right, high, depth), at(left, high, depth))

    def trim(material, left, right, low, high, back, front):
        points = [at(left, low, front), at(right, low, front), at(right, low, back), at(left, low, back)]
        solid(material, [(x, v) for x, v, _ in points], low, high)

    def opening(left, right, low, high, wall, glazing, deep, columns, transoms):
        face(wall, at(left, low), at(left, low, -deep), at(left, high, -deep), at(left, high))
        face(wall, at(right, low, -deep), at(right, low), at(right, high), at(right, high, -deep))
        face('Limestone', at(left, low), at(right, low), at(right, low, -deep), at(left, low, -deep))
        face(wall, at(left, high, -deep), at(right, high, -deep), at(right, high), at(left, high))
        panel(glazing, left, right, low, high, -deep)
        for i in range(columns + 1):
            x = left + (right - left) * i / columns
            trim('Metal', x-.028, x+.028, low, high, -deep-.015, -deep+.066)
        for t in sorted([.012, *transoms, .988]):
            h = low + (high - low) * t
            trim('Metal', left, right, h-.028, h+.028, -deep-.013, -deep+.063)
        trim('Limestone', left-.085, right+.085, low-.066, low-.008, -deep-.025, .081)

    return length, at, panel, trim, opening


def building_wing(bounds, first_floor, last_floor, roof='Roof', tower=False):
    x0, x1, v0, v1 = bounds
    outline = [(x0, v0), (x1, v0), (x1, v1), (x0, v1)]
    top = FLOORS[last_floor]
    for index, (a, b) in enumerate(zip(outline, outline[1:] + outline[:1])):
        length, _, panel, trim, opening = facade(a, b)
        for level in range(first_floor, last_floor):
            low, high = FLOORS[level:level+2]
            pale = level < 2 or tower and level < last_floor - 1
            wall = 'Stone' if pale else 'Brick'
            base = low + (.54 if pale else .80)
            head = high - (.38 if pale else .58)
            count = max(1, round(length / (3.28 if pale else 2.65)))
            pitch = length / count
            width = min(pitch - .45, 1.84 if pale else .96)
            panel(wall, 0, length, low, base)
            panel(wall, 0, length, head, high)
            edge = 0
            for bay in range(count):
                mid = (bay+.50)*pitch
                left, right = mid-width/2, mid+width/2
                panel(wall, edge, left, base, head)
                tint = (bay*13 + level*11 + index*5 + int(x0)) % 23
                glass = 'Lit glass' if tint < 5 else 'Dark glass' if tint > 18 else 'Glass'
                if tower and level == last_floor - 1:
                    panel(wall, left, right, base, head)
                else:
                    opening(left, right, base, head, wall, glass, .25 if pale else .28,
                            2 if pale else 1, (.25, .50, .75) if pale else (.74,))
                edge = right
            panel(wall, edge, length, base, head)
            if level == 1:
                trim('Limestone', 0, length, high-.061, high+.026, -.055, .085)
        trim('Limestone', -.08, length+.08, top-.028, top+.102, -.26, .090)
        trim('Stone', .08, length-.08, top-.09, top+.61, -.25, -.064)
        trim('Limestone', .02, length-.02, top+.59, top+.72, -.27, -.034)
    box(roof, x0+.055, x1-.055, v0+.055, v1-.055, top-.105, top-.035)


# Footprint wings, heights and terraces follow the visible roof edges in the aerial reference.
box('Stone', 1.15, 88.6, -64.6, -.49, -5.6, -.29)
for bounds, levels, roof in [
    ((3.40, 26.2, -22.7, -.48), 4, 'Green roof'),
    ((3.40, 25.6, -44.9, -22.8), 3, 'Green roof'),
    ((3.40, 26.0, -64.65, -45.0), 5, 'Roof'),
    ((26.3, 63.0, -23.9, -3.45), 3, 'Roof'),
    ((26.3, 63.0, -46.9, -24.0), 5, 'Roof'),
    ((26.1, 63.3, -64.65, -47.0), 5, 'Roof'),
    ((63.1, 86.95, -24.75, -.52), 4, 'Green roof'),
    ((63.4, 86.95, -44.9, -24.85), 3, 'Green roof'),
    ((63.4, 86.95, -64.65, -45.0), 5, 'Roof'),
]:
    building_wing(bounds, 0, levels, roof)

building_wing((33.1, 57.0, -53.1, -28.6), 5, 6)
building_wing((16.9, 24.9, -23.45, -16.7), 4, 6, tower=True)
building_wing((63.9, 71.6, -27.8, -20.2), 4, 6, tower=True)

# The distinctive cross bands of windows behind the forecourt stairs.
box('Brick', 27.02, 62.34, -6.2, -3.1, 7.63, 11.67)
box('Limestone', 26.95, 62.44, -6.45, -2.98, 11.66, 11.85)
for k in range(13):
    x = 28.4 + k*2.55
    box('Dark glass' if k % 6 == 0 else 'Glass', x, x+2.48, -3.2, -3.05, 8.08, 9.89)
    box('Metal', x-.027, x+.031, -3.08, -3.00, 8.07, 9.92)
box('Limestone', 27.64, 61.52, -3.25, -2.94, 9.9, 10.05)
box('Limestone', 27.64, 61.52, -3.28, -2.97, 7.97, 8.09)


def rail(points):
    """Posts, two parallel rails, and base plates as a single material batch."""
    for x, v, h in points:
        box('Silver', x-.028, x+.028, v-.029, v+.029, h, h+.995)
        box('Silver', x-.079, x+.079, v-.062, v+.062, h+.006, h+.028)
    for a, b in zip(points, points[1:]):
        length = hypot(b[0]-a[0], b[1]-a[1])
        sx, sv = -(b[1]-a[1])*.028/length, (b[0]-a[0])*.028/length
        for height in (.52, .97):
            lower = [(x+sx*s, v+sv*s, h+height) for (x, v, h), s in ((a, 1), (a, -1), (b, -1), (b, 1))]
            upper = [(x, v, h+.046) for x, v, h in lower]
            face('Silver', *upper)
            for i in range(4):
                j = (i+1) % 4
                face('Silver', lower[i], lower[j], upper[j], upper[i])


# Rooftop exhaust and cooling hardware are kept behind the parapets.
for i, (start, end, v, y) in enumerate([(5.05, 15.3, -55.0, 17.91), (32.4, 55.1, -57.8, 17.91),
                                         (69.6, 84.1, -58.1, 17.91), (68.1, 79.4, -11.8, 14.56)]):
    for j in range(ceil((end-start)/3.22)):
        x = start+j*3.22
        box('Limestone', x, x+1.82, v, v+1.02, y, y+1.075)
        box('Joint', x+.12, x+1.70, v-.035, v+.04, y+.13, y+.95)
        for slat in range(6):
            h = y+.17+slat*.12
            box('Silver', x+.12, x+1.70, v-.067, v-.043, h, h+.028)
    if i == 3:
        rail([(x, -1.04, 14.56+.58) for x in (64, 67, 70, 73, 76, 79, 82, 85)])

# Lower, indented glazed lobby and the twin flights on either side.
p = SITE['podium']
s = SITE['stairs']
front, back, a, b, landing, rise = p['front'], p['back'], p['left'], p['right'], s['landing'], s['rise']
box('Brick', a, b, back, front-.68, -.3, rise)
box('Brick', a, b, front-.73, front, 2.94, rise)
box('Limestone', a-.045, b+.045, front-.78, front+.085, 2.87, 3.09)
box('Limestone', a-.08, b+.08, back, front+.10, rise-.04, rise+.17)
box('Tread', s['bands'][0][0], s['bands'][1][1], back, landing+.045, rise-.07, rise)
box('Tread', a, b, front-.74, front+.52, -.063, .034)
for x in (a, a+8.0, a+16.2, a+24.4, b-.43):
    box('Brick', x, x+.43, front-.69, front+.01, -.012, 3.06)
for bay in range(24):
    left = a+.48+bay*1.506
    right = min(b-.42, left+1.46)
    box('Glass' if bay % 5 not in (0, 4) else 'Dark glass', left, right, front-.67, front-.649, .11, 2.79)
    box('Silver', left-.027, left+.032, front-.655, front-.55, .056, 2.89)
    if bay in (7, 8, 9, 10, 15, 16, 17, 18):
        box('Silver', left+.125, left+.172, front-.549, front-.432, .84, 1.14)
box('Silver', a+.42, b-.39, front-.655, front-.531, 2.24, 2.30)
box('Silver', a+.42, b-.39, front-.655, front-.531, .052, .109)

step_run = (s['toe'] - landing) / s['count']
step_rise = rise / s['count']
for left, right in s['bands']:
    for i in range(s['count']):
        v = s['toe'] - i*step_run
        h = (i+1)*step_rise
        box('Tread', left, right, v-step_run-.012, v, h-.205, h)
        box('Joint', left+.11, right-.11, v-.091, v-.049, h+.001, h+.009)
    for u in (left+.15, right-.15):
        x0, x1 = u-.165, u+.165
        toe = s['toe']+.38
        verts = [(x0, landing, rise+.32), (x1, landing, rise+.32), (x1, toe, .34), (x0, toe, .34)]
        face('Limestone', *verts)
        for i in range(4):
            j = (i+1) % 4
            aa, bb = verts[i], verts[j]
            face('Brick', bb, aa, (*aa[:2], -.28), (*bb[:2], -.28))
        rail([(u, s['toe'] - t*(s['toe']-landing), .18+rise*t) for t in (0, .125, .25, .375, .5, .625, .75, .875, 1)])
    middle = (left+right)/2
    rail([(middle, s['toe']-.08-t*(s['toe']-landing-.18), .16+rise*t) for t in (0, .20, .40, .60, .80, 1)])
rail([(a+.22 + i*(b-a-.44)/14, front-.13, rise+.14) for i in range(15)])


def flatten(faces):
    vertices, polygons = [], []
    for points in faces:
        polygons.append(tuple(range(len(vertices), len(vertices)+len(points))))
        vertices.extend(points)
    return vertices, polygons


vertices, faces = flatten(face for group in surfaces.values() for face in group)
bvh = BVHTree.FromPolygons(vertices, faces)
rays = []
for i in range(12):
    angle, z = i*2.39996323, (i+.5)/12
    r = sqrt(1-z*z)
    rays.append((r*cos(angle), r*sin(angle), z))


def contact(point, normal, center):
    tangent = normal.cross(Vector((0, 0, 1) if abs(normal.z) < .94 else (0, 1, 0))).normalized()
    bitangent = normal.cross(tangent)
    origin = point.lerp(center, .035) + normal*.024
    distances = [bvh.ray_cast(origin, tangent*x + bitangent*y + normal*z, 2.8)[3] for x, y, z in rays]
    return 1 - .52*sum((1 - d/2.8)**1.45 for d in distances if d is not None)/len(rays)


for name, points in surfaces.items():
    mesh = bpy.data.meshes.new(name)
    vertices, polygons = flatten(points)
    mesh.from_pydata(vertices, [], polygons)
    mesh.materials.append(materials[name])
    mesh.update()
    mesh.uv_layers.new(name='Metres')
    mesh.color_attributes.new(name='Contact shadow', type='FLOAT_COLOR', domain='CORNER')
    uvs, colors = [0.0]*(len(mesh.loops)*2), [0.0]*(len(mesh.loops)*4)
    for polygon in mesh.polygons:
        normal = polygon.normal
        for index in polygon.loop_indices:
            point = mesh.vertices[mesh.loops[index].vertex_index].co
            scale = 2.10 if name == 'Brick' else 2.76
            uvs[index*2:index*2+2] = ((point.y if abs(normal.x) > .65 else point.x)/scale,
                                     (point.y if abs(normal.z) > .65 else point.z)/scale)
            ao = contact(point, normal, polygon.center)
            colors[index*4:index*4+4] = (ao, ao, ao, 1)
    mesh.uv_layers['Metres'].uv.foreach_set('vector', uvs)
    mesh.color_attributes['Contact shadow'].data.foreach_set('color', colors)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))

bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_image_format='JPEG',
                          export_image_quality=85, export_vertex_color='ACTIVE')
