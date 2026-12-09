import type { MapPoint } from './campusLayout';

// Grades the mapped ways and the flat grounds into the surveyed hillside.
//
// The 10 m elevation grid predates the campus, so a way laid straight onto it leans across and buckles along.
// Each way instead gets a profile: heights at stations every ~2 m that follow the ground under its centre line,
// smoothed over the whole network at once so that ways meeting at a mapped node share its height and grades
// change over tens of metres on the roads and over metres on the footways. Flights of steps climb at an even pitch
// between their ends. Across a way the ground lies level out to its verge (`half` from the centre line) and then
// returns to the hillside on a bank cut or filled at a fixed slope until it meets it, as a cutting or an embankment
// does; the flat grounds return to it the same way.

export type Ground = (x: number, z: number) => number;
/**
 * The ground a way is laid on at a station, given the station, the way's normal there and its levelled half-width;
 * `pinned` when the way must lie at that height there, as where its width runs into a more important way's.
 */
export type Sampler = (x: number, z: number, nx: number, nz: number, half: number) => { height: number; pinned: boolean };
export type GradedWay = {
  id: number; points: MapPoint[];
  /** Half the levelled width: the carriageway or footway with its kerbs, verges and sidewalks. */
  half: number;
  /** Shortest wavelength (m) of the ground's rise and fall that the profile keeps; shorter bumps are smoothed out. */
  wavelength: number;
  /** Steepest grade the profile climbs at: a steeper step in the ground is spread along the way. */
  grade: number;
  /** An even pitch from end to end, as a flight of steps. */
  steps?: boolean;
};
/**
 * How the ground returns from a levelled width to the hillside: blended back over `ratio` times the height to make
 * up, held between `min` and `max` metres. With a `slope`, the bank is an earthwork instead, cut or filled at that
 * gradient from a toe rounded over `min` metres until it meets the hillside, however steep that is, as far as `max`
 * metres out; a blend held to `max` would climb a steep hillside at a cliff.
 */
export type Banks = { ratio: number; min: number; max: number; slope?: number };
type Profile = { way: GradedWay; stations: number[]; heights: number[]; targets: number[]; ground: number[] };
type Segment = {
  ax: number; az: number; ux: number; uz: number; length: number; heights: Float64Array;
  /** The way the segment belongs to: its index among the network's profiles. */
  owner: number;
  /** The box within which the segment reaches the ground: its own, grown by its half-width and widest bank. */
  left: number; right: number; back: number; front: number;
};

export const smooth = (t: number) => t * t * (3 - 2 * t);
const vertexKey = ([x, z]: MapPoint) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
const spacing = 2;
/** How strongly two stations of side-by-side ways whose levelled widths meet are held at one height. */
const sideBySide = 3;
const binSize = 16;
const binKey = (i: number, j: number) => i * 100003 + j;

/**
 * Solve the heights along a network of ways: as close to `ground` as a smooth profile allows, in the least-squares
 * sense (data misfit plus `((wavelength / 2π)^4) ∫ h''² ds`). Mapped nodes that already have a height in `fixed`
 * (from a more important network) keep it. Returns each way's stations and heights, and every node's height.
 * `held` says where the ground is already held level by more important ways (1 inside them): a flight of steps
 * climbs only between where it leaves that ground and where it enters it again.
 */
export function solveProfiles(ways: GradedWay[], sample: Sampler, fixed: Map<string, number>, held: Ground = () => 0) {
  const index = new Map<string, number>();
  const data: number[] = [];
  const rows: Map<number, number>[] = [];
  const knownAt = new Map<number, number>();
  // Where each station is, which way across, how wide, and on which way (a shared node: the first way to reach it).
  const where: { x: number; z: number; nx: number; nz: number; half: number; owner: number }[] = [];
  let owner = 0;
  const unknown = (key: string | undefined, [x, z]: MapPoint, [nx, nz]: MapPoint, half: number) => {
    if (key !== undefined && index.has(key)) return index.get(key)!;
    const id = data.length;
    if (key !== undefined) index.set(key, id);
    const { height, pinned } = sample(x, z, nx, nz, half);
    data.push(height);
    rows.push(new Map());
    where.push({ x, z, nx, nz, half, owner });
    if (key !== undefined && fixed.has(key)) knownAt.set(id, fixed.get(key)!);
    else if (pinned) knownAt.set(id, height);
    return id;
  };
  const add = (i: number, j: number, value: number) => rows[i].set(j, (rows[i].get(j) ?? 0) + value);
  const layouts = ways.map((way, wayIndex) => {
    owner = wayIndex;
    // Stations every `spacing` metres; a flight has them only at its vertices, and only its ends join the network.
    const ids: number[] = [], stations: number[] = [];
    const normal = (i: number): MapPoint => {
      const [ax, az] = way.points[Math.max(0, i - 1)], [bx, bz] = way.points[Math.min(way.points.length - 1, i + 1)];
      const length = Math.hypot(bx - ax, bz - az) || 1;
      return [-(bz - az) / length, (bx - ax) / length];
    };
    let run = 0;
    way.points.forEach((point, i) => {
      if (i) {
        const [ax, az] = way.points[i - 1], [bx, bz] = point;
        const length = Math.hypot(bx - ax, bz - az);
        const count = way.steps ? 1 : Math.max(1, Math.ceil(length / spacing));
        const across: MapPoint = [-(bz - az) / (length || 1), (bx - ax) / (length || 1)];
        for (let k = 1; k < count; k++) {
          ids.push(unknown(undefined, [ax + (bx - ax) * k / count, az + (bz - az) * k / count], across, way.half));
          stations.push(run + length * k / count);
        }
        run += length;
      }
      const end = i === 0 || i === way.points.length - 1;
      ids.push(way.steps && !end ? -1 : unknown(vertexKey(point), point, normal(i), way.half));
      stations.push(run);
    });
    return { way, ids, stations };
  });
  const n = data.length;
  // The targets: the ground, with any rise steeper than a way may climb spread along the network, as the mean of
  // the steepest-grade envelopes above and below it; and no further from a node a more important network fixed
  // than the grade allows. A flight of steps is as steep as it needs to be, so it passes no limit on.
  const links: [number, number, number][] = [];
  for (const { way, ids, stations } of layouts) {
    if (way.steps) continue;
    for (let i = 1; i < ids.length; i++) {
      if (ids[i] !== ids[i - 1]) links.push([ids[i - 1], ids[i], way.grade * (stations[i] - stations[i - 1])]);
    }
  }
  const envelope = (start: (i: number) => number, sign: 1 | -1) => {
    const values = Float64Array.from({ length: n }, (_, i) => start(i));
    for (let pass = 0, changed = true; changed && pass < 200; pass++) {
      changed = false;
      for (let k = 0; k < 2 * links.length; k++) {
        const [a, b, rise] = links[k < links.length ? k : 2 * links.length - 1 - k];
        for (const [from, to] of [[a, b], [b, a]]) {
          const reach = values[from] - sign * rise;
          if (sign * (reach - values[to]) > 1e-9) {
            values[to] = reach;
            changed = true;
          }
        }
      }
    }
    return values;
  };
  const above = envelope(i => data[i], 1), below = envelope(i => data[i], -1);
  const ceiling = envelope(i => knownAt.get(i) ?? Infinity, -1), floor = envelope(i => knownAt.get(i) ?? -Infinity, 1);
  const target = Float64Array.from({ length: n }, (_, i) => {
    const mean = (above[i] + below[i]) / 2;
    return floor[i] > ceiling[i] ? (floor[i] + ceiling[i]) / 2 : Math.min(ceiling[i], Math.max(floor[i], mean));
  });
  const rhs = new Float64Array(n);
  for (const { way, ids, stations } of layouts) {
    if (way.steps) {
      // Hold the ends of a flight near the ground they climb between.
      const anchor = Math.max(2, stations[stations.length - 1]) * 2;
      for (const id of [ids[0], ids[ids.length - 1]]) {
        add(id, id, anchor);
        rhs[id] += anchor * target[id];
      }
      continue;
    }
    const stiffness = (way.wavelength / (2 * Math.PI)) ** 4;
    for (let i = 0; i < ids.length; i++) {
      const before = i ? stations[i] - stations[i - 1] : 0;
      const after = i < ids.length - 1 ? stations[i + 1] - stations[i] : 0;
      add(ids[i], ids[i], (before + after) / 2);
      rhs[ids[i]] += (before + after) / 2 * target[ids[i]];
      if (!i || i === ids.length - 1 || before < 1e-6 || after < 1e-6) continue;
      // Curvature (g+ − g−) between the grades either side of a station, weighted for uneven spacing.
      const c = [1 / before, -1 / before - 1 / after, 1 / after];
      const at = [ids[i - 1], ids[i], ids[i + 1]];
      const scale = stiffness / ((before + after) / 2);
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) add(at[a], at[b], scale * c[a] * c[b]);
    }
  }
  // Ways running side by side, close enough that their levelled widths meet (the two carriageways of a divided
  // road, a lane beside a drive), are held at one height there; ways that cross at an angle meet at their node.
  const cells = new Map<number, number[]>();
  const cellOf = (x: number, z: number) => binKey(Math.floor(x / 10), Math.floor(z / 10));
  where.forEach(({ x, z }, id) => {
    const cell = cells.get(cellOf(x, z));
    if (cell) cell.push(id);
    else cells.set(cellOf(x, z), [id]);
  });
  const stepsWay = ways.map(way => !!way.steps);
  where.forEach((a, i) => {
    if (stepsWay[a.owner]) return;
    for (let ci = Math.floor(a.x / 10) - 1; ci <= Math.floor(a.x / 10) + 1; ci++) {
      for (let cj = Math.floor(a.z / 10) - 1; cj <= Math.floor(a.z / 10) + 1; cj++) {
        for (const j of cells.get(binKey(ci, cj)) ?? []) {
          const b = where[j];
          if (j <= i || b.owner === a.owner || stepsWay[b.owner] || Math.abs(a.nx * b.nx + a.nz * b.nz) < .87) continue;
          const reach = a.half + b.half, distance = Math.hypot(a.x - b.x, a.z - b.z);
          if (distance >= reach) continue;
          const weight = sideBySide * smooth(1 - distance / reach);
          add(i, i, weight);
          add(j, j, weight);
          add(i, j, -weight);
          add(j, i, -weight);
        }
      }
    }
  });
  // Move the fixed nodes to the right-hand side, then solve the rest by conjugate gradients (Jacobi-preconditioned)
  // on the matrix in compressed rows.
  const h = Float64Array.from(target, (height, i) => knownAt.get(i) ?? height);
  const free = Uint8Array.from({ length: n }, (_, i) => knownAt.has(i) ? 0 : 1);
  const starts = new Int32Array(n + 1), columns: number[] = [], values: number[] = [];
  const diagonal = new Float64Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    if (free[i]) {
      for (const [j, value] of rows[i]) {
        if (!free[j]) rhs[i] -= value * knownAt.get(j)!;
        else {
          columns.push(j);
          values.push(value);
          if (j === i) diagonal[i] = value;
        }
      }
    } else rhs[i] = 0;
    starts[i + 1] = columns.length;
  }
  const column = Int32Array.from(columns), value = Float64Array.from(values);
  const multiply = (v: Float64Array, out: Float64Array) => {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = starts[i]; k < starts[i + 1]; k++) sum += value[k] * v[column[k]];
      out[i] = sum;
    }
  };
  const dot = (a: Float64Array, b: Float64Array) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += a[i] * b[i];
    return sum;
  };
  const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  const start = Float64Array.from(h, (height, i) => free[i] ? height : 0);
  multiply(start, q);
  for (let i = 0; i < n; i++) {
    r[i] = free[i] ? rhs[i] - q[i] : 0;
    z[i] = r[i] / diagonal[i];
    p[i] = z[i];
  }
  let rz = dot(r, z);
  const goal = 1e-11 * Math.max(1, dot(rhs, rhs));
  for (let iteration = 0; iteration < 4000 && rz > goal; iteration++) {
    multiply(p, q);
    const step = rz / dot(p, q);
    for (let i = 0; i < n; i++) {
      h[i] += step * p[i];
      r[i] -= step * q[i];
      z[i] = r[i] / diagonal[i];
    }
    const next = dot(r, z);
    for (let i = 0; i < n; i++) p[i] = z[i] + next / rz * p[i];
    rz = next;
  }
  const nodes = new Map<string, number>();
  for (const [key, id] of index) nodes.set(key, h[id]);
  // A flight climbs at an even pitch from where it leaves the ground more important ways hold (the sidewalk it
  // starts from) to where it enters it again, and lies on that ground before and after; stations every half metre.
  const flight = (way: GradedWay, start: number, end: number): Profile => {
    const stations: number[] = [], points: MapPoint[] = [], normals: MapPoint[] = [];
    let run = 0;
    for (let i = 1; i < way.points.length; i++) {
      const [ax, az] = way.points[i - 1], [bx, bz] = way.points[i];
      const length = Math.hypot(bx - ax, bz - az), count = Math.max(1, Math.ceil(length / .5));
      for (let k = i === 1 ? 0 : 1; k <= count; k++) {
        stations.push(run + length * k / count);
        points.push([ax + (bx - ax) * k / count, az + (bz - az) * k / count]);
        normals.push([-(bz - az) / (length || 1), (bx - ax) / (length || 1)]);
      }
      run += length;
    }
    const inside = points.map(([x, z]) => held(x, z) >= .5);
    let first = 0, last = inside.length - 1;
    while (first < last && inside[first]) first++;
    while (last > first && inside[last]) last--;
    let low = 0, high = run, from = start, to = end;
    if (first < last) {
      const level = (k: number) => sample(points[k][0], points[k][1], normals[k][0], normals[k][1], way.half).height;
      if (first > 0) [low, from] = [stations[first], level(first)];
      if (last < inside.length - 1) [high, to] = [stations[last], level(last)];
    }
    const heights = stations.map(s => s <= low ? from : s >= high ? to : from + (to - from) * (s - low) / (high - low));
    return { way, stations, ground: stations.map(() => NaN), targets: heights, heights };
  };
  const profiles: Profile[] = layouts.map(({ way, ids, stations }) => {
    if (way.steps) return flight(way, h[ids[0]], h[ids[ids.length - 1]]);
    const ground = ids.map(id => id < 0 ? NaN : data[id]);
    return { way, stations, ground, targets: ids.map(id => target[id]), heights: ids.map(id => h[id]) };
  });
  return { profiles, nodes };
}

/** Over how many metres a way's level passes from one of its segments to the next, beside a bend. */
const bendBlend = 1;

/** The lower of two heights, rounded over `k` metres where they meet and exact where they differ by more. */
function softMin(a: number, b: number, k: number) {
  if (k <= 1e-9) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k / 4;
}

/** Over how many metres an earthwork bank's top is rounded into the hillside. */
const crest = 2;
/** Over how many metres before its reach an earthwork bank that has not met the hillside lets it go. */
const letGo = 8;

/**
 * How far above or below its level an earthwork bank lets the ground stand `beyond` metres out of its levelled width,
 * the ground there lying `gap` metres off the level: its slope from a toe rounded over `min` metres, and over the last
 * metres of its reach whatever the hillside asks, should that still lie beyond it.
 */
function bankRise(beyond: number, gap: number, { slope = 1, min: toe, max }: Banks) {
  let rise = beyond < toe ? slope * beyond * beyond / (2 * toe) : slope * (beyond - toe / 2);
  const going = Math.max(0, Math.min(1, (beyond - max + letGo) / letGo));
  if (going > 0) rise += Math.max(0, Math.abs(gap) + crest - rise) * smooth(going);
  return rise;
}

/**
 * How far an earthwork bank moves the ground towards its level `beyond` metres out of its levelled width, the ground
 * there lying `gap` metres off the level: not at all where the hillside lies within the bank's slopes, else onto them.
 */
function earthwork(beyond: number, gap: number, banks: Banks) {
  const size = Math.abs(gap);
  if (beyond >= banks.max || size < 1e-6) return 0;
  const rise = bankRise(beyond, gap, banks);
  return Math.max(0, 1 - softMin(size, rise, Math.min(crest, rise)) / size);
}

/**
 * The levelled corridors of one network as a lookup: `apply` moves a ground height onto the ways near it, `core`
 * says how far a point lies inside some way's levelled width (1 inside, falling to 0 a metre beyond), and `near`
 * whether a way other than a flight of steps may reshape the ground within 16 m of it.
 */
export function corridors(profiles: Profile[], banks: Banks) {
  const bins = new Map<number, Segment[]>();
  const reshaped = new Set<number>();
  const halves = Float64Array.from(profiles, ({ way }) => way.half);
  for (const [owner, { way, stations, heights }] of profiles.entries()) {
    let k = 0;
    for (let i = 1; i < way.points.length; i++) {
      const [ax, az] = way.points[i - 1], [bx, bz] = way.points[i];
      const length = Math.hypot(bx - ax, bz - az);
      // The stations of this segment run from its start vertex to its end vertex.
      const start = k;
      while (k < stations.length - 1 && stations[k + 1] <= stations[start] + length + 1e-6) k++;
      if (length < 1e-6) continue;
      const reach = way.half + banks.max;
      const segment: Segment = {
        ax, az, ux: (bx - ax) / length, uz: (bz - az) / length, length, heights: Float64Array.from(heights.slice(start, k + 1)),
        owner, left: Math.min(ax, bx) - reach, right: Math.max(ax, bx) + reach, back: Math.min(az, bz) - reach, front: Math.max(az, bz) + reach,
      };
      for (let i = Math.floor((Math.min(ax, bx) - reach) / binSize); i <= Math.floor((Math.max(ax, bx) + reach) / binSize); i++) {
        for (let j = Math.floor((Math.min(az, bz) - reach) / binSize); j <= Math.floor((Math.max(az, bz) + reach) / binSize); j++) {
          const bin = bins.get(binKey(i, j));
          if (bin) bin.push(segment);
          else bins.set(binKey(i, j), [segment]);
          if (!way.steps) reshaped.add(binKey(i, j));
        }
      }
    }
  }
  // Per way and call: the distance to its nearest segment, and its level as a soft minimum over its segments, so
  // that beside a bend the end of one segment doesn't level the ground at its own height where the next one runs.
  const nearest = new Float64Array(profiles.length), mass = new Float64Array(profiles.length);
  const moment = new Float64Array(profiles.length), seen = new Float64Array(profiles.length);
  const touched = new Int32Array(profiles.length);
  let call = 0;
  const { ratio, min, max, slope } = banks;
  const result = {
    /** How far the last point `apply` was given lies inside a levelled width: 1 inside, 0 a metre beyond. */
    inside: 0,
    apply(x: number, z: number, altitude: number, yielding = 0) {
      const bin = bins.get(binKey(Math.floor(x / binSize), Math.floor(z / binSize)));
      result.inside = 0;
      if (!bin) return altitude;
      call++;
      let count = 0;
      for (const segment of bin) {
        if (x < segment.left || x > segment.right || z < segment.back || z > segment.front) continue;
        const ox = x - segment.ax, oz = z - segment.az;
        const along = Math.max(0, Math.min(segment.length, ox * segment.ux + oz * segment.uz));
        const ex = ox - segment.ux * along, ez = oz - segment.uz * along;
        const distance = Math.sqrt(ex * ex + ez * ez);
        const owner = segment.owner;
        if (distance - halves[owner] >= max) continue;
        const { heights } = segment;
        const t = along / segment.length * (heights.length - 1);
        const i = Math.min(heights.length - 2, Math.floor(t));
        const height = heights[i] + (heights[i + 1] - heights[i]) * (t - i);
        const pull = Math.exp(-distance / bendBlend);
        if (seen[owner] !== call) {
          seen[owner] = call;
          touched[count++] = owner;
          nearest[owner] = distance;
          mass[owner] = pull;
          moment[owner] = pull * height;
        } else {
          nearest[owner] = Math.min(nearest[owner], distance);
          mass[owner] += pull;
          moment[owner] += pull * height;
        }
      }
      // As with the hall pads: the nearer corridor's level wins, and the strongest pull decides how far to move.
      // Inside levelled widths the way with the nearer centre line wins, so a lane gives way to the avenue it joins.
      let weight = 0, sum = 0, reach = 0;
      for (let k = 0; k < count; k++) {
        const owner = touched[k], distance = nearest[owner], half = halves[owner];
        const height = moment[owner] / mass[owner];
        const beyond = distance - half;
        if (beyond < 1) result.inside = Math.max(result.inside, beyond <= 0 ? 1 : smooth(1 - beyond));
        let near: number;
        if (slope) {
          near = beyond <= 0 ? 1 : earthwork(beyond, altitude - height, banks);
          if (near <= 0) continue;
        } else {
          const width = Math.min(max, Math.max(min, Math.abs(altitude - height) * ratio));
          if (beyond >= width) continue;
          near = beyond <= 0 ? 1 : smooth(1 - beyond / width);
        }
        const share = beyond <= 0 ? (half / Math.max(distance, .05)) ** 2 / .05 ** 2 : near / Math.max(beyond, .05) ** 2;
        weight += share;
        sum += share * height;
        reach = Math.max(reach, near);
      }
      return weight && yielding < 1 ? altitude + (sum / weight - altitude) * reach * (1 - yielding) : altitude;
    },
    core(x: number, z: number) {
      result.apply(x, z, 0);
      return result.inside;
    },
    near: (x: number, z: number) => reshaped.has(binKey(Math.floor(x / binSize), Math.floor(z / binSize))),
  };
  return result;
}

/**
 * What the features laid over the graded ways (`finish`) may ask of them: how far the point being finished lies
 * inside the levelled width of a firm network (a carriageway with its sidewalks, which a feature beside it must not
 * tilt: 1 inside, 0 a metre beyond), and the graded ground and firmness at another point.
 */
export type GradedGround = { firm: number; probe(x: number, z: number): [altitude: number, firm: number] };
export type Finish = (x: number, z: number, altitude: number, ways: GradedGround) => number;

/**
 * Networks of ways graded one after another, most important first: each is solved on the ground the ones before
 * it have already graded (`finish` adds the features drawn over the ways, such as plazas and building pads, so the
 * profiles arrive at them), keeps their heights at shared nodes, and stands aside inside their levelled widths.
 * Where its own width runs into one of theirs, as a lane squeezed beside an avenue does, it takes their level.
 * A network also stands aside wherever its `yieldTo` says (1 fully), and its ways lie on the ground there.
 * The levelled widths of a `firm` network are reported to `finish`, which keeps its features off them. Where
 * `liesOn` says a feature of `finish` holds the ground (given the finished ground there: how firmly, and at what
 * level), a way is pinned at that level, so that it arrives at the feature instead of the feature bending it.
 */
export function gradeNetworks(
  networks: {
    ways: GradedWay[]; banks: Banks; yieldTo?: (x: number, z: number) => number; firm?: boolean;
    liesOn?: (x: number, z: number, altitude: number) => [hold: number, level: number];
  }[],
  ground: Ground, finish: Finish,
) {
  const fixed = new Map<string, number>();
  const graded: ReturnType<typeof corridors>[] = [];
  let firm = 0;
  const apply = (x: number, z: number, altitude: number, upTo = graded.length) => {
    let yielding = 0;
    firm = 0;
    for (let k = 0; k < upTo; k++) {
      const own = networks[k].yieldTo?.(x, z) ?? 0;
      altitude = graded[k].apply(x, z, altitude, Math.max(yielding, own));
      yielding = Math.max(yielding, graded[k].inside);
      if (networks[k].firm) firm = Math.max(firm, graded[k].inside);
    }
    return altitude;
  };
  const context: GradedGround = {
    firm: 0,
    probe(x, z) {
      const altitude = apply(x, z, ground(x, z));
      return [altitude, firm];
    },
  };
  /** The graded ground at a point with the features laid over it. */
  const finished = (x: number, z: number) => {
    const altitude = apply(x, z, ground(x, z));
    context.firm = firm;
    return finish(x, z, altitude, context);
  };
  const profiles: Profile[] = [];
  for (const { ways, banks, yieldTo, liesOn } of networks) {
    const surface = finished;
    // A station whose levelled width runs into a more important way's lies at that way's level: pinned there
    // when its edge is well inside, drawn towards it when the edge only grazes it. A pinned station takes the
    // whole of that level: pinned part of the way there, the next station in would have to climb the rest at once.
    const sample: Sampler = (x, z, nx, nz, half) => {
      const centre = surface(x, z);
      // On ground the network yields to (a plaza for the footways), a way lies on that ground.
      if ((yieldTo?.(x, z) ?? 0) >= .5) return { height: centre, pinned: true };
      const [hold, level] = liesOn?.(x, z, centre) ?? [0, centre];
      if (hold >= .2) return { height: level, pinned: true };
      // Its centre and its two edges: a way can run into the end of a wide one between its edges.
      let shares = 0, sum = 0, most = 0;
      for (const side of [-1, 0, 1]) {
        const sx = x + nx * half * side, sz = z + nz * half * side;
        const share = Math.max(0, ...graded.map(network => network.core(sx, sz)));
        if (!share) continue;
        shares += share;
        sum += share * surface(sx, sz);
        most = Math.max(most, share);
      }
      if (!shares) return { height: centre, pinned: false };
      if (most >= .5) return { height: sum / shares, pinned: true };
      return { height: centre + (sum / shares - centre) * smooth(most / .5), pinned: false };
    };
    const held = (x: number, z: number) => Math.max(yieldTo?.(x, z) ?? 0, ...graded.map(network => network.core(x, z)));
    const solved = solveProfiles(ways, sample, fixed, held);
    for (const [key, height] of solved.nodes) if (!fixed.has(key)) fixed.set(key, height);
    graded.push(corridors(solved.profiles, banks));
    profiles.push(...solved.profiles);
  }
  return {
    apply: (x: number, z: number, altitude: number) => apply(x, z, altitude),
    /** The ground at a point: graded, with the features laid over it. */
    finished,
    /** The graded ground and firmness at a point (as `GradedGround.probe`). */
    probe: context.probe,
    near: (x: number, z: number) => graded.some(network => network.near(x, z)),
    profiles,
  };
}

/** Distance from a point outside a closed outline to its nearest edge; 0 inside. */
function outlineDistance(x: number, z: number, outline: MapPoint[], inside: (x: number, z: number, outline: MapPoint[]) => boolean) {
  if (inside(x, z, outline)) return 0;
  let nearest = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % outline.length];
    const dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz;
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length)) : 0;
    const ex = x - ax - t * dx, ez = z - az - t * dz;
    nearest = Math.min(nearest, ex * ex + ez * ez);
  }
  return Math.sqrt(nearest);
}

export type Platform = {
  outline: MapPoint[]; level: (x: number, z: number) => number; banks: Banks;
  left: number; right: number; back: number; front: number;
};

/**
 * Flat grounds (car parks, pitches): a plane fitted to the survey over the outline, its fall held to `grade`, at the
 * mean height so that cut and fill balance. Several `terraces` split the outline along its longer side into level
 * benches, as on a hillside of tennis courts.
 */
export function platform(outline: MapPoint[], height: Ground, grade: number, banks: Banks,
  inside: (x: number, z: number, outline: MapPoint[]) => boolean, terraces = 1): Platform {
  const xs = outline.map(([x]) => x), zs = outline.map(([, z]) => z);
  const left = Math.min(...xs), right = Math.max(...xs), back = Math.min(...zs), front = Math.max(...zs);
  const samples: [number, number, number][] = [];
  for (let x = left + .5; x < right; x += 1.5) {
    for (let z = back + .5; z < front; z += 1.5) if (inside(x, z, outline)) samples.push([x, z, height(x, z)]);
  }
  if (!samples.length) samples.push([(left + right) / 2, (back + front) / 2, height((left + right) / 2, (back + front) / 2)]);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const cx = mean(samples.map(s => s[0])), cz = mean(samples.map(s => s[1])), ch = mean(samples.map(s => s[2]));
  // Least-squares plane through the centroid.
  let sxx = 0, sxz = 0, szz = 0, sxh = 0, szh = 0;
  for (const [x, z, h] of samples) {
    const dx = x - cx, dz = z - cz;
    sxx += dx * dx; sxz += dx * dz; szz += dz * dz; sxh += dx * (h - ch); szh += dz * (h - ch);
  }
  const det = sxx * szz - sxz * sxz;
  let gx = det > 1e-9 ? (sxh * szz - szh * sxz) / det : 0, gz = det > 1e-9 ? (szh * sxx - sxh * sxz) / det : 0;
  const fall = Math.hypot(gx, gz);
  if (fall > grade) {
    gx *= grade / fall;
    gz *= grade / fall;
  }
  if (terraces <= 1) return { outline, banks, left, right, back, front, level: (x, z) => ch + gx * (x - cx) + gz * (z - cz) };
  // Benches across the principal direction of the outline: each takes the mean of the survey over it.
  let sxx2 = 0, sxz2 = 0, szz2 = 0;
  for (const [x, z] of samples) { sxx2 += (x - cx) ** 2; sxz2 += (x - cx) * (z - cz); szz2 += (z - cz) ** 2; }
  const angle = .5 * Math.atan2(2 * sxz2, sxx2 - szz2);
  const ax = Math.cos(angle), az = Math.sin(angle);
  const along = (x: number, z: number) => (x - cx) * ax + (z - cz) * az;
  const spans = samples.map(([x, z]) => along(x, z));
  const low = Math.min(...spans), high = Math.max(...spans), width = (high - low) / terraces;
  const bench = (x: number, z: number) => Math.max(0, Math.min(terraces - 1, Math.floor((along(x, z) - low) / width)));
  const levels = Array.from({ length: terraces }, (_, k) => {
    const on = samples.filter(([x, z]) => bench(x, z) === k);
    return on.length ? mean(on.map(s => s[2])) : ch;
  });
  return { outline, banks, left, right, back, front, level: (x, z) => levels[bench(x, z)] };
}

/** Grade the ground onto platforms, each returning to the hillside on a bank as the ways do. */
export function gradePlatforms(platforms: Platform[], inside: (x: number, z: number, outline: MapPoint[]) => boolean) {
  const reached = new Set<number>();
  for (const { banks, left, right, back, front } of platforms) {
    for (let i = Math.floor((left - banks.max) / binSize); i <= Math.floor((right + banks.max) / binSize); i++) {
      for (let j = Math.floor((back - banks.max) / binSize); j <= Math.floor((front + banks.max) / binSize); j++) reached.add(binKey(i, j));
    }
  }
  const near = (x: number, z: number) => reached.has(binKey(Math.floor(x / binSize), Math.floor(z / binSize)));
  const apply = (x: number, z: number, altitude: number) => {
    if (!near(x, z)) return altitude;
    let weight = 0, sum = 0, reach = 0;
    for (const flat of platforms) {
      const { banks } = flat;
      if (banks.slope || x < flat.left - banks.max || x > flat.right + banks.max || z < flat.back - banks.max || z > flat.front + banks.max) continue;
      const beyond = outlineDistance(x, z, flat.outline, inside);
      if (beyond >= banks.max) continue;
      const level = flat.level(x, z);
      const width = Math.min(banks.max, Math.max(banks.min, Math.abs(altitude - level) * banks.ratio));
      if (beyond >= width) continue;
      const near = beyond <= 0 ? 1 : smooth(1 - beyond / width);
      const share = near / Math.max(beyond, .05) ** 2;
      weight += share;
      sum += share * level;
      reach = Math.max(reach, near);
    }
    const ground = weight ? altitude + (sum / weight - altitude) * reach : altitude;
    // Earthworks: each holds the ground within its cut and fill slopes of its level, so that the ground keeps to the
    // hillside wherever that lies within them and a bank climbs no steeper than its slope however high it must go.
    // A platform holds its own outline outright; where two leave no ground between their slopes, as beside a car park
    // and the courts below it, the one whose bank has risen less holds the ground the more.
    let low = -Infinity, high = Infinity, lowHold = 0, highHold = 0;
    for (const flat of platforms) {
      const { banks } = flat;
      if (!banks.slope || x < flat.left - banks.max || x > flat.right + banks.max || z < flat.back - banks.max || z > flat.front + banks.max) continue;
      const beyond = outlineDistance(x, z, flat.outline, inside);
      if (beyond >= banks.max) continue;
      const level = flat.level(x, z);
      if (beyond <= 0) return level;
      const rise = bankRise(beyond, ground - level, banks);
      const hold = 1 / Math.max(rise, 1e-3);
      if (level - rise > low) {
        low = level - rise;
        lowHold = hold;
      }
      if (level + rise < high) {
        high = level + rise;
        highHold = hold;
      }
    }
    if (high === Infinity) return ground;
    if (low > high) return (low * lowHold + high * highHold) / (lowHold + highHold);
    const round = Math.min(crest, (high - low) / 2);
    return -softMin(-softMin(ground, high, round), -low, round);
  };
  return { apply, near };
}
