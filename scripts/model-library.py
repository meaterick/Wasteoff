"""Model the Toegye Memorial Library's four wings and entrance in metres.

blender --background --factory-startup --python-exit-code 1 --python scripts/model-library.py -- /tmp/library-raw.glb
The campus survey fixes the wing footprints. Heights and facade profiles use ground and aerial photographs.
"""

import json
import sys
from collections import defaultdict
from math import cos, hypot, pi, sqrt
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
SITE = json.loads((ROOT / 'src' / 'market' / 'librarySite.json').read_text())
TEXTURES = ROOT / 'public' / 'textures' / 'campus'
FLOORS = [-7.58, -3.79, .25, 3.81, 7.16, 10.53, 13.91]
surfaces = defaultdict(list)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)


def finish(name, color, rough, metal=0, albedo=None, normals=None, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    graph = mat.node_tree
    shader = graph.nodes.get('Principled BSDF')
    rgb = [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    rgba = [v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in rgb] + [1]
    shader.inputs['Base Color'].default_value = rgba
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Alpha'].default_value = alpha
    if alpha < 1:
        mat.surface_render_method = 'BLENDED'
    if albedo:
        photo = graph.nodes.new('ShaderNodeTexImage')
        photo.image = bpy.data.images.load(str(TEXTURES / albedo), check_existing=True)
        graph.links.new(photo.outputs['Color'], shader.inputs['Base Color'])
    if normals:
        photo = graph.nodes.new('ShaderNodeTexImage')
        photo.image = bpy.data.images.load(str(TEXTURES / normals), check_existing=True)
        photo.image.colorspace_settings.name = 'Non-Color'
        bump = graph.nodes.new('ShaderNodeNormalMap')
        bump.inputs['Strength'].default_value = .46
        graph.links.new(photo.outputs['Color'], bump.inputs['Color'])
        graph.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    return mat


materials = {
    'Stone': finish('Pale honed stone panels', 'd9d6ca', .82, albedo='history-stone.webp', normals='history-stone-normal.webp'),
    'Sill': finish('Bevelled stone window sills', 'cecec4', .68),
    'Concrete': finish('Rough foundations', 'c1beb0', .91, normals='history-stone-normal.webp'),
    'Paving': finish('Brushed granite entry tiles', 'b9b9b1', .88, albedo='plaza-granite.webp'),
    'Roof': finish('Roof concrete and parapet', 'b1afa1', .87, normals='history-stone-normal.webp'),
    'Joint': finish('Dark facade joints', '99978e', .94),
    'Glass': finish('Cool grey green glazing', '597274', .245, .23),
    'Glass subtle': finish('Light sky glazing', '7c9691', .25, .24),
    'Glass shadow': finish('Shaded blue green glazing', '394d54', .29, .24),
    'Frame': finish('Blue grey aluminium mullions', '414d57', .55, .37),
    'Steel': finish('Warm silver canopy ribs', 'c9cac2', .42, .48),
    'Canopy': finish('Blue green translucent canopy', '93c1bd', .23, .19, alpha=.58),
    'Dark': finish('Vent recess and vestibule lining', '333a39', .89),
    'Wood': finish('Terrace pergola timber', '665241', .82, normals='history-stone-normal.webp'),
    'Tactile': finish('Ochre tactile walking edge', 'bd9d58', .87),
}


def face(material, *points):
    surfaces[material].append([Vector((x, -v, h)) for x, v, h in reversed(points)])


def solid(material, outline, bottom, top):
    low = [(u, v, bottom) for u, v in outline]
    high = [(u, v, top) for u, v in outline]
    face(material, *reversed(low))
    face(material, *high)
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        face(material, low[i], low[j], high[j], high[i])


def box(material, a, b, c, d, low, high):
    solid(material, [(a, c), (b, c), (b, d), (a, d)], low, high)


def wing(bounds, wing_index):
    x0, x1, v0, v1 = bounds
    outline = [(x0, v0), (x1, v0), (x1, v1), (x0, v1)]
    box('Concrete', x0, x1, v0, v1, -12.5, FLOORS[0])
    for side, (a, b) in enumerate(zip(outline, outline[1:] + outline[:1])):
        length = hypot(b[0]-a[0], b[1]-a[1])
        tx, tv = (b[0]-a[0])/length, (b[1]-a[1])/length

        def at(s, h, out=0):
            return (a[0]+tx*s+tv*out, a[1]+tv*s-tx*out, h)

        def panel(material, l, r, lo, hi, depth=0):
            if r > l and hi > lo:
                face(material, at(l, lo, depth), at(r, lo, depth), at(r, hi, depth), at(l, hi, depth))

        def trim(material, l, r, lo, hi, inner, outer):
            points = [at(l, lo, outer), at(r, lo, outer), at(r, lo, inner), at(l, lo, inner)]
            solid(material, [p[:2] for p in points], lo, hi)

        for floor, (low, high) in enumerate(zip(FLOORS, FLOORS[1:])):
            band = floor < 2
            count = max(2, round((length - 1.08) / (2.34 if band else 2.52)))
            pitch = (length - .92) / count
            width = min(pitch - .24, 1.95 if band else 1.40)
            sill, lintel = low + (.67 if band else 1.02), high - (.45 if band else .60)
            front, glass_depth = (-.27, -.54) if band else (.045, -.264)
            panel('Stone', 0, length, low, sill, front)
            panel('Stone', 0, length, lintel, high, front)
            edge = 0
            for bay in range(count):
                mid = .46+(bay+.5)*pitch
                l, r = mid-width/2, mid+width/2
                panel('Stone', edge, l, sill, lintel, front)
                edge = r
                face('Stone', at(l, sill, front), at(l, sill, glass_depth), at(l, lintel, glass_depth), at(l, lintel, front))
                face('Stone', at(r, sill, glass_depth), at(r, sill, front), at(r, lintel, front), at(r, lintel, glass_depth))
                face('Sill', at(l, sill, front), at(r, sill, front), at(r, sill, glass_depth), at(l, sill, glass_depth))
                face('Stone', at(l, lintel, glass_depth), at(r, lintel, glass_depth), at(r, lintel, front), at(l, lintel, front))
                tint = (bay*11+floor*7+side*13+wing_index*17) % 19
                panel('Glass subtle' if tint < 4 else 'Glass shadow' if tint > 14 else 'Glass', l, r, sill, lintel, glass_depth)
                for u in ([l+.026, mid, r-.026] if band else [l+.021, r-.021]):
                    trim('Frame', u-.024, u+.024, sill, lintel, glass_depth-.013, glass_depth+.048)
                trim('Frame', l, r, sill+(lintel-sill)*.24, sill+(lintel-sill)*.24+.054, glass_depth, glass_depth+.042)
                trim('Sill', l-.08, r+.08, sill-.062, sill-.011, glass_depth, front+.085)
            panel('Stone', edge, length, sill, lintel, front)
        cap = FLOORS[-1]
        trim('Sill', 0, length, .19, .34, -.42, .152)
        trim('Concrete', 0, length, cap-.21, cap+.50, -.24, .047)
        trim('Sill', -.06, length+.06, cap+.49, cap+.62, -.31, .125)
    box('Roof', x0+.04, x1-.04, v0+.04, v1-.04, FLOORS[-1]-.20, FLOORS[-1]-.10)
    mid = (x0+x1)/2
    inward = v1-6.9 if wing_index < 2 else v0+5.12
    box('Stone', mid-6.9, mid+6.9, inward-3.3, inward+3.3, FLOORS[-1]-.13, FLOORS[-1]+1.96)
    box('Sill', mid-7.02, mid+7.02, inward-3.44, inward+3.44, FLOORS[-1]+1.94, FLOORS[-1]+2.13)
    for k in range(5):
        x = mid-5.85+k*2.34
        box('Dark', x, x+1.25, inward-3.37, inward-3.28, FLOORS[-1]+.66, FLOORS[-1]+1.48)
        for bar in range(4):
            h = FLOORS[-1]+.718+bar*.165
            box('Steel', x, x+1.25, inward-3.39, inward-3.35, h, h+.033)


for i, bounds in enumerate(SITE['wings']):
    wing(bounds, i)

# The recessed glass spine connects the four staggered wings in the surveyed footprint.
box('Concrete', -15.79, 17.43, -.021, 24.70, -11.5, -.16)
box('Dark', -14.9, 17.13, 1.48, 23.83, -.18, 11.59)
box('Roof', -13.9, 16.0, .08, 24.62, 11.49, 11.63)
for v, side in [(0.0, -1), (24.68, 1)]:
    for row in range(6):
        floor = .20+row*1.85
        for bay in range(15):
            u = -15.4+bay*2.12
            if side < 0 and row < 2 and abs(u+1.06) < 4.20:
                continue
            color = 'Glass subtle' if (bay+2*row) % 7 in (0, 4) else 'Glass' if (bay+row) % 4 else 'Glass shadow'
            box(color, u+.063, u+2.086, v-.031, v+.031, floor+.04, floor+1.81)
            box('Frame', u-.026, u+.052, v-.083, v+.083, floor, floor+1.85)
        box('Frame', -15.55, 16.52, v-.092, v+.10, floor-.034, floor+.055)
box('Glass', -13.6, 15.7, 1.0, 12.95, 11.63, 11.69)
for u in range(-13, 16, 2):
    box('Frame', u-.045, u+.045, .9, 13.02, 11.66, 11.79)
for v in [1.03, 3.05, 5.19, 7.3, 9.45, 11.47, 12.96]:
    box('Frame', -13.66, 15.75, v-.038, v+.038, 11.66, 11.78)

# Entrance bridge and shallow vault, with individual ribs, columns and sliding glass leaves.
for u in [-3.48, 3.48]:
    for v in [-5.85, -2.57]:
        box('Steel', u-.108, u+.108, v-.105, v+.105, .02, 2.91)
        box('Sill', u-.164, u+.164, v-.16, v+.16, .015, .13)
    box('Steel', u-.084, u+.084, -6.07, .06, 2.78, 2.98)
    for v in [-5.76, -5.07, -4.38, -3.69, -3.0, -2.31, -1.62, -.93]:
        box('Steel', u-.032, u+.032, v-.024, v+.024, .10, 1.08)
    box('Steel', u-.034, u+.034, -6.02, -.92, 1.04, 1.10)
box('Steel', -3.50, 3.50, -6.11, -5.98, 2.748, 3.045)
box('Dark', -3.67, 3.67, .24, .55, .055, 3.02)
for i in range(6):
    u = -3.36+i*1.12
    box('Glass shadow' if i in (0, 5) else 'Glass', u+.034, u+1.077, -.032, .059, .095, 2.28)
    box('Glass subtle', u+.034, u+1.077, -.031, .049, 2.35, 2.71)
    box('Steel', u-.027, u+.035, -.095, .025, .055, 2.78)
    if 0 < i < 5:
        box('Steel', u+.86, u+.902, -.169, -.074, .82, 1.13)
box('Steel', -3.41, 3.41, -.102, .052, 2.25, 2.362)
box('Steel', -3.4, 3.4, -.094, .042, 2.71, 2.812)
box('Tactile', -2.35, 2.35, -1.16, -.62, .011, .026)


def arch(u):
    return 2.94 + 1.13 * cos(pi*u/7.27)


for i in range(30):
    l = -3.66+i*7.32/30
    r = l+7.32/30
    a, b = arch(l), arch(r)
    face('Canopy', (l, -6.22, a), (r, -6.22, b), (r, -.05, b), (l, -.05, a))
    for v in [-6.21, -4.85, -3.38, -1.86, -.052]:
        face('Steel', (l, v-.037, a+.034), (r, v-.037, b+.034), (r, v+.057, b+.034), (l, v+.057, a+.034))
        face('Steel', (l, v-.041, a-.114), (r, v-.041, b-.114), (r, v-.041, b+.034), (l, v-.041, a+.034))
    if i % 5 == 0:
        box('Steel', l-.024, l+.024, -6.2, -.03, a-.06, a+.018)

# Granite walkway and handrails beyond the first flight share the runtime's stair stationing.
porch = SITE['porch']
depth = (porch['inner']-porch['outer'])/porch['count']
for i in range(porch['count']):
    v = porch['outer']+i*depth
    h = -porch['rise']+(i+1)*porch['rise']/porch['count']
    box('Paving', porch['left'], porch['right'], v, v+depth+.007, h-.198, h)
    box('Joint', porch['left']+.08, porch['right']-.08, v+.045, v+.073, h+.001, h+.008)
box('Paving', porch['left'], porch['right'], porch['inner'], .09, -.20, 0)

# The timber pergolas are on the recessed rear terrace, below the main roofs.
box('Paving', -8.3, 11.76, 25.04, 40.21, 5.46, 5.68)
for x in [-5.15, 5.91]:
    box('Stone', x-2.55, x+2.55, 28.7, 32.69, 5.67, 5.98)
    for u in [x-2.31, x+2.31]:
        for v in [28.94, 32.46]:
            box('Wood', u-.09, u+.09, v-.09, v+.09, 5.96, 8.06)
    box('Wood', x-2.55, x+2.55, 28.64, 32.75, 7.96, 8.13)
    for slat in range(12):
        u = x-2.68+slat*.482
        box('Wood', u, u+.091, 28.37, 33.04, 8.12, 8.21)

for material, faces in surfaces.items():
    vertices, polygons = [], []
    for points in faces:
        polygons.append(tuple(range(len(vertices), len(vertices)+len(points))))
        vertices.extend(points)
    mesh = bpy.data.meshes.new(material)
    mesh.from_pydata(vertices, [], polygons)
    mesh.materials.append(materials[material])
    mesh.update()
    mesh.uv_layers.new(name='Metres')
    values = []
    for polygon in mesh.polygons:
        for i in polygon.loop_indices:
            x, y, z = mesh.vertices[mesh.loops[i].vertex_index].co
            u = y if abs(polygon.normal.x) > .64 else x
            v = y if abs(polygon.normal.z) > .64 else z
            values.extend([u / 2.55, v / 2.55])
    mesh.uv_layers['Metres'].uv.foreach_set('vector', values)
    bpy.context.collection.objects.link(bpy.data.objects.new(material, mesh))

bpy.ops.export_scene.gltf(filepath=sys.argv[sys.argv.index('--')+1], export_format='GLB',
                          export_image_format='JPEG', export_image_quality=86)
