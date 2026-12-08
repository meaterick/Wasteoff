import { triangulate, type Vector } from './campusArchitecture';
import { extents, type MapPoint } from './campusLayout';

// Subdivide the surveyed outline before applying the height profile and site UVs.
// A shared midpoint on each edge keeps neighboring triangles joined over the terrain.
export function campusSurface(
  outline: MapPoint[],
  position: (x: number, z: number) => Vector,
  uvAt: (x: number, z: number) => MapPoint,
  spacing: number,
  maxDepth: number,
  skip?: (x: number, z: number) => boolean,
) {
  const vertices: number[] = [], indices: number[] = [], uv: number[] = [];
  const middle = (a: MapPoint, b: MapPoint): MapPoint => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  function tile(a: MapPoint, b: MapPoint, c: MapPoint, depth: number) {
    if (depth) {
      const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
      tile(a, ab, ca, depth - 1); tile(ab, b, bc, depth - 1); tile(ca, bc, c, depth - 1); tile(ab, bc, ca, depth - 1);
      return;
    }
    if (skip?.((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) return;
    const i = vertices.length / 3;
    for (const [x, z] of [a, c, b]) {
      vertices.push(...position(x, z));
      uv.push(...uvAt(x, z));
    }
    indices.push(i, i + 1, i + 2);
  }
  const bounds = extents(outline);
  const depth = Math.max(0, Math.min(maxDepth, Math.ceil(Math.log2(Math.max(bounds.width, bounds.depth) / spacing))));
  for (const [a, b, c] of triangulate(outline)) tile(outline[a], outline[b], outline[c], depth);
  return { vertices, indices, uv };
}
