import type { CampusScene, Vector } from './campusArchitecture';
import {
  campusHeight, dellsam, dellsamDeck, dellsamSections,
  historyBase, historyForecourt, hyedangBase, hyedangCourt, hyedangForecourt, hyedangPodium, hyedangStairs,
  libraryBase, libraryCourt, libraryForecourt, libraryPlanter, libraryPorch, librarySteps, type MapPoint,
} from './campusLayout';
import type { CampusPlant } from './campusTrees';

type Scene = Pick<CampusScene, 'part' | 'sign'> & {
  mesh: (vertices: number[], indices: number[], finish: string, uv: number[], cast?: boolean) => void;
  cover: (outline: MapPoint[], offset: number, finish: string) => void;
  ribbon: (line: MapPoint[], width: number, offset: number, finish: string) => void;
};

const granite = 'dellsam-granite';
const stone = 'dellsam-coping';
const coping = 'channel-stone';

function modelDellsam(scene: Scene) {
  const point = (t: number, cross: number, y: number): Vector => {
    const [x, z] = dellsam.point(t, cross);
    return [x, y, z];
  };
  function top(finish: string, vertices: Vector[], cast = false) {
    scene.mesh(vertices.flat(), [0, 2, 1, 0, 3, 2], finish, vertices.flatMap(([x, , z]) => [x / 2.5, z / 2.5]), cast);
  }
  function wall(finish: string, a: Vector, b: Vector, base: number, flip = false) {
    const verts = [a, [a[0], base, a[2]], [b[0], base, b[2]], b];
    const length = Math.hypot(a[0] - b[0], a[2] - b[2]) / 2.50;
    scene.mesh(verts.flat(), flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3], finish,
      [0, a[1] / 2.5, 0, base / 2.5, length, base / 2.5, length, b[1] / 2.5]);
  }
  for (const section of dellsamSections) {
    const treads = section.steps || Math.ceil((section.end - section.start) / 1.0);
    for (let i = 0; i < treads; i++) {
      const a = section.start + (section.end - section.start) * i / treads;
      const b = section.start + (section.end - section.start) * (i + 1) / treads;
      const mid = (a + b) / 2;
      const deckA = dellsamDeck(a);
      const hb = dellsamDeck(b);
      const ha = section.steps ? hb : deckA;
      const from = dellsam.crossSection(a), to = dellsam.crossSection(b);
      const cross = dellsam.crossSection(mid);
      const cut = cross.water && !cross.bridge;
      const ranges = cut ? [
        [from.left, from.center - from.width - .26, to.left, to.center - to.width - .26],
        [from.center + from.width + .26, from.right, to.center + to.width + .26, to.right],
      ] : [[from.left, from.right, to.left, to.right]];
      for (const [leftA, rightA, leftB, rightB] of ranges) {
        top(granite, [point(a, leftA, ha), point(b, leftB, hb), point(b, rightB, hb), point(a, rightA, ha)]);
        if (section.steps) {
          wall(stone, point(a, rightA, ha), point(a, leftA, ha), deckA - .036, true);
          const head = a + Math.min(.061, (b - a) / 3);
          top(stone, [point(a, leftA + .028, ha + .006), point(head, leftA + .028, ha + .006),
            point(head, rightA - .028, ha + .006), point(a, rightA - .028, ha + .006)]);
        }
      }
      for (const side of [-1, 1]) {
        const sideA = side < 0 ? from.left : from.right, sideB = side < 0 ? to.left : to.right;
        const rim = .25;
        const capA = point(a, sideA, deckA + rim), capB = point(b, sideB, hb + rim);
        wall(stone, capA, capB, Math.min(ha, hb) - .52, side < 0);
        wall(stone, point(a, sideA - side * .24, deckA + rim), point(b, sideB - side * .24, hb + rim),
          Math.min(ha, hb) - .025, side > 0);
        top(stone, side < 0 ? [capA, capB, point(b, sideB + .24, hb + rim), point(a, sideA + .24, deckA + rim)] :
          [point(a, sideA - .24, deckA + rim), point(b, sideB - .24, hb + rim), capB, capA]);
      }
      if (!cut) continue;
      const leftA = from.center - from.width, rightA = from.center + from.width;
      const leftB = to.center - to.width, rightB = to.center + to.width;
      top('canal-water', [point(a, leftA, ha - .18), point(b, leftB, hb - .18), point(b, rightB, hb - .18), point(a, rightA, ha - .18)]);
      for (const [edgeA, edgeB, side] of [[leftA, leftB, -1], [rightA, rightB, 1]]) {
        const outerA = edgeA + side * .26, outerB = edgeB + side * .26;
        top(coping, [point(a, Math.min(edgeA, outerA), ha + .025), point(b, Math.min(edgeB, outerB), hb + .025),
          point(b, Math.max(edgeB, outerB), hb + .025), point(a, Math.max(edgeA, outerA), ha + .025)]);
        wall(coping, point(a, edgeA, ha + .025), point(b, edgeB, hb + .025), Math.min(ha, hb) - .36, side > 0);
      }
      if (section.steps) {
        wall(i % 3 === 1 ? 'canal-foam' : coping, point(a, rightA, ha - .16), point(a, leftA, ha - .16), deckA - .21, true);
        for (const offset of [-.64, -.32, 0, .32, .64]) {
          scene.part('box', point(mid, cross.center + offset * cross.width, ha - .137),
            [.125, .115, .136], i % 3 === 1 ? '#7f8882' : coping, dellsam.yaw);
        }
      }
    }
  }

  for (const distance of [dellsam.junction + 15, dellsam.junction + 34, dellsam.junction + 72, dellsam.junction + 104,
    dellsam.junction + 125, dellsam.junction + 171, dellsam.junction + 221, dellsam.top - 9]) {
    const border = dellsam.crossSection(distance).right - .44;
    const floor = dellsamDeck(distance);
    scene.part('column', point(distance, border, floor + 2.05), [.052, 4.1, .052], 'satin-steel');
    scene.part('column', point(distance, border, floor + .18), [.104, .36, .104], '#a19986');
    scene.part('cone', point(distance, border, floor + 4.1), [.25, .29, .25], '#bdbcb1');
  }
  const marker = dellsam.junction + 2.1, edge = dellsam.crossSection(marker).left + .28;
  const base = dellsamDeck(marker);
  for (const s of [marker - .81, marker + .81]) scene.part('column', point(s, edge, base + .6), [.045, 1.2, .045], '#687679');
  scene.sign('들샘길', point(marker, edge + .044, base + 1.22), 2.13, .42, dellsam.yaw);
}

function historyCourtyard(scene: Scene) {
  const frame = historyForecourt;
  const walk = (x0: number, x1: number, y0: number, y1: number, material: string, drop = -.045) =>
    scene.cover([frame.point(x0, y0), frame.point(x1, y0), frame.point(x1, y1), frame.point(x0, y1)], drop, material);
  walk(-11.95, 40.9, -12.56, -9.6, granite);
  walk(37, 81.4, -11.3, 6.0, granite);
  walk(-13.1, -10.3, -11.3, 15.1, granite);
  walk(-13.95, -3.1, -.1, 11.7, 'gate-pavers', -.052);
  for (const offset of [.18, -.16]) {
    scene.ribbon([frame.point(-10, -16.1 + offset), frame.point(9, -16.22 + offset),
      frame.point(25, -15.26 + offset), frame.point(34.7, -14.82 + offset), frame.point(60.4, -15.36 + offset)], .105, -.074, '#d5b667');
  }
  for (let i = 0; i < 8; i++) {
    const v = -18.1 + i * .75;
    walk(20.3, 24.10, v, v + .38, '#e6e1d4', -.041);
  }
  for (const [u, v, dx, dz] of [[-5.1, -5.7, 3.05, 1.57], [36.0, -8.5, 2.95, 1.83], [46.8, -7.4, 4.4, 1.83]] as const) {
    const [x, z] = frame.point(u, v);
    const y = campusHeight(x, z);
    scene.part('box', [x, y + .14, z], [dx + .26, .31, dz + .29], stone, frame.yaw);
    scene.part('box', [x, y + .37, z], [dx, .49, dz], '#586c46', frame.yaw);
  }
  const [x, z] = frame.point(26.1, -.45);
  scene.sign('단국역사관', [x, historyBase + 10.99, z], 5.53, .48, frame.yaw + Math.PI, '#25292a');
}

export function modelCampusCloseups(scene: Scene) {
  modelDellsam(scene);
  historyCourtyard(scene);
  libraryCourtyard(scene);
  hyedangCourtyard(scene);
}

function hyedangCourtyard(scene: Scene) {
  const { point, yaw } = hyedangForecourt;
  const { left, right, front, sideBack } = hyedangCourt;
  const { toe, bands: [[west], [, east]] } = hyedangStairs;
  const paving = 'hyedang-pavers', band = 'hyedang-band';
  const rectangle = (a: number, b: number, near: number, far: number) =>
    [point(a, near), point(b, near), point(b, far), point(a, far)];
  scene.cover(rectangle(left, right, toe, front), .013, paving);
  scene.cover(rectangle(left, west, sideBack, toe), .013, paving);
  scene.cover(rectangle(east, right, sideBack, toe), .013, paving);
  scene.cover(rectangle(hyedangPodium.left, hyedangPodium.right, hyedangPodium.front, toe), .013, paving);

  for (const v of [18.14, 23.2, 30.6, 35.85]) {
    scene.ribbon([point(left + .25, v), point(right - .25, v)], .27, .027, band);
  }
  for (let u = left + 1.45; u < right - .55; u += 5.68) {
    scene.ribbon([point(u, toe), point(u, front)], .24, .025, band);
  }
  for (const u of [15.0, 43.55, 72.0]) {
    const diamond = [point(u, 21.2), point(u + 5.25, 26.85), point(u, 32.5), point(u - 5.25, 26.85)];
    scene.ribbon([...diamond, diamond[0]], .34, .042, band);
    scene.ribbon([point(u - 2.6, 26.85), point(u + 2.6, 26.85)], .22, .045, band);
  }
  const [x, z] = point((hyedangPodium.left + hyedangPodium.right) / 2, hyedangPodium.front + .025);
  scene.sign('혜당관', [x, hyedangBase + 3.47, z], 3.85, .57, yaw, '#594537');
}

function libraryCourtyard(scene: Scene) {
  const { point, yaw } = libraryForecourt;
  const { left, right, outer, landing, rise, count } = librarySteps;
  const ground = libraryBase - rise - libraryPorch.rise;
  const rectangle = (a: number, b: number, c: number, d: number): MapPoint[] =>
    [point(a, c), point(b, c), point(b, d), point(a, d)];
  const box = (u: number, v: number, y: number, size: Vector, finish: string) => {
    const [x, z] = point(u, v);
    scene.part('box', [x, y, z], size, finish, yaw);
  };
  scene.cover(rectangle(libraryCourt.left, libraryCourt.right, libraryCourt.front, outer + .02), .011, 'library-pavers');
  for (let u = -11.6; u < 12; u += 4.65) {
    scene.ribbon([point(u, libraryCourt.front), point(u, outer)], .24, .027, 'stone-kerb');
  }
  for (let v = outer - 1.4; v > libraryCourt.front; v -= 4.36) {
    scene.ribbon([point(-12.1, v), point(12.1, v)], .27, .033, 'stone-kerb');
  }
  scene.cover(rectangle(-12.1, right, landing - .011, libraryPorch.outer), .013, granite);
  scene.cover(rectangle(-12.1, libraryPorch.left, libraryPorch.outer, -.03), .013, granite);
  scene.cover(rectangle(libraryPorch.right, right, libraryPorch.outer, -.03), .013, granite);
  const tread = (landing - outer) / count, riser = rise / count;
  for (let i = 0; i < count; i++) {
    const top = ground + riser * (i + 1);
    const center = outer + tread * (i + .5);
    box((left + right) / 2, center, top - .11, [right - left, .22, tread + .027], granite);
    box((left + right) / 2, center - tread / 2 + .067, top + .003, [right - left - .09, .012, .026], 'stone-kerb');
  }
  const planter = libraryPlanter;
  const centerX = (planter.left + planter.right) / 2, centerZ = (planter.front + planter.back) / 2;
  const planterWidth = planter.right - planter.left, planterDepth = planter.back - planter.front;
  for (const u of [planter.left, planter.right]) {
    box(u, centerZ, ground + .62, [.24, 1.32, planterDepth + .20], stone);
    box(u, centerZ, ground + 1.31, [.34, .10, planterDepth + .24], granite);
  }
  for (const v of [planter.front, planter.back]) {
    box(centerX, v, ground + .62, [planterWidth + .23, 1.32, .24], stone);
    box(centerX, v, ground + 1.31, [planterWidth + .31, .10, .34], granite);
  }
  box(centerX, centerZ, ground + 1.10, [planterWidth - .16, .26, planterDepth - .17], '#6a754e');
  box(11.58, -7.95, ground + .64, [.26, 1.34, 4.83], stone);
  box(11.58, -7.95, ground + 1.34, [.35, .10, 4.87], granite);
  const [sx, sz] = point(0, -6.12);
  scene.sign('퇴계기념중앙도서관', [sx, libraryBase + 2.91, sz], 3.85, .31, yaw + Math.PI, '#56676c');
  const [fx, fz] = point(2.43, -6.12);
  scene.sign('3F', [fx, libraryBase + 2.91, fz], .43, .31, yaw + Math.PI, '#2d526c');
}

export function plantCampusCloseups(): CampusPlant[] {
  const plant = (x: number, z: number, scale: number, style: CampusPlant['style'], variant: number): CampusPlant =>
    ({ x, z, scale, style, variant });
  const history = [
    [-8.9, -9.65, .84], [-6.9, 4.5, 1.13], [-4.0, 14.8, .98], [36.4, -7.6, 1.16],
    [42.0, -4.4, .91], [47.4, -.55, 1.09], [56.3, -9.1, 1.16], [74.3, -4, 1.04],
    [83.1, 4.2, 1.03], [-18, -20, 1.19], [-17.7, 14.5, 1.40], [-25, 24.4, 1.23],
  ].map(([u, v, scale], i) => plant(...historyForecourt.point(u, v), scale, i % 3 === 0 ? 'pine' : 'broadleaf', i + 41));
  const canal = [
    [3, -8.2, .85], [8.8, 8.8, 1.14], [13.4, -8.3, .92], [19.2, 8.65, .76], [26.5, 9.3, 1.02],
    [36.5, -8.75, .91], [38.2, 9.4, .83], [47.2, 8.55, .92], [50.2, -8.65, 1.08], [58.1, 8.05, .78],
    [69.4, 7.95, 1.06], [75.1, -8.2, 1.12], [84.4, -8.1, .79], [95.2, 9.1, .99],
  ].map(([u, v, scale], i) => plant(...dellsam.point(dellsam.junction + u * 2.74, v), scale, i % 4 === 2 ? 'pine' : 'broadleaf', i + 87));
  const lowerWalk = [[20.7, 10.68, .84], [31.4, 10.56, .91], [44.15, 10.19, .88], [58.5, 10.48, .84]]
    .map(([u, v, scale], i) => plant(...dellsam.point(u, v), scale, 'broadleaf', i + 179));
  const garden = [-10.6, -8.0, -5.15].map((u, i) => ({ ...plant(...libraryForecourt.point(u, -7.55), .87 + i * .12, 'pine', i + 203),
    base: libraryBase - libraryPorch.rise - .065 }));
  const hyedang = [[3.7, 4.8, .54], [6.8, 4.5, .33], [82.3, 5.85, .62], [85.5, 8.25, .43], [6.0, 36.7, .88], [82.8, 36.2, .84]]
    .map(([u, v, scale], i) => plant(...hyedangForecourt.point(u, v), scale, i < 4 ? 'shrub' : 'broadleaf', i + 251));
  return [...history, ...canal, ...lowerWalk, ...garden, ...hyedang];
}
