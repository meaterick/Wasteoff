import * as THREE from 'three';
import { campusBuildings, campusHeight, concertHallId, historyHallId, libraryBase, pointInPolygon, type MapPoint } from './campusLayout';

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
};

const profiles: Record<Building['style'], Profile> = {
  administration: { wall: '#d7d0bf', foundation: '#c6c0ae', roof: '#7d786a', trim: '#f2ecdc', glass: '#456b68', bay: 2.36 },
  library: { wall: 'library-stone', foundation: '#aeb6b4', roof: 'pale-rooftop', trim: '#c7ceca', glass: 'glazing-green', bay: 2.85, lowerFloors: 2 },
  union: { wall: 'hyedang', foundation: '#ccc4b0', roof: 'pale-rooftop', trim: '#d9d1bf', glass: 'glazing-green', bay: 3.05, lowerFloors: 2, rows: 'vertical' },
  humanities: { wall: '#b49373', foundation: '#c9bfad', roof: '#72736c', trim: '#d0c1aa', glass: '#52736c', bay: 3.15 },
  arts: { wall: '#ba9678', foundation: '#b9ac9a', roof: 'pale-rooftop', trim: '#d4c9b6', glass: 'glazing-green', bay: 3.8, rows: 'vertical' },
  sports: { wall: '#acb3b4', foundation: '#929b9d', roof: '#555f61', trim: '#c0cbcc', glass: 'glazing-blue', bay: 4.7, rows: 'ribbon' },
  brick: { wall: 'campus-brick', foundation: '#bdb3a0', roof: 'pale-rooftop', trim: '#c8b8a1', glass: 'glazing-green', bay: 2.88 },
  stone: { wall: '#bdb7a5', foundation: '#a5a293', roof: '#777b72', trim: '#ccc6b7', glass: '#5b7874', bay: 3.05 },
  glass: { wall: '#a4b1ae', foundation: '#869391', roof: 'pale-rooftop', trim: '#c2c8bc', glass: 'glazing-blue', bay: 2.60, rows: 'ribbon' },
  apartment: { wall: '#d2cabb', foundation: '#b4ada0', roof: '#676864', trim: '#b5aa99', glass: '#537478', bay: 3.1 },
  retail: { wall: '#aeb2a8', foundation: '#898f84', roof: '#575f5b', trim: '#bbc5be', glass: '#47746c', bay: 3.45, lowerFloors: 1, rows: 'ribbon' },
  engineering: { wall: 'engineering-brick', foundation: '#aaa394', roof: 'pale-rooftop', trim: '#beb3a4', glass: 'glazing-green', bay: 3.26, lowerFloors: 1, rows: 'studios' },
  social: { wall: 'campus-brick', foundation: '#b8aa98', roof: 'pale-rooftop', trim: '#d1c3b2', glass: 'glazing-green', bay: 3.33, rows: 'studios' },
  parking: { wall: '#6c716b', foundation: '#999a90', roof: 'pale-rooftop', trim: '#babbaf', glass: '#46504c', bay: 4.8 },
  dormitory: { wall: 'warm-brick', foundation: '#c1b7a3', roof: 'pale-rooftop', trim: '#ddd4b9', glass: 'glazing-green', bay: 2.75 },
  grandstand: { wall: '#858e85', foundation: '#888a80', roof: '#929a90', trim: '#c5cabf', glass: '#47615e', bay: 3.95 },
};

type Edge = { a: MapPoint; b: MapPoint; length: number; x: number; z: number; nx: number; nz: number; yaw: number; tx: number; tz: number };
// Identifiable frontage on the surveyed outline, matched against the public campus photographs.
const facadeAnchors: Record<number, MapPoint> = {
  455430338: [72, -203], 455430339: [161, -303], 455428875: [243, -404], 825154288: [284, -213],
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
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < .15) return [];
    const tx = (b[0] - a[0]) / length;
    const tz = (b[1] - a[1]) / length;
    return [{ a, b, length, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, tx, tz,
      nx: tz, nz: -tx, yaw: Math.atan2(tz, -tx) }];
  });
}

const move = (face: Edge, along: number, outward: number, y: number): Vector =>
  [face.x + face.tx * along + face.nx * outward, y, face.z + face.tz * along + face.nz * outward];

const deeplyRecessed = new Set<Building['style']>(['library', 'union', 'humanities', 'engineering', 'social', 'arts']);
const libraryEntrance: [MapPoint, MapPoint] = [[155.8, -294.8], [166.5, -283.9]];

function recessedRow(scene: CampusScene, face: Edge, profile: Profile, building: Building, floor: number,
  base: number, floorH: number, bays: number, spacing: number, entranceWidth: number) {
  const library = building.style === 'library';
  const brick = building.style === 'engineering';
  const tall = library && floor > 1 || profile.rows === 'vertical';
  const ribbon = library && floor < 2;
  const finish = floor < (profile.lowerFloors ?? 0) && !library ? 'dellsam-coping' : profile.wall;
  const outer = brick ? .36 : library ? .24 : .28;
  const back = .033;
  const bottom = base + floorH * (ribbon ? .23 : tall ? .25 : .31);
  const top = base + floorH * (ribbon ? .81 : tall ? .86 : .78);
  const edge = face.length / 2 - .055;
  const stoneJamb = library || floor < (profile.lowerFloors ?? 0);
  const jamb = stoneJamb ? 'dellsam-coping' : finish;
  const quad = (corners: Vector[], material: string, uv: number[], cast = false) =>
    scene.mesh(corners.flat(), [0, 1, 2, 2, 1, 3], material, uv, cast);
  const facePanel = (left: number, right: number, low: number, high: number, depth: number, material: string, cast = false) => {
    if (right <= left || high <= low) return;
    const uv = [left / 2.1, low / 2, left / 2.1, high / 2, right / 2.1, low / 2, right / 2.1, high / 2];
    quad([move(face, left, depth, low), move(face, left, depth, high),
      move(face, right, depth, low), move(face, right, depth, high)], material, uv, cast);
  };
  const width = spacing * (ribbon ? .92 : tall ? .49 : brick ? .62 : .66);
  const openings = Array.from({ length: bays }, (_, i) => (i - (bays - 1) / 2) * spacing)
    .filter(along => floor !== 0 || Math.abs(along) >= entranceWidth)
    .map(along => [along - width / 2, along + width / 2]);
  facePanel(-edge, edge, base, bottom, outer, finish, true);
  facePanel(-edge, edge, top, base + floorH, outer, finish, true);
  let previous = -edge;
  for (const [index, [left, right]] of openings.entries()) {
    facePanel(previous, left, bottom, top, outer, finish, true);
    previous = right;
    const jambUV = [0, bottom / 2, 0, top / 2, .18, bottom / 2, .18, top / 2];
    quad([move(face, left, outer, bottom), move(face, left, outer, top),
      move(face, left, back, bottom), move(face, left, back, top)], jamb, jambUV);
    quad([move(face, right, back, bottom), move(face, right, back, top),
      move(face, right, outer, bottom), move(face, right, outer, top)], jamb, jambUV);
    const sillUV = [left / 2, 0, left / 2, .22, right / 2, 0, right / 2, .22];
    quad([move(face, left, outer + .05, bottom - .024), move(face, left, back, bottom),
      move(face, right, outer + .05, bottom - .024), move(face, right, back, bottom)], jamb, sillUV);
    quad([move(face, left, back, top), move(face, left, outer, top),
      move(face, right, back, top), move(face, right, outer, top)], jamb, sillUV);
    const center = (left + right) / 2, height = top - bottom;
    const middle = bottom + height * (brick ? .34 : .42);
    const id = building.id + index * 23 + floor * 17 + Math.round(face.x) * 5;
    const pane = id % 13 === 0 ? 'glazing-shaded' : id % 5 === 0 ? 'glazing-clear' : profile.glass;
    facePanel(left, right, bottom, top, back, pane);
    if (id % 7 === 0) facePanel(left + .058, right - .058, middle + .04, top - .053, back + .006, 'glazing-shaded');
    const frame = 'window-aluminum';
    for (const along of [left + .028, right - .028, center]) {
      if (along === center && !(brick || ribbon || width > 1.45)) continue;
      scene.part('box', move(face, along, back + .045, (bottom + top) / 2), [.057, height, .072], frame, face.yaw);
    }
    for (const y of [bottom + .03, middle, top - .03]) {
      scene.part('box', move(face, center, back + .043, y), [width, .055, .068], frame, face.yaw);
    }
    scene.part('box', move(face, center, outer - .09, bottom - .039), [width + .125, .073, .32], jamb, face.yaw);
  }
  facePanel(previous, edge, bottom, top, outer, finish, true);
}

function modelLibraryEntrance(scene: CampusScene, base: number) {
  const front = edges(libraryEntrance)[0];
  const width = front.length;
  const box = (u: number, depth: number, y: number, size: Vector, finish: string) =>
    scene.part('box', move(front, u, depth, base + y), size, finish, front.yaw);
  box(0, .39, 5.73, [width + .1, 4.16, .20], 'glazing-dark');
  for (let bay = -5; bay <= 5; bay++) {
    const x = bay * width / 11;
    box(x, .517, 5.74, [width / 11 - .071, 1.90, .035], bay % 3 ? 'glazing-green' : 'glazing-clear');
    box(x, .508, 7.18, [width / 11 - .071, .97, .035], 'glazing-blue');
    box(x - width / 22, .543, 5.76, [.080, 4.13, .079], 'window-aluminum');
  }
  for (const y of [3.73, 4.77, 6.73, 7.78]) box(0, .56, y, [width, .095, .086], 'window-aluminum');
  box(0, .37, 1.73, [8.25, 3.40, .22], 'glazing-dark');
  for (let door = -3; door <= 3; door++) {
    box(door * 1.10, .54, 1.44, [1.02, 2.60, .065], 'glazing-blue');
    box(door * 1.1 + .56, .592, 1.49, [.053, 2.86, .08], 'window-aluminum');
    box(door * 1.10 + .38, .63, 1.21, [.043, .35, .069], 'satin-steel');
  }
  box(0, .54, 2.80, [8.21, .103, .15], 'window-aluminum');
  for (const u of [-3.8, 3.8]) box(u, 3.67, 1.72, [.22, 3.44, .22], 'satin-steel');
  const arc = (u: number) => base + 3.41 + 1.19 * Math.sqrt(Math.max(0, 1 - (u / 4.12) ** 2));
  for (let i = 0; i < 16; i++) {
    const u = -4.12 + 8.24 * i / 16, v = u + 8.24 / 16;
    const roof = [move(front, u, .32, arc(u)), move(front, v, .32, arc(v)),
      move(front, u, 4.02, arc(u)), move(front, v, 4.02, arc(v))];
    scene.mesh(roof.flat(), [0, 1, 2, 2, 1, 3], 'canopy-glass', [0, 0, 1, 0, 0, 1, 1, 1]);
    box(u, 2.17, arc(u) - base + .015, [.066, .082, 3.79], 'satin-steel');
    const nose = [move(front, u, 4.03, arc(u) - .11), move(front, u, 4.03, arc(u) + .045),
      move(front, v, 4.03, arc(v) - .11), move(front, v, 4.03, arc(v) + .045)];
    scene.mesh(nose.flat(), [0, 1, 2, 2, 1, 3], 'satin-steel', [0, 0, 0, 1, 1, 0, 1, 1]);
  }
  scene.sign('퇴계기념중앙도서관', move(front, 0, .608, base + 3.18), 4.9, .42, front.yaw);
}

function roofDeck(scene: CampusScene, building: Building, face: Edge, cap: number) {
  const { length, yaw } = face;
  const width = Math.min(30, length * .52);
  const depth = Math.min(10.3, width * .63);
  if (width < 5.4) return;
  const wings = building.style === 'library' || building.style === 'dormitory' || building.style === 'union';
  const inset = [depth * .67, depth + 1, depth + 5, depth + 12].find(candidate =>
    [-1, 1].every(a => [-1, 1].every(b => {
      const [x, , z] = move(face, a * width / 2, -candidate + b * depth / 2, cap);
      return pointInPolygon(x, z, building.outline);
    })));
  if (inset === undefined) return;
  const box = (u: number, v: number, y: number, size: Vector, color: string) =>
    scene.part('box', move(face, u, v - inset, y), size, color, yaw);
  const lift = wings ? (building.style === 'library' ? 3.65 : 2.75) : 1.18 + building.id % 5 * .22;
  box(0, 0, cap + lift / 2, [width, lift, depth], wings ? profiles[building.style].wall : '#ada99b');
  box(0, 0, cap + lift + .07, [width + .22, .18, depth + .20], 'pale-rooftop');
  if (wings) {
    const n = Math.max(2, Math.floor(width / 2.5));
    for (let i = 0; i < n; i++) {
      const u = width * ((i + .5) / n - .5);
      box(u, depth / 2 + .064, cap + lift * .55, [1.31, lift * .62, .14], 'glazing-green');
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
    if (building.style === 'grandstand' || building.id === historyHallId || building.id === concertHallId) continue;
    const ring = orderedRing(building.outline);
    const profile = profiles[building.style];
    const sides = edges(ring);
    const anchor = facadeAnchors[building.id];
    const main = anchor ? sides.reduce((best, face) => Math.hypot(face.x - anchor[0], face.z - anchor[1]) <
      Math.hypot(best.x - anchor[0], best.z - anchor[1]) ? face : best) : sides.reduce((best, face) =>
        face.length * (1 + face.nz * .12) > best.length * (1 + best.nz * .12) ? face : best);
    const y = building.style === 'library' ? libraryBase : campusHeight(main.x + main.nx, main.z + main.nz) - .12;
    const h = building.height;
    const floors = Math.max(1, Math.round(building.floors));
    const floorH = h / floors;
    const cap = y + h;
    const administration = building.style === 'administration';
    const cladding = administration ? 'beomjeong-granite' : profile.wall;
    const box = (at: Vector, size: Vector, color: string, yaw = main.yaw) => scene.part('box', at, size, color, yaw);
    scene.shell(ring, y, cap, cladding, profile.roof, administration);

    for (const face of sides) {
      if (face.length < 3) continue;
      if (administration && face.nx < -.6 && face.nz > .6) continue;
      const isMain = face === main;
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
      const plinth = (profile.lowerFloors ?? 0) * floorH;
      const recessed = deeplyRecessed.has(building.style) && face.length >= 5;
      if (plinth && !recessed) box(move(face, 0, .025, y + plinth / 2), [face.length, plinth, .11], profile.foundation, face.yaw);
      box(move(face, 0, .10, y + .14), [face.length + .04, .25, .20], profile.foundation, face.yaw);
      box(move(face, 0, .11, cap + .25), [face.length + .12, .74, .23], profile.trim, face.yaw);
      box(move(face, 0, .13, cap + .67), [face.length + .16, .135, .30], '#ddd9cb', face.yaw);
      for (let floor = 0; floor < floors; floor++) {
        const level = y + floorH * (floor + .56);
        if (recessed) {
          recessedRow(scene, face, profile, building, floor, y + floorH * floor, floorH, bays, spacing, portion);
          continue;
        }
        if (profile.rows === 'ribbon' || building.style === 'library' && floor === 1) {
          box(move(face, 0, .115, level), [Math.max(.45, face.length - .70), floorH * .49, .14], profile.glass, face.yaw);
          for (let b = 0; b < bays; b++) {
            const along = (b - (bays - 1) / 2) * spacing;
            box(move(face, along, .20, level), [.13, floorH * .5, .14], profile.trim, face.yaw);
          }
          continue;
        }
        if (profile.rows === 'studios' && building.style !== 'engineering' && floor > 0) {
          box(move(face, 0, .24, level - floorH * .39), [face.length + .09, .27, .58], profile.trim, face.yaw);
          box(move(face, 0, .20, level + floorH * .34), [face.length, .12, .35], '#b4a08d', face.yaw);
        }
        for (let b = 0; b < bays; b++) {
          const along = (b - (bays - 1) / 2) * spacing;
          if (floor === 0 && Math.abs(along) < portion) continue;
          const tall = profile.rows === 'vertical' || (building.style === 'library' && floor > 1);
          const width = spacing * (tall ? .47 : building.style === 'engineering' ? .57 : profile.rows === 'studios' ? .73 : .58);
          const height = floorH * (tall ? .65 : .48);
          const pale = (b * 17 + floor * 13 + building.id) % 21 < 3;
          box(move(face, along, .103, level), [width + .20, height + .18, .19], '#4f514a', face.yaw);
          box(move(face, along, .198, level), [width, height, .062], pale ? 'glazing-shaded' : profile.glass, face.yaw);
          box(move(face, along, .239, level - height * .15), [width, .053, .077], '#87938c', face.yaw);
          if (profile.rows === 'studios') {
            box(move(face, along, .241, level), [.062, height, .078], '#737f77', face.yaw);
            if (building.style === 'engineering') {
              box(move(face, along, .28, level + height / 2 + .077), [width + .26, .145, .51], '#9b8879', face.yaw);
            }
          }
          box(move(face, along, .25, level - height / 2 - .07), [width + .22, .115, .31], profile.trim, face.yaw);
        }
        if (building.style === 'apartment' || building.style === 'union' && floor < 2) {
          box(move(face, 0, .055, level - floorH * .43), [face.length, .14, .18], profile.trim, face.yaw);
        }
      }
    }

    if (!administration && building.style !== 'sports' && building.style !== 'parking' && building.style !== 'apartment') {
      roofDeck(scene, building, main, cap);
    }
    if (administration) {
      scene.beomjeong([main.x, y, main.z], main.yaw);
      scene.sign('단국대학교', move(main, 0, -4.30, y + 3.98), 5.8, .43, main.yaw, '#234864');
    } else if (building.style === 'library') {
      modelLibraryEntrance(scene, y);
    } else if (building.style === 'humanities') {
      box(move(main, 0, .26, y + h * .46), [main.length * .62, h * .76, .39], '#426c6c');
      for (let level = 1; level < floors; level++) {
        box(move(main, 0, .55, y + floorH * level), [main.length * .65, .23, .45], '#cdc5b1');
      }
      for (let j = -5; j <= 5; j++) box(move(main, j * 2, .56, y + h * .48), [.15, h * .78, .17], '#cecbb7');
    } else if (building.style === 'engineering' || building.style === 'social' || building.style === 'dormitory') {
      const ends = [main.length * -.35, main.length * .33];
      for (const [i, along] of ends.entries()) {
        const width = Math.min(4.9, main.length * .11);
        box(move(main, along, .46, y + h * .50), [width + .56, h, 1.02], i ? profile.trim : '#b8ab94');
        box(move(main, along, 1.00, y + h * .51), [width * .70, h * .89, .14], 'glazing-green');
        for (let j = 1; j < floors; j++) {
          box(move(main, along, 1.09, y + floorH * j), [width * .72, .15, .13], '#778b83');
        }
      }
      box(move(main, 0, .44, y + 1.45), [8.15, 2.98, .69], 'glazing-dark');
      box(move(main, 0, 1.47, y + 3.09), [10.6, .34, 2.73], profile.trim);
    } else if (building.style === 'sports') {
      const long = sides.reduce((best, face) => face.length > best.length ? face : best);
      const maxDepth = Math.max(...ring.map(([x, z]) => -((x - long.x) * long.nx + (z - long.z) * long.nz)));
      const mid = move(long, 0, -maxDepth / 2, cap - .04);
      scene.part('barrel-roof', mid, [long.length + .65, 7.05, maxDepth + .38], 'standing-seam', long.yaw);
      for (const edge of [-1, 1]) {
        box(move(long, 0, -maxDepth / 2 + edge * maxDepth / 2, cap + .09), [long.length + .8, .24, .46],
          '#96a29e', long.yaw);
      }
    } else if (building.style === 'union') {
      box(move(main, 0, .27, y + 2.28), [8.9, 4.20, .39], '#425958');
      for (const along of [-4.9, -2.45, 2.45, 4.9]) box(move(main, along, .56, y + 2.52), [.42, 5.08, .50], '#d8cdb9');
      box(move(main, 0, 1.12, y + 4.8), [12.5, .48, 2.2], '#c6b8a0');
    } else if (storefronts[building.id]) {
      box(move(main, 0, .31, y + 1.64), [main.length * .88, 2.97, .32], '#364f52');
      for (let i = -3; i <= 3; i++) box(move(main, i * main.length * .12, .5, y + 1.65), [.14, 2.98, .11], '#a1b3ba');
    }

    if (!administration && building.style !== 'library' && (building.landmark || storefronts[building.id]) && building.label) {
      const label = storefronts[building.id] ?? building.label.replace(/\(.*\)/, '');
      scene.sign(label, move(main, 0, .70, y + 3.10), Math.min(main.length * .85, Math.max(3.9, label.length * .58)), .77, main.yaw);
    }
  }
}

export function triangulate(ring: MapPoint[]) {
  return THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
}
