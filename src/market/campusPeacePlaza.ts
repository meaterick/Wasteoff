import { orderedRing, type CampusScene, type Vector } from './campusArchitecture';
import {
  campusHeight, campusMarkers, peaceCourts, peaceGardens, peaceOutline, peacePlaza, peaceWall, type MapPoint,
} from './campusLayout';
import { campusSurface } from './campusSurface';
import type { CampusPlant } from './campusTrees';
import site from './peacePlazaSite.json';

type Scene = Pick<CampusScene, 'mesh' | 'part'> & {
  cover: (outline: MapPoint[], offset: number, finish: string) => void;
  ribbon: (points: MapPoint[], width: number, height: number, finish: string) => void;
};
const { point, project, yaw } = peacePlaza;
const stone = 'peace-wall';
const paint = '#e8e6d4';

function ground([x, z]: MapPoint, offset: number): Vector {
  return [x, campusHeight(x, z) + offset, z];
}

function quad(scene: Scene, vertices: Vector[], material: string, uv: number[], cast = false) {
  scene.mesh(vertices.flat(), [0, 1, 2, 0, 2, 3], material, uv, cast);
}

function monumentWall(scene: Scene) {
  const wall = site.wall;
  for (let i = 1; i < peaceWall.length; i++) {
    const a = peaceWall[i - 1], b = peaceWall[i];
    for (const [p, q] of [[a.inner, b.inner], [b.outer, a.outer]]) {
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const u = (i - 1) * length / 2.6;
      const v = u + length / 2.6;
      quad(scene, [ground(p, -.18), ground(q, -.18), ground(q, wall.height), ground(p, wall.height)],
        stone, [u, 0, v, 0, v, .9, u, .9], true);
      for (const course of [.40, .81, 1.23]) {
        const dx = q[0] - p[0], dz = q[1] - p[1];
        const offset = ([x, z]: MapPoint): MapPoint => [x - dz / length * .004, z + dx / length * .004];
        quad(scene, [ground(offset(p), course), ground(offset(q), course),
          ground(offset(q), course + .011), ground(offset(p), course + .011)],
        '#a6a6a0', [0, 0, 1, 0, 1, 1, 0, 1]);
      }
    }
    const coping = [a.inner, b.inner, b.outer, a.outer];
    quad(scene, coping.map(p => ground(p, wall.height)), 'stone-kerb', coping.flatMap(([x, z]) => [x / 1.6, z / 1.6]), true);
  }
  const start = peaceWall[0], end = peaceWall[peaceWall.length - 1];
  for (const [a, b] of [[start.outer, start.inner], [end.inner, end.outer]]) {
    quad(scene, [ground(a, -.18), ground(b, -.18), ground(b, wall.height), ground(a, wall.height)], stone, [0, 0, .2, 0, .2, 1, 0, 1], true);
  }
}

function gardenBeds(scene: Scene) {
  for (const { outline, height } of peaceGardens) {
    const ring = orderedRing(outline);
    scene.cover(ring, height -.031, 'peace-lawn');
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      quad(scene, [ground(a, -.08), ground(a, height), ground(b, height), ground(b, -.08)], 'dellsam-coping',
        [0, 0, 0, height / 1.4, length / 1.4, height / 1.4, length / 1.4], true);
    }
    scene.ribbon([...ring, ring[0]], .22, height, 'stone-kerb');
  }
}

function markings(scene: Scene) {
  const crossings = [[10981795914, .64], [10981795916, .64], [10981795915, .64], [10981795924, .64]] as const;
  for (const [id, pitch] of crossings) {
    const marker = campusMarkers.find(item => item.id === id)!;
    const [u, v] = project(...marker.at);
    const sideRoad = id === 10981795915;
    const line = (t: number) => sideRoad ? point(u + t, v) : point(u, v + t);
    const span = sideRoad ? 5.3 : 4.2;
    for (let s = -span + .14; s + pitch * .58 <= span; s += pitch) {
      scene.ribbon([line(s), line(s + pitch * .58)], 3.1, -.082, paint);
    }
    const side = sideRoad ? point(u + 6.2, v - .25) : point(u, v - 5.19);
    const [a, b] = project(...side);
    scene.part('box', ground(side, -.013), [sideRoad ? .48 : 2.68, .028, sideRoad ? 2.68 : .48], '#bc9c61', yaw);
    for (let i = -5; i <= 5; i++) {
      for (const j of [-.12, .12]) {
        const dot = sideRoad ? point(a + j, b + i * .218) : point(a + i * .218, b + j);
        scene.part('column', ground(dot, .006), [.042, .018, .042], '#d0b277');
      }
    }
  }
}

function sportsCourts(scene: Scene) {
  for (const { outline, kind, color, key } of peaceCourts) {
    const [a, b, , d] = outline;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const length = Math.hypot(d[0] - a[0], d[1] - a[1]);
    const at = (u: number, v: number): MapPoint =>
      [a[0] + (b[0] - a[0]) * u / width + (d[0] - a[0]) * v / length,
        a[1] + (b[1] - a[1]) * u / width + (d[1] - a[1]) * v / length];
    const line = (points: MapPoint[]) => scene.ribbon(points.map(([u, v]) => at(u, v)), .062, -.019, paint);
    const rect = (l: number, r: number, near: number, far: number): MapPoint[] =>
      [[l, near], [r, near], [r, far], [l, far], [l, near]];
    const run = (u: number, v: number, radius: number, start: number, end: number): MapPoint[] => Array.from({ length: 23 }, (_, i) => {
      const angle = start + (end - start) * i / 22;
      return [u + radius * Math.cos(angle), v + radius * Math.sin(angle)];
    });
    scene.cover(outline, -.062, color);
    line(rect(.42, width - .42, .54, length - .54));
    line([[.42, length / 2], [width - .42, length / 2]]);
    const mid = width / 2;
    if (kind === 'court') {
      for (const v of [length / 2 - 2.8, length / 2 + 2.8]) line([[.42, v], [width - .42, v]]);
      continue;
    }
    line(run(mid, length / 2, 1.67, 0, Math.PI * 2));
    const angle = Math.atan2(a[1] - b[1], b[0] - a[0]);
    for (const side of [1, -1]) {
      const base = side === 1 ? .60 : length - .60;
      const end = base + side * 5.05;
      const lane = rect(mid - 2.38, mid + 2.38, Math.min(base, end), Math.max(base, end));
      scene.cover(lane.slice(0, 4).map(([u, v]) => at(u, v)), -.035, key);
      line(lane);
      line(run(mid, end, 1.73, side === 1 ? 0 : Math.PI, side === 1 ? Math.PI : Math.PI * 2));
      line(run(mid, base + side * 1.27, 5.94, side === 1 ? 0 : Math.PI, side === 1 ? Math.PI : 2 * Math.PI));
      const pole = at(mid, base - side * .85);
      const board = at(mid, base + side * .76);
      scene.part('column', ground(pole, 1.56), [.085, 3.29, .085], '#596d70');
      scene.part('box', ground(at(mid, base - side * .04), 3.26), [.11, .14, 1.66], '#596d70', angle);
      scene.part('box', ground(board, 3.27), [1.65, .98, .085], 'glazing-clear', angle);
      scene.part('box', ground(board, 2.80), [1.68, .068, .10], '#e0dbcc', angle);
      const hoop = ground(at(mid, base + side * 1.16), 3.04);
      const ring = run(mid, base + side * 1.16, .226, 0, 2 * Math.PI).map(([u, v]) => at(u, v));
      for (let i = 1; i < ring.length; i++) {
        const [ax, az] = ring[i - 1], [bx, bz] = ring[i];
        scene.part('box', [(ax + bx) / 2, hoop[1], (az + bz) / 2],
          [Math.hypot(bx - ax, bz - az) + .004, .023, .025], '#b76545', Math.atan2(az - bz, bx - ax));
      }
    }
  }
}

export function modelPeacePlaza(scene: Scene) {
  const [left, back, right, front] = site.paving.textureBounds;
  const surface = campusSurface(peaceOutline, (x, z) => ground([x, z], -.048), (x, z) => {
    const [u, v] = project(x, z);
    return [(u - left) / (right - left), (v - back) / (front - back)];
  }, 2.7, 5);
  scene.mesh(surface.vertices, surface.indices, 'peace-paving', surface.uv);
  monumentWall(scene);
  gardenBeds(scene);
  markings(scene);
  const walk = [point(60.8, -47.8), point(59.8, -56), point(58.3, -70), point(57.2, -85)];
  scene.ribbon(walk, 3, -.054, 'sidewalk-pavers');
  scene.ribbon([point(11.8, -83.6), point(56.6, -85), point(110, -84.8)], 2.9, -.054, 'sidewalk-pavers');
  sportsCourts(scene);
  for (const [u, v] of site.lights) {
    scene.part('column', ground(point(u, v), 2.62), [.063, 5.27, .063], 'satin-steel');
    scene.part('column', ground(point(u, v), .22), [.132, .44, .132], stone);
    scene.part('box', ground(point(u, v + .36), 5.18), [.08, .09, .73], '#5c6666', yaw);
    scene.part('box', ground(point(u, v + .73), 5.15), [.24, .14, .46], '#727775', yaw);
    scene.part('box', ground(point(u, v + .73), 5.072), [.175, .028, .31], '#e3dfce', yaw);
  }
}

export function plantPeacePlaza(): CampusPlant[] {
  return peaceGardens.flatMap(({ height, plants, outline }, bed): CampusPlant[] => {
    const planting = ([x, z]: MapPoint, scale: number, style: CampusPlant['style'], variant: number): CampusPlant =>
      ({ x, z, base: campusHeight(x, z) + height - .04, scale, style, variant });
    const trees = plants.map(([u, v, scale, style], i) =>
      planting(point(Number(u), Number(v)), Number(scale), style === 'pine' ? 'pine' : 'broadleaf', bed * 19 + i));
    const [cx, cz] = outline.reduce(([x, z], [a, b]) => [x + a / outline.length, z + b / outline.length], [0, 0]);
    const shrubs = outline.filter((_, i) => i % 2 === 0).map(([x, z], i) =>
      planting([x * .78 + cx * .22, z * .78 + cz * .22], .31 + .12 * ((i * 11 + bed * 3) % 5) / 4, 'shrub', bed * 18 + i));
    return [...trees, ...shrubs];
  });
}
