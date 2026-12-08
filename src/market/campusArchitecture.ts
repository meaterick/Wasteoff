import * as THREE from 'three';
import { campusBuildings, campusHeight, pointInPolygon, type MapPoint } from './campusLayout.ts';
import { modelledBuildings } from './campusModels.ts';

type Building = typeof campusBuildings[number];
export type Vector = [number, number, number];
export type CampusPart = 'box' | 'tree' | 'rock' | 'column' | 'octagon' | 'cone' | 'pyramid' | 'disc' |
  'barrel-roof' | 'vehicle-body' | 'vehicle-cabin' | 'wheel';
export type CampusScene = {
  part: (shape: CampusPart, at: Vector, size: Vector, color: string, rotation?: number) => void;
  shell: (outline: MapPoint[], base: number, roof: number, cladding: string, roofColor: string, modeledFront?: boolean) => void;
  beomjeong: (at: Vector, yaw: number) => void;
  sign: (title: string, at: Vector, width: number, height: number, yaw?: number, color?: string) => void;
  mesh: (vertices: number[], indices: number[], finish: string, uv: number[], cast?: boolean) => void;
};

type Profile = {
  wall: string; foundation: string; roof: string; trim: string; glass: string;
  bay: number; lowerFloors?: number; rows?: 'ribbon' | 'vertical' | 'studios';
  /** Cut the windows into a skin with brick or stone reveals, sills and framed glass. */
  recessed?: boolean;
  /** Brick pilasters after every n window bays, the photographed rhythm of the 1990s brick halls. */
  piers?: number;
  /** Glazed stair towers with sloped glass caps on the main frontage. */
  towers?: boolean;
  frame?: string;
};

// The brick halls share the engineering halls' facing brick, stone plinth and copings, and dark window frames.
const brickHall = { foundation: 'stone-plinth', roof: 'pale-rooftop', trim: 'dellsam-coping', glass: 'glazing-hall', recessed: true, frame: 'window-frame' };
const profiles: Record<Building['style'], Profile> = {
  administration: { wall: '#d7d0bf', foundation: '#c6c0ae', roof: '#7d786a', trim: '#f2ecdc', glass: '#456b68', bay: 2.36 },
  humanities: { wall: '#b49373', foundation: '#c9bfad', roof: '#72736c', trim: '#d0c1aa', glass: '#52736c', bay: 3.15, recessed: true },
  arts: { wall: '#ba9678', foundation: '#b9ac9a', roof: 'pale-rooftop', trim: '#d4c9b6', glass: 'glazing-green', bay: 3.8, rows: 'vertical', recessed: true },
  sports: { wall: '#acb3b4', foundation: '#929b9d', roof: '#555f61', trim: '#c0cbcc', glass: 'glazing-blue', bay: 4.7, rows: 'ribbon' },
  brick: { ...brickHall, wall: 'campus-brick', bay: 2.88, piers: 2 },
  stone: { wall: 'stone-cladding', foundation: 'stone-plinth', roof: '#777b72', trim: '#ccc6b7', glass: '#5b7874', bay: 3.05, recessed: true },
  glass: { wall: '#a4b1ae', foundation: '#869391', roof: 'pale-rooftop', trim: '#c2c8bc', glass: 'glazing-blue', bay: 2.60, rows: 'ribbon' },
  apartment: { wall: '#d2cabb', foundation: '#b4ada0', roof: '#676864', trim: '#b5aa99', glass: '#537478', bay: 3.1 },
  retail: { wall: '#aeb2a8', foundation: '#898f84', roof: '#575f5b', trim: '#bbc5be', glass: '#47746c', bay: 3.45, lowerFloors: 1, rows: 'ribbon' },
  engineering: { ...brickHall, wall: 'campus-brick', bay: 3.26, rows: 'studios', piers: 2, towers: true },
  social: { ...brickHall, wall: 'campus-brick', bay: 3.33, rows: 'studios', piers: 2, towers: true },
  parking: { wall: '#6c716b', foundation: '#999a90', roof: 'pale-rooftop', trim: '#babbaf', glass: '#46504c', bay: 4.8 },
  dormitory: { ...brickHall, wall: 'warm-brick', bay: 2.75, piers: 3, towers: true },
  grandstand: { wall: '#858e85', foundation: '#888a80', roof: '#929a90', trim: '#c5cabf', glass: '#47615e', bay: 3.95 },
};

type Frame = { x: number; z: number; tx: number; tz: number; nx: number; nz: number };
type Span = [number, number];
type Edge = Frame & {
  a: MapPoint; b: MapPoint; length: number; yaw: number;
  /** tan(half the turn) at the start and end corners: how far a layer set out from the wall runs past each
   * corner, per metre of offset, to meet the next face's layer. Positive at convex corners, negative at re-entrant ones. */
  grow: Span;
};
// Identifiable frontage on the surveyed outline, matched against the public campus photographs.
const facadeAnchors: Record<number, MapPoint> = {
  455430338: [72, -203], 825154288: [284, -213],
  455430335: [32, -298], 455430336: [69, -339], 455430337: [111, -378], 455430334: [7, -262],
  825154286: [285, -115], 825154287: [279, -157], 824829170: [285, -306],
  757042592: [126, -971], 1182250400: [112, -880],
};
const storefronts: Record<number, string> = {
  837267884: '단대성지프라자', 837267885: '단대프라자 1차', 837492900: '단대프라자 2차', 837492898: '단대프라자 3차', 280575890: '단대로데오타워',
};

export function orderedRing(ring: MapPoint[]) {
  const area = ring.reduce((sum, [x, z], i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + x * q[1] - q[0] * z;
  }, 0);
  return area >= 0 ? ring : [...ring].reverse();
}

function edges(ring: MapPoint[]): Edge[] {
  const list = ring.flatMap((a, i): Edge[] => {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < .15) return [];
    const tx = (b[0] - a[0]) / length;
    const tz = (b[1] - a[1]) / length;
    return [{ a, b, length, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, tx, tz,
      nx: tz, nz: -tx, yaw: Math.atan2(tz, -tx), grow: [0, 0] }];
  });
  const mitre = (p: Edge, q: Edge) =>
    Math.max(-2, Math.min(2, (p.tx * q.tz - p.tz * q.tx) / Math.max(.05, 1 + p.tx * q.tx + p.tz * q.tz)));
  list.forEach((face, i) => {
    face.grow = [mitre(list[(i + list.length - 1) % list.length], face), mitre(face, list[(i + 1) % list.length])];
  });
  return list;
}

const move = (face: Frame, along: number, outward: number, y: number): Vector =>
  [face.x + face.tx * along + face.nx * outward, y, face.z + face.tz * along + face.nz * outward];
/** The along-face extent of a layer set `depth` out from the wall, mitred to meet the neighbouring faces' layers. */
const reach = (face: Edge, depth: number): Span =>
  [-face.length / 2 - depth * face.grow[0], face.length / 2 + depth * face.grow[1]];

const up: Vector = [0, 1, 0];
const down: Vector = [0, -1, 0];
/** A quad (corners p00, p01, p10, p11) or a triangle wound to face `normal`, textured in metres. */
function surface(scene: CampusScene, corners: Vector[], normal: Vector, finish: string, cast = false, tile = 2) {
  const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = corners;
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
  const facing = (uy * vz - uz * vy) * normal[0] + (uz * vx - ux * vz) * normal[1] + (ux * vy - uy * vx) * normal[2];
  const quad = corners.length === 4;
  const indices = facing >= 0 ? (quad ? [0, 1, 2, 2, 1, 3] : [0, 1, 2]) : (quad ? [0, 2, 1, 2, 3, 1] : [0, 2, 1]);
  const across = Math.hypot(normal[0], normal[2]);
  const uv = corners.flatMap(([x, y, z]) => Math.abs(normal[1]) > across ? [x / tile, z / tile] :
    [(z * normal[0] - x * normal[2]) / across / tile, y / tile]);
  scene.mesh(corners.flat(), indices, finish, uv, cast);
}

type Mitre = [start: number | undefined, end: number | undefined];
type BlockOptions = { top?: string | false; back?: boolean; bottom?: boolean; cast?: boolean; mitre?: Mitre };
/** A box set against a face: `along` it, `out` from the wall line and over `height`, textured in metres. An end
 * given a mitre factor (Edge.grow) is cut to meet the neighbouring face's layer instead of being capped. */
function block(scene: CampusScene, face: Frame, [a0, a1]: Span, [d0, d1]: Span, [y0, y1]: Span, finish: string,
  { top = finish, back = false, bottom = false, cast = true, mitre = [undefined, undefined] }: BlockOptions = {}) {
  const lo = (d: number) => a0 - d * (mitre[0] ?? 0), hi = (d: number) => a1 + d * (mitre[1] ?? 0);
  if (hi(d1) - lo(d1) < .01 || hi(d0) - lo(d0) < .01 || d1 - d0 < .005 || y1 - y0 < .005) return;
  const p = (a: number, d: number, y: number) => move(face, a, d, y);
  const n: Vector = [face.nx, 0, face.nz], t: Vector = [face.tx, 0, face.tz];
  surface(scene, [p(lo(d1), d1, y0), p(lo(d1), d1, y1), p(hi(d1), d1, y0), p(hi(d1), d1, y1)], n, finish, cast);
  if (back) surface(scene, [p(lo(d0), d0, y0), p(lo(d0), d0, y1), p(hi(d0), d0, y0), p(hi(d0), d0, y1)], [-n[0], 0, -n[2]], finish, cast);
  if (mitre[0] === undefined) surface(scene, [p(a0, d0, y0), p(a0, d0, y1), p(a0, d1, y0), p(a0, d1, y1)], [-t[0], 0, -t[2]], finish, cast);
  if (mitre[1] === undefined) surface(scene, [p(a1, d0, y0), p(a1, d0, y1), p(a1, d1, y0), p(a1, d1, y1)], t, finish, cast);
  const level = (y: number, normal: Vector, material: string) =>
    surface(scene, [p(lo(d0), d0, y), p(lo(d1), d1, y), p(hi(d0), d0, y), p(hi(d1), d1, y)], normal, material, cast);
  if (top) level(y1, up, top);
  if (bottom) level(y0, down, finish);
}

/** A stone base course whose foot follows the ground along the face, so a hall does not float where the site falls away. */
function plinth(scene: CampusScene, face: Edge, ledge: number, depth: number, top: number, finish: string) {
  const [start, end] = reach(face, depth);
  const steps = Math.max(1, Math.ceil((end - start) / 3.5));
  const n: Vector = [face.nx, 0, face.nz];
  let previous: Vector[] | undefined;
  for (let i = 0; i <= steps; i++) {
    const along = start + (end - start) * i / steps;
    const [x, , z] = move(face, along, depth, 0);
    const column = [move(face, along, depth, Math.min(top - .25, campusHeight(x, z) - .5)), move(face, along, depth, top)];
    if (previous) surface(scene, [...previous, ...column], n, finish, true);
    previous = column;
  }
  const inner = reach(face, ledge);
  surface(scene, [move(face, inner[0], ledge, top), move(face, start, depth, top), move(face, inner[1], ledge, top),
    move(face, end, depth, top)], up, finish, true);
}

function recessedRow(scene: CampusScene, face: Edge, profile: Profile, building: Building, floor: number,
  base: number, floorH: number, bays: number, spacing: number, solid: Span[]) {
  const deep = profile.piers !== undefined;
  const tall = profile.rows === 'vertical';
  const finish = floor < (profile.lowerFloors ?? 0) ? 'dellsam-coping' : profile.wall;
  const sill = finish.startsWith('#') ? finish : '#cfcabf';
  const outer = deep ? .36 : .28;
  const back = .033;
  const bottom = base + floorH * (tall ? .25 : deep ? .27 : .31);
  const top = base + floorH * (tall ? .86 : deep ? .8 : .78);
  const [start, end] = reach(face, outer);
  const quad = (corners: Vector[], material: string, uv: number[], cast = false) =>
    scene.mesh(corners.flat(), [0, 1, 2, 2, 1, 3], material, uv, cast);
  const facePanel = (left: number, right: number, low: number, high: number, depth: number, material: string, cast = false) => {
    if (right <= left || high <= low) return;
    const uv = [left / 2.1, low / 2, left / 2.1, high / 2, right / 2.1, low / 2, right / 2.1, high / 2];
    quad([move(face, left, depth, low), move(face, left, depth, high),
      move(face, right, depth, low), move(face, right, depth, high)], material, uv, cast);
  };
  const width = spacing * (tall ? .49 : deep ? .62 : .66);
  const openings = Array.from({ length: bays }, (_, i) => (i - (bays - 1) / 2) * spacing)
    .filter(along => !solid.some(([left, right]) => along > left && along < right))
    .map(along => [along - width / 2, along + width / 2]);
  facePanel(start, end, base, bottom, outer, finish, true);
  facePanel(start, end, top, base + floorH, outer, finish, true);
  let previous = start;
  for (const [index, [left, right]] of openings.entries()) {
    facePanel(previous, left, bottom, top, outer, finish, true);
    previous = right;
    const jambUV = [0, bottom / 2, 0, top / 2, .18, bottom / 2, .18, top / 2];
    quad([move(face, left, outer, bottom), move(face, left, outer, top),
      move(face, left, back, bottom), move(face, left, back, top)], finish, jambUV);
    quad([move(face, right, back, bottom), move(face, right, back, top),
      move(face, right, outer, bottom), move(face, right, outer, top)], finish, jambUV);
    const sillUV = [left / 2, 0, left / 2, .22, right / 2, 0, right / 2, .22];
    quad([move(face, left, outer + .05, bottom - .024), move(face, left, back, bottom),
      move(face, right, outer + .05, bottom - .024), move(face, right, back, bottom)], finish, sillUV);
    quad([move(face, left, back, top), move(face, left, outer, top),
      move(face, right, back, top), move(face, right, outer, top)], finish, sillUV);
    const center = (left + right) / 2, height = top - bottom;
    // Paired casements under a fixed upper light on the brick halls; a low transom elsewhere.
    const middle = bottom + height * (deep ? .7 : .42);
    const id = building.id + index * 23 + floor * 17 + Math.round(face.x) * 5;
    const pane = id % 13 === 0 ? 'glazing-shaded' : id % 5 === 0 ? 'glazing-clear' : profile.glass;
    facePanel(left, right, bottom, top, back, pane);
    if (id % 7 === 0) facePanel(left + .058, right - .058, deep ? bottom + .05 : middle + .04, deep ? middle - .04 : top - .053, back + .006, 'glazing-shaded');
    const frame = profile.frame ?? 'window-aluminum';
    for (const along of [left + .028, right - .028, center]) {
      if (along === center && !(deep || width > 1.45)) continue;
      scene.part('box', move(face, along, back + .045, (bottom + top) / 2), [.057, height, .072], frame, face.yaw);
    }
    for (const y of [bottom + .03, middle, top - .03]) {
      scene.part('box', move(face, center, back + .043, y), [width, .055, .068], frame, face.yaw);
    }
    scene.part('box', move(face, center, outer - .09, bottom - .039), [width + .125, .073, .32], sill, face.yaw);
  }
  facePanel(previous, end, bottom, top, outer, finish, true);
}

/** A glazed stair tower standing proud of the face and rising past the parapet under a sloped glass roof. */
function stairTower(scene: CampusScene, face: Edge, profile: Profile, along: number, width: number,
  base: number, cap: number, floorH: number, floors: number, skin: number) {
  const depth = skin + 1.3;
  const a0 = along - width / 2, a1 = along + width / 2;
  const sill = base + .3, front = cap + 1.15, rear = cap + 2.55;
  const p = (a: number, d: number, y: number) => move(face, a, d, y);
  const n: Vector = [face.nx, 0, face.nz], t: Vector = [face.tx, 0, face.tz], left: Vector = [-t[0], 0, -t[2]];
  const frame = profile.frame ?? 'window-aluminum';
  const [gx, , gz] = p(along, depth, 0);
  block(scene, face, [a0 - .06, a1 + .06], [skin, depth + .06], [Math.min(base, campusHeight(gx, gz)) - .5, sill], profile.foundation);
  surface(scene, [p(a0, depth, sill), p(a0, depth, front), p(a1, depth, sill), p(a1, depth, front)], n, 'glazing-tower', true);
  for (const [a, side] of [[a0, left], [a1, t]] as const) {
    surface(scene, [p(a, skin, sill), p(a, skin, front), p(a, depth, sill), p(a, depth, front)], side, 'glazing-tower', true);
    surface(scene, [p(a, depth, front), p(a, skin, front), p(a, skin, rear)], side, 'glazing-tower', true);
    scene.part('box', p(a, depth - .03, (sill + front) / 2), [.09, front - sill, .09], frame, face.yaw);
    scene.part('box', p(a, (skin + depth) / 2, front - .05), [.08, .1, depth - skin], frame, face.yaw);
  }
  // Sloped glass roof, its ribs, and the brick back of the tower where it rises above the main roof.
  const slope: Vector = [face.nx * (rear - front), depth - skin, face.nz * (rear - front)];
  surface(scene, [p(a0, depth, front), p(a0, skin, rear), p(a1, depth, front), p(a1, skin, rear)], slope, 'glazing-tower', true);
  for (const a of [a0 + .05, along, a1 - .05]) {
    surface(scene, [p(a - .045, depth + .01, front + .012), p(a - .045, skin, rear + .012),
      p(a + .045, depth + .01, front + .012), p(a + .045, skin, rear + .012)], slope, frame);
  }
  surface(scene, [p(a0, skin, cap), p(a0, skin, rear), p(a1, skin, cap), p(a1, skin, rear)], [-n[0], 0, -n[2]], profile.wall, true);
  const columns = Math.max(2, Math.round(width / 1.2));
  for (let i = 1; i < columns; i++) {
    scene.part('box', p(a0 + width * i / columns, depth + .03, (sill + front) / 2), [.065, front - sill, .07], frame, face.yaw);
  }
  scene.part('box', p(along, depth + .03, front - .05), [width + .06, .1, .08], frame, face.yaw);
  for (let k = 1; k <= floors; k++) {
    // Dark spandrels at the landings, one between each storey, and a transom halfway up each flight.
    const y = Math.min(front - .7, base + floorH * k);
    surface(scene, [p(a0, depth + .012, y - .38), p(a0, depth + .012, y + .18), p(a1, depth + .012, y - .38), p(a1, depth + .012, y + .18)], n, 'spandrel');
    for (const [a, side] of [[a0 - .012, left], [a1 + .012, t]] as const) {
      surface(scene, [p(a, skin, y - .38), p(a, skin, y + .18), p(a, depth, y - .38), p(a, depth, y + .18)], side, 'spandrel');
    }
    scene.part('box', p(along, depth + .03, y - floorH / 2), [width, .06, .07], frame, face.yaw);
  }
}

/** A framed glass lobby in a stone surround under a cantilevered canopy, at the middle of the main face. */
function entrance(scene: CampusScene, face: Edge, profile: Profile, base: number, half: number, skin: number) {
  const frame = profile.frame ?? 'window-aluminum';
  const p = (a: number, d: number, y: number) => move(face, a, d, y);
  const floor = base + .12, head = base + 3.0;
  surface(scene, [p(-half, skin + .02, floor), p(-half, skin + .02, head), p(half, skin + .02, floor), p(half, skin + .02, head)],
    [face.nx, 0, face.nz], 'glazing-tower');
  const leaves = Math.max(4, Math.round(half * 2 / 1.25));
  for (let i = 0; i <= leaves; i++) {
    scene.part('box', p(-half + 2 * half * i / leaves, skin + .06, (floor + head) / 2), [.08, head - floor, .08], frame, face.yaw);
  }
  for (const y of [floor + .05, base + 2.35, head - .04]) scene.part('box', p(0, skin + .06, y), [2 * half, .08, .08], frame, face.yaw);
  block(scene, face, [-half - .4, -half], [skin, skin + .14], [base - .2, head + .1], profile.trim);
  block(scene, face, [half, half + .4], [skin, skin + .14], [base - .2, head + .1], profile.trim);
  block(scene, face, [-half - 1.2, half + 1.2], [skin, skin + 2.6], [head + .1, head + .42], profile.trim, { bottom: true });
}

function roofDeck(scene: CampusScene, building: Building, profile: Profile, face: Edge, cap: number) {
  const wings = building.style === 'dormitory';
  const brick = profile.piers !== undefined;
  const plantRoom = brick && !wings;
  const width = plantRoom ? Math.min(16, face.length * .3) : Math.min(30, face.length * .52);
  const depth = plantRoom ? Math.min(8.2, width * .62) : Math.min(10.3, width * .63);
  if (width < 5.4) return;
  const inset = [depth * .67, depth + 1, depth + 5, depth + 12].find(candidate =>
    [-1, 1].every(a => [-1, 1].every(b => {
      const [x, , z] = move(face, a * width / 2, -candidate + b * depth / 2, cap);
      return pointInPolygon(x, z, building.outline);
    })));
  if (inset === undefined) return;
  // The penthouse is laid out in a frame parallel to the main face, `inset` metres in from it.
  const deck: Frame = { ...face, x: face.x - face.nx * inset, z: face.z - face.nz * inset };
  const box = (u: number, v: number, y: number, size: Vector, color: string) =>
    scene.part('box', move(deck, u, v, y), size, color, face.yaw);
  const lift = plantRoom ? 3.3 : wings ? 2.75 : 1.18 + building.id % 5 * .22;
  if (brick) {
    block(scene, deck, [-width / 2, width / 2], [-depth / 2, depth / 2], [cap, cap + lift], profile.wall, { back: true, top: false });
    block(scene, deck, [-width / 2 - .1, width / 2 + .1], [-depth / 2 - .1, depth / 2 + .1], [cap + lift, cap + lift + .16],
      profile.trim, { back: true, top: 'pale-rooftop' });
  } else {
    box(0, 0, cap + lift / 2, [width, lift, depth], '#ada99b');
    box(0, 0, cap + lift + .07, [width + .22, .18, depth + .20], 'pale-rooftop');
  }
  if (wings) {
    const n = Math.max(2, Math.floor(width / 2.5));
    for (let i = 0; i < n; i++) {
      const u = width * ((i + .5) / n - .5);
      box(u, depth / 2 + .064, cap + lift * .55, [1.31, lift * .62, .14], 'glazing-green');
    }
  } else if (plantRoom) {
    // Louvred plant-room vents on both long faces, and a row of condensers on the roof behind.
    for (const side of [1, -1]) {
      for (const u of [-.27, .27]) {
        const v = side * (depth / 2 + .015);
        surface(scene, [move(deck, width * u - 1.1, v, cap + .5), move(deck, width * u - 1.1, v, cap + lift - .55),
          move(deck, width * u + 1.1, v, cap + .5), move(deck, width * u + 1.1, v, cap + lift - .55)],
        [face.nx * side, 0, face.nz * side], 'plant-louvre', false, 1);
      }
    }
    const units = Math.max(2, Math.floor(width / 2.2));
    for (let i = 0; i < units; i++) {
      const u = (i - (units - 1) / 2) * 1.9, v = -depth / 2 - 2.1;
      const [x, , z] = move(deck, u, v, cap);
      if (!pointInPolygon(x, z, building.outline)) continue;
      box(u, v, cap + .5, [1.25, 1.0, 1.25], '#a7aba6');
      scene.part('column', move(deck, u, v, cap + 1.03), [.92, .06, .92], '#3d4341');
    }
  }
  for (const u of [-.31, .31]) {
    box(width * u, -.18, cap + lift + .36, [1.38, .51, 2.2], '#767e79');
    box(width * u, -.18, cap + lift + .62, [1.48, .11, 2.28], '#c9c9ba');
    box(width * u, 1.47, cap + lift + .28, [1.46, .28, .48], '#aaa89d');
  }
}

export function modelCampusBuildings(scene: CampusScene) {
  for (const building of campusBuildings) {
    if (building.style === 'grandstand' || modelledBuildings.has(building.id)) continue;
    const ring = orderedRing(building.outline);
    const profile = profiles[building.style];
    const sides = edges(ring);
    const anchor = facadeAnchors[building.id];
    // The anchored frontage is the nearest face to the anchor, passing over short jogs in the outline.
    const miss = (face: Edge) => anchor ? Math.hypot(face.x - anchor[0], face.z - anchor[1]) + Math.max(0, 8 - face.length) * 4 : 0;
    const main = anchor ? sides.reduce((best, face) => miss(face) < miss(best) ? face : best) : sides.reduce((best, face) =>
      face.length * (1 + face.nz * .12) > best.length * (1 + best.nz * .12) ? face : best);
    const y = campusHeight(main.x + main.nx, main.z + main.nz) - .12;
    const h = building.height;
    const floors = Math.max(1, Math.round(building.floors));
    const floorH = h / floors;
    const cap = y + h;
    const administration = building.style === 'administration';
    const cladding = administration ? 'beomjeong-granite' : profile.wall;
    const box = (at: Vector, size: Vector, color: string, yaw = main.yaw) => scene.part('box', at, size, color, yaw);
    scene.shell(ring, y, cap, cladding, profile.roof, administration);
    const deep = profile.piers !== undefined;
    const skin = deep ? .36 : .28;
    const towers = profile.towers && floors >= 3 && main.length >= 24
      ? [main.length * -.35, main.length * .33].map(along => ({ along, width: Math.min(4.9, main.length * .11) })) : [];
    const lobby = deep ? Math.min(4.2, main.length * .14) : 3.2;
    const doorway = profile.recessed && building.style !== 'humanities' && main.length >= 12;

    for (const face of sides) {
      const isMain = face === main;
      if (profile.recessed) {
        // Skin, reveals, plinth and parapet run round every face, mitred at the corners.
        const bays = face.length >= 2 ? Math.max(1, Math.round(face.length / profile.bay)) : 0;
        const spacing = face.length / (bays + .28);
        const keep: Span[] = isMain ? towers.map(({ along, width }) => [along - width / 2 - .7, along + width / 2 + .7]) : [];
        const entry: Span[] = isMain && (doorway || building.style === 'humanities')
          ? [[-(doorway ? lobby + .25 : 3.8), doorway ? lobby + .25 : 3.8]] : [];
        const plinthTop = y + (deep ? Math.min(.9, floorH * .27 - .12) : .3);
        plinth(scene, face, skin, skin + .06, plinthTop, profile.foundation);
        for (let floor = 0; floor < floors; floor++) {
          recessedRow(scene, face, profile, building, floor, y + floorH * floor, floorH, bays, spacing, floor ? keep : [...keep, ...entry]);
        }
        const coping = deep ? profile.trim : '#ddd9cb';
        block(scene, face, [-face.length / 2, face.length / 2], [0, skin], [cap, cap + .85], deep ? profile.wall : profile.trim,
          { back: true, top: false, mitre: face.grow });
        block(scene, face, [-face.length / 2, face.length / 2], [-.06, skin + .07], [cap + .85, cap + .98], coping,
          { back: true, mitre: face.grow });
        if (!deep || !bays) continue;
        // Brick pilasters after every few bays and on the convex corners, as on the engineering halls.
        const piers: [Span, Mitre][] = [];
        for (let k = profile.piers! - 1; k < bays - 1; k += profile.piers!) {
          const along = (k + .5 - (bays - 1) / 2) * spacing;
          if (![...keep, ...entry].some(([left, right]) => along > left - .4 && along < right + .4)) {
            piers.push([[along - .31, along + .31], [undefined, undefined]]);
          }
        }
        if (face.grow[0] > .3) piers.push([[-face.length / 2, -face.length / 2 - skin * face.grow[0] + .62], [face.grow[0], undefined]]);
        if (face.grow[1] > .3) piers.push([[face.length / 2 + skin * face.grow[1] - .62, face.length / 2], [undefined, face.grow[1]]]);
        for (const [span, mitre] of piers) {
          block(scene, face, span, [skin, skin + .17], [plinthTop, cap + .85], profile.wall, { top: false, mitre });
          block(scene, face, [span[0] - .04, span[1] + .04], [skin + .07, skin + .21], [cap + .85, cap + .98], coping, { mitre });
        }
        continue;
      }
      if (face.length < 3) continue;
      if (administration && face.nx < -.6 && face.nz > .6) continue;
      const bays = Math.max(1, Math.round(face.length / profile.bay));
      const spacing = face.length / (bays + .28);
      if (building.style === 'parking') {
        for (let floor = 0; floor < floors; floor++) {
          const deck = y + floorH * (floor + 1);
          box(move(face, 0, .17, deck - .19), [face.length, .42, .74], '#b8b9ad', face.yaw);
          box(move(face, 0, .11, deck - floorH * .56), [face.length - .3, floorH * .53, .22], '#424845', face.yaw);
          for (let index = 0; index < bays; index++) {
            const along = (index - (bays - 1) / 2) * spacing;
            box(move(face, along, .37, deck - floorH * .52), [.39, floorH * .79, .38], profile.trim, face.yaw);
          }
        }
        continue;
      }
      const portion = isMain ? 3.8 : 0;
      const storey = (profile.lowerFloors ?? 0) * floorH;
      if (storey) box(move(face, 0, .025, y + storey / 2), [face.length, storey, .11], profile.foundation, face.yaw);
      box(move(face, 0, .10, y + .14), [face.length + .04, .25, .20], profile.foundation, face.yaw);
      box(move(face, 0, .11, cap + .25), [face.length + .12, .74, .23], profile.trim, face.yaw);
      box(move(face, 0, .13, cap + .67), [face.length + .16, .135, .30], '#ddd9cb', face.yaw);
      for (let floor = 0; floor < floors; floor++) {
        const level = y + floorH * (floor + .56);
        if (profile.rows === 'ribbon') {
          // Continuous glazing between slab bands: mullions at about 1.3 m, a transom, and fins at each bay.
          const run = Math.max(.45, face.length - .70), band = floorH * .52;
          box(move(face, 0, .115, level), [run, band, .14], profile.glass, face.yaw);
          box(move(face, 0, .2, level - band * .18), [run, .05, .05], 'window-frame', face.yaw);
          box(move(face, 0, .17, y + floorH * floor + .06), [face.length + .02, .16, .3], profile.trim, face.yaw);
          const mullions = Math.max(1, Math.round(run / 1.3));
          for (let m = 1; m < mullions; m++) {
            box(move(face, -run / 2 + run * m / mullions, .2, level), [.055, band, .06], 'window-frame', face.yaw);
          }
          for (let b = 0; b < bays; b++) {
            const along = (b - (bays - 1) / 2) * spacing;
            box(move(face, along, .24, level), [.13, floorH * .56, .22], profile.trim, face.yaw);
          }
          continue;
        }
        for (let b = 0; b < bays; b++) {
          const along = (b - (bays - 1) / 2) * spacing;
          if (floor === 0 && Math.abs(along) < portion) continue;
          const tall = profile.rows === 'vertical';
          const width = spacing * (tall ? .47 : .58);
          const height = floorH * (tall ? .65 : .48);
          const pale = (b * 17 + floor * 13 + building.id) % 21 < 3;
          box(move(face, along, .103, level), [width + .20, height + .18, .19], '#4f514a', face.yaw);
          box(move(face, along, .198, level), [width, height, .062], pale ? 'glazing-shaded' : profile.glass, face.yaw);
          box(move(face, along, .239, level - height * .15), [width, .053, .077], '#87938c', face.yaw);
          box(move(face, along, .25, level - height / 2 - .07), [width + .22, .115, .31], profile.trim, face.yaw);
        }
        if (building.style === 'apartment') {
          box(move(face, 0, .055, level - floorH * .43), [face.length, .14, .18], profile.trim, face.yaw);
        }
      }
    }

    if (!administration && building.style !== 'sports' && building.style !== 'parking' && building.style !== 'apartment') {
      roofDeck(scene, building, profile, main, cap);
    }
    for (const { along, width } of towers) stairTower(scene, main, profile, along, width, y, cap, floorH, floors, skin);
    if (doorway) entrance(scene, main, profile, y, lobby, skin);
    if (administration) {
      scene.beomjeong([main.x, y, main.z], main.yaw);
      scene.sign('단국대학교', move(main, 0, -4.30, y + 3.98), 5.8, .43, main.yaw, '#234864');
    } else if (building.style === 'humanities') {
      box(move(main, 0, .26, y + h * .46), [main.length * .62, h * .76, .39], '#426c6c');
      for (let level = 1; level < floors; level++) {
        box(move(main, 0, .55, y + floorH * level), [main.length * .65, .23, .45], '#cdc5b1');
      }
      for (let j = -5; j <= 5; j++) box(move(main, j * 2, .56, y + h * .48), [.15, h * .78, .17], '#cecbb7');
    } else if (building.style === 'sports') {
      const long = sides.reduce((best, face) => face.length > best.length ? face : best);
      const maxDepth = Math.max(...ring.map(([x, z]) => -((x - long.x) * long.nx + (z - long.z) * long.nz)));
      const mid = move(long, 0, -maxDepth / 2, cap - .04);
      scene.part('barrel-roof', mid, [long.length + .65, 7.05, maxDepth + .38], 'standing-seam', long.yaw);
      for (const edge of [-1, 1]) {
        box(move(long, 0, -maxDepth / 2 + edge * maxDepth / 2, cap + .09), [long.length + .8, .24, .46],
          '#96a29e', long.yaw);
      }
    } else if (storefronts[building.id]) {
      box(move(main, 0, .31, y + 1.64), [main.length * .88, 2.97, .32], '#364f52');
      for (let i = -3; i <= 3; i++) box(move(main, i * main.length * .12, .5, y + 1.65), [.14, 2.98, .11], '#a1b3ba');
    }

    if (!administration && (building.landmark || storefronts[building.id]) && building.label) {
      const label = storefronts[building.id] ?? building.label.replace(/\(.*\)/, '');
      const width = Math.min(main.length * .85, Math.max(3.9, label.length * .58));
      // Over a lobby the name stands on the canopy's front edge; elsewhere it is fixed to the wall.
      if (doorway) scene.sign(label, move(main, 0, skin + 2.45, y + 3.86), Math.min(width, lobby * 2 + 2), .62, main.yaw);
      else scene.sign(label, move(main, 0, .70, y + 3.10), width, .77, main.yaw);
    }
  }
}

export function triangulate(ring: MapPoint[]) {
  return THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
}
