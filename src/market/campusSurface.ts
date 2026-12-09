import { triangulate, type Vector } from './campusArchitecture';
import type { MapPoint } from './campusLayout';

/** How far (m) the ground may bend away from a triangle's edge before the edge is halved, and the shortest edge. */
const bend = .04, shortest = .6;

// Triangulate the surveyed outline, then halve every edge longer than `spacing` (which may vary with the edge's middle),
// and every edge the ground bends away from (a pond's bank, a bank of the ways), before applying the height profile and
// site UVs. Whether an edge is halved depends on the edge alone, so the two triangles that share it halve it alike and
// the surface stays joined.
export function campusSurface(
  outline: MapPoint[],
  position: (x: number, z: number) => Vector,
  uvAt: (x: number, z: number) => MapPoint,
  spacing: number | ((x: number, z: number) => number),
  skip?: (x: number, z: number) => boolean,
) {
  const vertices: number[] = [], indices: number[] = [], uv: number[] = [];
  const middle = (a: MapPoint, b: MapPoint): MapPoint => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const placed = new Map<string, Vector>();
  const at = ([x, z]: MapPoint) => {
    const key = `${x},${z}`;
    let point = placed.get(key);
    if (!point) placed.set(key, point = position(x, z));
    return point;
  };
  const halve = (a: MapPoint, b: MapPoint) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length > (typeof spacing === 'number' ? spacing : spacing((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))) return true;
    if (length < shortest) return false;
    return Math.abs(at(middle(a, b))[1] - (at(a)[1] + at(b)[1]) / 2) > bend;
  };
  function emit(a: MapPoint, b: MapPoint, c: MapPoint) {
    if (skip?.((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) return;
    const i = vertices.length / 3;
    for (const point of [a, c, b]) {
      vertices.push(...at(point));
      uv.push(...uvAt(point[0], point[1]));
    }
    indices.push(i, i + 1, i + 2);
  }
  // The pieces keep the winding of the triangle they come from.
  function tile(a: MapPoint, b: MapPoint, c: MapPoint, depth: number) {
    const ab = halve(a, b), bc = halve(b, c), ca = halve(c, a);
    if (!(ab || bc || ca) || depth > 16) return emit(a, b, c);
    const mab = middle(a, b), mbc = middle(b, c), mca = middle(c, a);
    const next = depth + 1;
    if (ab && bc && ca) {
      tile(a, mab, mca, next); tile(mab, b, mbc, next); tile(mca, mbc, c, next); tile(mab, mbc, mca, next);
    } else if (ab && bc) {
      tile(mab, b, mbc, next); tile(a, mab, mbc, next); tile(a, mbc, c, next);
    } else if (bc && ca) {
      tile(mbc, c, mca, next); tile(a, b, mbc, next); tile(a, mbc, mca, next);
    } else if (ca && ab) {
      tile(a, mab, mca, next); tile(mab, b, c, next); tile(mab, c, mca, next);
    } else if (ab) {
      tile(a, mab, c, next); tile(mab, b, c, next);
    } else if (bc) {
      tile(a, b, mbc, next); tile(a, mbc, c, next);
    } else {
      tile(a, b, mca, next); tile(mca, b, c, next);
    }
  }
  for (const [a, b, c] of triangulate(outline)) tile(outline[a], outline[b], outline[c], 0);
  return { vertices, indices, uv };
}
