// A height field as a grid of square cells, each split in halves and quarters where the ground needs it.
//
// The graded ways and platforms (campusGrading.ts) bend the ground over a few metres: on a uniform 5.4 m grid the
// triangles would bridge a cutting and stand up through the road laid in it. Here a cell is split while the ground
// strays from its triangles by more than the tolerance (above them: `rise`, below: `sag`). Where a finer cell meets
// a coarser one, its extra vertices on the shared edge are put on the coarser edge, so the surface has no cracks.
// Only cells `splittable` says may need it are tested, which keeps the untouched hillside at the coarse spacing.

export type HeightField = { positions: Float32Array; indices: Uint32Array; cells: number[] };

export function adaptiveGrid(
  left: number, right: number, back: number, front: number, spacing: number, levels: number,
  height: (x: number, z: number) => number, rise: number, sag: number,
  splittable: (x: number, z: number) => boolean = () => true,
): HeightField {
  const cols = Math.ceil((right - left) / spacing), rows = Math.ceil((front - back) / spacing);
  const fine = 1 << levels, across = cols * fine + 1;
  const dx = (right - left) / (cols * fine), dz = (front - back) / (rows * fine);
  // Heights on the finest lattice (i along x, j along z), sampled once each.
  const sampled = new Float64Array(across * (rows * fine + 1)).fill(NaN);
  const at = (i: number, j: number) => {
    const key = j * across + i;
    let y = sampled[key];
    if (y !== y) y = sampled[key] = height(left + i * dx, back + j * dz);
    return y;
  };
  const misses = (i: number, j: number, drawn: number) => {
    const ground = at(i, j);
    return drawn - ground > rise || ground - drawn > sag;
  };
  // Whether the sub-cells of size `step` (lattice units) in the cell at (i0, j0) miss the ground: tested at their edge
  // midpoints and centres, against their two triangles (split on the diagonal from (1, 0) to (0, 1)).
  const strays = (i0: number, j0: number, step: number) => {
    const half = step / 2;
    for (let a = 0; a < fine; a += step) {
      for (let b = 0; b < fine; b += step) {
        const i = i0 + a, j = j0 + b;
        const h00 = at(i, j), h10 = at(i + step, j), h01 = at(i, j + step), h11 = at(i + step, j + step);
        if (misses(i + half, j, (h00 + h10) / 2) || misses(i, j + half, (h00 + h01) / 2) ||
          misses(i + step, j + half, (h10 + h11) / 2) || misses(i + half, j + step, (h01 + h11) / 2) ||
          misses(i + half, j + half, (h10 + h01) / 2)) return true;
      }
    }
    return false;
  };
  const cells = new Array<number>(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let level = 0;
      const x0 = left + c * fine * dx, z0 = back + r * fine * dz, x1 = x0 + fine * dx, z1 = z0 + fine * dz;
      const tested = splittable(x0, z0) || splittable(x1, z0) || splittable(x0, z1) || splittable(x1, z1) ||
        splittable((x0 + x1) / 2, (z0 + z1) / 2);
      while (tested && level < levels && strays(c * fine, r * fine, fine >> level)) level++;
      cells[r * cols + c] = level;
    }
  }
  const levelAt = (c: number, r: number, own: number) => c < 0 || r < 0 || c >= cols || r >= rows ? own : cells[r * cols + c];
  // Every cell's vertices and triangles, counted ahead so the arrays are filled in place.
  let vertexCount = 0, triangleCount = 0;
  for (const level of cells) triangleCount += 2 << (2 * level);
  const vertices = new Int32Array(sampled.length).fill(-1);
  const positions = new Float32Array(sampled.length * 3), indices = new Uint32Array(triangleCount * 3);
  let written = 0;
  const vertex = (i: number, j: number, y: number) => {
    const key = j * across + i;
    if (vertices[key] < 0) {
      vertices[key] = vertexCount;
      positions[vertexCount * 3] = left + i * dx;
      positions[vertexCount * 3 + 1] = y;
      positions[vertexCount * 3 + 2] = back + j * dz;
      vertexCount++;
    }
    return vertices[key];
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const level = cells[r * cols + c], n = 1 << level, step = fine >> level;
      const i0 = c * fine, j0 = r * fine;
      // The lattice spacing each edge is drawn at: the coarser of the two cells that share it.
      const edge = {
        west: fine >> Math.min(level, levelAt(c - 1, r, level)), east: fine >> Math.min(level, levelAt(c + 1, r, level)),
        south: fine >> Math.min(level, levelAt(c, r - 1, level)), north: fine >> Math.min(level, levelAt(c, r + 1, level)),
      };
      const along = (fixedAt: number, offset: number, spacing_: number, horizontal: boolean) => {
        // On an edge drawn coarser than this cell: interpolate between the edge's own vertices.
        const below = Math.floor(offset / spacing_) * spacing_, t = (offset - below) / spacing_;
        const [a, b] = horizontal
          ? [at(i0 + below, fixedAt), at(i0 + Math.min(fine, below + spacing_), fixedAt)]
          : [at(fixedAt, j0 + below), at(fixedAt, j0 + Math.min(fine, below + spacing_))];
        return a + (b - a) * t;
      };
      const ids: number[][] = [];
      for (let a = 0; a <= n; a++) {
        ids.push([]);
        for (let b = 0; b <= n; b++) {
          const i = i0 + a * step, j = j0 + b * step;
          let y: number;
          if (a === 0 && b % (edge.west / step) && b < n) y = along(i, b * step, edge.west, false);
          else if (a === n && b % (edge.east / step) && b < n) y = along(i, b * step, edge.east, false);
          else if (b === 0 && a % (edge.south / step) && a < n) y = along(j, a * step, edge.south, true);
          else if (b === n && a % (edge.north / step) && a < n) y = along(j, a * step, edge.north, true);
          else y = at(i, j);
          ids[a].push(vertex(i, j, y));
        }
      }
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          const v00 = ids[a][b], v10 = ids[a + 1][b], v01 = ids[a][b + 1], v11 = ids[a + 1][b + 1];
          indices.set([v00, v01, v10, v10, v01, v11], written);
          written += 6;
        }
      }
    }
  }
  return { positions: positions.slice(0, vertexCount * 3), indices, cells };
}
