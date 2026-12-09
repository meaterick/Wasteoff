import rawSurvey from './campusSurvey.json' with { type: 'json' };
import hyedangSite from './hyedangSite.json' with { type: 'json' };
import librarySite from './librarySite.json' with { type: 'json' };
import peaceSite from './peacePlazaSite.json' with { type: 'json' };
import engineeringSite from './engineeringSite.json' with { type: 'json' };
import eastHallsSite from './eastHallsSite.json' with { type: 'json' };
import { dellsamApproachId, dellsamRouteId, gradeDellsam, surveyDellsam } from './dellsamSurvey.ts';
import { gradeNetworks, gradePlatforms, platform, type Banks, type GradedGround, type GradedWay } from './campusGrading.ts';
export { dellsamApproachId, dellsamRouteId, dellsamMiddle } from './dellsamSurvey.ts';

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
export const administrationFountain = { x: 26, z: -157.6, radius: 14, rim: 15.25 };
export const historyHallId = 824829165;
export const concertHallId = 757042594;
export const hyedangHallId = 455428875;
export const libraryId = 455430339;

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
export const libraryForecourt = surveyBasis(librarySite.origin[0], librarySite.origin[1], librarySite.axis[0], librarySite.axis[1]);
export const { entry: librarySteps, porch: libraryPorch, court: libraryCourt } = librarySite;
export const hyedangForecourt = surveyBasis(hyedangSite.origin[0], hyedangSite.origin[1], hyedangSite.axis[0], hyedangSite.axis[1]);
export const { court: hyedangCourt, podium: hyedangPodium, stairs: hyedangStairs } = hyedangSite;
export const peacePlaza = surveyBasis(peaceSite.origin[0], peaceSite.origin[1], peaceSite.axis[0], peaceSite.axis[1]);
// 제1·2·3공학관 share one measured plan (engineeringSite.json); each hall has its own origin and floor levels.
type PlanRect = [u0: number, u1: number, v0: number, v1: number];
const { plan: engineeringPlan, storeys: engineeringStoreys } = engineeringSite;
export const engineeringHeight = engineeringStoreys.ground + engineeringStoreys.upper * (engineeringStoreys.count - 1) + engineeringStoreys.parapet;
export const engineeringHalls = engineeringSite.halls.map(hall => {
  const frame = surveyBasis(hall.origin[0], hall.origin[1], engineeringSite.axis[0], engineeringSite.axis[1]);
  const outline = (engineeringSite.outline as MapPoint[]).map(([u, v]) => frame.point(u, v));
  return { ...hall, frame, outline, ...extents(outline) };
});
const engineeringBar = engineeringPlan.bar as PlanRect;
const engineeringHead = engineeringPlan.head as PlanRect;
const rectDistance = (u: number, v: number, [u0, u1, v0, v1]: PlanRect) =>
  Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));
// 인문관·상경관·사범관 (eastHallsSite.json) are square to the survey axes. Each hall's union outline replaces its OSM
// footprint, and the hillside is graded only where the hall meets it: round pads at the doors, pads on its lawns,
// courts and plaza (a rect or an outline, levels above the hall datum; a level [west, east] ramps along x, as on a
// flight of steps) and caps that keep the ground under its low roofs.
type Grade = { level: (x: number) => number; distance: (x: number, z: number) => number };
type Pad = { rect?: number[]; outline?: number[][]; level: number | number[] };
const { storeys: eastStoreys, grading: eastGrading } = eastHallsSite;
export const eastHallHeight = eastStoreys.ground + eastStoreys.upper * (eastStoreys.count - 1) + eastStoreys.parapet;
export const eastHallFoot = eastStoreys.foot;
const outlineDistance = (x: number, z: number, outline: MapPoint[]) => {
  if (pointInPolygon(x, z, outline)) return 0;
  let nearest = Infinity;
  for (let i = 0; i < outline.length; i++) nearest = Math.min(nearest, distanceToSegment(x, z, outline[i], outline[(i + 1) % outline.length]));
  return nearest;
};
const padGrade = ({ rect, outline, level }: Pad): Grade => {
  const { left, right } = extents((outline ?? [[rect![0], rect![2]], [rect![1], rect![3]]]) as MapPoint[]);
  return {
    level: typeof level === 'number' ? () => level
      : x => level[0] + (level[1] - level[0]) * Math.min(1, Math.max(0, (x - left) / (right - left))),
    distance: outline ? (x, z) => outlineDistance(x, z, outline as MapPoint[]) : (x, z) => rectDistance(x, z, rect as PlanRect),
  };
};
export const eastHalls = eastHallsSite.halls.map(hall => {
  const outline = hall.outline as MapPoint[];
  const { reach, radius } = eastGrading.door;
  const doors = Object.values(hall.entrances).map(({ at, out, level }): Grade => {
    const x = at[0] + out[0] * reach, z = at[1] + out[1] * reach;
    return { level: () => level, distance: (px, pz) => Math.max(0, Math.hypot(px - x, pz - z) - radius) };
  });
  const pads = (hall.pads as Pad[]).map(padGrade), caps = (hall.caps as Pad[]).map(padGrade);
  return { ...hall, outline, pads: [...doors, ...pads], caps, ...extents(outline) };
});
// OSM ways that a model draws itself, such as the steps up to 인문관's plaza: the procedural paths leave them out.
export const modelledRoutes = new Set<number>(eastHallsSite.halls.flatMap(hall => hall.plaza?.routes ?? []));
const smooth = (t: number) => t * t * (3 - 2 * t);
export const peaceOutline = peaceSite.paving.outline.map(([u, v]) => peacePlaza.point(u, v));
const peaceBounds = extents(peaceOutline);
export const peaceGardens = peaceSite.gardens.map(({ outline, height, plants }) => {
  // Round the surveyed turning points once for both the stone edging and its collision outline.
  const rounded = outline.flatMap(([u, v], i) => {
    const [x, z] = outline[(i + 1) % outline.length];
    return [.18, .82].map(t => peacePlaza.point(u + (x - u) * t, v + (z - v) * t));
  });
  return { outline: rounded, height, plants };
});
export const peaceCourts = peaceSite.courts.map(court => {
  const { outline } = campusAreas.find(area => area.id === court.id)!;
  return { ...court, outline, ...extents(outline) };
});
export function onPeacePlaza(x: number, z: number) {
  return x >= peaceBounds.left && x <= peaceBounds.right && z >= peaceBounds.back && z <= peaceBounds.front
    && pointInPolygon(x, z, peaceOutline);
}
const { center: [peaceU, peaceV] } = peaceSite.paving.court;
const wall = peaceSite.wall;
const wallSegments = 72;
export const peaceWall = Array.from({ length: wallSegments + 1 }, (_, i) => {
  const angle = (wall.start + (wall.end - wall.start) * i / wallSegments) * Math.PI / 180;
  const at = (radius: number) => peacePlaza.point(peaceU + radius * Math.cos(angle), peaceV + radius * Math.sin(angle));
  return { inner: at(wall.radius - wall.thickness / 2), outer: at(wall.radius + wall.thickness / 2) };
});
export const peaceColumns = peaceSite.columns.map(([u, v]) => peacePlaza.point(u, v));
const approachWay = survey.routes.find(route => route.id === dellsamApproachId)!.points;
const stairWay = survey.routes.find(route => route.id === dellsamRouteId)!.points;
export const dellsam = surveyDellsam(approachWay, [...stairWay].reverse());
export const dellsamLength = dellsam.length;
const dellsamBounds = extents(dellsam.points);

function nearDellsam(x: number, z: number) {
  return x > dellsamBounds.left - 13 && x < dellsamBounds.right + 13 &&
    z > dellsamBounds.back - 13 && z < dellsamBounds.front + 13;
}

export function onDellsamDeck(x: number, z: number, inset = 0) {
  if (!nearDellsam(x, z)) return false;
  const [along, across] = dellsam.project(x, z);
  if (along < dellsam.junction + inset || along > dellsam.top - inset) return false;
  const { left, right } = dellsam.crossSection(along);
  return across > left + inset && across < right - inset;
}
const timberBenches: [MapPoint, number][] = [
  [[7.2, -155.4], -.8], [[43.2, -148.9], -.7], [[26.6, -179.8], -.82], [[56.2, -165], -.85],
  [libraryForecourt.point(7.8, -17.4), libraryForecourt.yaw], [dellsam.point(dellsam.junction + 21, 9.15), dellsam.yaw + Math.PI],
  [dellsam.point(dellsam.junction + 115, -4.37), dellsam.yaw],
];
const stoneBenches: [MapPoint, number][] = [
  ...peaceSite.seats.map(([u, v]): [MapPoint, number] => [peacePlaza.point(u, v), peacePlaza.yaw]),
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
    const a = outline[previous], b = outline[i];
    const az = a[1], bz = b[1];
    if ((az > z) !== (bz > z) && x < (b[0] - a[0]) * (z - az) / (bz - az) + a[0]) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(x: number, z: number, [ax, az]: MapPoint, [bx, bz]: MapPoint) {
  const dx = bx - ax;
  const dz = bz - az;
  const length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length)) : 0;
  const ex = x - ax - t * dx, ez = z - az - t * dz;
  return Math.sqrt(ex * ex + ez * ez);
}

/** The distance from a point to the nearest edge of a closed outline. */
export function distanceToOutline(x: number, z: number, outline: MapPoint[]) {
  let nearest = Infinity;
  for (let i = 0, previous = outline.length - 1; i < outline.length; previous = i++) {
    nearest = Math.min(nearest, distanceToSegment(x, z, outline[previous], outline[i]));
  }
  return nearest;
}

export function intersectsFootprint(x: number, z: number, radius: number, shape: CampusShape) {
  const dx = Math.max(0, Math.abs(x - shape.x) - shape.width / 2);
  const dz = Math.max(0, Math.abs(z - shape.z) - shape.depth / 2);
  if (dx * dx + dz * dz >= radius * radius) return false;
  const ring = shape.outline;
  if (!ring || pointInPolygon(x, z, ring)) return true;
  return ring.some((end, i) => distanceToSegment(x, z, ring[(i + ring.length - 1) % ring.length], end) < radius);
}

type BuildingStyle = 'administration' | 'humanities' | 'arts' | 'sports' | 'brick' | 'stone' |
  'glass' | 'apartment' | 'retail' | 'engineering' | 'social' | 'parking' | 'dormitory' | 'grandstand';
const styles: Record<number, BuildingStyle> = {
  455430338: 'administration', [libraryId]: 'stone', [hyedangHallId]: 'brick', 825154288: 'humanities',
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
const remeasured = new Map<number, { outline: MapPoint[]; height: number }>([
  ...engineeringHalls.map(hall => [hall.id, { outline: hall.outline, height: engineeringHeight }] as const),
  ...eastHalls.map(hall => [hall.id, { outline: hall.outline, height: eastHallHeight }] as const),
]);
export const campusBuildings = survey.buildings.map(surveyed => {
  const measured = remeasured.get(surveyed.id);
  const building = measured ? { ...surveyed, ...measured } : surveyed;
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
// The campus avenues are kerbed, with a sidewalk either side; a few carriageways are wider than their OSM class.
export const campusAvenues = new Set([829478720, 1158568774, 280575868, 280575866, 280575867, 280575870, 280575872, 280575873, 280575874, 782814513]);
export const roadWidth = (line: CampusRoute) => line.id === 1158568774 ? 15 :
  line.id === 280575866 || line.id === 280575872 ? 10.9 : line.id === 280575868 ? 8.8 : line.width;
export const streetRoutes = new Set(['secondary', 'tertiary', 'residential', 'service', 'primary', 'living_street', 'unclassified']);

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

// A pond lies level, .8 m above its lowest bank. The stream along 죽현로 at the south-west corner falls 25 m over its
// 440 m, so each stretch of it takes the lowest bank within 40 m, blended along its course.
const waterTerraces = campusAreas.filter(area => area.kind === 'water').map(area => {
  const shape = extents(area.outline), outline = area.outline;
  const banks = outline.map(([x, z]) => surveyElevation(x, z) + .8);
  if (Math.max(shape.width, shape.depth) < 80) {
    const level = Math.min(...banks);
    return { ...shape, outline, level: () => level };
  }
  const stretch = outline.map(([x, z]) => Math.min(...banks.filter((_, j) => Math.hypot(outline[j][0] - x, outline[j][1] - z) < 40)));
  return {
    ...shape, outline, level(x: number, z: number) {
      let weight = 0, sum = 0;
      outline.forEach(([px, pz], j) => {
        const share = Math.exp(-((px - x) ** 2 + (pz - z) ** 2) / 900);
        weight += share;
        sum += share * stretch[j];
      });
      return weight > 1e-12 ? sum / weight : Math.min(...stretch);
    },
  };
});
const fountainGrade = surveyElevation(administrationFountain.x, administrationFountain.z);
const stadium = extents(stadiumArea.outline);
const trackGrade = surveyElevation(stadium.x, stadium.z);
const historyGrade = surveyElevation(...historyForecourt.point(18, -13.0));
const peaceGrade = peaceSite.paving.gradeStations.map(u => ({ u, altitude: surveyElevation(...peacePlaza.point(u, peaceSite.paving.gradeDatum)) }));
const courtGrades = peaceCourts.map(court => ({ ...court, altitude: surveyElevation(court.x, court.z) }));
const { sections: measuredStairs, deck: elevationAtDellsam } = gradeDellsam(dellsam, (x, z) =>
  surveyElevation(x, z) - survey.elevation.originAltitude);
export const dellsamSections = measuredStairs;
export const dellsamDeck = elevationAtDellsam;
export const historyBase = historyGrade - survey.elevation.originAltitude;
const hyedangGrade = surveyElevation(...hyedangForecourt.point(hyedangSite.datum[0], hyedangSite.datum[1]));
export const hyedangBase = hyedangGrade - survey.elevation.originAltitude;
const libraryGrade = surveyElevation(...libraryForecourt.point(0, -13)) + librarySteps.rise + libraryPorch.rise;
export const libraryBase = libraryGrade - survey.elevation.originAltitude;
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

function terraceBlend(x: number, z: number, outline: MapPoint[], fringe: number) {
  if (pointInPolygon(x, z, outline)) return 1;
  const edge = Math.min(...outline.map((p, i) => distanceToSegment(x, z, outline[(i + outline.length - 1) % outline.length], p)));
  const t = Math.max(0, 1 - edge / fringe);
  return t * t * (3 - 2 * t);
}

// The athletics oval, the car parks and the pitches lie on platforms cut into the hill (campusGrading.ts): the oval at
// the surveyed level of its centre with banks out to its ring road, a car park falling at most 6% and a pitch level;
// the tennis courts step down the hill on two benches. A car park or pitch meets the hillside on a 1:1 earthwork,
// cut or filled, which on the steep east slope behind the tennis courts climbs some 25 m.
const flatBanks: Banks = { ratio: 1.9, min: 6, max: 60, slope: 1 };
const flatGrounds = gradePlatforms([
  { outline: stadiumArea.outline, ...stadium, banks: { ratio: 1.9, min: 6, max: 40 }, level: () => trackGrade },
  ...campusAreas.filter(area => area.kind === 'parking').map(area => platform(area.outline, surveyElevation, .06, flatBanks, pointInPolygon)),
  ...campusAreas.filter(area => area.kind === 'pitch' && area.id !== stadiumArea.id && !peaceCourts.some(court => court.id === area.id))
    .map(area => platform(area.outline, surveyElevation, 0, flatBanks, pointInPolygon, area.use === 'tennis' ? 2 : 1)),
], pointInPolygon);

/** The survey with the flat grounds cut into it: the hillside the ways are graded into. */
function surveyGround(x: number, z: number) {
  return flatGrounds.apply(x, z, surveyElevation(x, z));
}

/**
 * How far beyond the fountain's rim, in the direction of a point, a carriageway's levelled width (with its
 * sidewalk) begins, give or take the half metre its firmness takes to fade: Infinity past 7 m. Stepped out from the
 * rim and read between the steps, so it changes smoothly around the rim.
 */
function fountainRoad(x: number, z: number, ways: Pick<GradedGround, 'probe'>) {
  const pool = administrationFountain;
  const dx = x - pool.x, dz = z - pool.z, distance = Math.hypot(dx, dz);
  if (distance < 1) return Infinity;
  let before = 0;
  for (let reach = 0; reach <= 7; reach += .5) {
    const out = pool.rim + reach;
    const [, firm] = ways.probe(pool.x + dx / distance * out, pool.z + dz / distance * out);
    if (firm >= .5) return reach ? reach - .5 * (firm - .5) / (firm - before) : 0;
    before = firm;
  }
  return Infinity;
}

/**
 * How far the fountain's rim stands on a wall in the direction of a point: 1 where a carriageway's levelled width
 * (with its sidewalk) crosses the fountain's bank that way, which the bank must not tilt. campus.ts draws the wall.
 * A road further out holds less of the bank, so the wall tapers off at its ends.
 */
export function fountainWall(x: number, z: number, ways: Pick<GradedGround, 'probe'> = wayGrades) {
  const road = fountainRoad(x, z, ways);
  return road <= 1.4 ? 1 : road >= 6.3 ? 0 : smooth(1 - (road - 1.4) / 4.9);
}

/**
 * The features laid over the graded ways, of two kinds. The water (the fountain and the ponds) keeps off the
 * carriageways (`ways.firm`), so a road beside it stays level across. The platforms (forecourts, stairs, building
 * pads, the Dellsam deck, the plaza and its courts) set their own level, and a carriageway that runs onto one is
 * graded to arrive at it (`platformHold`).
 */
function finishGround(x: number, z: number, altitude: number, ways: GradedGround) {
  return finishPlatforms(x, z, finishWater(x, z, altitude, ways));
}

/**
 * How firmly the platforms hold the ground at a point, 1 where they set its level outright, and the level they
 * hold it towards. Their blends are linear in the ground they are given, so either follows from two trials.
 */
function platformHold(x: number, z: number, altitude: number): [hold: number, level: number] {
  const laid = finishPlatforms(x, z, altitude, true), raised = finishPlatforms(x, z, altitude + .1, true);
  const hold = Math.max(0, Math.min(1, 1 - (raised - laid) / .1));
  return [hold, hold > .01 ? altitude + (laid - altitude) / hold : altitude];
}

function finishWater(x: number, z: number, altitude: number, ways: GradedGround) {
  const pool = administrationFountain;
  const poolDistance = Math.hypot(x - pool.x, z - pool.z);
  if (poolDistance < pool.radius + 7) {
    const blend = Math.max(0, (poolDistance - pool.radius - 1.1) / 5.9);
    const bed = .63 * Math.max(0, Math.min(1, (pool.radius - poolDistance) / 2.1));
    let level = fountainGrade - bed + (altitude - fountainGrade) * smooth(blend);
    // Toward a carriageway the rim stands on a wall: outside it the ground is the road's, and under the water and
    // the terraces it falls to the wall's foot, out of sight. Where the wall tapers off, the bank still comes down to
    // a road over the last few metres before it, as a road's own bank would, instead of breaking off at its edge.
    const road = fountainRoad(x, z, ways);
    const wall = road <= 1.4 ? 1 : road >= 6.3 ? 0 : smooth(1 - (road - 1.4) / 4.9);
    if (poolDistance >= pool.rim) {
      const ahead = road - (poolDistance - pool.rim);
      level += (altitude - level) * Math.max(wall, ways.firm, smooth(Math.max(0, Math.min(1, 1 - ahead / 4.5))));
    } else if (wall > 0) {
      const out = pool.rim + .3;
      const [foot] = ways.probe(pool.x + (x - pool.x) / poolDistance * out, pool.z + (z - pool.z) / poolDistance * out);
      if (foot < level) level += (foot - level) * wall * smooth(Math.min(1, Math.max(0, (poolDistance - 11.6) / 2)));
    }
    altitude = level;
  }
  for (const pond of waterTerraces) {
    if (x < pond.left - 10 || x > pond.right + 10 || z < pond.back - 10 || z > pond.front + 10) continue;
    const level = pond.level(x, z);
    if (pointInPolygon(x, z, pond.outline)) {
      altitude = level;
    } else {
      // The bank keeps off a road beside the water but for the last two metres, where it comes down to the water.
      const distance = distanceToOutline(x, z, pond.outline);
      const banked = level + (altitude - level) * smooth(Math.min(1, distance / 10));
      altitude = banked + (altitude - banked) * ways.firm * smooth(Math.min(1, distance / 2));
    }
  }
  return altitude;
}

function finishPlatforms(x: number, z: number, altitude: number, reading = false) {
  if (x > 343 && x < 402 && z > -474 && z < -421) {
    const [u, v] = historyForecourt.project(x, z);
    if (u > 3.2 && u < 34.05 && v > -13.2 && v < .57) {
      const height = .205 + Math.max(0, Math.min(1, (v + 12.40) / 8.58)) * 1.43;
      const blend = Math.min(1, (u - 3.2) / .94, (34.05 - u) / .91, (v + 13.2) / .76);
      altitude += (historyGrade + height - altitude) * blend;
    }
  }
  if (x > 141 && x < 202 && z > -335 && z < -278) {
    const [u, v] = libraryForecourt.project(x, z);
    const edge = Math.max(libraryCourt.front - v, v - libraryCourt.back, libraryCourt.left - u, u - libraryCourt.right);
    if (edge < 2.8) {
      const step = Math.min(1, Math.max(0, (v - librarySteps.outer) / (librarySteps.landing - librarySteps.outer)));
      const inPorch = u > libraryPorch.left && u < libraryPorch.right;
      const porchStep = inPorch ? Math.min(1, Math.max(0, (v - libraryPorch.outer) / (libraryPorch.inner - libraryPorch.outer))) : 0;
      const target = libraryGrade - (1 - step) * librarySteps.rise - (1 - porchStep) * libraryPorch.rise;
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
  for (const hall of engineeringHalls) {
    if (x < hall.left - 10 || x > hall.right + 10 || z < hall.back - 10 || z > hall.front + 10) continue;
    // Level a pad around the bar and the head at their floor levels: cut the slope fully, fill at most 2 m,
    // then blend back over 7 m. Each part's level holds near its own walls and eases to the other's between them.
    const [u, v] = hall.frame.project(x, z);
    const bar = rectDistance(u, v, engineeringBar), head = rectDistance(u, v, engineeringHead);
    const share = bar + head > 0 ? head * head / (bar * bar + head * head) : 1;
    const floor = hall.headDatum + (hall.datum - hall.headDatum) * share + survey.elevation.originAltitude - .12;
    const goal = altitude > floor || reading ? floor : Math.min(floor, altitude + 2);
    const t = Math.max(0, Math.min(1, 1 - (Math.min(bar, head) - 2.5) / 7));
    altitude += (goal - altitude) * t * t * (3 - 2 * t);
  }
  for (const hall of eastHalls) {
    if (x < hall.left - 12 || x > hall.right + 12 || z < hall.back - 12 || z > hall.front + 12) continue;
    // A pad cuts fully and fills at most `fill` metres, then blends back over `blend`; between pads the nearer
    // one's level wins. scripts/model-east-halls.py grades the same way to leave out the windows underground.
    let weight = 0, sum = 0, reach = 0;
    for (const pad of hall.pads) {
      const distance = pad.distance(x, z);
      if (distance >= eastGrading.blend) continue;
      const near = smooth(1 - distance / eastGrading.blend);
      const share = near / Math.max(distance, .05) ** 2;
      weight += share;
      sum += share * pad.level(x);
      reach = Math.max(reach, near);
    }
    if (!weight) continue;
    const floor = hall.datum + sum / weight + survey.elevation.originAltitude - .12;
    const goal = altitude > floor || reading ? floor : Math.min(floor, altitude + eastGrading.fill);
    altitude += (goal - altitude) * reach;
  }
  for (const hall of eastHalls) {
    if (x < hall.left - 4 || x > hall.right + 4 || z < hall.back - 4 || z > hall.front + 4) continue;
    for (const cap of hall.caps) {
      const distance = cap.distance(x, z);
      const limit = hall.datum + cap.level(x) + survey.elevation.originAltitude;
      if (!reading && distance < eastGrading.capBlend && altitude > limit) altitude += (limit - altitude) * smooth(1 - distance / eastGrading.capBlend);
    }
  }
  if (nearDellsam(x, z)) {
    const [along, across] = dellsam.project(x, z);
    const { left, right } = dellsam.crossSection(along);
    const edge = Math.max(dellsam.junction - along, along - dellsam.top, left - across, across - right);
    if (edge < 3.6) {
      const blend = Math.max(0, edge / 3.6);
      const deck = dellsamDeck(along) + survey.elevation.originAltitude;
      altitude = deck + (altitude - deck) * blend * blend * (3 - 2 * blend);
    }
  }
  if (x >= peaceBounds.left - 2.2 && x <= peaceBounds.right + 2.2 && z >= peaceBounds.back - 2.2 && z <= peaceBounds.front + 2.2) {
    const [u, v] = peacePlaza.project(x, z);
    const next = peaceGrade.findIndex(s => s.u > u);
    const right = next < 0 ? peaceGrade.length - 1 : next;
    const a = peaceGrade[Math.max(0, right - 1)], b = peaceGrade[right];
    const t = a === b ? 0 : Math.min(1, Math.max(0, (u - a.u) / (b.u - a.u)));
    const deck = a.altitude + (b.altitude - a.altitude) * t +
      (peaceSite.paving.gradeDatum - v) * peaceSite.paving.crossSlope;
    altitude += (deck - altitude) * terraceBlend(x, z, peaceOutline, 2.2);
  }
  for (const court of courtGrades) {
    if (x < court.left - 2.2 || x > court.right + 2.2 || z < court.back - 2.2 || z > court.front + 2.2) continue;
    altitude += (court.altitude - altitude) * terraceBlend(x, z, court.outline, 2.2);
  }
  return altitude;
}

// Every mapped way is graded into the hillside (campusGrading.ts) in three networks, most important first: the
// public roads and campus avenues, the other carriageways, then the footways, paths and steps. The levelled width
// takes in the kerbs, sidewalks and verges campus.ts draws. Ways the features grade themselves are left out: the
// Dellsam stairs, the steps a model draws, and the two road bridges at the western edge of the map.
const majorRoads = new Set(['primary', 'secondary', 'tertiary']);
const verge = (line: CampusRoute) => campusAvenues.has(line.id) ? 3 : line.width > 6 ? 1.65 : .7;
// The avenue from the main gate climbs about 12% on average, so the limits sit above that: they only spread a cliff
// in the survey or at the edge of a platform. A roundabout lies nearly flat.
const gradedWay = (line: CampusRoute, points = line.points): GradedWay => {
  if (line.kind === 'steps') return { id: line.id, points, half: line.width / 2 + .3, wavelength: 0, grade: 10, steps: true };
  if (!streetRoutes.has(line.kind)) {
    const path = line.kind === 'path';
    return { id: line.id, points, half: line.width / 2 + .45, wavelength: path ? 16 : 22, grade: path ? .4 : .3 };
  }
  const major = majorRoads.has(line.kind) || campusAvenues.has(line.id);
  const [first, last] = [points[0], points[points.length - 1]];
  const length = points.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - points[i][0], z - points[i][1]), 0);
  const roundabout = first[0] === last[0] && first[1] === last[1] && length < 120;
  return {
    id: line.id, points, half: roadWidth(line) / 2 + verge(line), wavelength: major ? 70 : 45,
    grade: roundabout ? .04 : major ? .16 : .2,
  };
};
const gradedWays = (line: CampusRoute) => {
  if (line.id !== dellsamApproachId) return [gradedWay(line)];
  // The Dellsam approach widens below the stairs into a carriageway with a sidewalk (campus.ts).
  const rest = line.points.slice(dellsam.lower.length);
  return [{ ...gradedWay(line, [...dellsam.lower, rest[0]]), half: 9.3 }, gradedWay(line, rest)];
};
const gradable = campusRoutes.filter(line => line.id !== dellsamRouteId && !modelledRoutes.has(line.id) && !line.bridge);
// A paved plaza is one surface: the footways and steps mapped across it follow its ground instead of cutting their
// own levels into it, and take its level where they enter. 1 inside a plaza, falling to 0 two metres out.
const plazas = campusAreas.filter(area => area.kind === 'paved').map(area => ({ outline: area.outline, ...extents(area.outline) }));
function onPlaza(x: number, z: number) {
  let most = 0;
  for (const plaza of plazas) {
    if (x < plaza.left - 2 || x > plaza.right + 2 || z < plaza.back - 2 || z > plaza.front + 2) continue;
    if (pointInPolygon(x, z, plaza.outline)) return 1;
    const distance = distanceToOutline(x, z, plaza.outline);
    if (distance < 2) most = Math.max(most, smooth(1 - distance / 2));
  }
  return most;
}
const wayGrades = gradeNetworks([
  { ways: gradable.filter(line => majorRoads.has(line.kind) || campusAvenues.has(line.id)).flatMap(gradedWays), banks: { ratio: 1.9, min: 6, max: 30, slope: 1 }, firm: true, liesOn: platformHold },
  { ways: gradable.filter(line => streetRoutes.has(line.kind) && !majorRoads.has(line.kind) && !campusAvenues.has(line.id)).flatMap(gradedWays), banks: { ratio: 1.9, min: 6, max: 28, slope: 1 }, firm: true, liesOn: platformHold },
  { ways: gradable.filter(line => !streetRoutes.has(line.kind)).flatMap(gradedWays), banks: { ratio: 1.9, min: 4, max: 16, slope: 1 }, yieldTo: onPlaza },
], surveyGround, finishGround);
/** Each graded way's stations (metres along it) and the heights above the survey datum it is laid at. */
export const campusWayProfiles = wayGrades.profiles.map(({ way, stations, heights, targets, ground }) => ({
  id: way.id, points: way.points, half: way.half, grade: way.grade, steps: !!way.steps, stations,
  heights: heights.map(height => height - survey.elevation.originAltitude),
  targets: targets.map(height => height - survey.elevation.originAltitude),
  ground: ground.map(height => height - survey.elevation.originAltitude),
}));

export function campusHeight(x: number, z: number) {
  return wayGrades.finished(x, z) - survey.elevation.originAltitude;
}
/** How far a point lies inside a carriageway's levelled width, with its sidewalks: 1 inside, 0 a metre beyond. */
export const campusCarriageway = (x: number, z: number) => wayGrades.probe(x, z)[1];
// The boxes within which finishGround shapes the ground for a feature, as it tests them.
const shapedBoxes = [
  ...waterTerraces.map(pond => [pond.left - 10, pond.right + 10, pond.back - 10, pond.front + 10]),
  [administrationFountain.x - administrationFountain.radius - 7, administrationFountain.x + administrationFountain.radius + 7,
    administrationFountain.z - administrationFountain.radius - 7, administrationFountain.z + administrationFountain.radius + 7],
  [343, 402, -474, -421], [141, 202, -335, -278], [143, 256, -384, -281],
  ...engineeringHalls.map(hall => [hall.left - 10, hall.right + 10, hall.back - 10, hall.front + 10]),
  ...eastHalls.map(hall => [hall.left - 12, hall.right + 12, hall.back - 12, hall.front + 12]),
  [dellsamBounds.left - 13, dellsamBounds.right + 13, dellsamBounds.back - 13, dellsamBounds.front + 13],
  [peaceBounds.left - 2.2, peaceBounds.right + 2.2, peaceBounds.back - 2.2, peaceBounds.front + 2.2],
  ...courtGrades.map(court => [court.left - 2.2, court.right + 2.2, court.back - 2.2, court.front + 2.2]),
];
const shapedBins = new Set<number>();
for (const [left, right, back, front] of shapedBoxes) {
  for (let i = Math.floor(left / 8); i <= Math.floor(right / 8); i++) {
    for (let j = Math.floor(back / 8); j <= Math.floor(front / 8); j++) shapedBins.add(i * 100003 + j);
  }
}
/** Whether the ground near a point may have been regraded: by a way, a flat ground or a feature such as a pond. */
export const campusRegraded = (x: number, z: number) => wayGrades.near(x, z) || flatGrounds.near(x, z) ||
  shapedBins.has(Math.floor(x / 8) * 100003 + Math.floor(z / 8));

const { width: bearWidth, depth: bearDepth } = peaceSite.bearBase;
const [bearU, bearV] = peacePlaza.project(bear.x, bear.z);
const bearOutline = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([u, v]) =>
  peacePlaza.point(bearU + u * bearWidth / 2, bearV + v * bearDepth / 2));
const wallOutline = [...peaceWall.map(ring => ring.outer), ...peaceWall.map(ring => ring.inner).reverse()];
export const outdoorColliders: CampusShape[] = [
  ...campusBuildings,
  ...campusBenches,
  ...hyedangBarriers,
  { ...extents(libraryBed), outline: libraryBed, height: 1.28 },
  ...campusAreas.filter(area => area.kind === 'water').map(area => ({ ...extents(area.outline), outline: area.outline, height: .5 })),
  { ...tower, width: 11.9, depth: 11.9, height: .9, outline: Array.from({ length: 20 }, (_, i) =>
    [tower.x + 5.93 * Math.cos(i * Math.PI / 10), tower.z + 5.93 * Math.sin(i * Math.PI / 10)]) },
  { ...administrationFountain, width: administrationFountain.radius * 2, depth: administrationFountain.radius * 2, height: .6 },
  { ...extents(bearOutline), outline: bearOutline, height: peaceSite.bearBase.height },
  { ...extents(wallOutline), outline: wallOutline, height: wall.height },
  ...peaceGardens.map(({ outline, height }) => ({ ...extents(outline), outline, height })),
  ...peaceColumns.map(([x, z]) => ({ x, z, width: .90, depth: .90, height: 3.9 })),
];

export function canWalkCampus(x: number, z: number) {
  if (nearDellsam(x, z)) {
    const [along, across] = dellsam.project(x, z);
    const { center, width, water, bridge } = dellsam.crossSection(along);
    if (water && !bridge && Math.abs(across - center) < width + .35) return false;
  }
  return x > campusBounds.left + .5 && x < campusBounds.right - .5
    && z > campusBounds.back + .5 && z < campusBounds.front - .5
    && !outdoorColliders.some(shape => intersectsFootprint(x, z, .33, shape));
}
