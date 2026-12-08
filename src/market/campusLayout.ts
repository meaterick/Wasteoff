import rawSurvey from './campusSurvey.json' with { type: 'json' };
import hyedangSite from './hyedangSite.json' with { type: 'json' };

export type MapPoint = [x: number, z: number];
export type CampusShape = { x: number; z: number; width: number; depth: number; height: number; outline?: MapPoint[] };
type SurveyBuilding = { id: number; label?: string; outline: MapPoint[]; use: string; levels?: number; height?: number };
type SurveyArea = { id: number; label?: string; outline: MapPoint[]; kind: string; use: string };
export type CampusRoute = { id: number; label?: string; points: MapPoint[]; kind: string; width: number; crossing?: boolean; bridge?: boolean };
type SurveyMarker = { id: number; at: MapPoint; label: string; kind: string };
type Facility = { id: number; label: string; at: MapPoint };
type Bounds = { left: number; right: number; front: number; back: number };
type ElevationGrid = Bounds & { step: number; cols: number; samples: number[] };
const survey = rawSurvey as {
  bounds: Bounds;
  elevation: { originAltitude: number; campus: ElevationGrid; horizon: ElevationGrid };
  buildings: SurveyBuilding[];
  routes: CampusRoute[];
  areas: SurveyArea[];
  points: SurveyMarker[];
  facilities: Facility[];
};

export const campusBounds = survey.bounds;
export const horizonBounds = survey.elevation.horizon;
export const campusAreas = survey.areas;
export const campusMarkers = survey.points;
export const campusOutline = campusAreas.find(area => area.kind === 'campus')!.outline;

export const point = ([x, z]: MapPoint) => ({ x, z });
export const facility = (id: number) => point(survey.facilities.find(item => item.id === id)!.at);
const landmark = (id: number) => point(campusMarkers.find(item => item.id === id)!.at);
export const gate = facility(1023);
export const tower = landmark(10845526889);
export const bear = landmark(7702016451);
export const plaza = facility(961);
export const park = facility(904);
export const dorm = facility(1642);
export const stadiumArea = campusAreas.find(area => area.id === 280575855)!;
export const waterfallPool = campusAreas.find(area => area.id === 1300392936)!;
// The basin rim follows the arc in the mapped Beomjeong plaza outline.
export const administrationFountain = { x: 26, z: -157.6, radius: 14 };
export const dellsamRouteId = 280575876;
export const historyHallId = 824829165;
export const concertHallId = 757042594;
export const hyedangHallId = 455428875;

function surveyBasis(x: number, z: number, dx: number, dz: number) {
  const length = Math.hypot(dx, dz);
  const ux = dx / length, uz = dz / length;
  return {
    point: (u: number, v: number): MapPoint => [x + ux * u - uz * v, z + uz * u + ux * v],
    project: (px: number, pz: number): MapPoint => [(px - x) * ux + (pz - z) * uz, -(px - x) * uz + (pz - z) * ux],
    yaw: Math.atan2(-uz, ux),
  };
}

export const historyForecourt = surveyBasis(385.4, -440.6, -26.5, -26.0);
export const libraryForecourt = surveyBasis(161.15, -289.35, 10.7, 10.9);
export const hyedangForecourt = surveyBasis(hyedangSite.origin[0], hyedangSite.origin[1], hyedangSite.axis[0], hyedangSite.axis[1]);
export const { court: hyedangCourt, podium: hyedangPodium, stairs: hyedangStairs } = hyedangSite;
export const dellsam = surveyBasis(91, -308.5, 1, -.981);
export const dellsamLength = 106;
export const dellsamHalfWidth = 6.15;
const timberBenches: [MapPoint, number][] = [
  [[7.2, -155.4], -.8], [[43.2, -148.9], -.7], [[26.6, -179.8], -.82], [[56.2, -165], -.85],
  [libraryForecourt.point(5.4, -17.4), libraryForecourt.yaw], [dellsam.point(10, 5.24), dellsam.yaw + Math.PI],
  [dellsam.point(39, -5.35), dellsam.yaw],
];
const stoneBenches: [MapPoint, number][] = [
  [[244.9, -441.9], .68], [[251.1, -449.1], .76], [[259.1, -455.4], .66],
  [[268.5, -456.4], -.08], [[273.7, -450.5], -.47], [[276.2, -442.0], -1.25],
  [historyForecourt.point(6.4, -8.4), historyForecourt.yaw], [historyForecourt.point(31.9, -8.4), historyForecourt.yaw],
];

export const campusBenches = [
  ...timberBenches.map(([at, yaw]) => ({ at, yaw, type: 'timber-bench', width: 1.86, depth: .59 })),
  ...stoneBenches.map(([at, yaw]) => ({ at, yaw, type: 'plaza-bench', width: 1.76, depth: .545 })),
].map(bench => {
  const { at: [x, z], yaw, width, depth } = bench;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const outline: MapPoint[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) =>
    [x + u * cos * width / 2 + v * sin * depth / 2, z - u * sin * width / 2 + v * cos * depth / 2]);
  return { ...bench, outline, ...extents(outline), height: bench.type === 'timber-bench' ? .86 : .45 };
});
export const dellsamSections = [
  { start: 0, end: 18.4, rise: .12, steps: 0 },
  { start: 18.4, end: 24.42, rise: 1.32, steps: 12 },
  { start: 24.42, end: 28.4, rise: .02, steps: 0 },
  { start: 28.4, end: 34.43, rise: 1.44, steps: 12 },
  { start: 34.43, end: 55.2, rise: .31, steps: 0 },
  { start: 55.2, end: 62.1, rise: 1.76, steps: 12 },
  { start: 62.1, end: 66.5, rise: .13, steps: 0 },
  { start: 66.5, end: 73.8, rise: 1.86, steps: 12 },
  { start: 73.8, end: 84.0, rise: .68, steps: 0 },
  { start: 84.0, end: 92.0, rise: 2.12, steps: 14 },
  { start: 92.0, end: 96.0, rise: .11, steps: 0 },
  { start: 96.0, end: 103.0, rise: 2.46, steps: 17 },
  { start: 103.0, end: 106, rise: .60, steps: 0 },
] as const;

export function dellsamChannel(t: number) {
  const lower = Math.max(0, Math.sin(Math.PI * (t - .5) / 17.7));
  const upper = t > 34.43 && t < 55.2 ? Math.sin(Math.PI * (t - 34.43) / 20.77) : 0;
  const width = t < 18.4 ? .24 + 1.45 * lower ** 1.65 : .70 + .29 * upper;
  return { center: .97 * upper * Math.sin((t - 34.43) * .36) + .18 * (t < 18.4 ? lower : 0), width };
}

export const campusLandmarks = [
  { label: '정문', ...gate }, { label: '상징탑', ...tower },
  { label: '범정관', ...facility(1007) }, { label: '중앙도서관', ...facility(1016) },
  { label: '혜당관', ...facility(1019) }, { label: '들샘길', ...facility(1342) },
  { label: '평화의광장', ...plaza }, { label: '곰상', ...bear },
  { label: '폭포공원', ...park }, { label: '대운동장', ...facility(921) },
  { label: '체육관', ...facility(1017) }, { label: '행복기숙사', ...dorm },
];

export function extents(outline: MapPoint[]) {
  const x = outline.map(point => point[0]);
  const z = outline.map(point => point[1]);
  const left = Math.min(...x), right = Math.max(...x), back = Math.min(...z), front = Math.max(...z);
  return { left, right, back, front, x: (left + right) / 2, z: (back + front) / 2, width: right - left, depth: front - back };
}

export function pointInPolygon(x: number, z: number, outline: MapPoint[]) {
  let inside = false;
  for (let i = 0, previous = outline.length - 1; i < outline.length; previous = i++) {
    const [ax, az] = outline[previous];
    const [bx, bz] = outline[i];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(x: number, z: number, [ax, az]: MapPoint, [bx, bz]: MapPoint) {
  const dx = bx - ax;
  const dz = bz - az;
  const length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}

export function intersectsFootprint(x: number, z: number, radius: number, shape: CampusShape) {
  const dx = Math.max(0, Math.abs(x - shape.x) - shape.width / 2);
  const dz = Math.max(0, Math.abs(z - shape.z) - shape.depth / 2);
  if (dx * dx + dz * dz >= radius * radius) return false;
  const ring = shape.outline;
  if (!ring || pointInPolygon(x, z, ring)) return true;
  return ring.some((end, i) => distanceToSegment(x, z, ring[(i + ring.length - 1) % ring.length], end) < radius);
}

type BuildingStyle = 'administration' | 'library' | 'humanities' | 'arts' | 'sports' | 'brick' | 'stone' |
  'glass' | 'apartment' | 'retail' | 'engineering' | 'social' | 'parking' | 'dormitory' | 'grandstand';
const styles: Record<number, BuildingStyle> = {
  455430338: 'administration', 455430339: 'library', [hyedangHallId]: 'brick', 825154288: 'humanities',
  455428873: 'arts', 757042595: 'arts', 824829166: 'arts', 280575856: 'sports',
  455430340: 'glass', 455430341: 'brick', 825154286: 'brick', 825154287: 'humanities',
  455430335: 'engineering', 455430336: 'engineering', 455430337: 'engineering', 455430334: 'social',
  824829171: 'glass', 824829170: 'humanities', 757042592: 'dormitory', 1182250400: 'dormitory', 757042593: 'dormitory',
  280575862: 'parking', 824829164: 'grandstand', 757042594: 'arts', 824829165: 'stone', 757042596: 'stone',
  1306714112: 'glass', 280575863: 'glass', 455428201: 'stone',
};
const fallbackFloors: Record<number, number> = {
  280575856: 3, 455428873: 3, 280575862: 3, 824829166: 4, 757042594: 3, 1306714112: 3,
  837267885: 4, 837267884: 4, 837492898: 5, 837492899: 4, 837492900: 4, 280575890: 5,
};
export const campusBuildings = survey.buildings.map(building => {
  const isApartment = building.use === 'apartments' || building.use === 'residential' || /동$/.test(building.label ?? '') && (building.levels ?? 0) > 7;
  const style = styles[building.id] ?? (isApartment ? 'apartment' : building.use === 'commercial' ? 'retail' :
    building.use === 'university' ? 'brick' : 'stone');
  const floors = building.levels ?? fallbackFloors[building.id] ?? (style === 'apartment' ? 11 : 2);
  const height = building.height ?? floors * (style === 'apartment' ? 2.9 : style === 'retail' ? 3.6 : 3.45);
  return { ...extents(building.outline), ...building, style, floors, height, landmark: !!styles[building.id] };
});

export const campusRoutes: CampusRoute[] = [
  ...survey.routes.map(route => {
    // These twin stair flights are wider than generic footway stairs in the site photographs.
    if (route.id === 837268906 || route.id === 837268907) return { ...route, width: 7.4 };
    if (route.id === 280575876) return { ...route, width: 8.5 };
    return route;
  }),
];

function sampleGrid(grid: ElevationGrid, x: number, z: number) {
  const { step, cols, samples } = grid;
  const rows = samples.length / cols;
  const gc = Math.max(0, Math.min(cols - 1, (x - grid.left) / step));
  const gr = Math.max(0, Math.min(rows - 1, (z - grid.back) / step));
  const c = Math.min(cols - 2, Math.floor(gc));
  const r = Math.min(rows - 2, Math.floor(gr));
  const dx = gc - c;
  const dz = gr - r;
  const i = r * cols + c;
  const near = samples[i] * (1 - dx) + samples[i + 1] * dx;
  const far = samples[i + cols] * (1 - dx) + samples[i + cols + 1] * dx;
  return near * (1 - dz) + far * dz;
}

export function surveyElevation(x: number, z: number) {
  const { campus, horizon } = survey.elevation;
  const atX = Math.min(campus.right, Math.max(campus.left, x));
  const atZ = Math.min(campus.front, Math.max(campus.back, z));
  if (atX === x && atZ === z) return sampleGrid(campus, x, z);
  const coarse = sampleGrid(horizon, x, z);
  const blend = Math.max(0, 1 - Math.hypot(x - atX, z - atZ) / 50);
  return coarse + (sampleGrid(campus, atX, atZ) - sampleGrid(horizon, atX, atZ)) * blend;
}

const waterTerraces = campusAreas.filter(area => area.kind === 'water').map(area => ({
  ...extents(area.outline), outline: area.outline,
  level: Math.min(...area.outline.map(([x, z]) => surveyElevation(x, z))) + .8,
}));
const fountainGrade = surveyElevation(administrationFountain.x, administrationFountain.z);
const stadium = extents(stadiumArea.outline);
const trackGrade = surveyElevation(stadium.x, stadium.z);
const historyGrade = surveyElevation(...historyForecourt.point(18, -13.0));
const dellsamGrade = surveyElevation(...dellsam.point(0, 0));
export const historyBase = historyGrade - survey.elevation.originAltitude;
const hyedangGrade = surveyElevation(...hyedangForecourt.point(hyedangSite.datum[0], hyedangSite.datum[1]));
export const hyedangBase = hyedangGrade - survey.elevation.originAltitude;
const libraryGrade = surveyElevation(...libraryForecourt.point(0, -13)) + 1.28;
export const libraryBase = libraryGrade - survey.elevation.originAltitude;
export const librarySteps = { outer: -10.2, inner: -5.88, rise: 1.28, count: 9, left: -3.86, right: 11.5 };
export const libraryPlanter = { left: -11.96, right: -4.0, front: -9.85, back: -3.96 };
const libraryBed: MapPoint[] = [
  [libraryPlanter.left - .12, libraryPlanter.front - .12], [libraryPlanter.right + .12, libraryPlanter.front - .12],
  [libraryPlanter.right + .12, libraryPlanter.back + .12], [libraryPlanter.left - .12, libraryPlanter.back + .12],
].map(([u, v]) => libraryForecourt.point(u, v));

const [westFlight, eastFlight] = hyedangStairs.bands;
const hyedangDeckLeft = westFlight[0], hyedangDeckRight = eastFlight[1];
const hyedangBarriers = [
  [hyedangPodium.left, hyedangPodium.right, hyedangPodium.front - .42, hyedangPodium.front + .06],
  ...hyedangStairs.bands.flatMap(([left, right]) => [left + .15, (left + right) / 2, right - .15].map(u =>
    [u - .14, u + .14, hyedangStairs.landing + .05, hyedangStairs.toe + .19])),
].map(([left, right, back, front]) => {
  const outline = [hyedangForecourt.point(left, back), hyedangForecourt.point(right, back),
    hyedangForecourt.point(right, front), hyedangForecourt.point(left, front)];
  return { ...extents(outline), outline, height: hyedangStairs.rise };
});

export function dellsamDeck(t: number) {
  const climb = dellsamSections.reduce((rise, section) =>
    rise + section.rise * Math.max(0, Math.min(1, (t - section.start) / (section.end - section.start))), 0);
  return dellsamGrade - survey.elevation.originAltitude + climb;
}

export function campusHeight(x: number, z: number) {
  let altitude = surveyElevation(x, z);
  // Level the surveyed athletics oval, blending into the existing embankment.
  if (x > stadium.left - 12 && x < stadium.right + 12 && z > stadium.back - 12 && z < stadium.front + 12) {
    if (pointInPolygon(x, z, stadiumArea.outline)) altitude = trackGrade;
    else {
      const distance = Math.min(...stadiumArea.outline.map((b, i, ring) =>
        distanceToSegment(x, z, ring[(i + ring.length - 1) % ring.length], b)));
      const fringe = Math.min(1, distance / 12);
      altitude = trackGrade + (altitude - trackGrade) * fringe * fringe * (3 - 2 * fringe);
    }
  }
  const pool = administrationFountain;
  const poolDistance = Math.hypot(x - pool.x, z - pool.z);
  if (poolDistance < pool.radius + 7) {
    const blend = Math.max(0, (poolDistance - pool.radius - 1.1) / 5.9);
    const bed = .63 * Math.max(0, Math.min(1, (pool.radius - poolDistance) / 2.1));
    altitude = fountainGrade - bed + (altitude - fountainGrade) * blend * blend * (3 - 2 * blend);
  }
  for (const pond of waterTerraces) {
    if (x < pond.left - 10 || x > pond.right + 10 || z < pond.back - 10 || z > pond.front + 10) continue;
    if (pointInPolygon(x, z, pond.outline)) {
      altitude = pond.level;
    } else {
      const distance = Math.min(...pond.outline.map((b, i) =>
        distanceToSegment(x, z, pond.outline[(i + pond.outline.length - 1) % pond.outline.length], b)));
      const bank = Math.min(1, distance / 10);
      altitude = pond.level + (altitude - pond.level) * bank * bank * (3 - 2 * bank);
    }
  }
  if (x > 81 && x < 180 && z > -393 && z < -298) {
    const [along, across] = dellsam.project(x, z);
    const edge = Math.max(-along, along - dellsamLength, Math.abs(across) - dellsamHalfWidth);
    if (edge < 4.1) {
      const blend = Math.max(0, edge / 4.1);
      const deck = dellsamDeck(along) + survey.elevation.originAltitude;
      altitude = deck + (altitude - deck) * blend * blend * (3 - 2 * blend);
    }
  }
  if (x > 343 && x < 402 && z > -474 && z < -421) {
    const [u, v] = historyForecourt.project(x, z);
    if (u > 3.2 && u < 34.05 && v > -13.2 && v < .57) {
      const height = .205 + Math.max(0, Math.min(1, (v + 12.40) / 8.58)) * 1.43;
      const blend = Math.min(1, (u - 3.2) / .94, (34.05 - u) / .91, (v + 13.2) / .76);
      altitude += (historyGrade + height - altitude) * blend;
    }
  }
  if (x > 148 && x < 189 && z > -319 && z < -279) {
    const [u, v] = libraryForecourt.project(x, z);
    const edge = Math.max(-v - 26, v - .35, Math.abs(u) - 12.1);
    if (edge < 2.8) {
      const step = Math.min(1, Math.max(0, (v - librarySteps.outer) / (librarySteps.inner - librarySteps.outer)));
      const target = libraryGrade - (1 - step) * librarySteps.rise;
      const blend = Math.min(1, 1 - edge / 2.8);
      altitude += (target - altitude) * blend * blend * (3 - 2 * blend);
    }
  }
  if (x > 143 && x < 256 && z > -384 && z < -281) {
    const [u, v] = hyedangForecourt.project(x, z);
    const edge = Math.max(hyedangCourt.left - u, u - hyedangCourt.right, v - hyedangCourt.front, hyedangCourt.back - v);
    const onLanding = v <= hyedangStairs.landing && v > hyedangPodium.back && u > hyedangDeckLeft && u < hyedangDeckRight;
    const onStairs = v < hyedangStairs.toe && v > hyedangStairs.landing &&
      hyedangStairs.bands.some(([left, right]) => u > left && u < right);
    if (onLanding || onStairs) {
      const progress = onLanding ? 1 : (hyedangStairs.toe - v) / (hyedangStairs.toe - hyedangStairs.landing);
      altitude = hyedangGrade + progress * hyedangStairs.rise;
    } else if (edge < 4) {
      const blend = Math.min(1, 1 - edge / 4);
      altitude += (hyedangGrade - altitude) * blend * blend * (3 - 2 * blend);
    }
  }
  return altitude - survey.elevation.originAltitude;
}

export const outdoorColliders: CampusShape[] = [
  ...campusBuildings,
  ...campusBenches,
  ...hyedangBarriers,
  { ...extents(libraryBed), outline: libraryBed, height: 1.28 },
  ...campusAreas.filter(area => area.kind === 'water').map(area => ({ ...extents(area.outline), outline: area.outline, height: .5 })),
  { ...tower, width: 11.9, depth: 11.9, height: .9, outline: Array.from({ length: 20 }, (_, i) =>
    [tower.x + 5.93 * Math.cos(i * Math.PI / 10), tower.z + 5.93 * Math.sin(i * Math.PI / 10)]) },
  { ...administrationFountain, width: administrationFountain.radius * 2, depth: administrationFountain.radius * 2, height: .6 },
  { ...bear, width: 3.7, depth: 3.7, height: 4 },
];

export function canWalkCampus(x: number, z: number) {
  if (x > 89 && x < 170 && z > -385 && z < -307) {
    const [along, across] = dellsam.project(x, z);
    const channel = dellsamChannel(along);
    if (along >= .5 && along <= dellsamLength && Math.abs(across - channel.center) < channel.width + .18) return false;
  }
  return x > campusBounds.left + .5 && x < campusBounds.right - .5
    && z > campusBounds.back + .5 && z < campusBounds.front - .5
    && !outdoorColliders.some(shape => intersectsFootprint(x, z, .33, shape));
}
