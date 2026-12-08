import * as THREE from 'three';
import { campusBuildings, campusHeight, type MapPoint } from './campusLayout';

type Building = typeof campusBuildings[number];
export type Vector = [number, number, number];
export type CampusPart = 'box' | 'tree' | 'rock' | 'column' | 'octagon' | 'cone' | 'pyramid' | 'disc';
export type CampusScene = {
  part: (shape: CampusPart, at: Vector, size: Vector, color: string, rotation?: number) => void;
  shell: (outline: MapPoint[], base: number, roof: number, cladding: string, roofColor: string) => void;
  sign: (title: string, at: Vector, width: number, height: number, yaw?: number, color?: string) => void;
};

type Profile = {
  wall: string; foundation: string; roof: string; trim: string; glass: string;
  bay: number; lowerFloors?: number; rows?: 'ribbon' | 'vertical';
};

const profiles: Record<Building['style'], Profile> = {
  administration: { wall: '#d7d0bf', foundation: '#c6c0ae', roof: '#7d786a', trim: '#f2ecdc', glass: '#456b68', bay: 2.36 },
  library: { wall: '#d0d2c9', foundation: '#a9b0a4', roof: '#747d76', trim: '#c0c5bf', glass: '#3f666b', bay: 2.85, lowerFloors: 2 },
  union: { wall: '#a8674c', foundation: '#cec6b4', roof: '#6f6258', trim: '#d9d1bf', glass: '#57756e', bay: 3.05, lowerFloors: 2, rows: 'vertical' },
  humanities: { wall: '#b49373', foundation: '#c9bfad', roof: '#72736c', trim: '#d0c1aa', glass: '#52736c', bay: 3.15 },
  arts: { wall: '#a98268', foundation: '#b7ac9a', roof: '#696561', trim: '#d4c9b6', glass: '#617170', bay: 3.8, rows: 'vertical' },
  sports: { wall: '#a8a9a4', foundation: '#92928a', roof: '#555f61', trim: '#c3c3b7', glass: '#557076', bay: 4.7, rows: 'ribbon' },
  brick: { wall: '#a67b59', foundation: '#bdb3a0', roof: '#746d5e', trim: '#c8b8a1', glass: '#54726a', bay: 2.88 },
  stone: { wall: '#bdb7a5', foundation: '#a5a293', roof: '#777b72', trim: '#ccc6b7', glass: '#5b7874', bay: 3.05 },
  glass: { wall: '#9aaba9', foundation: '#7e8d89', roof: '#5c6664', trim: '#c2c8bc', glass: '#527b82', bay: 2.60, rows: 'ribbon' },
  apartment: { wall: '#d2cabb', foundation: '#b4ada0', roof: '#676864', trim: '#b5aa99', glass: '#537478', bay: 3.1 },
  retail: { wall: '#aeb2a8', foundation: '#898f84', roof: '#575f5b', trim: '#bbc5be', glass: '#47746c', bay: 3.45, lowerFloors: 1, rows: 'ribbon' },
};

type Edge = { a: MapPoint; b: MapPoint; length: number; x: number; z: number; nx: number; nz: number; yaw: number; tx: number; tz: number };
// Identifiable frontage on the surveyed outline, matched against the public campus photographs.
const facadeAnchors: Record<number, MapPoint> = {
  455430338: [72, -203], 455430339: [161, -303], 455428875: [243, -404], 825154288: [284, -213],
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

export function modelCampusBuildings(scene: CampusScene) {
  for (const building of campusBuildings) {
    const ring = orderedRing(building.outline);
    const profile = profiles[building.style];
    const sides = edges(ring);
    const anchor = facadeAnchors[building.id];
    const main = anchor ? sides.reduce((best, face) => Math.hypot(face.x - anchor[0], face.z - anchor[1]) <
      Math.hypot(best.x - anchor[0], best.z - anchor[1]) ? face : best) : sides.reduce((best, face) =>
        face.length * (1 + face.nz * .12) > best.length * (1 + best.nz * .12) ? face : best);
    const y = campusHeight(main.x + main.nx, main.z + main.nz) - .12;
    const h = building.height;
    const floors = Math.max(1, Math.round(building.floors));
    const floorH = h / floors;
    const cap = y + h;
    const cladding = building.style === 'union' ? 'hyedang' : profile.wall;
    const box = (at: Vector, size: Vector, color: string, yaw = main.yaw) => scene.part('box', at, size, color, yaw);
    scene.shell(ring, y, cap, cladding, profile.roof);

    for (const face of sides) {
      if (face.length < 3) continue;
      const isMain = face === main;
      const bays = Math.max(1, Math.round(face.length / profile.bay));
      const spacing = face.length / (bays + .28);
      const portion = building.style === 'administration' && isMain ? 6.2 : isMain ? 3.8 : 0;
      const plinth = (profile.lowerFloors ?? 0) * floorH;
      if (plinth) box(move(face, 0, .025, y + plinth / 2), [face.length, plinth, .11], profile.foundation, face.yaw);
      box(move(face, 0, .10, y + .14), [face.length + .04, .25, .20], profile.foundation, face.yaw);
      box(move(face, 0, .105, cap + .035), [face.length + .12, .28, .19], profile.trim, face.yaw);
      for (let floor = 0; floor < floors; floor++) {
        const level = y + floorH * (floor + .56);
        if (profile.rows === 'ribbon' || building.style === 'library' && floor === 1) {
          box(move(face, 0, .115, level), [Math.max(.45, face.length - .70), floorH * .49, .14], profile.glass, face.yaw);
          for (let b = 0; b < bays; b++) {
            const along = (b - (bays - 1) / 2) * spacing;
            box(move(face, along, .20, level), [.13, floorH * .5, .14], profile.trim, face.yaw);
          }
          continue;
        }
        for (let b = 0; b < bays; b++) {
          const along = (b - (bays - 1) / 2) * spacing;
          if (floor === 0 && Math.abs(along) < portion) continue;
          const tall = profile.rows === 'vertical' || (building.style === 'library' && floor > 1);
          const width = spacing * (tall ? .47 : .58);
          const height = floorH * (tall ? .65 : .48);
          const pale = b % 8 === 2 && floor % 4 === 1;
          box(move(face, along, .115, level), [width + .16, height + .17, .21], '#454e4a', face.yaw);
          box(move(face, along, .225, level), [width, height, .065], pale ? '#7c9087' : profile.glass, face.yaw);
          box(move(face, along, .232, level - height * .15), [width, .052, .072], '#a0a8a0', face.yaw);
          box(move(face, along, .25, level - height / 2 - .07), [width + .22, .115, .31], profile.trim, face.yaw);
        }
        if (building.style === 'apartment' || building.style === 'union' && floor < 2) {
          box(move(face, 0, .055, level - floorH * .43), [face.length, .14, .18], profile.trim, face.yaw);
        }
      }
    }

    if (building.style === 'administration') {
      box(move(main, 0, -.32, y + 1.98), [14.3, 3.9, 1.5], '#36595c');
      for (let pane = -4; pane <= 4; pane++) {
        box(move(main, pane * 1.52, .49, y + 1.86), [1.36, 3.45, .087], pane % 3 ? '#365555' : '#668986');
        box(move(main, pane * 1.52 + .72, .56, y + 1.93), [.077, 3.78, .13], '#a8b2aa');
      }
      box(move(main, 0, .55, y + 2.95), [13.7, .08, .12], '#a8b2aa');
      box(move(main, 0, 2.83, y - .04), [18.4, .17, 6.48], '#c5c3b4');
      box(move(main, 0, 2.8, y + 4.03), [18, .66, 6.4], '#dfd8c9');
      for (const along of [-7.65, -4.9, 4.9, 7.65]) {
        const pillar = move(main, along, 4.8, y + 1.99);
        box(pillar, [.8, 3.96, .83], '#ece5d7');
        box([pillar[0], y + .14, pillar[2]], [1.22, .28, 1.25], '#cbc2b0');
      }
      const rotunda = move(main, 0, -5.9, cap + 1.84);
      scene.part('octagon', rotunda, [8.8, 3.68, 8.8], '#e4d8be', main.yaw + Math.PI / 8);
      scene.part('cone', [rotunda[0], cap + 4.94, rotunda[2]], [9, 2.65, 9], '#4e3f34', main.yaw + Math.PI / 8);
      scene.part('column', [rotunda[0], cap + 6.43, rotunda[2]], [.18, .79, .18], '#4d4940');
      for (let i = -3; i <= 3; i++) {
        const angle = i * .35;
        const along = 8.55 * Math.sin(angle);
        box(move(main, along, -5.9 + 8.35 * Math.cos(angle), cap + 1.40), [.68, 2.60, .32], '#4a6b65', main.yaw + angle);
      }
      for (const face of sides.filter(side => side !== main && side.nx < -.6 && side.nz > .6)) {
        box(move(face, 0, -4.0, cap + 1.12), [Math.min(15.5, face.length * .58), 2.24, 8], '#dad0b8', face.yaw);
      }
    } else if (building.style === 'library') {
      box(move(main, 0, .28, y + 1.65), [6.9, 3.3, .36], '#303f3e');
      box(move(main, 0, .38, y + 5.65), [13.9, 3.9, .29], '#497c7b');
      for (const along of [-6.3, -4.18, -2.09, 0, 2.09, 4.18, 6.3]) {
        box(move(main, along, .58, y + 5.62), [.11, 4.02, .17], '#365b5a');
      }
      for (let i = -6; i <= 6; i++) {
        const length = 3.7 - Math.abs(i) * .09;
        box(move(main, i * .59, 1.65, y + 3.17 + 1.31 * Math.cos(i * .17)), [.62, .13, length], '#8faeaa');
      }
      for (const along of [-3.5, 3.5]) box(move(main, along, 3.38, y + 1.52), [.12, 3.16, .12], '#c4cbc2');
    } else if (building.style === 'humanities') {
      box(move(main, 0, .26, y + h * .46), [main.length * .62, h * .76, .39], '#426c6c');
      for (let level = 1; level < floors; level++) {
        box(move(main, 0, .55, y + floorH * level), [main.length * .65, .23, .45], '#cdc5b1');
      }
      for (let j = -5; j <= 5; j++) box(move(main, j * 2, .56, y + h * .48), [.15, h * .78, .17], '#cecbb7');
    } else if (building.style === 'union') {
      box(move(main, 0, .27, y + 2.28), [8.9, 4.20, .39], '#425958');
      for (const along of [-4.9, -2.45, 2.45, 4.9]) box(move(main, along, .56, y + 2.52), [.42, 5.08, .50], '#d8cdb9');
      box(move(main, 0, 1.12, y + 4.8), [12.5, .48, 2.2], '#c6b8a0');
    } else if (storefronts[building.id]) {
      box(move(main, 0, .31, y + 1.64), [main.length * .88, 2.97, .32], '#364f52');
      for (let i = -3; i <= 3; i++) box(move(main, i * main.length * .12, .5, y + 1.65), [.14, 2.98, .11], '#a1b3ba');
    }

    if ((building.landmark || storefronts[building.id]) && building.label) {
      const label = storefronts[building.id] ?? building.label.replace(/\(.*\)/, '');
      const raised = building.style === 'administration' ? 4.04 : building.style === 'library' ? 2.57 : 3.10;
      const offset = building.style === 'administration' ? 6.10 : .70;
      scene.sign(label, move(main, 0, offset, y + raised), Math.min(main.length * .85, Math.max(3.9, label.length * .58)),
        building.style === 'administration' ? .65 : .77, main.yaw);
    }
  }
}

export function triangulate(ring: MapPoint[]) {
  return THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
}
