import type { CampusScene, Vector } from './campusArchitecture';
import {
  campusHeight, dellsam, dellsamChannel, dellsamDeck, dellsamHalfWidth, dellsamSections,
  historyBase, historyForecourt, hyedangBase, hyedangCourt, hyedangForecourt, hyedangPodium, hyedangStairs,
  libraryBase, libraryForecourt, libraryPlanter, librarySteps, type MapPoint,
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
  const shoulder = (t: number) => dellsamHalfWidth + .48 * Math.max(0, 1 - Math.abs(t - 9.4) / 9.4);
  const edge = (t: number, side: number) => {
    const { center, width } = dellsamChannel(t);
    return center + side * width;
  };
  for (const section of dellsamSections) {
    const sections = section.steps || Math.ceil((section.end - section.start) / .48);
    for (let i = 0; i < sections; i++) {
      const a = section.start + (section.end - section.start) * i / sections;
      const b = section.start + (section.end - section.start) * (i + 1) / sections;
      const ha = dellsamDeck(section.steps ? b : a);
      const hb = dellsamDeck(b);
      const widthA = shoulder(a), widthB = shoulder(b);
      const edgeA = [edge(a, -1), edge(a, 1)], edgeB = [edge(b, -1), edge(b, 1)];
      for (const side of [-1, 1]) {
        const j = side === -1 ? 0 : 1;
        const lipA = edgeA[j], lipB = edgeB[j];
        const left = side === -1 ? [-widthA, -widthB] : [lipA + .23, lipB + .23];
        const right = side === -1 ? [lipA - .23, lipB - .23] : [widthA, widthB];
        top(granite, [point(a, left[0], ha), point(b, left[1], hb), point(b, right[1], hb), point(a, right[0], ha)]);
        if (section.steps) {
          wall(stone, point(a, right[0], ha), point(a, left[0], ha), dellsamDeck(a) - .05, true);
          top(stone, [point(a, left[0] + .03, ha + .008), point(a + .057, left[0] + .03, ha + .008),
            point(a + .057, right[0] - .03, ha + .008), point(a, right[0] - .03, ha + .008)]);
        }
        const outer = [point(a, side * widthA, ha + .015), point(b, side * widthB, hb + .015)] as const;
        wall(stone, outer[0], outer[1], Math.min(ha, hb) - .40, side < 0);
        const low = [lipA + side * .26, lipB + side * .26];
        const lowA = Math.min(lipA, low[0]), lowB = Math.min(lipB, low[1]);
        const highA = Math.max(lipA, low[0]), highB = Math.max(lipB, low[1]);
        top(coping, [point(a, lowA, ha + .033), point(b, lowB, hb + .033),
          point(b, highB, hb + .033), point(a, highA, ha + .033)]);
        wall(coping, point(a, lipA, ha + .033), point(b, lipB, hb + .033), Math.min(ha, hb) - .37, side > 0);
      }
      if (section.steps) {
        const prev = dellsamDeck(a) - .21;
        const foam = section.steps > 0 && i % 3 === 1;
        top('canal-water', [point(a, edgeA[0], ha - .22), point(b, edgeB[0], hb - .22),
          point(b, edgeB[1], hb - .22), point(a, edgeA[1], ha - .22)]);
        wall(foam ? 'canal-foam' : coping, point(a, edgeA[1], ha - .19), point(a, edgeA[0], ha - .19), prev, true);
      } else {
        top('canal-water', [point(a, edgeA[0], ha - .202), point(b, edgeB[0], hb - .202), point(b, edgeB[1], hb - .202), point(a, edgeA[1], ha - .202)]);
      }
    }
  }

  // Low stone aprons and thin railings leave two continuous walking shoulders.
  for (const section of dellsamSections.filter(item => item.steps)) {
    const length = section.end - section.start;
    const y0 = dellsamDeck(section.start), y1 = dellsamDeck(section.end);
    for (const side of [-1, 1]) {
      const across = side * (dellsamHalfWidth - .20);
      for (let i = 0; i <= 3; i++) {
        const s = section.start + i * length / 3;
        scene.part('column', point(s, across, dellsamDeck(s) + .49), [.034, 1.01, .034], '#7b8989');
      }
      const a = point(section.start, across, y0 + .93), b = point(section.end, across, y1 + .93);
      const aw = point(section.start, across - .024, y0 + .96), bw = point(section.end, across - .024, y1 + .96);
      top('satin-steel', [aw, bw, b, a]);
      const lowA = point(section.start, across, y0 + .904), lowB = point(section.end, across, y1 + .904);
      scene.mesh([a, lowA, lowB, b].flat(), side < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3], 'satin-steel',
        [0, 1, 0, 0, 1, 0, 1, 1]);
    }
  }
  const [x, z] = dellsam.point(5.5, 7.0);
  scene.sign('들샘길', [x, campusHeight(x, z) + 1.24, z], 2.65, .47, dellsam.yaw);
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
  const { left, right, outer, inner, rise, count } = librarySteps;
  const ground = libraryBase - rise;
  const rectangle = (a: number, b: number, c: number, d: number): MapPoint[] =>
    [point(a, c), point(b, c), point(b, d), point(a, d)];
  const box = (u: number, v: number, y: number, size: Vector, finish: string) => {
    const [x, z] = point(u, v);
    scene.part('box', [x, y, z], size, finish, yaw);
  };
  scene.cover(rectangle(-12.1, 12.1, -25.9, outer + .1), .011, 'library-pavers');
  for (let u = -11.6; u < 12; u += 4.65) {
    scene.ribbon([point(u, -25.9), point(u, outer)], .24, .027, 'stone-kerb');
  }
  for (let v = -12.5; v > -25.9; v -= 4.36) {
    scene.ribbon([point(-12.1, v), point(12.1, v)], .27, .033, 'stone-kerb');
  }
  scene.cover(rectangle(-12.1, 11.5, inner + .01, -.03), .013, granite);
  const tread = (inner - outer) / count, riser = rise / count;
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
  ].map(([u, v, scale], i) => plant(...dellsam.point(u, v), scale, i % 4 === 2 ? 'pine' : 'broadleaf', i + 87));
  const garden = [-10.6, -8.0, -5.15].map((u, i) => ({ ...plant(...libraryForecourt.point(u, -7.55), .87 + i * .12, 'pine', i + 203), base: libraryBase - .065 }));
  const hyedang = [[3.7, 4.8, .54], [6.8, 4.5, .33], [82.3, 5.85, .62], [85.5, 8.25, .43], [6.0, 36.7, .88], [82.8, 36.2, .84]]
    .map(([u, v, scale], i) => plant(...hyedangForecourt.point(u, v), scale, i < 4 ? 'shrub' : 'broadleaf', i + 251));
  return [...history, ...canal, ...garden, ...hyedang];
}
