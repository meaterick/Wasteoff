"""Model 제1·2·3공학관, the three identical engineering halls on the Jukjeon campus.

The halls share one plan, src/market/engineeringSite.json: a five-storey classroom bar in salmon brick with a
recessed glazed joint, a head block tied to its south-west end by a glass link, full-height glass stair towers
with sloped caps, brick stair penthouses, rooftop plant and barrel rooflights. The facades follow the reference
photograph: brick pilasters between bays, paired casements in deep reveals with dark frames and stone sills, a
plain parapet with a pale coping and a granite base course.

The GLB holds two nodes in plan metres, EngineeringBar and EngineeringHead (with the link). The registry in
src/market/campusModels.ts places a copy of both at every hall's origin, each at its own floor level, so the head
can step down the slope.

    npm run campus:models -- engineering
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import campuskit as kit  # noqa: E402

site = kit.site('engineeringSite.json')
plan = site['plan']
storeys = site['storeys']
GROUND, UPPER, COUNT = storeys['ground'], storeys['upper'], storeys['count']
FLOORS = [0.0] + [GROUND + UPPER * k for k in range(COUNT - 1)]
ROOF = GROUND + UPPER * (COUNT - 1)
PARAPET = ROOF + storeys['parapet']
BASE = .45      # top of the granite base course
FOOT = -3.2     # walls continue below grade for the halls on the slope
DOOR = 2.75

model = kit.Model()
M = model.material
M('Brick', 'ffffff', .88, diffuse='dku-brick.webp', normal='dku-brick-normal.webp', normal_strength=.7, uv=2.0)
M('Plinth', '9d988e', .82, normal='history-stone-normal.webp', uv=2.4)
M('Coping', 'd6d1c5', .7)
M('Sill', 'cfcabf', .64)
M('Frame', '39433f', .46, .42)
M('Glass', '6f8479', .12, .36, shadow=False)
M('Glass dark', '4c5c56', .14, .34, shadow=False)
M('Glass light', 'a6b2aa', .3, .14, shadow=False)
M('Spandrel', '2f3735', .55, .22)
M('Roof', 'aaa79e', .93)
M('Skylight', 'e2e6e1', .36, .05, shadow=False)
M('Rib', 'aeb4b1', .36, .55)
M('Plant', 'c4c6c0', .48, .35)
M('Plant dark', '3a3e3d', .6, .3)
M('Steel', '6e7471', .44, .55)
M('Canopy', 'd1d2cc', .45, .28)
M('Louvre', '5b625f', .5, .42)
M('Paving', 'ffffff', .86, diffuse='plaza-granite.webp', uv=2.4)

TINTS = ('Glass', 'Glass', 'Glass dark', 'Glass', 'Glass light', 'Glass', 'Glass dark', 'Glass', 'Glass')
counter = [0]


def bands(k):
    """Sill and head of the windows on floor k."""
    if k == 0:
        return 1.0, 3.3
    return FLOORS[k] + .95, FLOORS[k] + 2.95


def bays(length, count):
    step = length / count
    return [step * (i + .5) for i in range(count)], [step * i for i in range(1, count)]


def clear(spans, left, right, margin=.25):
    return all(right <= s0 - margin or left >= s1 + margin for s0, s1 in spans)


def door(face, centre, width, canopy=2.4):
    """A glazed entrance set in a reveal, with a landing and a flat canopy."""
    left, right = centre - width / 2, centre + width / 2
    face.reveal('Coping', left, right, 0, DOOR, .32, sill='Paving', head='Coping')
    face.panel('Glass dark', left, right, 0, DOOR, -.32)
    face.frame_grid('Frame', left, right, 0, DOOR, max(2, round(width / .9)), (.8,), .32, size=.07)
    face.trim('Paving', left - 1.3, right + 1.3, -.6, 0, -.32, canopy + .3)
    if canopy:
        face.trim('Canopy', left - .9, right + .9, DOOR + .45, DOOR + .72, 0, canopy, bottom=True)
        face.trim('Steel', left - .9, right + .9, DOOR + .38, DOOR + .45, canopy - .08, canopy)


def elevation(a, b, columns=(), pilasters=(), doors=(), keep_clear=(), roof=ROOF, parapet=PARAPET,
              cap_skip=(), glass=None):
    """A brick facade from plan point a to b (outside on the right): window columns [(centre, width)] on every
    floor, pilasters at the given positions, ground-floor doors [(centre, width)], and spans [(s0, s1)] that
    stay free of windows and pilasters (glass towers, links). Returns the Facade."""
    face = model.facade(a, b)
    length = face.length
    windows = []
    for k in range(COUNT):
        low, high = bands(k)
        for centre, width in columns:
            left, right = centre - width / 2, centre + width / 2
            if not clear(keep_clear, left, right):
                continue
            if k == 0 and not clear([(c - w / 2, c + w / 2) for c, w in doors], left, right, .35):
                continue
            windows.append((left, right, low, high))
    holes = windows + [(c - w / 2, c + w / 2, 0, DOOR) for c, w in doors]
    face.wall_with_openings('Brick', BASE, roof, holes)
    for left, right, low, high in windows:
        counter[0] += 1
        tint = glass or TINTS[(counter[0] * 5 + counter[0] // 7) % len(TINTS)]
        face.window(left, right, low, high, 'Brick', tint, depth=.23, columns=2 if right - left > 1.6 else 1,
                    transoms=(.7,), frame='Frame', sill='Sill', sill_depth=.07)
    for centre, width in doors:
        door(face, centre, width)
    cuts = sorted((c - w / 2, c + w / 2) for c, w in doors)
    start = 0.0
    for left, right in cuts + [(length, length)]:
        if left > start + 1e-3:
            face.trim('Plinth', start, left, FOOT, BASE, -.02, .05)
        start = max(start, right)
    for s in pilasters:
        if clear(keep_clear, s - .4, s + .4, .1) and clear([(c - w / 2, c + w / 2) for c, w in doors], s - .4, s + .4):
            face.trim('Brick', s - .33, s + .33, BASE, parapet, 0, .17)
            face.trim('Plinth', s - .36, s + .36, FOOT, BASE, 0, .21)
    spans, start = [], 0.0
    for left, right in sorted(cap_skip) + [(length, length)]:
        if left > start + 1e-3:
            spans.append((start, left))
        start = max(start, right)
    for left, right in spans:
        face.trim('Brick', left, right, roof, parapet, -.3, 0, top=False)
        face.trim('Coping', left - .04, right + .04, parapet, parapet + .1, -.38, .05)
    return face


def stair_tower(host, s0, s1, depth, top, back=2.4, rise=1.0, door_width=0.0):
    """A full-height glazed stair projecting `depth` from the host facade, rising above the parapet to `top`,
    with a sloped glass cap that climbs `rise` towards the roof. `back` extends the glazed top over the roof."""
    left = model.facade(host.plan(s0, 0), host.plan(s0, depth))
    front = model.facade(host.plan(s0, depth), host.plan(s1, depth))
    right = model.facade(host.plan(s1, depth), host.plan(s1, 0))
    front.curtain_wall(0, front.length, 0, top, 'Glass', 'Frame', 2, row=1.27, cap=.09)
    for side in (left, right):
        side.curtain_wall(0, side.length, 0, top, 'Glass', 'Frame', 1, row=1.27, cap=.06)
    for level in FLOORS[1:] + [ROOF]:
        front.trim('Spandrel', 0, front.length, level - .34, level + .16, -.01, .02)
        for side in (left, right):
            side.trim('Spandrel', 0, side.length, level - .34, level + .16, -.01, .02)
    front.trim('Plinth', -.05, front.length + .05, FOOT, .12, -.02, .05)
    if door_width:
        centre = front.length / 2
        front.panel('Glass dark', centre - door_width / 2, centre + door_width / 2, .12, DOOR, .1)
        front.frame_grid('Frame', centre - door_width / 2, centre + door_width / 2, .12, DOOR, 2, (.8,), -.1, size=.07)
        front.trim('Canopy', -.6, front.length + .6, DOOR + .45, DOOR + .7, 0, 1.9, bottom=True)
        front.trim('Paving', -.9, front.length + .9, -.6, 0, -depth, 2.4)
    # Glazed top reaching `back` over the roof behind the parapet.
    upper_left = model.facade(host.plan(s0, -back), host.plan(s0, depth))
    upper_right = model.facade(host.plan(s1, depth), host.plan(s1, -back))
    if back > 0:
        for side in (model.facade(host.plan(s0, -back), host.plan(s0, 0)), model.facade(host.plan(s1, 0), host.plan(s1, -back))):
            side.curtain_wall(0, side.length, ROOF, top, 'Glass', 'Frame', 2, row=1.27, cap=.06)
        rear = model.facade(host.plan(s1, -back), host.plan(s0, -back))
        rear.panel('Brick', 0, rear.length, ROOF, top + rise)
        rear.trim('Coping', -.05, rear.length + .05, top + rise, top + rise + .1, -.3, .05)
    # Sloped cap with gable triangles and framing.
    a, b = -.12, s1 - s0 + .12
    corners = [host.at(s0 + a, top, depth + .14), host.at(s0 + b, top, depth + .14),
               host.at(s0 + b, top + rise, -back - .05), host.at(s0 + a, top + rise, -back - .05)]
    model.face('Glass', *corners)
    model.face('Glass', *reversed(corners))
    model.face('Glass', upper_left.at(0, top), upper_left.at(upper_left.length, top), upper_left.at(0, top + rise))
    model.face('Glass', upper_right.at(0, top), upper_right.at(upper_right.length, top),
               upper_right.at(upper_right.length, top + rise))
    for s in (a, (a + b) / 2, b):
        for t0, t1 in ((0, .5), (.5, 1)):
            p0 = [c0 + (c1 - c0) * t0 for c0, c1 in zip(host.at(s0 + s, top, depth + .14), host.at(s0 + s, top + rise, -back - .05))]
            p1 = [c0 + (c1 - c0) * t1 for c0, c1 in zip(host.at(s0 + s, top, depth + .14), host.at(s0 + s, top + rise, -back - .05))]
            model.box('Canopy', min(p0[0], p1[0]) - .05, max(p0[0], p1[0]) + .05, min(p0[1], p1[1]) - .05,
                      max(p0[1], p1[1]) + .05, min(p0[2], p1[2]), max(p0[2], p1[2]) + .08)
    front.trim('Canopy', -.14, front.length + .14, top - .08, top + .06, -.02, .2)


def penthouse(u0, u1, v0, v1, height, louvres=(), entry=None):
    """A brick plant room or stair penthouse on the roof with a coping, louvres [(side, s0, s1)] and a door."""
    top = ROOF + height
    model.box('Brick', u0, u1, v0, v1, ROOF, top, top=False)
    model.box('Roof', u0 + .3, u1 - .3, v0 + .3, v1 - .3, top - .25, top - .2)
    outline = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    sides = [model.facade(outline[i], outline[(i + 1) % 4]) for i in range(4)]
    for side in sides:
        side.trim('Brick', 0, side.length, top - .02, top + .55, -.25, 0, top=False)
        side.trim('Coping', -.04, side.length + .04, top + .55, top + .65, -.33, .05)
        side.trim('Plinth', -.02, side.length + .02, ROOF, ROOF + .35, -.01, .04)
    for index, s0, s1 in louvres:
        side = sides[index]
        side.panel('Louvre', s0, s1, ROOF + 1.2, ROOF + 2.4, .02)
        for k in range(7):
            h = ROOF + 1.25 + k * .17
            side.trim('Louvre', s0, s1, h, h + .05, .02, .09)
    if entry:
        index, centre = entry
        side = sides[index]
        side.panel('Steel', centre - .5, centre + .5, ROOF + .35, ROOF + 2.45, .03)
        side.trim('Coping', centre - .7, centre + .7, ROOF + 2.5, ROOF + 2.6, 0, .55)


def plant(u0, u1, v0, v1):
    """Rows of outdoor condensing units on steel rails."""
    along_u = (u1 - u0) >= (v1 - v0)
    length, width = (u1 - u0, v1 - v0) if along_u else (v1 - v0, u1 - u0)
    units = max(1, int((length + .3) // 1.35))
    rows = max(1, int((width + .3) // 1.25))
    pitch, row_pitch = length / units, width / rows
    for r in range(rows):
        across0 = r * row_pitch + .12
        across1 = (r + 1) * row_pitch - .18
        if along_u:
            model.box('Steel', u0, u1, v0 + across0 + .1, v0 + across0 + .22, ROOF, ROOF + .22)
            model.box('Steel', u0, u1, v0 + across1 - .22, v0 + across1 - .1, ROOF, ROOF + .22)
        else:
            model.box('Steel', u0 + across0 + .1, u0 + across0 + .22, v0, v1, ROOF, ROOF + .22)
            model.box('Steel', u0 + across1 - .22, u0 + across1 - .1, v0, v1, ROOF, ROOF + .22)
        for i in range(units):
            a0, a1 = i * pitch + .08, (i + 1) * pitch - .08
            if along_u:
                box = (u0 + a0, u0 + a1, v0 + across0, v0 + across1)
            else:
                box = (u0 + across0, u0 + across1, v0 + a0, v0 + a1)
            model.box('Plant', *box, ROOF + .22, ROOF + 1.45)
            cu, cv = (box[0] + box[1]) / 2, (box[2] + box[3]) / 2
            model.cylinder('Plant dark', cu, cv, min(box[1] - box[0], box[3] - box[2]) * .36, ROOF + 1.45, ROOF + 1.5, sides=10)
            if along_u:  # coil grille on the face towards the parapet
                model.box('Louvre', box[0] + .05, box[1] - .05, box[2] - .015, box[2] + .01, ROOF + .35, ROOF + 1.3, top=False)
            else:
                model.box('Louvre', box[0] - .015, box[0] + .01, box[2] + .05, box[3] - .05, ROOF + .35, ROOF + 1.3, top=False)


def roof_slab(u0, u1, v0, v1, level=ROOF):
    model.face('Roof', (u0, v0, level), (u1, v0, level), (u1, v1, level), (u0, v1, level))


# --- Classroom bar ----------------------------------------------------------------------------------------
bu0, bu1, bv0, bv1 = plan['bar']
ju0, ju1, jv0, jv1 = plan['joint']
lu0, lu1, lv0, lv1 = plan['link']
cu0, cu1, cv0, cv1 = plan['core']
stairs = plan['stairs']
depth = stairs['depth']

with model.group('EngineeringBar'):
    main_centres, main_lines = bays(ju0 - bu0, 15)
    east_centres, east_lines = bays(bu1 - ju1, 6)
    # South-east front: classroom bays between pilasters.
    elevation((bu0, bv0), (ju0, bv0), [(c, 2.4) for c in main_centres], main_lines)
    elevation((ju1, bv0), (bu1, bv0), [(c, 2.4) for c in east_centres], east_lines)
    # North-east end on the Dellsam plaza: narrow mass, glass stair, wide mass with the entrance.
    ne_stair = stairs['northEast']
    north_east = elevation((bu1, bv0), (bu1, bv1), [(ne_stair[0] / 2, 1.3), ((ne_stair[1] + bv1) / 2, 2.4)],
                           doors=[((ne_stair[1] + bv1) / 2, 3.0)], keep_clear=[tuple(ne_stair)])
    stair_tower(north_east, ne_stair[0], ne_stair[1], depth, PARAPET + 1.4)
    # North-west courtyard side.
    elevation((bu1, bv1), (ju1, bv1), [(c, 2.4) for c in east_centres], east_lines)
    link_span = [(ju0 - lu1, ju0 - lu0)]
    elevation((ju0, bv1), (bu0, bv1), [(c, 2.4) for c in main_centres], main_lines, keep_clear=link_span)
    # South-west end on the road: wide mass, glass stair rising into the core penthouse, narrow mass.
    sw_stair = stairs['southWest']
    sw = (bv1 - sw_stair[1], bv1 - sw_stair[0])
    south_west = elevation((bu0, bv1), (bu0, bv0), [(sw[0] / 2, 1.2), ((sw[1] + bv1) / 2 - 2.2, 2.2), ((sw[1] + bv1) / 2 + 2.2, 2.2)],
                           keep_clear=[sw], cap_skip=[(bv1 - cv1, bv1 - cv0)])
    stair_tower(south_west, sw[0], sw[1], depth, PARAPET + 1.4, back=0, rise=ROOF + 3.4 - PARAPET - 1.4, door_width=1.8)
    # Plain end walls inside the glazed joint and its north-west porch.
    elevation((ju0, bv0), (ju0, bv1))
    elevation((ju1, bv1), (ju1, bv0))
    # The glazed joint: a lobby with doors on both sides.
    joint_top = ROOF + .4
    south = model.facade((ju0, jv0), (ju1, jv0))
    north = model.facade((ju1, jv1), (ju0, jv1))
    for face in (south, north):
        face.curtain_wall(0, face.length, 0, joint_top, 'Glass', 'Frame', 3, row=1.27, cap=.08)
        for level in FLOORS[1:] + [ROOF]:
            face.trim('Spandrel', 0, face.length, level - .34, level + .16, -.01, .02)
        face.trim('Plinth', 0, face.length, FOOT, 0, -.02, .05)
        face.trim('Coping', -.05, face.length + .05, joint_top, joint_top + .12, -.3, .06)
        centre = face.length / 2
        face.panel('Glass dark', centre - 1.5, centre + 1.5, 0, DOOR, .1)
        face.frame_grid('Frame', centre - 1.5, centre + 1.5, 0, DOOR, 4, (.8,), -.1, size=.07)
    south.trim('Canopy', -.6, south.length + .6, DOOR + .45, DOOR + .72, 0, 2.6, bottom=True)
    south.trim('Paving', -.6, south.length + .6, -.6, 0, -.05, 3.0)
    north.trim('Canopy', -.2, north.length + .2, DOOR + .45, DOOR + .72, 0, bv1 - jv1 + 1.4, bottom=True)
    north.trim('Paving', 0, north.length, -.6, 0, -.05, bv1 - jv1 + 1.6)
    roof_slab(ju0, ju1, jv0, jv1, joint_top)
    # Roof: rooflight over the atrium, stair penthouse, plant room and condensers.
    roof_slab(bu0, ju0, bv0, bv1)
    roof_slab(ju1, bu1, bv0, bv1)
    su0, su1, sv0, sv1 = plan['barSkylight']
    model.vault('Skylight', 'Rib', su0, su1, sv0, sv1, 1.9, segments=12, rib_every=1.2, along='u', curb='Coping',
                curb_height=.5, low=ROOF)
    model.box('Brick', cu0, cu1, cv0, cv1, ROOF, ROOF + 3.4, top=False)
    core = [(cu0, cv0), (cu1, cv0), (cu1, cv1), (cu0, cv1)]
    for i in range(4):
        side = model.facade(core[i], core[(i + 1) % 4])
        side.trim('Coping', -.04, side.length + .04, ROOF + 3.4, ROOF + 3.5, -.3, .05)
    roof_slab(cu0, cu1, cv0, cv1, ROOF + 3.38)
    model.facade(core[1], core[2]).panel('Steel', 2.4, 3.4, ROOF + .2, ROOF + 2.3, .03)
    model.facade(core[0], core[1]).panel('Louvre', 2.0, 4.6, ROOF + 1.4, ROOF + 2.6, .03)
    pu0, pu1, pv0, pv1 = plan['penthouse']
    penthouse(pu0, pu1, pv0, pv1, 3.6, louvres=[(0, 1.5, 5.2), (2, 1.0, 3.4)], entry=(3, 3.0))
    for box in plan['plant'][:3]:
        plant(*box)

# --- Head block and link ----------------------------------------------------------------------------------
hu0, hu1, hv0, hv1 = plan['head']
with model.group('EngineeringHead'):
    side_centres, side_lines = bays(hu1 - hu0, 5)
    long_centres, long_lines = bays(hv1 - hv0, 8)
    entry = plan['entrances']['head'][1] - hv0
    # Facing the bar across the light well, interrupted by the link.
    elevation((hu0, hv0), (hu1, hv0), [(c, 2.4) for c in side_centres], side_lines, keep_clear=[(lu0, lu1)])
    # Courtyard side with the entrance.
    elevation((hu1, hv0), (hu1, hv1), [(c, 2.4) for c in long_centres], long_lines,
              doors=[(min(long_centres, key=lambda c: abs(c - entry)), 3.0)])
    # North-west gable with the glass stair.
    head_stair = stairs['head']
    gable_span = (hu1 - head_stair[1], hu1 - head_stair[0])
    gable = elevation((hu1, hv1), (hu0, hv1), [(c, 2.4) for c in side_centres], side_lines, keep_clear=[gable_span])
    stair_tower(gable, gable_span[0], gable_span[1], depth, PARAPET + 1.4)
    # Road side.
    elevation((hu0, hv1), (hu0, hv0), [(c, 2.4) for c in long_centres], long_lines)
    roof_slab(hu0, hu1, hv0, hv1)
    su0, su1, sv0, sv1 = plan['headSkylight']
    model.vault('Skylight', 'Rib', su0, su1, sv0, sv1, 1.7, segments=12, rib_every=1.2, along='v', curb='Coping',
                curb_height=.5, low=ROOF)
    plant(*plan['plant'][3])
    # Glass link to the bar: dark curtain walls on both sides, slightly lower than the parapets.
    link_top = ROOF + .2
    for a, b in (((lu0, lv1), (lu0, lv0)), ((lu1, lv0), (lu1, lv1))):
        face = model.facade(a, b)
        face.curtain_wall(0, face.length, FOOT, link_top, 'Glass dark', 'Frame', 3, row=1.27, cap=.08)
        for level in FLOORS[1:] + [ROOF]:
            face.trim('Spandrel', 0, face.length, level - .34, level + .16, -.01, .02)
        face.trim('Coping', -.05, face.length + .05, link_top, link_top + .12, -.3, .06)
    roof_slab(lu0, lu1, lv0, lv1, link_top)

# The ground the halls stand on darkens their bases in the contact-shadow bake.
model.occluder((-12, -12, -.12), (95, -12, -.12), (95, 64, -.12), (-12, 64, -.12))

model.export(kit.output('/tmp/engineering-raw.glb'), ray_length=1.8, strength=.5)
