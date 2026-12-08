"""Run Blender in background with -- <Poly Haven wood_floor_deck 1k JPEG directory>."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
MATERIALS = ROOT / 'public' / 'textures' / 'campus'
WOOD = Path(sys.argv[sys.argv.index('--') + 1])


def material(name, color, roughness, metal=0, diffuse=None, normals=None):
    finish = bpy.data.materials.new(name)
    finish.use_nodes = True
    nodes = finish.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    if diffuse:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(diffuse), check_existing=True)
        if diffuse.parent == WOOD:
            image.image.scale(768, 768)
        finish.node_tree.links.new(image.outputs['Color'], shader.inputs['Base Color'])
    if normals:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(normals), check_existing=True)
        image.image.colorspace_settings.name = 'Non-Color'
        if normals.parent == WOOD:
            image.image.scale(768, 768)
        normal = nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value = .65
        finish.node_tree.links.new(image.outputs['Color'], normal.inputs['Color'])
        finish.node_tree.links.new(normal.outputs['Normal'], shader.inputs['Normal'])
    return finish


def box(name, at, dimensions, finish, bevel=.012, slope=0, uv=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if uv:
        for face in obj.data.polygons:
            for index in face.loop_indices:
                x, y, z = obj.data.vertices[obj.data.loops[index].vertex_index].co
                obj.data.uv_layers.active.data[index].uv = (.50 + x * uv[0], uv[1] + (y + z) * uv[2])
    obj.rotation_euler.x = slope
    obj.data.materials.append(finish)
    if bevel:
        rounded = obj.modifiers.new('Rounded exposed edges', 'BEVEL')
        rounded.width = bevel
        rounded.segments = 2
        obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    return obj


def rod(name, a, b, radius, finish):
    start, end = Vector(a), Vector(b)
    delta = end - start
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=radius, depth=delta.length, location=(start + end) / 2)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
    obj.data.materials.append(finish)


def export(name):
    # Batch by material once so repeated seats can share a small number of primitives.
    by_finish = {}
    for obj in list(bpy.context.scene.objects):
        by_finish.setdefault(obj.data.materials[0].name, []).append(obj)
        bpy.context.view_layer.objects.active = obj
        for modifier in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
    for objects in by_finish.values():
        if len(objects) == 1:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.join()
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public' / 'models' / 'campus' / f'{name}.glb'),
                              export_format='GLB', export_image_format='JPEG', export_image_quality=82)
    bpy.ops.object.delete()


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
granite = material('Honed granite', (.24, .24, .22), .79, diffuse=MATERIALS / 'history-stone.webp',
                   normals=MATERIALS / 'history-stone-normal.webp')
joint = material('Recessed stone joint', (.077, .072, .063), .88)
steel = material('Powder coated steel', (.052, .060, .054), .50, .53)
fastener = material('Stainless fasteners', (.34, .36, .34), .33, .66)
timber = material('Oiled timber', (.18, .096, .042), .67, diffuse=WOOD / 'wood_floor_deck-Diffuse.jpg',
                  normals=WOOD / 'wood_floor_deck-nor_gl.jpg')

# Low rectangular seats with an exposed stone cap at Peace Plaza.
box('Granite base', (0, 0, .174), (1.64, .49, .383), granite, .032, uv=(.48, .51, .63))
box('Shadow joint', (0, 0, .359), (1.64, .475, .021), joint, .006)
box('Stone seat', (0, 0, .402), (1.76, .545, .085), granite, .018, uv=(.44, .28, .62))
export('plaza-bench')

# Armrests, bolts and slats remain actual geometry when viewed from walking distance.
for side in [-1, 1]:
    x = side * .70
    box('Anchor plate', (x, -.035, .018), (.23, .56, .036), steel, .009)
    box('Front leg', (x, -.206, .218), (.065, .075, .410), steel, .010, -.12)
    box('Inclined back support', (x, .223, .444), (.070, .077, .86), steel, .010, -.14)
    box('Seat rail', (x, .013, .388), (.071, .532, .061), steel)
    rod('Armrest post', (x, -.13, .398), (x, -.18, .653), .022, steel)
    rod('Armrest support', (x, -.18, .653), (x, .253, .647), .026, steel)
    box('Timber arm cap', (x, .026, .671), (.090, .46, .031), timber, .013, uv=(2.8, .43, .13))
    for y in [-.235, .183]:
        rod('Anchoring bolt', (x + .068, y, .024), (x + .068, y, .045), .013, fastener)
box('Cross beam', (0, .012, .350), (1.51, .055, .07), steel)
for i in range(5):
    y = -.205 + .102 * i
    box(f'Seat slat {i+1}', (0, y, .448), (1.86, .086, .063), timber, .009, uv=(.46, .18 + i * .13, .65))
    for x in [-.70, .70]:
        rod('Seat bolt', (x, y, .472), (x, y, .484), .012, fastener)
for i in range(4):
    z = .553 + .085 * i
    y = .185 + (z - .46) * math.tan(.14)
    box(f'Back slat {i+1}', (0, y, z), (1.86, .045, .072), timber, .009, -.14, uv=(.46, .24 + i * .15, .75))
    for x in [-.70, .70]:
        rod('Back bolt', (x, y - .028, z), (x, y - .020, z), .011, fastener)
export('timber-bench')
