"""Shared modelling kit for the Jukjeon campus Blender scripts.

A building script describes geometry in plan metres and leaves materials, UVs, contact shadows,
node names and the glTF export to this module:

    import campuskit as kit

    model = kit.Model()
    model.material('Brick', 'b9876a', .86, diffuse='dku-brick.webp', normal='dku-brick-normal.webp', uv=2.0)
    model.material('Glass', '3f4c49', .22, .3)
    with model.group('ExampleHall'):
        model.box('Brick', 0, 30, 0, 12, 0, 16)
        wall = model.facade((0, 0), (30, 0))          # outside is to the right of a -> b
        wall.window(4, 6.2, 1.0, 2.8, 'Brick', 'Glass')
    model.export(kit.output())

Coordinates are (u, v, h): u and v are the site's plan axes, as in the site JSON files under
src/market, and h is the height above the site datum. The exported glTF uses X = u, Y = h, Z = v,
so the runtime places a node with `surveyBasis(origin, axis).point(0, 0)` and `rotation.y = yaw`.
Outlines are counter-clockwise seen from above (u to the right, v up); faces are wound so that
their normals point out of the solid.

Run a script with `npm run campus:models -- <name>` (see scripts/campus-models.json), or directly with
`blender --background --factory-startup --python-exit-code 1 --python scripts/model-x.py -- out.glb`
or a Python that has the `bpy` module: `python scripts/model-x.py -- out.glb`.
"""

import json
import sys
from collections import defaultdict
from contextlib import contextmanager
from math import cos, hypot, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
TEXTURES = ROOT / 'public' / 'textures' / 'campus'
SITES = ROOT / 'src' / 'market'


def arguments():
    """Arguments after `--` on the command line (Blender keeps its own options before it)."""
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def output(default=None):
    """The output path: the first argument after `--`, or `default`."""
    rest = [arg for arg in arguments() if not arg.startswith('--')]
    if rest:
        return Path(rest[0])
    if default is None:
        raise SystemExit('Pass the output GLB path after `--`.')
    return Path(default)


def option(name, default=None):
    """A `--name value` option after `--`."""
    rest = arguments()
    flag = '--' + name
    return rest[rest.index(flag) + 1] if flag in rest and rest.index(flag) + 1 < len(rest) else default


def site(name):
    """Load a site JSON file from src/market, shared with the runtime placement and walking code."""
    return json.loads((SITES / name).read_text())


def linear(color):
    rgb = [int(color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in rgb)


class Basis:
    """A site frame like `surveyBasis` in campusLayout.ts: plan (u, v) <-> survey (x, z)."""

    def __init__(self, origin, axis):
        length = hypot(*axis)
        self.x, self.z = origin
        self.ux, self.uz = axis[0] / length, axis[1] / length

    def point(self, u, v):
        return self.x + self.ux * u - self.uz * v, self.z + self.uz * u + self.ux * v

    def project(self, x, z):
        dx, dz = x - self.x, z - self.z
        return dx * self.ux + dz * self.uz, -dx * self.uz + dz * self.ux


class Facade:
    """A vertical wall from plan point a to b. `out` measures metres outward (to the right of a -> b)."""

    def __init__(self, model, a, b):
        self.model = model
        self.a = a
        self.length = hypot(b[0] - a[0], b[1] - a[1])
        self.tu, self.tv = (b[0] - a[0]) / self.length, (b[1] - a[1]) / self.length

    def at(self, s, h, out=0.0):
        return (self.a[0] + self.tu * s + self.tv * out, self.a[1] + self.tv * s - self.tu * out, h)

    def plan(self, s, out=0.0):
        return self.at(s, 0, out)[:2]

    def panel(self, material, left, right, low, high, out=0.0):
        """A flat rectangle parallel to the wall, facing outward."""
        if right > left + 1e-4 and high > low + 1e-4:
            self.model.face(material, self.at(left, low, out), self.at(right, low, out),
                            self.at(right, high, out), self.at(left, high, out))

    def trim(self, material, left, right, low, high, back, front, top=True, bottom=False):
        """A box aligned with the wall, from `back` to `front` metres outward."""
        outline = [self.plan(left, back), self.plan(right, back), self.plan(right, front), self.plan(left, front)]
        # The wall's right-hand normal flips the outline, so restore counter-clockwise order.
        self.model.solid(material, outline[::-1], low, high, top=top, bottom=bottom)

    def reveal(self, material, left, right, low, high, depth, sill=None, head=None):
        """The four returns of an opening cut `depth` metres into the wall."""
        face = self.model.face
        face(material, self.at(left, low), self.at(left, low, -depth), self.at(left, high, -depth), self.at(left, high))
        face(material, self.at(right, low, -depth), self.at(right, low), self.at(right, high), self.at(right, high, -depth))
        face(sill or material, self.at(left, low), self.at(right, low), self.at(right, low, -depth), self.at(left, low, -depth))
        face(head or material, self.at(left, high, -depth), self.at(right, high, -depth), self.at(right, high), self.at(left, high))

    def wall_with_openings(self, material, low, high, openings, out=0.0, left=0.0, right=None):
        """Fill the wall between `low` and `high`, leaving rectangular holes [(l, r, lo, hi), ...]."""
        right = self.length if right is None else right
        holes = sorted((max(l, left), min(r, right), max(lo, low), min(hi, high)) for l, r, lo, hi in openings
                       if r > left and l < right and hi > low and lo < high)
        cuts = sorted({left, right, *[x for l, r, _, _ in holes for x in (l, r)]})
        for s0, s1 in zip(cuts, cuts[1:]):
            mid = (s0 + s1) / 2
            spans = sorted((lo, hi) for l, r, lo, hi in holes if l <= mid <= r)
            edge = low
            for lo, hi in spans:
                self.panel(material, s0, s1, edge, lo, out)
                edge = max(edge, hi)
            self.panel(material, s0, s1, edge, high, out)

    def frame_grid(self, material, left, right, low, high, columns, transoms, depth, size=.055, thickness=.07):
        """Mullions and transoms of a glazed opening whose glass sits `depth` metres behind the wall face."""
        back, front = -depth - .012, -depth + thickness
        for i in range(columns + 1):
            s = left + (right - left) * i / columns
            self.trim(material, s - size / 2, s + size / 2, low, high, back, front)
        for t in sorted({0.0, 1.0, *transoms}):
            h = low + (high - low) * t
            lo, hi = max(low, h - size / 2), min(high, h + size / 2)
            self.trim(material, left, right, lo, hi, back, front)

    def window(self, left, right, low, high, wall, glass, depth=.24, columns=2, transoms=(.72,),
               frame='Frame', sill='Sill', lintel=None, sill_depth=.06):
        """A glazed opening with returns, frame and a projecting sill. The caller leaves the hole in the wall."""
        self.reveal(wall, left, right, low, high, depth, sill=wall, head=lintel or wall)
        self.panel(glass, left, right, low, high, -depth)
        self.frame_grid(frame, left, right, low, high, columns, transoms, depth)
        if sill:
            self.trim(sill, left - .05, right + .05, low - .055, low + .005, -depth + .02, sill_depth)

    def curtain_wall(self, left, right, low, high, glass, frame, bays, row=1.32, depth=0.0, cap=.11, alternate=None):
        """Storey-height glazing with vertical caps every bay and transoms every `row` metres."""
        self.panel(glass, left, right, low, high, depth)
        for i in range(bays + 1):
            s = left + (right - left) * i / bays
            self.trim(frame, s - .045, s + .045, low, high, depth - .02, depth + cap)
        h, k = low, 0
        while h <= high + 1e-6:
            self.trim(frame, left, right, max(low, h - .032), min(high, h + .032), depth - .02, depth + cap * .7)
            if alternate and k % 3 == 1 and h + row <= high:
                for i in range(bays):
                    s = left + (right - left) * (i + .5) / bays
                    self.panel(alternate, s - (right - left) / bays / 2 + .05, s + (right - left) / bays / 2 - .05,
                               h + .04, h + row - .04, depth + .004)
            h += row
            k += 1


class Model:
    """Collects faces by node group and material, then exports one glTF with contact shadows."""

    def __init__(self):
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.object.delete(use_global=False)
        self.materials = {}
        self.uv_size = {}
        self.surfaces = defaultdict(lambda: defaultdict(list))
        self.occluders = []
        self.current = 'Model'

    def material(self, key, color, roughness, metal=0.0, diffuse=None, normal=None, alpha=1.0,
                 normal_strength=.5, uv=2.5, name=None, shadow=True):
        """Register a principled material. `uv` is the texture repeat in metres. `shadow=False` skips the
        contact-shadow bake for glass and other faces that should keep a flat tone."""
        mat = bpy.data.materials.new(name or key)
        if hasattr(mat, 'use_nodes') and not mat.node_tree:
            mat.use_nodes = True
        tree = mat.node_tree
        # By type: node names are translated when Blender's interface language is not English.
        shader = next(node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED')
        rgba = (*linear(color), 1)
        shader.inputs['Base Color'].default_value = rgba
        shader.inputs['Roughness'].default_value = roughness
        shader.inputs['Metallic'].default_value = metal
        shader.inputs['Alpha'].default_value = alpha
        mat.diffuse_color = rgba
        if alpha < 1:
            mat.surface_render_method = 'BLENDED'
        if diffuse:
            image = tree.nodes.new('ShaderNodeTexImage')
            image.image = bpy.data.images.load(str(TEXTURES / diffuse), check_existing=True)
            tree.links.new(image.outputs['Color'], shader.inputs['Base Color'])
        if normal:
            image = tree.nodes.new('ShaderNodeTexImage')
            image.image = bpy.data.images.load(str(TEXTURES / normal), check_existing=True)
            image.image.colorspace_settings.name = 'Non-Color'
            bump = tree.nodes.new('ShaderNodeNormalMap')
            bump.inputs['Strength'].default_value = normal_strength
            tree.links.new(image.outputs['Color'], bump.inputs['Color'])
            tree.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
        self.materials[key] = (mat, shadow)
        self.uv_size[key] = uv
        return key

    @contextmanager
    def group(self, name):
        """Put the faces created inside the block into a named node, for separate placement at runtime."""
        previous, self.current = self.current, name
        try:
            yield
        finally:
            self.current = previous

    def face(self, material, *points):
        if material not in self.materials:
            raise KeyError(f'Unknown material {material!r}; register it with Model.material first.')
        # Plan v becomes Blender -y, which glTF's Y-up conversion turns back into +Z = v.
        # The reflection reverses the winding, so the point order is reversed as well.
        self.surfaces[self.current][material].append([Vector((u, -v, h)) for u, v, h in reversed(points)])

    def occluder(self, *points, group=None):
        """A face that darkens the contact shadows of every node (or only of `group`) but is not exported,
        such as the ground."""
        self.occluders.append((group, [Vector((u, -v, h)) for u, v, h in reversed(points)]))

    def solid(self, material, outline, low, high, top=True, bottom=False, sides=True):
        """Extrude a counter-clockwise outline [(u, v), ...] from `low` to `high`."""
        lower = [(u, v, low) for u, v in outline]
        upper = [(u, v, high) for u, v in outline]
        if bottom:
            self.face(material, *reversed(lower))
        if top:
            self.face(material, *upper)
        if sides:
            for i in range(len(outline)):
                j = (i + 1) % len(outline)
                self.face(material, lower[i], lower[j], upper[j], upper[i])

    def box(self, material, u0, u1, v0, v1, low, high, top=True, bottom=False):
        self.solid(material, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], low, high, top=top, bottom=bottom)

    def cylinder(self, material, u, v, radius, low, high, sides=12, top=True):
        ring = [(u + radius * cos(2 * pi * i / sides), v + radius * sin(2 * pi * i / sides)) for i in range(sides)]
        self.solid(material, ring, low, high, top=top)

    def facade(self, a, b):
        return Facade(self, a, b)

    def vault(self, material, rib, u0, u1, v0, v1, rise, segments=10, rib_every=1.2, along='u', curb=None, curb_height=.35,
              low=0.0):
        """A barrel-vault rooflight over the rectangle, spanning the short direction, with ribs and a curb.
        `low` is the roof level the curb stands on."""
        length = (u1 - u0) if along == 'u' else (v1 - v0)
        span = (v1 - v0) if along == 'u' else (u1 - u0)
        base = low + curb_height

        def point(s, t, lift=0.0):
            angle = pi * t
            across = -cos(angle) * span / 2
            h = base + sin(angle) * rise + lift
            if along == 'u':
                return (u0 + s, (v0 + v1) / 2 + across, h)
            return ((u0 + u1) / 2 + across, v0 + s, h)

        if curb:
            self.box(curb, u0 - .12, u1 + .12, v0 - .12, v1 + .12, low, base)
        for k in range(segments):
            t0, t1 = k / segments, (k + 1) / segments
            a, b = (point(0, t0), point(0, t1)), (point(length, t0), point(length, t1))
            if along == 'u':
                self.face(material, a[0], b[0], b[1], a[1])
            else:
                self.face(material, b[0], a[0], a[1], b[1])
        for s in (0, length):
            ring = [point(s, k / segments) for k in range(segments + 1)]
            # The arch drawn from t = 0 to 1 faces -u (along u) or +v (along v); flip the other ends.
            if (s == 0) != (along == 'u'):
                self.face(material, *reversed(ring))
            else:
                self.face(material, *ring)
        count = max(2, round(length / rib_every))
        for i in range(count + 1):
            s = length * i / count
            for k in range(segments):
                t0, t1 = k / segments, (k + 1) / segments
                p0, p1 = point(s, t0, .045), point(s, t1, .045)
                if along == 'u':
                    q0, q1 = (p0[0] - .03, p0[1], p0[2]), (p1[0] - .03, p1[1], p1[2])
                    r0, r1 = (p0[0] + .03, p0[1], p0[2]), (p1[0] + .03, p1[1], p1[2])
                else:
                    q0, q1 = (p0[0], p0[1] + .03, p0[2]), (p1[0], p1[1] + .03, p1[2])
                    r0, r1 = (p0[0], p0[1] - .03, p0[2]), (p1[0], p1[1] - .03, p1[2])
                self.face(rib, q0, r0, r1, q1)

    # Export -------------------------------------------------------------------------------------

    def _uv(self, key, point, normal):
        size = self.uv_size[key]
        u = point.y if abs(normal.x) > .65 else point.x
        v = point.y if abs(normal.z) > .65 else point.z
        return u / size, v / size

    @staticmethod
    def _split(points, cell):
        """Cut a quad longer than `cell` metres into a grid, so that per-corner contact shadows stay local."""
        if len(points) != 4 or not cell:
            return [points]
        a, b, c, d = points
        nu = max(1, round(max((b - a).length, (c - d).length) / cell))
        nv = max(1, round(max((d - a).length, (c - b).length) / cell))
        if nu == 1 and nv == 1:
            return [points]

        def at(i, j):
            s, t = i / nu, j / nv
            return a.lerp(b, s).lerp(d.lerp(c, s), t)
        return [[at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] for i in range(nu) for j in range(nv)]

    def export(self, path, shadows=True, ray_length=2.6, rays=12, strength=.55, image_quality=86, cell=2.5,
               bottom_origins=False):
        """Write the GLB. Contact shadows are baked per face corner into COLOR_0 (multiplied by the runtime).
        Quads longer than `cell` metres are subdivided first so the shading does not smear across big faces.
        `bottom_origins` puts the origin of every mesh object at the bottom centre of its bounding box (the node
        origins stay where the script drew them)."""
        if shadows and cell:
            for by_material in self.surfaces.values():
                for key, faces in by_material.items():
                    by_material[key] = [piece for points in faces for piece in self._split(points, cell)]
        directions = []
        for i in range(rays):
            angle, z = i * 2.39996323, (i + .5) / rays
            r = sqrt(1 - z * z)
            directions.append((r * cos(angle), r * sin(angle), z))
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        for group, by_material in self.surfaces.items():
            empty = bpy.data.objects.new(group, None)
            bpy.context.collection.objects.link(empty)
            vertices, polygons = [], []
            occluders = [points for owner, points in self.occluders if owner in (None, group)]
            for faces in [*by_material.values(), occluders]:
                for points in faces:
                    polygons.append(tuple(range(len(vertices), len(vertices) + len(points))))
                    vertices.extend(points)
            bvh = BVHTree.FromPolygons(vertices, polygons) if shadows else None

            def contact(point, normal, center):
                tangent = normal.cross(Vector((0, 0, 1)) if abs(normal.z) < .94 else Vector((0, 1, 0))).normalized()
                bitangent = normal.cross(tangent)
                origin = point.lerp(center, .03) + normal * .02
                hit = 0.0
                for x, y, z in directions:
                    distance = bvh.ray_cast(origin, tangent * x + bitangent * y + normal * z, ray_length)[3]
                    if distance is not None:
                        hit += (1 - distance / ray_length) ** 1.45
                return max(.42, 1 - strength * hit / len(directions))

            for key, faces in by_material.items():
                mat, shade = self.materials[key]
                verts, polys = [], []
                for points in faces:
                    polys.append(tuple(range(len(verts), len(verts) + len(points))))
                    verts.extend(points)
                mesh = bpy.data.meshes.new(f'{group} {key}')
                mesh.from_pydata(verts, [], polys)
                mesh.materials.append(mat)
                mesh.update()
                mesh.uv_layers.new(name='Metres')
                mesh.color_attributes.new(name='Contact shadow', type='FLOAT_COLOR', domain='CORNER')
                uvs = [0.0] * (len(mesh.loops) * 2)
                colors = [1.0] * (len(mesh.loops) * 4)
                for polygon in mesh.polygons:
                    normal = polygon.normal
                    for index in polygon.loop_indices:
                        point = mesh.vertices[mesh.loops[index].vertex_index].co
                        uvs[index * 2:index * 2 + 2] = self._uv(key, point, normal)
                        if shadows and shade:
                            ao = contact(point, normal, polygon.center)
                            colors[index * 4:index * 4 + 3] = (ao, ao, ao)
                mesh.uv_layers['Metres'].uv.foreach_set('vector', uvs)
                mesh.color_attributes['Contact shadow'].data.foreach_set('color', colors)
                obj = bpy.data.objects.new(f'{group} {key}', mesh)
                bpy.context.collection.objects.link(obj)
                obj.parent = empty
                if bottom_origins:
                    low = Vector([min(v.co[i] for v in mesh.vertices) for i in range(3)])
                    high = Vector([max(v.co[i] for v in mesh.vertices) for i in range(3)])
                    origin = Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z))
                    for vertex in mesh.vertices:
                        vertex.co -= origin
                    obj.location = origin
        bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_image_format='JPEG',
                                  export_image_quality=image_quality, export_vertex_color='ACTIVE')
        triangles = sum(sum(len(p) - 2 for p in faces) for by_material in self.surfaces.values() for faces in by_material.values())
        print(f'campuskit: wrote {path} with {len(self.surfaces)} node(s) and {triangles} triangles')
