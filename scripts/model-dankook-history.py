"""Build the History Museum and Concert Hall exterior from surveyed footprints.

blender --background --factory-startup --python-exit-code 1 --python scripts/model-dankook-history.py
The model is in metres. Its origin is the eastern end of the museum's front
wall. Dimensions and details hidden in the university's aerial photo are estimated.
"""
from collections import defaultdict
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
TEXTURES = ROOT / 'public' / 'textures' / 'campus'
OUT = ROOT / 'public' / 'models' / 'campus' / 'dankook-history.glb'
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
surfaces = defaultdict(list)


def linear(component):
    color = component / 255
    return color / 12.92 if color <= .04045 else ((color + .055) / 1.055) ** 2.4


def material(name, color, rough, metal=0, albedo=None, normal=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    graph = mat.node_tree
    shader = graph.nodes.get('Principled BSDF')
    rgba = [linear(int(color[i:i+2], 16)) for i in (0, 2, 4)] + [1]
    shader.inputs['Base Color'].default_value = rgba
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    mat.diffuse_color = rgba
    if albedo:
        image = graph.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(TEXTURES / albedo), check_existing=True)
        graph.links.new(image.outputs['Color'], shader.inputs['Base Color'])
    if normal:
        image = graph.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(TEXTURES / normal), check_existing=True)
        image.image.colorspace_settings.name = 'Non-Color'
        bump = graph.nodes.new('ShaderNodeNormalMap')
        bump.inputs['Strength'].default_value = .42
        graph.links.new(image.outputs['Color'], bump.inputs['Color'])
        graph.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    return mat


materials = {
    'Stone': material('Sabi stone', 'd6d0c2', .74, albedo='history-stone.webp', normal='history-stone-normal.webp'),
    'Coping': material('Stone edges', 'd5cfc1', .68),
    'Paving': material('Cut granite', 'b9bab8', .89, albedo='plaza-granite.webp'),
    'Concrete': material('Light precast concrete', 'bebdbc', .82, normal='history-stone-normal.webp'),
    'Roof': material('Roof membrane', 'b1aea5', .92),
    'Graphite': material('Oxidised stainless steel', '403938', .47, .28, normal='history-stone-normal.webp'),
    'Steel': material('Metal fittings', '626a69', .44, .48),
    'Silver': material('Brushed door frame', 'a3a9a5', .37, .46),
    'Glass': material('Smoke green glazing', '45575a', .24, .28),
    'Glass dark': material('Shaded glazing', '2d3d42', .27, .21),
    'Glass pale': material('Reflective glazing', '778c91', .26, .34),
    'Interior': material('Recess backing', '252a2b', .89),
    'Vent': material('Grille recess', '545c5d', .78),
    'Hedge': material('Roof garden', '586a39', .96, albedo='woodland-canopy.webp'),
    'Grass': material('Terrace lawn', '7b8754', .91, albedo='lawn-grass.webp'),
    'Wood': material('Outdoor timber', '97774f', .74),
    'Warm strip': material('Ochre tread insert', 'b38142', .76),
}


def face(name, points):
    # Convert plan (u, v) into Blender (x, -y), reversing winding with the reflection.
    surfaces[name].append([Vector((x, -y, z)) for x, y, z in reversed(points)])


def solid(name, outline, bottom, top):
    n = len(outline)
    lower = [(x, y, bottom) for x, y in outline]
    upper = [(x, y, top) for x, y in outline]
    face(name, lower[::-1])
    face(name, upper)
    for j in range(n):
        k = (j + 1) % n
        face(name, [lower[j], lower[k], upper[k], upper[j]])


def block(name, x0, x1, y0, y1, z0, z1, bevel=0):
    outline = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    if bevel:
        e = bevel
        outline = [(x0+e, y0), (x1-e, y0), (x1, y0+e), (x1, y1-e),
                   (x1-e, y1), (x0+e, y1), (x0, y1-e), (x0, y0+e)]
    solid(name, outline, z0, z1)


def facade(side, name, a, b, depth, thickness, low, high):
    if side == 'front':
        block(name, a, b, depth, depth+thickness, low, high)
    elif side == 'rear':
        block(name, a, b, 30.20-depth-thickness, 30.20-depth, low, high)
    elif side == 'left':
        block(name, .65+depth, .65+depth+thickness, a, b, low, high)
    else:
        block(name, 36.9-depth-thickness, 36.9-depth, a, b, low, high)


def glazing(side, a, b, low, high, depth=.36, panels=3, frame='Steel'):
    width = (b - a) / panels
    for i in range(panels):
        pane = 'Glass pale' if i % 11 == 7 else 'Glass dark' if i % 7 == 1 else 'Glass'
        l, r = a + i * width, a + (i+1) * width
        facade(side, pane, l + .028, r - .023, depth, .055, low, high)
        facade(side, frame, l - .028, l + .028, depth - .04, .084, low, high)
    facade(side, frame, b - .027, b + .027, depth - .04, .084, low, high)
    for height in (low, (low * .66 + high * .34), (low * .33 + high * .67), high):
        facade(side, frame, a, b, depth - .045, .092, height - .026, height + .026)


def upper_wall(side, end_a, end_b, start, stop, slots):
    lower, upper = 15.35, 25.17
    facade(side, 'Stone', end_a, end_b, 0, .46, 10.75, lower)
    facade(side, 'Stone', end_a, end_b, 0, .43, upper, 26.41)
    facade(side, 'Stone', end_a, start, 0, .43, lower, upper)
    facade(side, 'Stone', stop, end_b, 0, .43, lower, upper)
    facade(side, 'Interior', start, stop, 1.0, .22, lower, upper)
    cell = (stop - start) / slots
    for i in range(slots):
        x = start + i * cell
        facade(side, 'Stone', x - .08, x + cell * .34, -.05, .78, lower, upper)
        glazing(side, x + cell * .34, x + cell - .065, lower + .025, upper - .025, depth=.66, panels=1)
    facade(side, 'Stone', stop - .19, stop + .07, -.05, .78, lower, upper)
    for height in (lower + .02, 18.67, 21.94, upper - .03):
        facade(side, 'Coping', start, stop, .06, .28, height, height + .11)


upper_wall('front', .65, 36.9, 1.8, 28.5, 22)
upper_wall('left', 0, 30.2, .65, 26.2, 19)
upper_wall('right', 0, 30.2, 3.5, 15.4, 11)
upper_wall('rear', .65, 36.9, 5.8, 33.4, 21)

# The pale upper mass overhangs the shaded ground-level colonnade and foyer.
block('Concrete', 0.66, 36.88, .21, 29.95, 10.43, 10.81)
block('Stone', 32.7, 36.9, 0, 30.20, 1.68, 10.79)
block('Stone', 0.66, 36.87, 29.84, 30.2, 1.68, 10.79)
block('Interior', 2, 34, 7.26, 7.70, 1.62, 10.47)
for x in [1.55, 4.86, 8.36, 11.86, 15.36, 18.86]:
    block('Graphite', x, x+1.15, .02, 1.27, 1.63, 10.74, .057)
    block('Graphite', x-.08, x+1.23, -.06, 1.32, 1.64, 1.88, .034)
for v in (4.05, 8.58, 13.10, 17.63):
    block('Graphite', .8, 2.06, v, v+1.04, 1.63, 10.7, .044)
glazing('front', 2.54, 20.86, 1.92, 10.30, depth=4.35, panels=15)
glazing('left', 1.15, 18.75, 2.1, 10.28, depth=3.58, panels=13)
block('Graphite', 21.0, 32.8, .18, 3.79, 1.62, 10.68)
block('Interior', 21.45, 32.5, -.14, .22, 1.72, 10.47)
glazing('front', 21.96, 30.74, 4.02, 10.37, depth=-.16, panels=7, frame='Silver')
glazing('front', 21.96, 30.74, 1.79, 4.00, depth=-.21, panels=7, frame='Silver')
for x in (23.39, 26.0, 28.58):
    block('Silver', x, x+.104, -.28, -.20, 2.51, 3.18, .028)
block('Graphite', 31.08, 32.88, -.26, .32, 1.71, 10.59)
block('Glass dark', 4.2, 13.4, -.08, .035, 12.31, 12.63)
for x in (6.7, 9.2, 11.67):
    block('Steel', x, x+.045, -.116, -.024, 12.31, 12.63)
for x in (33.3, 34.61, 35.69):
    block('Glass', x, x+.64, -.068, .014, 6.82, 7.49)
block('Glass dark', .56, .68, 8.7, 14.97, 12.38, 12.66)

# Front granite flights, side landing and the vehicle drop-off canopy.
block('Paving', -1.7, 38.55, -3.81, .56, .94, 1.63)
for i in range(13):
    y = -12.36 + .664 * i
    z = .199 + .110 * i
    block('Concrete', 4.14, 33.13, y, y+.672, z-.24, z)
    block('Paving', 4.10, 33.17, y-.016, y+.690, z-.027, z+.018)
for x in (4.19, 20.6, 33.08):
    for i in range(5):
        block('Steel', x-.034, x+.034, -11.7 + i * 1.96, -11.62 + i * 1.96, .34 + .325*i, 1.30 + .325*i)
    for i in range(12):
        y = -11.7 + i * .663
        z = 1.27 + .111 * i
        face('Steel', [(x-.036, y, z), (x+.036, y, z), (x+.036, y+.681, z+.113), (x-.036, y+.681, z+.113)])
block('Warm strip', 21.97, 30.72, -1.39, -1.19, 1.633, 1.647)
for i in range(19):
    y = .77 + .49 * i
    z = 2.02 + .178 * i
    block('Paving', -2.42, .61, y, y+.505, z-.23, z+.032)
block('Paving', -2.42, .66, 10.09, 12.38, 5.02, 5.25)
block('Stone', -12.1, 1.36, -8.02, -2.94, 4.72, 5.59)
block('Coping', -12.2, 1.49, -8.09, -2.86, 5.55, 5.73)
for x in (-11.32, -.12):
    block('Stone', x, x+.93, -7.75, -6.74, .14, 4.86, .04)
block('Paving', -12.7, -2.64, -8.2, 12.86, -.22, .29)

# Low dark metal-clad wing with a raised terrace and planted roof.
block('Stone', -.91, 20.0, 28.87, 43.88, .35, 5.96)
block('Graphite', -1.24, 21.33, 27.81, 43.82, 5.84, 11.78)
block('Roof', -.96, 21.16, 28.11, 43.69, 11.78, 11.96)
block('Grass', -.51, 19.4, 31.1, 43.34, 11.96, 12.09)
block('Paving', .01, 20.68, 28.34, 30.96, 11.94, 12.10)
for y in (34.3, 40.7):
    block('Coping', -.44, 19.4, y-.34, y+1.71, 11.96, 12.39)
    block('Hedge', .01, 18.95, y, y+1.42, 12.37, 12.71)
for i in range(11):
    y = 28.6 + i * 1.32
    block('Glass dark', -1.30, -1.22, y, y+.57, 6.71, 9.84)
    block('Steel', -1.36, -1.29, y+.28, y+.32, 6.7, 9.84)
    block('Steel', -.53, -.468, y, y+.062, 12.03, 13.09)
block('Steel', -.55, -.45, 28.48, 43.49, 12.97, 13.04)

# Roof edges, lift tower and rows of louvred heat pumps.
block('Roof', 1.01, 36.52, .31, 29.87, 25.93, 26.01)
for coords in [(.59, 37.0, -.06, .27), (.59, 37.0, 29.98, 30.28),
               (.59, .93, .10, 30.15), (36.64, 37.0, .10, 30.15)]:
    block('Coping', *coords, 26.28, 26.53)
block('Stone', 13.44, 23.42, 19.13, 24.55, 25.95, 29.27)
block('Glass', 19.32, 23.37, 18.92, 19.17, 26.31, 28.74)
for x in (19.32, 20.53, 21.75, 22.98):
    block('Steel', x, x+.071, 18.87, 19.15, 26.27, 28.83)
block('Coping', 13.32, 23.56, 18.93, 24.68, 29.24, 29.55)


def heat_pump(x, y, z):
    block('Concrete', x, x+2.13, y, y+1.38, z, z+1.38, .029)
    block('Vent', x+.16, x+1.98, y-.039, y+.036, z+.21, z+1.22)
    for i in range(6):
        block('Silver', x+.14, x+1.99, y-.077, y-.025, z+.25+i*.159, z+.281+i*.159)
    block('Graphite', x+.53, x+1.63, y+.30, y+1.08, z+1.38, z+1.41)
    block('Steel', x-.10, x+2.24, y+.31, y+.395, z-.06, z+.019)


for x in (3.0, 5.6, 8.2, 10.8, 14.3, 16.9, 19.5, 22.1):
    heat_pump(x, 13.76, 26.015)
    block('Concrete', x+.2, x+2.0, 16.8, 18.23, 26.0, 26.48)
block('Steel', 2.8, 25.83, 16.11, 16.2, 26.32, 26.41)
block('Steel', 2.8, 25.83, 16.36, 16.46, 26.32, 26.41)
block('Concrete', 40.18, 43.09, 12.03, 26.82, 1.95, 7.72)

# The adjoining concert hall has a lower roof and deep concrete portico.
block('Concrete', 43.0, 79.7, 13.8, 54.1, .22, 12.23)
block('Graphite', 44.7, 78.26, 13.52, 13.82, 1.2, 10.68)
block('Paving', 41.59, 80.65, 6.09, 14.49, -.14, .44)
block('Stone', 42.38, 80.34, 6.81, 53.92, 11.79, 13.22)
block('Roof', 42.76, 79.94, 7.29, 53.53, 13.20, 13.27)
block('Coping', 42.28, 80.43, 6.74, 7.25, 13.13, 13.50)
for i in range(8):
    x = 43.5 + i * 4.81
    block('Concrete', x, x+1.05, 7.07, 8.14, .43, 12.1, .031)
    block('Coping', x-.09, x+1.13, 6.99, 8.25, .44, .73)
    if i < 7:
        block('Glass dark', x+1.58, x+4.26, 13.37, 13.57, 1.34, 9.94)
        for j in range(3):
            q = x+1.66+j*.88
            block('Silver', q, q+.071, 13.302, 13.416, 1.42, 9.93)
for x in (47.1, 53.4, 64.72, 68.12):
    heat_pump(x, 38.4, 13.3)
block('Concrete', 52.38, 65.79, 34.17, 44.9, 13.27, 14.05)
block('Paving', 40.94, 81.0, -.44, 6.20, -.28, .32)


def flatten(faces):
    vertices, polygons = [], []
    for points in faces:
        polygons.append(tuple(range(len(vertices), len(vertices) + len(points))))
        vertices.extend(points)
    return vertices, polygons


# Bake indirect contact shading to vertex colors. The directional sun and
# sky reflections stay dynamic in the Three.js scene.
all_vertices, all_faces = flatten([face for group in surfaces.values() for face in group])
bvh = BVHTree.FromPolygons(all_vertices, all_faces)
rays = []
for i in range(20):
    angle = i * 2.3999632297
    z = (i + .5) / 20
    r = sqrt(1 - z*z)
    rays.append((r*cos(angle), r*sin(angle), z))


def contact(p, n, center):
    tangent = n.cross(Vector((0, 0, 1)) if abs(n.z) < .95 else Vector((0, 1, 0))).normalized()
    bitangent = n.cross(tangent)
    origin = p.lerp(center, .065) + n * .022
    shade = 0.0
    for u, v, w in rays:
        d = tangent*u + bitangent*v + n*w
        _, _, _, distance = bvh.ray_cast(origin, d, 3.3)
        if distance is not None:
            shade += (1 - distance / 3.3)**1.38
    return max(.46, 1 - .59 * shade / len(rays))


for name, faces in surfaces.items():
    vertices, polygons = flatten(faces)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], polygons)
    mesh.materials.append(materials[name])
    mesh.update()
    mesh.uv_layers.new(name='Metres')
    mesh.color_attributes.new(name='Contact shadow', type='FLOAT_COLOR', domain='CORNER')
    uvs = [0.0] * (len(mesh.loops) * 2)
    colors = [0.0] * (len(mesh.loops) * 4)
    for polygon in mesh.polygons:
        normal = polygon.normal
        for loop in polygon.loop_indices:
            p = mesh.vertices[mesh.loops[loop].vertex_index].co
            uv_u = p.y if abs(normal.x) > .65 else p.x
            uv_v = p.y if abs(normal.z) > .65 else p.z
            scale = 2.42 if name == 'Stone' else 2.75
            uvs[2*loop:2*loop+2] = (uv_u/scale, uv_v/scale)
            ao = contact(p, normal, polygon.center)
            colors[4*loop:4*loop+4] = (ao, ao, ao, 1)
    mesh.uv_layers['Metres'].uv.foreach_set('vector', uvs)
    mesh.color_attributes['Contact shadow'].data.foreach_set('color', colors)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))

OUT.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_vertex_color='ACTIVE')
