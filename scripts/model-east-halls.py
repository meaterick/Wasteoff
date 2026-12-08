"""Model 인문관·상경관·사범관, the comb of three academic halls on the hillside east of the parking road.

src/market/eastHallsSite.json holds the plans, measured on Esri World Imagery and checked against photographs:
a six-storey wing in pale tan brick ends on the road at a diamond stair turret under a grey pyramid roof with a
glazed lantern; a glazed core banded in white joins it to the east part, which stands one storey higher and is cut
into the hill; low blocks with an arcade, stepped roof terraces or roof gardens face the courtyards, and narrow
service blocks line the cutting behind. The facades follow the photographs: brick pilasters between bays, square
windows in light stone surrounds with dark green glass, plain parapets with pale copings and a granite base course.
인문관's courtyard is a plaza level with its arcade (photo 0_DankookU_3): light granite squares set diagonally in
red brick bands, a white wall curving from the steps down to the road round to the wing, and two timber pavilions.
The paving runs on over the roof of 상경관's one-storey podium, which is open to the plaza and planted on the west.

Every hall is one node (Inmun, Sanggyeong, Sabeom) whose origin is the bottom centre of its bounding box, at the
foot of its walls, `storeys.foot` below the hall datum. The site file records that point as the hall's origin
and the build checks it. Walls hidden by a neighbouring mass, in the same hall or the next one, are left out.

The halls stand in the hillside: the ground is the survey elevation graded at the doors, lawns, courts, the plaza
and its steps as campusLayout.ts grades it (the `grading`, `pads` and `caps` of the site file). Windows that the ground would
cover are left out, and the contact shadows are baked against that ground.

    npm run campus:models -- east-halls

`--preview` after the output path skips the contact-shadow bake and the origin check, for quick looks in Blender.
"""
import math
import sys
from math import hypot, sqrt
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import campuskit as kit  # noqa: E402

site = kit.site('eastHallsSite.json')
storeys = site['storeys']
GROUND, UPPER, PARAPET, FOOT = storeys['ground'], storeys['upper'], storeys['parapet'], storeys['foot']
BASE = .45      # top of the granite base course above a ground floor
DOOR = 2.7
BAND = 1.6      # white band at the top of a glazed core
TERRACE = .55   # solid parapet of a roof terrace, under its railing
LANTERN = .55   # the turret's glazed lantern, as a share of its roof's width
PREVIEW = '--preview' in kit.arguments()


class HallModel(kit.Model):
    """Faces are drawn in survey metres (x east, z north, h above the hall datum) and shifted into the node frame
    of the hall being drawn, whose origin is the bottom centre of the hall."""
    shift = (0.0, 0.0, 0.0)

    def face(self, material, *points):
        dx, dz, dh = self.shift
        super().face(material, *[(x - dx, z - dz, h - dh) for x, z, h in points])

    def occluder(self, *points):
        dx, dz, dh = self.shift
        super().occluder(*[(x - dx, z - dz, h - dh) for x, z, h in points], group=self.current)


model = HallModel()
M = model.material
M('Brick', 'ffffff', .88, diffuse='east-brick.webp', normal='dku-brick-normal.webp', normal_strength=.6, uv=2.0)
M('Stone', 'e3ddd0', .62)
M('Plinth', '9d988e', .82, normal='history-stone-normal.webp', uv=2.4)
M('Coping', 'ddd8cc', .68)
M('Frame', 'd6dad5', .42, .3)
M('Glass', '3d5a4e', .1, .38, shadow=False)
M('Glass dark', '2f4940', .12, .36, shadow=False)
M('Glass light', '5e7c6e', .2, .22, shadow=False)
M('Curtain', '48695e', .08, .42, shadow=False)
M('Band', 'efefea', .5)
M('Render', 'e6e3da', .8)
M('Roof', 'a9a59b', .93)
M('Deck', 'ffffff', .86, diffuse='plaza-granite.webp', uv=2.4)
M('Turret roof', 'b5b9b9', .42, .45)
M('Skylight', '9dbfbb', .1, .4, shadow=False)
M('Plant', 'c4c6c0', .48, .35)
M('Plant dark', '3a3e3d', .6, .3)
M('Steel', '6e7471', .44, .55)
M('Louvre', '5b625f', .5, .42)
M('Railing', 'eaeae5', .45, .3)
M('Canopy', 'd8d9d3', .45, .28)
M('Planting', '5f7b47', .95)
M('Shrub', '46633a', .95)
M('Paver red', '8f4d3f', .88)
M('Timber', '56422f', .78)
M('Pavilion roof', '464b4d', .62, .2)

TINTS = ('Glass', 'Glass', 'Glass dark', 'Glass', 'Glass light', 'Glass', 'Glass dark', 'Glass')
counter = [0]


# --- The ground --------------------------------------------------------------------------------------------

elevation = kit.site('campusSurvey.json')['elevation']
GRID, ORIGIN_ALTITUDE = elevation['campus'], elevation['originAltitude']
GRADING = site['grading']
DROP = .37      # campusTerrain.ts draws the ground this far below campusHeight


def sample_grid(grid, x, z):
    """Bilinear sample of a survey elevation grid, as sampleGrid in campusLayout.ts."""
    step, cols, samples = grid['step'], grid['cols'], grid['samples']
    rows = len(samples) // cols
    gc = max(0.0, min(cols - 1, (x - grid['left']) / step))
    gr = max(0.0, min(rows - 1, (z - grid['back']) / step))
    c, r = min(cols - 2, int(gc)), min(rows - 2, int(gr))
    dx, dz = gc - c, gr - r
    i = r * cols + c
    near = samples[i] * (1 - dx) + samples[i + 1] * dx
    far = samples[i + cols] * (1 - dx) + samples[i + cols + 1] * dx
    return near * (1 - dz) + far * dz


def rect_distance(x, z, r):
    x0, x1, z0, z1 = r
    return hypot(max(x0 - x, 0, x - x1), max(z0 - z, 0, z - z1))


def smooth(t):
    return t * t * (3 - 2 * t)


def extent(outline):
    xs, zs = [x for x, _ in outline], [z for _, z in outline]
    return min(xs), max(xs), min(zs), max(zs)


def segment_distance(x, z, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dz * dz
    t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / length)) if length else 0.0
    return hypot(x - a[0] - t * dx, z - a[1] - t * dz)


def edge_distance(x, z, outline):
    return min(segment_distance(x, z, a, b) for a, b in zip(outline, outline[1:] + outline[:1]))


def pad_grade(pad):
    """(distance(x, z), level(x)) of a pad over a rect or an outline, as padGrade in campusLayout.ts. A level
    [west, east] ramps along x across the pad, as on a flight of steps."""
    outline, level = pad.get('outline'), pad['level']
    left, right, _, _ = extent(outline or [(pad['rect'][0], pad['rect'][2]), (pad['rect'][1], pad['rect'][3])])
    if isinstance(level, list):
        def level_at(x, a=level[0], b=level[1]):
            return a + (b - a) * min(1.0, max(0.0, (x - left) / (right - left)))
    else:
        def level_at(x, value=level):
            return value
    if outline:
        return (lambda x, z: 0.0 if inside(x, z, outline) else edge_distance(x, z, outline)), level_at
    return (lambda x, z, r=pad['rect']: rect_distance(x, z, r)), level_at


def grades(hall):
    """[(distance(x, z), level(x))] of the hall's pads: one round pad in front of every door, then its own pads."""
    reach, radius = GRADING['door']['reach'], GRADING['door']['radius']
    pads = []
    for door in hall['entrances'].values():
        cx, cz = door['at'][0] + door['out'][0] * reach, door['at'][1] + door['out'][1] * reach
        pads.append((lambda x, z, cx=cx, cz=cz: max(0.0, hypot(x - cx, z - cz) - radius),
                     lambda x, value=door['level']: value))
    return pads + [pad_grade(pad) for pad in hall['pads']]


GRADES = [(hall, extent(hall['outline']), grades(hall), [pad_grade(cap) for cap in hall['caps']])
          for hall in site['halls']]


def ground(x, z):
    """campusHeight near the halls, metres above the map datum: the survey elevation graded as campusLayout.ts
    grades it. A pad cuts fully and fills at most `fill`, blending back over `blend`; a cap only lowers."""
    altitude = sample_grid(GRID, x, z)
    for hall, (left, right, back, front), pads, _ in GRADES:
        if x < left - 12 or x > right + 12 or z < back - 12 or z > front + 12:
            continue
        weight = total = reach = 0.0
        for distance, level in pads:
            d = distance(x, z)
            if d >= GRADING['blend']:
                continue
            near = smooth(1 - d / GRADING['blend'])
            share = near / max(d, .05) ** 2
            weight += share
            total += share * level(x)
            reach = max(reach, near)
        if weight:
            floor = hall['datum'] + total / weight + ORIGIN_ALTITUDE - .12
            goal = floor if altitude > floor else min(floor, altitude + GRADING['fill'])
            altitude += (goal - altitude) * reach
    for hall, (left, right, back, front), _, caps in GRADES:
        if x < left - 4 or x > right + 4 or z < back - 4 or z > front + 4:
            continue
        for distance, level in caps:
            d = distance(x, z)
            limit = hall['datum'] + level(x) + ORIGIN_ALTITUDE
            if d < GRADING['capBlend'] and altitude > limit:
                altitude += (limit - altitude) * smooth(1 - d / GRADING['capBlend'])
    return altitude - ORIGIN_ALTITUDE


def underground(face, left, right, low, datum):
    """Whether the ground as the terrain draws it reaches the sill of a window from left to right on the face."""
    return any(ground(*face.plan(s, .8)) - DROP - datum > low - .25 for s in (left, (left + right) / 2, right))


# --- Plan helpers ------------------------------------------------------------------------------------------

def rect(r):
    x0, x1, z0, z1 = r
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def diamond(turret, grow=0.0):
    """The turret's square plan turned 45 degrees, counter-clockwise from the east corner."""
    cx, cz = turret['centre']
    d = turret['side'] / sqrt(2) + grow * sqrt(2)
    return [(cx + d, cz), (cx, cz + d), (cx - d, cz), (cx, cz - d)]


def levels(mass):
    """Floor levels of a brick mass above the hall datum."""
    return [mass['base']] + [mass['base'] + GROUND + UPPER * k for k in range(mass['floors'] - 1)]


def roof(mass):
    """The roof level of a brick mass, or the `deck` it is paved at when it lies under a plaza."""
    return mass.get('deck', mass['base'] + GROUND + UPPER * (mass['floors'] - 1))


def walked(mass):
    """Whether people go out on the roof: a terrace, a roof garden or a plaza, behind a low parapet and a railing."""
    return mass.get('roof') in ('terrace', 'garden', 'plaza')


def wall_top(mass):
    """Top of the solid wall: the parapet, a terrace's low parapet, or a glazed core's band."""
    if mass['kind'] == 'glass':
        return mass['top']
    return roof(mass) + (TERRACE if walked(mass) else PARAPET)


def inside(x, z, outline):
    hit = False
    for (x0, z0), (x1, z1) in zip(outline, outline[1:] + outline[:1]):
        if (z0 > z) != (z1 > z) and x < x0 + (z - z0) * (x1 - x0) / (z1 - z0):
            hit = not hit
    return hit


def subtract(s0, s1, cuts):
    """The pieces of [s0, s1] outside the intervals in `cuts`."""
    pieces, start = [], s0
    for c0, c1 in sorted(cuts):
        if c1 <= start or c0 >= s1:
            continue
        if c0 > start:
            pieces.append((start, c0))
        start = max(start, c1)
    if start < s1:
        pieces.append((start, s1))
    return pieces


# Every solid of the three halls, in metres above the map datum, to find the walls they hide. A brick mass is solid
# to its roof (above it the parapet is only a rim), or to its parapet for a neighbour that shares its roof level.
solids = []
for hall in site['halls']:
    for mass in hall['masses']:
        brick = mass['kind'] != 'glass'
        solids.append({'key': (hall['node'], mass['name']), 'outline': mass['outline'],
                       'roof': hall['datum'] + (roof(mass) if brick else mass['top']),
                       'top': hall['datum'] + wall_top(mass), 'brick': brick})
    turret = hall['turret']
    solids.append({'key': (hall['node'], 'turret'), 'outline': diamond(turret), 'brick': False,
                   'roof': hall['datum'] + turret['eaves'], 'top': hall['datum'] + turret['eaves']})
    if 'penthouse' in hall:
        pent = hall['penthouse']
        solids.append({'key': (hall['node'], 'penthouse'), 'outline': rect(pent['rect']), 'brick': False,
                       'roof': hall['datum'] + pent['top'], 'top': hall['datum'] + pent['top'] + .1})


def hidden(a, b, key, datum, own_roof=None):
    """[[s0, s1, h]] along the wall a -> b: below h (metres above the hall datum) the wall is hidden by the solids
    beyond it, in this hall or the next. h is -inf where nothing stands against the wall."""
    length = hypot(b[0] - a[0], b[1] - a[1])
    tx, tz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    ox, oz = a[0] + tz * .03, a[1] - tx * .03  # 3 cm outside the wall
    cuts = {0.0, length}
    for solid in solids:
        if solid['key'] == key:
            continue
        outline = solid['outline']
        for (x0, z0), (x1, z1) in zip(outline, outline[1:] + outline[:1]):
            ex, ez = x1 - x0, z1 - z0
            det = tx * ez - tz * ex
            if abs(det) < 1e-9:
                continue
            dx, dz = x0 - ox, z0 - oz
            s, w = (dx * ez - dz * ex) / det, (dx * tz - dz * tx) / det
            if 0 < s < length and -1e-9 <= w <= 1 + 1e-9:
                cuts.add(s)
    spans = []
    cuts = sorted(cuts)
    for s0, s1 in zip(cuts, cuts[1:]):
        if s1 - s0 < 1e-4:
            continue
        x, z = ox + tx * (s0 + s1) / 2, oz + tz * (s0 + s1) / 2
        h = -1e9
        for solid in solids:
            if solid['key'] != key and inside(x, z, solid['outline']):
                level = solid['roof']
                if solid['brick'] and own_roof is not None and abs(solid['roof'] - datum - own_roof) < .01:
                    level = solid['top']
                h = max(h, level - datum)
        if spans and abs(spans[-1][2] - h) < 1e-6:
            spans[-1][1] = s1
        else:
            spans.append([s0, s1, h])
    return spans


def cover(spans, s0, s1):
    return max((h for a, b, h in spans if b > s0 + 1e-6 and a < s1 - 1e-6), default=-1e9)


def doors_on(hall, a, b, width):
    """Entrances of the hall that open in the wall a -> b: [(s, width, level)]."""
    length = hypot(b[0] - a[0], b[1] - a[1])
    tx, tz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    found = []
    for door in hall['entrances'].values():
        x, z = door['at']
        s = (x - a[0]) * tx + (z - a[1]) * tz
        off = (x - a[0]) * tz - (z - a[1]) * tx
        if abs(off) < .05 and 0 < s < length and door['out'][0] * tz - door['out'][1] * tx > .9:
            found.append((s, door.get('width', width), door['level']))
    return found


def facing(a, b):
    length = hypot(b[0] - a[0], b[1] - a[1])
    nx, nz = (b[1] - a[1]) / length, -(b[0] - a[0]) / length
    return 'east' if nx > .7 else 'west' if nx < -.7 else 'north' if nz > .7 else 'south' if nz < -.7 else ''


# --- Facade parts --------------------------------------------------------------------------------------------

def window(face, left, right, low, high):
    """A square window in a light stone surround with dark green glass."""
    counter[0] += 1
    tint = TINTS[(counter[0] * 5 + counter[0] // 7) % len(TINTS)]
    face.window(left, right, low, high, 'Brick', tint, depth=.2, columns=2 if right - left > 1.4 else 1,
                transoms=(.68,), frame='Frame', sill='Stone', sill_depth=.08)
    face.trim('Stone', left - .14, left, low + .005, high, -.01, .045, top=False)
    face.trim('Stone', right, right + .14, low + .005, high, -.01, .045, top=False)
    face.trim('Stone', left - .14, right + .14, high, high + .16, -.01, .05)


def door(face, centre, width, level, depth=.3, canopy=1.8):
    """A glazed entrance in a reveal, with a landing and a flat canopy."""
    left, right = centre - width / 2, centre + width / 2
    face.reveal('Coping', left, right, level, level + DOOR, depth, sill='Deck', head='Coping')
    face.panel('Glass dark', left, right, level, level + DOOR, -depth)
    face.frame_grid('Frame', left, right, level, level + DOOR, max(2, round(width / .9)), (.8,), depth, size=.07)
    landing(face, centre, width, level, canopy, -depth)


def landing(face, centre, width, level, canopy, back):
    left, right = centre - width / 2, centre + width / 2
    face.trim('Deck', left - 1.2, right + 1.2, level - .5, level, back, canopy + .4)
    face.trim('Canopy', left - .8, right + .8, level + DOOR + .45, level + DOOR + .7, .02, canopy, bottom=True)
    face.trim('Steel', left - .8, right + .8, level + DOOR + .38, level + DOOR + .45, canopy - .08, canopy)


def railing(face, s0, s1, level):
    """A white steel railing on a terrace parapet."""
    face.trim('Railing', s0, s1, level + .98, level + 1.04, -.17, -.1)
    face.trim('Railing', s0, s1, level + .1, level + .14, -.16, -.11)
    count = max(1, round((s1 - s0) / 1.4))
    for i in range(count + 1):
        s = s0 + (s1 - s0) * i / count
        face.trim('Railing', max(s0, s - .025), min(s1, s + .025), level, level + .98, -.16, -.11, top=False)


def bays(length, size):
    count = max(1, round(length / size))
    step = length / count
    return step, [step * (i + .5) for i in range(count)], [step * i for i in range(1, count)]


def columns_for(step, centres):
    """Window columns [(centre, width)]: two windows in a full bay, one in a narrow bay, none in a sliver."""
    if step >= 4.6:
        width = min(1.9, step / 2 - .95)
        return [(c + side * step / 4, width) for c in centres for side in (-1, 1)]
    if step >= 2.6:
        return [(c, min(1.9, step - 1.2)) for c in centres]
    return []


def arcade(face, ground, foot):
    """An open ground-floor arcade: square brick piers on the face, a glazed shopfront 2.4 m behind them."""
    length, depth, head = face.length, 2.4, ground + GROUND - .55
    count = max(2, round(length / 4.6))
    for i in range(count + 1):
        centre = min(max(length * i / count, .45), length - .45)
        back = -depth if i in (0, count) else -.9
        face.trim('Brick', centre - .45, centre + .45, ground + BASE, head, back, 0, top=False)
        face.trim('Plinth', centre - .48, centre + .48, foot, ground + BASE, back - .01, .03)
    face.trim('Render', 0, length, head, head + .1, -depth, -.02, top=False, bottom=True)
    face.trim('Deck', .9, length - .9, ground - .3, ground, -depth, -.05)
    shop = model.facade(face.plan(0, -depth), face.plan(length, -depth))
    shop.curtain_wall(.9, length - .9, ground, head, 'Glass dark', 'Frame', max(1, round((length - 1.8) / 1.6)), row=50,
                      cap=.07)
    shop.trim('Frame', .9, length - .9, head - .12, head, -.02, .08)


def brick_face(hall, mass, a, b):
    """A brick wall of a mass from plan point a to b (outside on the right): windows on every floor where the wall
    is clear of the neighbours, pilasters between bays, a granite base course, doors, and a parapet with a coping
    (a low parapet with a railing on a roof terrace)."""
    key = (hall['node'], mass['name'])
    # A wall `open` to a plaza at its deck level stops at the deck, without a parapet.
    opened = mass.get('open') == facing(a, b)
    floors, roof_level = levels(mass), roof(mass)
    top_level = roof_level if opened else wall_top(mass)
    face = model.facade(a, b)
    length = face.length
    spans = hidden(a, b, key, hall['datum'], roof_level)
    if all(h >= top_level - 1e-6 for _, _, h in spans):
        return
    service = mass['kind'] == 'service'
    terrace = walked(mass) and not opened
    open_arcade = mass.get('arcade') == facing(a, b)
    ground, foot = floors[0], floors[0] + FOOT
    step, centres, lines = bays(length, 4.2 if service else 6.0)
    columns = [(c, 1.0) for c in centres] if service and length > 2.2 else [] if service else columns_for(step, centres)
    doors = doors_on(hall, a, b, 2.4)
    windows = []
    for k, level in enumerate(floors):
        if open_arcade and k == 0:
            continue
        if service:
            low, high = level + 1.4, level + 2.6
        else:
            low, high = (level + 1.0, level + 2.9) if k == 0 else (level + .95, level + 2.75)
        for centre, width in columns:
            left, right = centre - width / 2, centre + width / 2
            if left < .5 or right > length - .5 or cover(spans, left - .3, right + .3) > low - .3:
                continue
            if any(lv == level and abs(centre - s) < (width + w) / 2 + .5 for s, w, lv in doors):
                continue
            if underground(face, left, right, low, hall['datum']):
                continue
            windows.append((left, right, low, high))
    holes = windows + [(s - w / 2, s + w / 2, lv, lv + DOOR) for s, w, lv in doors]
    landings = [(s - w / 2 - 1.2, s + w / 2 + 1.2) for s, w, _ in doors]
    start = ground + GROUND - .55 if open_arcade else ground + BASE
    for s0, s1, h in spans:
        if h >= top_level - 1e-6:
            continue
        face.wall_with_openings('Brick', max(h, start), roof_level, holes, left=s0, right=s1)
        if h < ground + BASE and not open_arcade:
            for p0, p1 in subtract(s0, s1, landings):
                face.trim('Plinth', p0, p1, max(h, foot), ground + BASE, -.02, .05)
        if opened:
            continue
        face.trim('Brick', s0, s1, max(h, roof_level), top_level, -.3, 0, top=False)
        e0, e1 = (.05 if s0 < 1e-6 else 0), (.05 if s1 > length - 1e-6 else 0)
        face.trim('Coping', s0 - e0, s1 + e1, top_level, top_level + .1, -.36, .05)
        if terrace:
            railing(face, s0 + .1, s1 - .1, top_level + .1)
    if open_arcade:
        arcade(face, ground, foot)
    for left, right, low, high in windows:
        window(face, left, right, low, high)
    for s, w, level in doors:
        door(face, s, w, level)
    if service:
        return
    for s in lines:
        low = max(cover(spans, s - .45, s + .45), (ground + GROUND - .55) if open_arcade else ground + BASE)
        if low >= top_level - .5 or any(d0 - .4 < s < d1 + .4 for d0, d1 in landings):
            continue
        face.trim('Brick', s - .36, s + .36, low, top_level, 0, .18)
        if low <= ground + BASE:
            face.trim('Plinth', s - .39, s + .39, max(cover(spans, s - .45, s + .45), foot), ground + BASE, 0, .22)


def brick_mass(hall, mass):
    outline = mass['outline']
    for i in range(len(outline)):
        brick_face(hall, mass, outline[i], outline[(i + 1) % len(outline)])
    level = roof(mass)
    if mass.get('roof') == 'plaza':
        holes = [mass['planting']] if 'planting' in mass else []
        paving(outline, level, holes)
        for x0, x1, z0, z1 in holes:
            bed(x0, x1, z0, z1, level, 11)
        return
    model.face('Deck' if mass.get('roof') == 'terrace' else 'Roof', *[(x, z, level) for x, z in outline])
    if mass.get('roof') == 'garden':
        garden(mass, level)


def glass_mass(hall, mass):
    """A glazed core: curtain walls with white bands at the floors, a deep white band at the top and doors."""
    key = (hall['node'], mass['name'])
    base, top_level = mass['base'], mass['top']
    band = top_level - BAND
    floors = [base + GROUND + UPPER * k for k in range(9) if base + GROUND + UPPER * k < band - .5]
    outline = mass['outline']
    for i in range(len(outline)):
        a, b = outline[i], outline[(i + 1) % len(outline)]
        face = model.facade(a, b)
        length = face.length
        spans = hidden(a, b, key, hall['datum'])
        doors = doors_on(hall, a, b, 2.4)
        landings = [(s - w / 2 - 1.2, s + w / 2 + 1.2) for s, w, _ in doors]
        for s0, s1, h in spans:
            if h >= top_level - 1e-6:
                continue
            low = max(h, base + .3)
            if h < base + .3:
                for p0, p1 in subtract(s0, s1, landings):
                    face.trim('Plinth', p0, p1, max(h, base + FOOT), base + .3, -.02, .05)
            if low < band:
                face.curtain_wall(s0, s1, low, band, 'Curtain', 'Frame', max(1, round((s1 - s0) / 1.5)), row=50, cap=.07)
                for level in floors:
                    if level - .4 > low:
                        face.trim('Band', s0, s1, level - .4, level + .2, -.02, .1)
            e0, e1 = (.12 if s0 < 1e-6 else 0), (.12 if s1 > length - 1e-6 else 0)
            face.trim('Band', s0 - e0, s1 + e1, max(h, band), top_level, -.3, .12, top=False)
            face.trim('Coping', s0 - e0, s1 + e1, top_level, top_level + .1, -.38, .14)
        for s, w, level in doors:
            face.panel('Glass dark', s - w / 2, s + w / 2, level, level + DOOR, .09)
            face.frame_grid('Frame', s - w / 2, s + w / 2, level, level + DOOR, 2, (.8,), -.09, size=.07)
            landing(face, s, w, level, 2.0, .02)
    model.face('Roof', *[(x, z, top_level) for x, z in outline])


def turret(hall):
    """The diamond stair turret on the road (photo 0_DankookU_3): brick with glazing wrapping its north and south
    corners, a narrow slot near the west corner on either face, an entrance on the north-west face, a stone cornice,
    and a grey pyramid roof whose top is a glazed lantern."""
    key = (hall['node'], 'turret')
    t = hall['turret']
    eaves = t['eaves']
    corners = diamond(t)
    glass_low, glass_high = 1.2, eaves - 1.5
    rows = max(1, round((glass_high - glass_low) / UPPER))
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        face = model.facade(a, b)
        length = face.length
        spans = hidden(a, b, key, hall['datum'])
        if all(h >= eaves - 1e-6 for _, _, h in spans):
            continue
        side = ('NE', 'NW', 'SW', 'SE')[i]
        # The north and south corners are glazed on both faces; the faces run E-N, N-W, W-S and S-E.
        corner = {'NE': (length - 1.9, length), 'NW': (0, 1.9), 'SW': (length - 1.9, length), 'SE': (0, 1.9)}[side]
        slot = {'NW': (length - 1.4, length - .4), 'SW': (.4, 1.4)}.get(side)
        doors = doors_on(hall, a, b, 2.0)
        holes = [(s - w / 2, s + w / 2, lv, lv + DOOR) for s, w, lv in doors] + [(*corner, glass_low, glass_high)]
        if slot:
            holes.append((*slot, glass_low, glass_high))
        landings = [(s - w / 2 - 1.2, s + w / 2 + 1.2) for s, w, _ in doors]
        for s0, s1, h in spans:
            if h >= eaves - 1e-6:
                continue
            face.wall_with_openings('Brick', max(h, BASE), eaves - .6, holes, left=s0, right=s1)
            if h < BASE:
                for p0, p1 in subtract(s0, s1, landings):
                    face.trim('Plinth', p0, p1, max(h, FOOT), BASE, -.02, .05)
            face.trim('Stone', s0, s1, max(h, eaves - .6), eaves, -.3, .1, top=False)
        c0, c1 = corner
        at_end = c1 > length - 1e-6
        face.panel('Curtain', c0, c1, glass_low, glass_high, -.03)
        inner = c0 if at_end else c1
        if at_end:
            model.face('Brick', face.at(inner, glass_low), face.at(inner, glass_low, -.03),
                       face.at(inner, glass_high, -.03), face.at(inner, glass_high))
        else:
            model.face('Brick', face.at(inner, glass_low, -.03), face.at(inner, glass_low),
                       face.at(inner, glass_high), face.at(inner, glass_high, -.03))
        face.trim('Stone', c0, c1, glass_low - .06, glass_low, -.03, .06)
        face.trim('Frame', c0, c1, glass_high, glass_high + .06, -.03, .02)
        for k in range(1, rows):
            h = glass_low + (glass_high - glass_low) * k / rows
            face.trim('Frame', c0, c1, h - .03, h + .03, -.04, .04)
        face.trim('Frame', (c1 - .045) if at_end else c0, c1 if at_end else c0 + .045, glass_low, glass_high, -.06, .03)
        face.trim('Frame', inner - .03, inner + .03, glass_low, glass_high, -.06, .03)
        if slot:
            face.window(*slot, glass_low, glass_high, 'Brick', 'Curtain', depth=.18, columns=1,
                        transoms=[k / rows for k in range(1, rows)], frame='Frame', sill='Stone', sill_depth=.08)
        for s, w, level in doors:
            door(face, s, w, level, canopy=1.6)
    # A grey pyramid over the cornice, with a fascia and a soffit, and a glazed lantern for its top.
    rim = diamond(t, .7)
    cx, cz = t['centre']
    low = eaves + .25
    ring = [(cx + (x - cx) * LANTERN, cz + (z - cz) * LANTERN) for x, z in rim]
    ring_h = low + t['rise'] * (1 - LANTERN)
    apex = (cx, cz, low + t['rise'])
    for i in range(4):
        (px, pz), (qx, qz) = rim[i], rim[(i + 1) % 4]
        (rx, rz), (sx, sz) = ring[i], ring[(i + 1) % 4]
        model.face('Turret roof', (px, pz, low), (qx, qz, low), (sx, sz, ring_h), (rx, rz, ring_h))
        model.face('Turret roof', (px, pz, eaves), (qx, qz, eaves), (qx, qz, low), (px, pz, low))
        model.face('Skylight', (rx, rz, ring_h), (sx, sz, ring_h), apex)
        rib((rx, rz, ring_h), (sx, sz, ring_h))
        rib((rx, rz, ring_h), apex)
        rib(((rx + sx) / 2, (rz + sz) / 2, ring_h), apex)
    model.face('Stone', *[(x, z, eaves) for x, z in reversed(rim)])


def rib(a, b, width=.05, lift=.05, material='Frame'):
    """A bar along a sloping roof from a to b (survey x, z and height): a frame bar, or a hip cap."""
    (ax, az, ah), (bx, bz, bh) = a, b
    length = hypot(bx - ax, bz - az)
    nx, nz = -(bz - az) / length * width, (bx - ax) / length * width
    model.face(material, (ax - nx, az - nz, ah), (bx - nx, bz - nz, bh), (bx, bz, bh + lift), (ax, az, ah + lift))
    model.face(material, (ax, az, ah + lift), (bx, bz, bh + lift), (bx + nx, bz + nz, bh), (ax + nx, az + nz, ah))


def penthouse(hall):
    """The rendered lift and stair penthouse over the core."""
    key = (hall['node'], 'penthouse')
    pent = hall['penthouse']
    outline = rect(pent['rect'])
    base, top_level = pent['base'], pent['top']
    for i in range(4):
        a, b = outline[i], outline[(i + 1) % 4]
        face = model.facade(a, b)
        for s0, s1, h in hidden(a, b, key, hall['datum']):
            if h >= top_level + .1 - 1e-6:
                continue
            face.panel('Render', s0, s1, max(h, base), top_level)
            e0, e1 = (.05 if s0 < 1e-6 else 0), (.05 if s1 > face.length - 1e-6 else 0)
            face.trim('Coping', s0 - e0, s1 + e1, top_level, top_level + .1, -.3, .05)
            if s1 - s0 > 3 and max(h, base) < top_level - 3.2:
                mid = (s0 + s1) / 2
                face.panel('Louvre', mid - 1.0, mid + 1.0, top_level - 2.4, top_level - 1.2, .02)
    model.face('Roof', *[(x, z, top_level) for x, z in outline])


def plant(x0, x1, z0, z1, level):
    """Rows of outdoor condensing units on steel rails."""
    along_x = (x1 - x0) >= (z1 - z0)
    length, width = (x1 - x0, z1 - z0) if along_x else (z1 - z0, x1 - x0)
    units = max(1, int((length + .3) // 1.35))
    rows = max(1, int((width + .3) // 1.25))
    pitch, row_pitch = length / units, width / rows
    for r in range(rows):
        across0, across1 = r * row_pitch + .12, (r + 1) * row_pitch - .18
        for rail in (across0 + .1, across1 - .22):
            if along_x:
                model.box('Steel', x0, x1, z0 + rail, z0 + rail + .12, level, level + .22)
            else:
                model.box('Steel', x0 + rail, x0 + rail + .12, z0, z1, level, level + .22)
        for i in range(units):
            a0, a1 = i * pitch + .08, (i + 1) * pitch - .08
            box = (x0 + a0, x0 + a1, z0 + across0, z0 + across1) if along_x else (x0 + across0, x0 + across1, z0 + a0, z0 + a1)
            model.box('Plant', *box, level + .22, level + 1.45)
            cx, cz = (box[0] + box[1]) / 2, (box[2] + box[3]) / 2
            model.cylinder('Plant dark', cx, cz, min(box[1] - box[0], box[3] - box[2]) * .36, level + 1.45, level + 1.5, sides=10)


def bed(x0, x1, z0, z1, level, seed):
    """A raised planted bed with shrubs scattered over it; returns the seed for the next bed."""
    model.box('Planting', x0, x1, z0, z1, level, level + .5)
    width, depth = x1 - x0, z1 - z0
    for _ in range(int(width * depth / 7)):
        draws = []
        for _ in range(3):
            seed = (seed * 1103515245 + 12345) % 2 ** 31
            draws.append((seed >> 8) % 1000 / 1000)
        radius = .55 + .45 * draws[2]
        model.cylinder('Shrub', x0 + radius + draws[0] * (width - 2 * radius), z0 + radius + draws[1] * (depth - 2 * radius),
                       radius, level + .5, level + .5 + radius * 1.3, sides=8)
    return seed


def garden(mass, level):
    """Planted beds and shrubs on a roof garden, with paths between the beds."""
    xs, zs = [x for x, _ in mass['outline']], [z for _, z in mass['outline']]
    x0, x1, z0, z1 = min(xs) + 1.4, max(xs) - 1.4, min(zs) + 1.4, max(zs) - 1.4
    count = max(1, round((x1 - x0) / 9))
    width = (x1 - x0 - 1.8 * (count - 1)) / count
    seed = 7
    for i in range(count):
        b0 = x0 + i * (width + 1.8)
        seed = bed(b0, b0 + width, z0, z1, level, seed)


# --- 인문관's plaza ----------------------------------------------------------------------------------------------

SQUARE, JOINT = 2.5, .45  # light granite squares set diagonally in red brick bands (photo 0_DankookU_3)
DIAGONAL = sqrt(.5)
LEDGE = .6                # the plaza wall and the cheek walls of the steps stand this far above the walking line


def clip(polygon, window):
    """The part of a counter-clockwise polygon inside a convex counter-clockwise window (Sutherland-Hodgman)."""
    for (ax, az), (bx, bz) in zip(window, window[1:] + window[:1]):
        points, polygon = polygon, []
        for i, p in enumerate(points):
            q = points[i - 1]
            sp = (bx - ax) * (p[1] - az) - (bz - az) * (p[0] - ax)
            sq = (bx - ax) * (q[1] - az) - (bz - az) * (q[0] - ax)
            if (sp >= 0) != (sq >= 0):
                t = sq / (sq - sp)
                polygon.append((q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t))
            if sp >= 0:
                polygon.append(p)
        if not polygon:
            return []
    return polygon


def area(polygon):
    return sum(ax * bz - bx * az for (ax, az), (bx, bz) in zip(polygon, polygon[1:] + polygon[:1])) / 2


def paving(outline, level, holes=()):
    """Plaza paving on one survey-wide grid: light granite squares set diagonally in a red brick ground, with a small
    square where the bands cross, cut at the edges. Squares wholly inside a hole (a planted bed) are left out."""
    model.face('Paver red', *[(x, z, level - .025) for x, z in outline])
    pitch = SQUARE + JOINT
    ps = [(x + z) * DIAGONAL for x, z in outline]
    qs = [(x - z) * DIAGONAL for x, z in outline]

    def lay(p0, p1, q0, q1):
        # (p, q) run along the diagonals; this corner order is counter-clockwise again in (x, z).
        square = [((p + q) * DIAGONAL, (p - q) * DIAGONAL) for p, q in ((p0, q0), (p0, q1), (p1, q1), (p1, q0))]
        if any(all(rect_distance(x, z, hole) == 0 for x, z in square) for hole in holes):
            return
        piece = clip([tuple(point) for point in outline], square)
        piece = [p for i, p in enumerate(piece) if hypot(p[0] - piece[i - 1][0], p[1] - piece[i - 1][1]) > 1e-4]
        if len(piece) >= 3 and area(piece) > .02:
            model.face('Deck', *[(x, z, level + .005) for x, z in piece])

    for i in range(math.floor(min(ps) / pitch) - 1, math.ceil(max(ps) / pitch) + 1):
        for j in range(math.floor(min(qs) / pitch) - 1, math.ceil(max(qs) / pitch) + 1):
            p, q = i * pitch, j * pitch
            lay(p + JOINT / 2, p + JOINT / 2 + SQUARE, q + JOINT / 2, q + JOINT / 2 + SQUARE)
            lay(p - JOINT / 2, p + JOINT / 2, q - JOINT / 2, q + JOINT / 2)


def wall(material, a, b, high, low, width):
    """A straight wall `width` thick on the plan segment a -> b, its top and foot running linearly from the pairs
    high = (at a, at b) and low = (at a, at b)."""
    length = hypot(b[0] - a[0], b[1] - a[1])
    nx, nz = (b[1] - a[1]) / length * width / 2, -(b[0] - a[0]) / length * width / 2
    ao, bo, ai, bi = (a[0] + nx, a[1] + nz), (b[0] + nx, b[1] + nz), (a[0] - nx, a[1] - nz), (b[0] - nx, b[1] - nz)
    (ha, hb), (la, lb) = high, low
    model.face(material, (*ao, la), (*bo, lb), (*bo, hb), (*ao, ha))
    model.face(material, (*bi, lb), (*ai, la), (*ai, ha), (*bi, hb))
    model.face(material, (*ao, ha), (*bo, hb), (*bi, hb), (*ai, ha))
    model.face(material, (*ai, la), (*ao, la), (*ao, ha), (*ai, ha))
    model.face(material, (*bo, lb), (*bi, lb), (*bi, hb), (*bo, hb))


def ground_under(points, datum):
    """The lowest ground the terrain draws at the plan points, in metres above the datum, less a footing."""
    return min(ground(x, z) for x, z in points) - DROP - datum - .3


def retaining(line, top, datum, railing_height=0.0):
    """A white rendered wall along the plan polyline, the low ground on its right: a coping, and a steel railing
    when `railing_height` is given. `top` (metres above the datum) is a pair (at the start, at the end)."""
    total = sum(hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line, line[1:]))
    run = 0.0
    for i, (a, b) in enumerate(zip(line, line[1:])):
        face = model.facade(a, b)
        length = face.length
        h0 = top[0] + (top[1] - top[0]) * run / total
        h1 = top[0] + (top[1] - top[0]) * (run + length) / total
        run += length
        # Lap the pieces at the bends.
        s0, s1 = (-.15 if i else 0), length + (.15 if i < len(line) - 2 else 0)
        p0, p1 = face.plan(s0), face.plan(s1)
        foot = ground_under([face.plan(s, .6) for s in (s0, length / 2, s1)], datum)
        wall('Render', p0, p1, (h0, h1), (foot, foot), .3)
        wall('Coping', p0, p1, (h0 + .08, h1 + .08), (h0, h1), .38)
        if railing_height:
            wall('Railing', p0, p1, (h0 + railing_height, h1 + railing_height), (h0 + railing_height - .05, h1 + railing_height - .05), .05)
            posts = max(1, round(length / 1.4))
            for k in range(posts + (i == len(line) - 2)):
                x, z = face.plan(length * k / posts)
                h = h0 + (h1 - h0) * k / posts
                model.box('Railing', x - .025, x + .025, z - .025, z + .025, h + .08, h + railing_height - .05)


def steps(pad, datum):
    """The flight down from the plaza to the road on the OSM steps: light granite steps rising east along the pad's
    ramp, between white cheek walls."""
    x0, x1, z0, z1 = pad['rect']
    foot, top = pad['level'][0] - .12, pad['level'][1] - .12
    count = max(1, round((top - foot) / .15))
    rise, run = (top - foot) / count, (x1 - x0) / count
    for k in range(count):
        s0, s1 = x0 + k * run, x0 + (k + 1) * run
        level = foot + (k + 1) * rise
        under = ground_under([(s, z) for s in (s0, s1) for z in (z0, (z0 + z1) / 2, z1)], datum)
        model.box('Deck', s0, s1, z0, z1, min(under, level - .3), level)
    # The cheek walls follow the nosings, the low ground outside them.
    for side, z in ((-1, z0), (1, z1)):
        pieces = 5
        for k in range(pieces):
            xa, xb = x0 + (x1 - x0) * k / pieces, x0 + (x1 - x0) * (k + 1) / pieces
            ha = foot + rise + (xa - x0) / (x1 - x0) * (top - foot) + LEDGE
            hb = foot + rise + (xb - x0) / (x1 - x0) * (top - foot) + LEDGE
            hb = top + LEDGE if k == pieces - 1 else hb
            low = ground_under([(x, z + side * .6) for x in (xa, (xa + xb) / 2, xb)], datum)
            a, b = ((xa, z), (xb, z)) if side < 0 else ((xb, z), (xa, z))
            ha, hb = (ha, hb) if side < 0 else (hb, ha)
            wall('Render', a, b, (ha, hb), (low, low), .3)
            wall('Coping', a, b, (ha + .08, hb + .08), (ha, hb), .38)


def pavilion(x, z, level):
    """A square timber pavilion (photo 0_DankookU_3): four posts and benches on a low granite platform under a dark
    pyramid roof with pale hip caps and a finial."""
    model.box('Plinth', x - 1.8, x + 1.8, z - 1.8, z + 1.8, level - .3, level + .15)
    deck = level + .15
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = x + sx * 1.45, z + sz * 1.45
            model.box('Timber', px - .1, px + .1, pz - .1, pz + .1, deck, deck + 2.55)
    for s in (-1, 1):
        model.box('Timber', x - 1.6, x + 1.6, z + s * 1.45 - .09, z + s * 1.45 + .09, deck + 2.3, deck + 2.55)
        model.box('Timber', x + s * 1.45 - .09, x + s * 1.45 + .09, z - 1.6, z + 1.6, deck + 2.3, deck + 2.55)
        model.box('Timber', x - 1.2, x + 1.2, z + s * 1.15 - .2, z + s * 1.15 + .2, deck + .42, deck + .48)
    eaves, apex, d = deck + 2.55, deck + 3.75, 2.15
    rim = [(x + d, z - d), (x + d, z + d), (x - d, z + d), (x - d, z - d)]
    for (ax, az), (bx, bz) in zip(rim, rim[1:] + rim[:1]):
        model.face('Pavilion roof', (ax, az, eaves), (bx, bz, eaves), (x, z, apex))
        model.face('Timber', (ax, az, eaves - .16), (bx, bz, eaves - .16), (bx, bz, eaves), (ax, az, eaves))
        rib((ax, az, eaves), (x, z, apex), .06, .05, 'Coping')
    model.face('Timber', *[(px, pz, eaves - .16) for px, pz in reversed(rim)])
    model.box('Steel', x - .07, x + .07, z - .07, z + .07, apex - .05, apex + .35)


def plaza(hall):
    """인문관's plaza on the courtyard (photo 0_DankookU_3, OSM steps and footways): diagonal paving level with the
    arcade, a white wall curving from the wing to the steps down to the road, and two pavilions. The paving runs on
    over 상경관's podium (a `plaza` roof), and campusLayout.ts grades the ground to the same pads."""
    spec, datum = hall['plaza'], hall['datum']
    pads = {pad['name']: pad for pad in hall['pads']}
    pad = pads[spec['pad']]
    level, outline = pad['level'] - .12, pad['outline']
    paving(outline, level)
    for a, b in zip(outline, outline[1:] + outline[:1]):
        # The paving's edge shows wherever no building stands against it: probe every 10 cm, face each open run.
        face = model.facade(a, b)
        count = max(1, math.ceil(face.length / .1))
        exposed = [not any(inside(*face.plan(face.length * (k + .5) / count, .3), other['outline']) for other in site['halls'])
                   for k in range(count)]
        k = 0
        while k < count:
            start = k
            while k < count and exposed[k] == exposed[start]:
                k += 1
            if exposed[start]:
                face.panel('Paver red', face.length * start / count, face.length * k / count, level - .6, level)
    retaining(spec['wall'], (level + LEDGE, level + LEDGE), datum, railing_height=.55)
    steps(pads[spec['steps']], datum)
    for x, z in spec['pavilions']:
        pavilion(x, z, level)


def mass_named(hall, name):
    return next(mass for mass in hall['masses'] if mass['name'] == name)


# --- The halls ------------------------------------------------------------------------------------------------

problems = []
for hall in site['halls']:
    node = hall['node']
    ox, oz = hall['origin']
    model.shift = (ox, oz, FOOT)
    with model.group(node):
        for mass in hall['masses']:
            (glass_mass if mass['kind'] == 'glass' else brick_mass)(hall, mass)
        turret(hall)
        if 'penthouse' in hall:
            penthouse(hall)
        for unit in hall['plant']:
            plant(*unit['rect'], roof(mass_named(hall, unit['on'])))
        if 'plaza' in hall:
            plaza(hall)
        # The graded hillside, as the terrain draws it, darkens the walls where they meet it.
        west, east, south, north = extent(hall['outline'])
        cols, rows = round((east - west + 20) / 2.5), round((north - south + 20) / 2.5)
        heights = [[ground(west - 10 + i * 2.5, south - 10 + j * 2.5) - DROP - hall['datum'] for j in range(rows + 1)]
                   for i in range(cols + 1)]
        for i in range(cols):
            for j in range(rows):
                x0, x1, z0, z1 = west - 10 + i * 2.5, west - 7.5 + i * 2.5, south - 10 + j * 2.5, south - 7.5 + j * 2.5
                model.occluder((x0, z0, heights[i][j]), (x1, z0, heights[i + 1][j]), (x1, z1, heights[i + 1][j + 1]),
                               (x0, z1, heights[i][j + 1]))
    corners = [p for faces in model.surfaces[node].values() for face in faces for p in face]
    u = (min(p.x for p in corners) + max(p.x for p in corners)) / 2
    v = -(min(p.y for p in corners) + max(p.y for p in corners)) / 2
    low = min(p.z for p in corners)
    print(f'{hall["label"]} {node}: bounding-box centre at survey [{ox + u:.2f}, {oz + v:.2f}], lowest point {low:+.3f}, '
          f'size {max(p.x for p in corners) - min(p.x for p in corners):.2f} x '
          f'{max(p.y for p in corners) - min(p.y for p in corners):.2f} x {max(p.z for p in corners) - low:.2f} m')
    if abs(u) > .006 or abs(v) > .006 or abs(low) > .001:
        problems.append(f'{node}: set "origin" to [{ox + u:.2f}, {oz + v:.2f}] (lowest point {low:+.3f})')

if problems and not PREVIEW:
    raise SystemExit('eastHallsSite.json is out of date: ' + '; '.join(problems))

model.export(kit.output('/tmp/east-halls-raw.glb'), shadows=not PREVIEW, ray_length=1.8, strength=.5, bottom_origins=True)
