import type { MapPoint } from './campusLayout';

export const dellsamRouteId = 280575876;
export const dellsamApproachId = 280575869;
export const dellsamMiddle = 185;

// Distances from the OSM junction where the lower approach meets the stepped promenade.
// Flight boundaries are read from the orthophoto. The subdivision follows the published total of 219 treads.
const flights = [
  [3.4, 10.6, 22], [25.2, 33.9, 20], [37.0, 43.3, 12], [64.7, 69.9, 8], [91.6, 98.8, 8],
  [125.7, 132.1, 13], [135.9, 142.3, 13], [147.3, 154.8, 16], [157.5, 163.4, 14],
  [176.4, 183.9, 17], [191.5, 199.8, 16], [204.0, 211.2, 15],
  [236.7, 245.0, 16], [249.7, 256.8, 14], [267.0, 275.0, 15],
];
const levelSurvey = [0, 62, 102, 124, 170, 204, 235, 287];

// The channel is offset inward from the OSM stair line. These are the three wider beds visible between flights.
const basins = [
  { from: 12.0, to: 25.2, bend: -.36, extra: 1.20 },
  { from: 73.0, to: 91.4, bend: .91, extra: .68 },
  { from: 101.5, to: 124.4, bend: 1.33, extra: 1.34 },
  { from: 169.2, to: 176.1, bend: .48, extra: .55 },
];
const crossovers = [[11.25, 12.95], [59.1, 62.8], [100.0, 101.7], [122.7, 125.25], [170.2, 172.9], [232.0, 236.4]];

export function surveyDellsam(approach: MapPoint[], staircase: MapPoint[]) {
  const lower = approach.slice(0, approach.findIndex(([x, z]) => x === staircase[0][0] && z === staircase[0][1]));
  const points = [...lower, ...staircase];
  let length = 0;
  const segments = points.slice(1).map((b, i) => {
    const a = points[i];
    const dx = b[0] - a[0], dz = b[1] - a[1], size = Math.hypot(dx, dz);
    const segment = { a, start: length, end: length + size, size, dx: dx / size, dz: dz / size };
    length += size;
    return segment;
  });
  const junction = segments[lower.length].start;
  // Preserve the road intersections at both ends. The modeled steps end at the upper sidewalk.
  const top = length - 6.2;
  function point(s: number, across: number): MapPoint {
    const segment = segments.find(edge => s < edge.end) ?? segments[segments.length - 1];
    const t = s - segment.start;
    return [segment.a[0] + segment.dx * t - segment.dz * across, segment.a[1] + segment.dz * t + segment.dx * across];
  }
  function project(x: number, z: number): [number, number] {
    let nearest = Infinity;
    let result: [number, number] = [0, 0];
    segments.forEach((edge, index) => {
      const ax = x - edge.a[0], az = z - edge.a[1];
      const u = ax * edge.dx + az * edge.dz;
      const v = -ax * edge.dz + az * edge.dx;
      const clamped = Math.max(0, Math.min(edge.size, u));
      const distance = (u - clamped) ** 2 + v ** 2;
      if (distance >= nearest) return;
      nearest = distance;
      const pastEndpoint = index === 0 && u < 0 || index === segments.length - 1 && u > edge.size;
      result = [edge.start + (pastEndpoint ? u : clamped), v];
    });
    return result;
  }
  function crossSection(distance: number) {
    const t = distance - junction;
    const basin = basins.find(item => t > item.from && t < item.to);
    const bulge = basin ? Math.sin(Math.PI * (t - basin.from) / (basin.to - basin.from)) ** 1.3 : 0;
    const center = 2.55 + (basin?.bend ?? 0) * bulge * Math.cos((t - (basin?.from ?? 0)) * .23);
    const width = .54 + (basin?.extra ?? 0) * bulge;
    const envelope = 5.62 + .47 * bulge;
    return { center, width, left: 2.55 - envelope, right: 2.55 + envelope,
      water: t >= 3.4 && distance <= top - 1.05, bridge: crossovers.some(([a, b]) => t >= a && t <= b) };
  }
  const yaw = Math.atan2(-(points[points.length - 1][1] - points[0][1]), points[points.length - 1][0] - points[0][0]);
  return { point, project, crossSection, length, junction, top, lower, points, yaw };
}

export function gradeDellsam(route: ReturnType<typeof surveyDellsam>, height: (x: number, z: number) => number) {
  const { junction, top } = route;
  const breaks = [...levelSurvey.map(t => Math.min(top, t + junction)), top];
  const edges = [...new Set([...breaks, ...flights.flatMap(([start, end]) => [start + junction, end + junction]),
    ...crossovers.flatMap(([start, end]) => [start + junction, end + junction])])].sort((a, b) => a - b);
  const intervals = edges.slice(1).map((end, i) => {
    const start = edges[i];
    const flight = flights.find(([a, b]) => (start + end) / 2 > a + junction && (start + end) / 2 < b + junction);
    const steps = flight?.[2] ?? 0;
    return { start, end, steps };
  });
  const controls = [...new Set(breaks)];
  let base = height(...route.point(controls[0], 2.55));
  const sections = controls.slice(1).flatMap((limit, i) => {
    const start = controls[i];
    const run = intervals.filter(span => span.start >= start && span.end <= limit);
    const treads = run.reduce((total, span) => total + span.steps, 0);
    const landings = run.reduce((total, span) => total + (span.steps ? 0 : span.end - span.start), 0);
    // The coarse elevation samples cannot resolve an individual flight. Give the treads a
    // consistent rise and distribute the remaining elevation change across the landings.
    const rise = Math.max(treads * .108, height(...route.point(limit, 2.55)) - base);
    const riser = Math.max(.108, Math.min(.176, rise / (treads + landings * .135)));
    const landingRise = (rise - treads * riser) / landings;
    return run.map(span => {
      const change = span.steps ? span.steps * riser : (span.end - span.start) * landingRise;
      const section = { ...span, base, rise: change };
      base += change;
      return section;
    });
  });
  function deck(distance: number) {
    if (distance <= junction || distance > top) return height(...route.point(distance, 2.55));
    const flight = sections.find(section => distance <= section.end) ?? sections[sections.length - 1];
    const progress = Math.max(0, Math.min(1, (distance - flight.start) / (flight.end - flight.start)));
    return flight.base + progress * flight.rise;
  }
  return { sections, deck };
}
