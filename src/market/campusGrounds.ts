import type { CampusScene, Vector } from './campusArchitecture';
import { campusAreas, campusHeight, extents, pointInPolygon, stadiumArea, type MapPoint } from './campusLayout';

type GroundScene = Pick<CampusScene, 'part'> & {
  ribbon: (points: MapPoint[], width: number, height: number, color: string) => void;
  cover: (outline: MapPoint[], offset: number, color: string) => void;
};

const fieldPaint = '#ecead9';

function athleticsGround({ cover, ribbon, part }: GroundScene) {
  const center = extents(stadiumArea.outline);
  const angle = .781;
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const at = (u: number, v: number): MapPoint => [center.x + u * dx - v * dz, center.z + u * dz + v * dx];
  const height = campusHeight(center.x, center.z);
  const box = (u: number, v: number, y: number, size: Vector, color: string) => {
    const [x, z] = at(u, v);
    part('box', [x, y, z], size, color, -angle);
  };
  const oval = (radius: number): MapPoint[] => [-1, 1].flatMap(end => Array.from({ length: 31 }, (_, i) => {
    const theta = (i / 30 - .5) * Math.PI + (end < 0 ? Math.PI : 0);
    return at(end * 39.2 + Math.cos(theta) * radius, 1.3 + Math.sin(theta) * radius);
  }));
  const outline = (points: MapPoint[], width = .11, color = fieldPaint) => ribbon([...points, points[0]], width, -.012, color);
  cover(stadiumArea.outline, -.098, '#a88371');
  cover(oval(46.1), -.071, '#a36556');
  cover(oval(38.25), -.055, '#638453');
  for (let lane = 0; lane <= 6; lane++) outline(oval(38.63 + lane * 1.185), .093);
  for (let stripe = 0; stripe < 10; stripe++) {
    const u = -50 + stripe * 10;
    cover([at(u, -27.8), at(u + 10, -27.8), at(u + 10, 27.8), at(u, 27.8)], -.036,
      stripe % 2 ? '#567c4f' : '#648955');
  }
  outline([at(-50, -27.8), at(50, -27.8), at(50, 27.8), at(-50, 27.8)]);
  ribbon([at(0, -27.8), at(0, 27.8)], .115, -.009, fieldPaint);
  outline(Array.from({ length: 50 }, (_, i) => at(9.15 * Math.cos(i * Math.PI / 25), 9.15 * Math.sin(i * Math.PI / 25))));
  for (const side of [-1, 1]) {
    for (const [w, d] of [[17.05, 15.9], [8.8, 5.3]]) {
      ribbon([at(side * 50, -w), at(side * (50 - d), -w), at(side * (50 - d), w), at(side * 50, w)],
        .12, -.009, fieldPaint);
    }
    for (const v of [-3.66, 3.66]) {
      box(side * 50, v, height + 1.14, [.09, 2.43, .09], fieldPaint);
      box(side * 50.9, v, height + 2.36, [1.9, .072, .072], '#dadcd4');
    }
    box(side * 50, 0, height + 2.36, [.11, .11, 7.32], fieldPaint);
  }
  for (let lane = 0; lane < 7; lane++) {
    ribbon([at(15 + .82 * lane, 39.9 + lane * 1.14), at(15 + .82 * lane, 40.95 + lane * 1.14)], .11, -.008, fieldPaint);
  }
  // The mapped grandstand runs across the near straight, with concrete aisles
  // between stepped green seat blocks.
  const [standX, standZ] = at(6, 55);
  const stand = Math.max(height - .18, campusHeight(standX, standZ));
  for (let row = 0; row < 13; row++) {
    const y = stand + row * .38;
    const v = 51.4 + row * 1.22;
    box(6.4, v, y - .19, [85.15, .48, 1.26], row % 2 ? '#aeb3a8' : '#bfc3b6');
    for (const u of [-25, -4.2, 16.6, 37.4]) {
      box(u, v + .21, y + .065, [18.05, .24, .34], row % 3 === 0 ? '#87a487' : '#597b6a');
    }
  }
  box(6.5, 67.6, stand + 3.27, [85.4, 6.65, 1.0], '#9eaa9b');
  for (const u of [-30, -12.6, 4.8, 22.2, 39.6]) box(u, 50.65, stand + .55, [.075, 1.06, .075], '#869493');
  for (const u of [-61, 60]) {
    const [x, z] = at(u, -35);
    const y = campusHeight(x, z);
    part('column', [x, y + 7.1, z], [.20, 14.2, .20], '#777f78');
    box(u, -35, y + 14.07, [3.2, .61, .33], '#697274');
    for (let i = -2; i <= 2; i++) box(u + i * .55, -34.83, y + 14.06, [.35, .28, .24], '#e2e0cb');
  }
}

function tennisCourts({ ribbon, cover, part }: GroundScene) {
  const court = campusAreas.find(area => area.use === 'tennis')!;
  const [a, b, c, d] = court.outline;
  const lerp = (a: MapPoint, b: MapPoint, t: number): MapPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const firstEdgeIsLong = Math.hypot(a[0] - b[0], a[1] - b[1]) > Math.hypot(d[0] - a[0], d[1] - a[1]);
  const world = (along: number, across: number) => firstEdgeIsLong
    ? lerp(lerp(a, b, along), lerp(d, c, along), across)
    : lerp(lerp(a, d, along), lerp(b, c, along), across);
  const width = Math.hypot(...world(0, 1).map((v, i) => v - a[i]));
  const count = Math.min(3, Math.max(1, Math.floor(width / 13)));
  const paint = (points: MapPoint[]) => ribbon(points, .09, -.019, fieldPaint);
  cover(court.outline, -.075, '#66816d');
  for (let i = 0; i < count; i++) {
    const low = (i + .11) / count, high = (i + .89) / count;
    const [p, q, r, s] = [world(.12, low), world(.88, low), world(.88, high), world(.12, high)];
    cover([p, q, r, s], -.047, '#6a8890');
    paint([p, q, r, s, p]);
    for (const t of [.315, .50, .685]) paint([world(t, low), world(t, high)]);
    paint([world(.315, (low + high) / 2), world(.685, (low + high) / 2)]);
    const left = world(.50, (i + .055) / count), right = world(.50, (i + .945) / count);
    const [x, z] = lerp(left, right, .5);
    const yaw = -Math.atan2(right[1] - left[1], right[0] - left[0]);
    part('box', [x, campusHeight(x, z) + .49, z], [Math.hypot(right[0] - left[0], right[1] - left[1]), .085, .08], '#e2e3cf', yaw);
    for (const [px, pz] of [left, right]) part('column', [px, campusHeight(px, pz) + .46, pz], [.053, 1.03, .053], '#64796c');
  }
}

function parkingLots({ part, cover, ribbon }: GroundScene) {
  const colors = ['#c8c9c2', '#bdb6a4', '#4b535b', '#e0dfd8', '#7b858f', '#374450', '#a47460', '#5c675c'];
  for (const lot of campusAreas.filter(area => area.kind === 'parking')) {
    cover(lot.outline, -.083, '#666c68');
    const open = lot.outline;
    const edges = open.map((a, i) => {
      const b = open[(i + 1) % open.length];
      return [b[0] - a[0], b[1] - a[1]] as MapPoint;
    });
    const axis = edges.reduce((best, v) => Math.hypot(...v) > Math.hypot(...best) ? v : best);
    const length = Math.hypot(...axis);
    const dx = axis[0] / length, dz = axis[1] / length;
    const along = open.map(([x, z]) => x * dx + z * dz);
    const across = open.map(([x, z]) => -x * dz + z * dx);
    const at = (u: number, v: number): MapPoint => [u * dx - v * dz, u * dz + v * dx];
    const wide = Math.max(...across) - Math.min(...across);
    const depth = wide < 8 ? 3.8 : 4.9;
    const pitch = wide < 8 ? 4.95 : 2.73;
    const yaw = -Math.atan2(dz, dx) - (wide < 8 ? 0 : Math.PI / 2);
    for (let row = 0, v = Math.min(...across) + depth * .56; v + depth / 2 <= Math.max(...across); row++, v += 11.65) {
      for (let column = 0, u = Math.min(...along) + pitch / 2; u + pitch / 2 < Math.max(...along); column++, u += pitch) {
        const inside = [-1, 1].every(a => [-1, 1].every(b =>
          pointInPolygon(...at(u + a * pitch * .49, v + b * depth * .49), open)));
        if (!inside) continue;
        for (const edge of [-1, 1]) ribbon([at(u + pitch * edge * .49, v - depth / 2), at(u + pitch * edge * .49, v + depth / 2)], .092, -.03, '#d4d5c5');
        const seed = (lot.id + column * 137 + row * 31) % 23;
        if (seed > 11 || row > 4 || column > 26) continue;
        const [x, z] = at(u, v);
        const y = campusHeight(x, z);
        const sedanLength = 4.14 + (seed % 4) * .14;
        const carYaw = yaw + (seed % 2) * Math.PI;
        const frontX = Math.cos(carYaw), frontZ = -Math.sin(carYaw);
        const beamX = Math.sin(carYaw), beamZ = Math.cos(carYaw);
        part('vehicle-body', [x, y + .52, z], [sedanLength, .98, 1.79], colors[seed % colors.length], carYaw);
        part('vehicle-cabin', [x - frontX * .21, y + 1.07, z - frontZ * .21], [2.72, .86, 1.57], 'glazing-dark', carYaw);
        part('box', [x - frontX * .16, y + 1.48, z - frontZ * .16], [1.35, .058, 1.2], colors[seed % colors.length], carYaw);
        for (const side of [-1, 1]) {
          for (const end of [-1, 1]) {
            part('wheel', [x + end * frontX * 1.25 + side * beamX * .784, y + .275, z + end * frontZ * 1.25 + side * beamZ * .784],
              [.61, .61, .21], '#252927', carYaw);
            part('box', [x + end * frontX * 2.02 + side * beamX * .60, y + .64, z + end * frontZ * 2.02 + side * beamZ * .60],
              [.078, .141, .31], end > 0 ? '#e5e3cd' : '#7d3831', carYaw);
          }
        }
      }
    }
  }
}

export function modelCampusGrounds(scene: GroundScene) {
  athleticsGround(scene);
  tennisCourts(scene);
  parkingLots(scene);
}
