import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelCampusBuildings, orderedRing, triangulate, type CampusPart, type Vector } from './campusArchitecture';
import { plantCampusTrees, type CampusPlant } from './campusTrees';
import { addCampusTerrain, type Keep } from './campusTerrain';
import { modelCampusGrounds } from './campusGrounds';
import { addForestCanopy } from './campusForest';
import { modelCampusCloseups, plantCampusCloseups } from './campusCloseups';
import { modelPeacePlaza, plantPeacePlaza } from './campusPeacePlaza';
import { campusSurface } from './campusSurface';
import {
  administrationFountain as fountain, bear, campusAreas, campusAvenues, campusBenches, campusBounds, campusCarriageway, campusHeight, campusMarkers,
  campusOutline, campusRoutes, fountainWall, gate, roadWidth, streetRoutes,
  dellsam, dellsamApproachId, dellsamDeck, dellsamRouteId, onDellsamDeck, eastHalls, engineeringHalls, historyForecourt, hyedangCourt, hyedangForecourt,
  intersectsFootprint, modelledRoutes, onPeacePlaza, outdoorColliders, park, peaceColumns, peaceCourts, peacePlaza, pointInPolygon, stadiumArea, tower,
  waterfallPool, distanceToSegment, extents, type MapPoint,
} from './campusLayout';
import { campusModels } from './campusModels';
import engineeringSite from './engineeringSite.json' with { type: 'json' };
import { canvasMap } from './textures';

const forestry = ['#526a39', '#52634d', '#49704d', '#66774a', '#64794d', '#6e8053'];
const asphalt = '#626967';
const pavement = '#b2afa3';
const brick = '#a87864';
const paint = '#ede7d8';
const gateBlue = '#29537a';
const facadeMaterials: Record<string, { color: string; roughness?: number; envMapIntensity?: number; metalness?: number; opacity?: number }> = {
  // The salmon facing brick of the engineering halls (scripts/bake-campus-materials.py), paler on the dormitories.
  'campus-brick': { color: '#ffffff', roughness: .9 },
  'warm-brick': { color: '#f2e2d4', roughness: .9 },
  'stone-plinth': { color: '#b5b0a5', roughness: .84 },
  'stone-cladding': { color: '#e4dece', roughness: .84 },
  'window-frame': { color: '#39433f', roughness: .46, envMapIntensity: .42, metalness: .42 },
  // Daylit glass of the brick halls: grey-green with the sky in it, as in the reference photograph.
  'glazing-hall': { color: '#62756f', roughness: .17, envMapIntensity: .9 },
  'glazing-tower': { color: '#6c827d', roughness: .1, envMapIntensity: 1.05 },
  spandrel: { color: '#2c3432', roughness: .5, envMapIntensity: .3 },
  'plant-louvre': { color: '#ffffff', roughness: .62 },
  'dellsam-granite': { color: '#e4e4df', roughness: .83 },
  'dellsam-coping': { color: '#c5c4bc', roughness: .72 },
  'channel-stone': { color: '#3a3b38', roughness: .49, envMapIntensity: .31 },
  'canal-water': { color: '#263834', roughness: .22, envMapIntensity: .61 },
  'canal-foam': { color: '#9aaea8', roughness: .38, envMapIntensity: .37 },
  'satin-steel': { color: '#a1a9ab', roughness: .32, envMapIntensity: .50 },
  'pale-rooftop': { color: '#d0c7b5', roughness: .93 },
  'standing-seam': { color: '#bbc6c6', roughness: .47, envMapIntensity: .36 },
  'glazing-blue': { color: '#344f57', roughness: .27, envMapIntensity: .67 },
  'glazing-green': { color: '#384b43', roughness: .32, envMapIntensity: .55 },
  'glazing-dark': { color: '#263535', roughness: .28, envMapIntensity: .50 },
  'glazing-shaded': { color: '#6f8278', roughness: .52, envMapIntensity: .30 },
  'glazing-clear': { color: '#42605e', roughness: .20, envMapIntensity: .95 },
  'window-aluminum': { color: '#667472', roughness: .34, envMapIntensity: .51, metalness: .48 },
  tower: { color: '#c6bdad' },
  'beomjeong-granite': { color: '#ffffff' },
  'plaza-granite': { color: '#ffffff' },
  'gate-pavers': { color: '#ffffff' },
  'sidewalk-pavers': { color: '#dfd9cd', roughness: .91 },
  'library-pavers': { color: '#f6d1bc', roughness: .92 },
  'hyedang-pavers': { color: '#f1d6c4', roughness: .92 },
  'hyedang-band': { color: '#c5ad90', roughness: .92 },
  'peace-paving': { color: '#ffffff', roughness: .86 },
  'peace-wall': { color: '#dfddd5', roughness: .86 },
  'peace-lawn': { color: '#858e70', roughness: .97 },
  'stone-kerb': { color: '#c9c9c2', roughness: .87 },
  'road-iron': { color: '#54544b', roughness: .70, envMapIntensity: .30, metalness: .59 },
  'fountain-water': { color: '#304e4b', roughness: .19, envMapIntensity: .55 },
};
const surveyedAreas = campusAreas.map(area => ({ ...area, ...extents(area.outline) }));
const woods = surveyedAreas.filter(area => area.kind === 'wood');
const inBounds = (x: number, z: number, shape: ReturnType<typeof extents>) =>
  x > shape.left && x < shape.right && z > shape.back && z < shape.front;

function loft(rows: number[][][]) {
  const vertices = rows.flat(2);
  const uv = rows.flatMap((row, i) => row.flatMap((_, j) => [j / (row.length - 1), i / (rows.length - 1)]));
  const indices: number[] = [];
  const width = rows[0].length;
  for (let i = 1; i < rows.length; i++) {
    for (let j = 1; j < width; j++) {
      const a = (i - 1) * width + j - 1, b = a + width;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  for (let i = 1; i < width - 1; i++) {
    const end = (rows.length - 1) * width;
    indices.push(0, i + 1, i, end, end + i, end + i + 1);
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  result.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

export function buildCampus(scene: THREE.Scene, keep: Keep, redraw: () => void, isActive: () => boolean, assets: THREE.LoadingManager) {
  const district = new THREE.Group();
  district.name = 'Jukjeon Campus — surveyed map';
  district.scale.z = -1; // Survey north is positive. World north faces negative Z.
  scene.add(district);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const material = (color: string) => {
    let mat = materials.get(color);
    if (!mat) {
      const finish = facadeMaterials[color];
      mat = keep(new THREE.MeshStandardMaterial({
        color: finish?.color ?? color, roughness: finish?.roughness ?? .86,
        envMapIntensity: finish?.envMapIntensity ?? .10, metalness: finish?.metalness ?? 0,
        transparent: finish?.opacity !== undefined, opacity: finish?.opacity ?? 1,
        side: finish?.opacity !== undefined ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: finish?.opacity === undefined,
      }));
      materials.set(color, mat);
    }
    return mat;
  };

  const loader = new THREE.TextureLoader(assets);
  for (const [key, file, normal] of [
    ['tower', 'campus/tower-granite', false],
    ['campus-brick', 'campus/dku-brick', false], ['campus-brick', 'campus/dku-brick-normal', true],
    ['warm-brick', 'campus/dku-brick', false], ['warm-brick', 'campus/dku-brick-normal', true],
    ['stone-plinth', 'campus/history-stone', false], ['stone-plinth', 'campus/history-stone-normal', true],
    ['stone-cladding', 'campus/history-stone', false], ['stone-cladding', 'campus/history-stone-normal', true],
    ['dellsam-granite', 'campus/plaza-granite', false], ['dellsam-granite', 'campus/history-stone-normal', true],
    ['dellsam-coping', 'campus/history-stone', false], ['dellsam-coping', 'campus/history-stone-normal', true],
    ['channel-stone', 'campus/history-stone-normal', true], ['canal-water', 'campus/canal-ripple-normal', true],
    ['canal-foam', 'campus/canal-ripple-normal', true],
    ['pale-rooftop', 'concrete_tiles_nor_gl', true],
    ['beomjeong-granite', 'campus/beomjeong-granite', false], ['plaza-granite', 'campus/plaza-granite', false],
    ['gate-pavers', 'campus/gate-pavers', false], [asphalt, 'campus/gate-asphalt', false],
    ['sidewalk-pavers', 'campus/sidewalk', false], ['sidewalk-pavers', 'campus/sidewalk-normal', true],
    ['stone-kerb', 'campus/curb', false], ['stone-kerb', 'campus/curb-normal', true],
    ['library-pavers', 'campus/gate-pavers', false], ['library-pavers', 'campus/sidewalk-normal', true],
    ['hyedang-pavers', 'campus/gate-pavers', false], ['hyedang-pavers', 'campus/sidewalk-normal', true],
    ['hyedang-band', 'campus/plaza-granite', false],
    ['peace-paving', 'campus/peace-paving', false], ['peace-paving', 'campus/peace-paving-normal', true],
    ['peace-wall', 'campus/history-stone', false], ['peace-wall', 'campus/history-stone-normal', true],
    ['peace-lawn', 'campus/lawn-grass', false],
    ['fountain-water', 'asphalt_02_nor_gl', true],
    [asphalt, 'asphalt_02_nor_gl', true], [pavement, 'concrete_tiles_nor_gl', true],
  ] as const) {
    const apply = (texture: THREE.Texture) => {
      if (!isActive()) return;
      const mat = material(key);
      if (normal) {
        mat.normalMap = texture;
        mat.normalScale.setScalar(key === 'fountain-water' ? .19 : key === 'canal-water' ? .32 : key.endsWith('brick') ? .8 : .49);
      } else {
        texture.colorSpace = THREE.SRGBColorSpace;
        mat.map = texture;
        if (key === asphalt) mat.color.set('#eeeae3');
      }
      mat.needsUpdate = true;
      redraw();
    };
    const tex = keep(loader.load(`/textures/${file}.webp`, apply, undefined, redraw));
    if (key !== 'peace-paving') tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
  }

  const seams = keep(canvasMap(256, 64, ctx => {
    ctx.fillStyle = '#d3d9d6';
    ctx.fillRect(0, 0, 256, 64);
    for (let x = 0; x < 256; x += 8) {
      ctx.fillStyle = '#8a9694';
      ctx.fillRect(x, 0, 1, 64);
      ctx.fillStyle = '#eaf0ed';
      ctx.fillRect(x + 1, 0, 1, 64);
    }
  }));
  material('standing-seam').map = seams;
  const slats = keep(canvasMap(64, 64, ctx => {
    // Plant-room louvres: eight blades to the metre, each with a shadowed underside.
    ctx.fillStyle = '#8f948f';
    ctx.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      ctx.fillStyle = '#555a57';
      ctx.fillRect(0, y, 64, 3);
      ctx.fillStyle = '#c1c5bf';
      ctx.fillRect(0, y + 3, 64, 1);
    }
  }));
  slats.wrapS = slats.wrapT = THREE.RepeatWrapping;
  material('plant-louvre').map = slats;
  const shapes: Record<CampusPart, THREE.BufferGeometry> = {
    box: keep(new THREE.BoxGeometry(1, 1, 1)),
    tree: keep(new THREE.SphereGeometry(1, 10, 7)),
    rock: keep(new THREE.IcosahedronGeometry(1, 0)),
    column: keep(new THREE.CylinderGeometry(1, 1, 1, 10)),
    octagon: keep(new THREE.CylinderGeometry(1, 1, 1, 8)),
    cone: keep(new THREE.ConeGeometry(1, 1, 8)),
    pyramid: keep(new THREE.ConeGeometry(1, 1, 4)),
    disc: keep(new THREE.CylinderGeometry(1, 1, 1, 24).rotateX(Math.PI / 2)),
    wheel: keep(new THREE.CylinderGeometry(.5, .5, 1, 11).rotateX(Math.PI / 2)),
    'barrel-roof': keep(loft([-.5, .5].map(x => Array.from({ length: 25 }, (_, i) => {
      const angle = i / 24 * Math.PI;
      return [x, Math.sin(angle), -.5 * Math.cos(angle)];
    })).map(row => [...row, row[0]]))),
    'vehicle-body': keep(loft([
      [-.5, .0, .42], [-.43, .30, .49], [-.27, .45, .50], [.17, .50, .50], [.48, .29, .47], [.50, .06, .43],
    ].map(([x, h, side]) => [[x, -.35, -side], [x, h * .63, -side], [x, h, -side * .78], [x, h, side * .78], [x, h * .63, side], [x, -.35, side], [x, -.35, -side]]))),
    'vehicle-cabin': keep(loft([
      [-.50, -.46, .50], [-.28, .40, .41], [-.08, .50, .42], [.25, .44, .41], [.50, -.46, .44],
    ].map(([x, h, side]) => [[x, -.48, -side], [x, h * .78, -side], [x, h, -side * .86], [x, h, side * .86],
      [x, h * .78, side], [x, -.48, side], [x, -.48, -side]]))),
  };
  const clusters = new Map<string, { shape: CampusPart; finish: string; casts: boolean; instances: { matrix: THREE.Matrix4; color: string }[] }>();
  const transform = new THREE.Object3D();
  function part(shape: CampusPart, at: Vector, size: Vector, color: string, rotation = 0) {
    const finish = facadeMaterials[color] ? color : '#ffffff';
    const casts = shape !== 'column' && shape !== 'box' || finish === 'tower' || finish === 'beomjeong-granite';
    const key = `${shape}:${finish}:${Math.floor(at[0] / 80)},${Math.floor(at[2] / 80)}`;
    let group = clusters.get(key);
    if (!group) {
      group = { shape, finish, casts, instances: [] };
      clusters.set(key, group);
    }
    transform.position.set(...at);
    transform.rotation.set(0, rotation, 0);
    transform.scale.set(...size);
    transform.updateMatrix();
    group.instances.push({ matrix: transform.matrix.clone(), color: finish === '#ffffff' ? color : '#ffffff' });
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, yaw = 0) =>
    part('box', [x, y, z], [w, h, d], color, yaw);

  function sign(title: string, at: Vector, width: number, height: number, yaw = 0, color = '#263f49') {
    const map = keep(canvasMap(Math.round(Math.min(1400, 170 * width / height)), 170, ctx => {
      const w = ctx.canvas.width;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, 170);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f4f1e5';
      ctx.font = '760 108px Pretendard, "Noto Sans KR", sans-serif';
      ctx.fillText(title, w / 2, 89, w - 22);
    }));
    const panel = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), keep(new THREE.MeshBasicMaterial({
      map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1,
    })));
    panel.position.set(...at);
    panel.rotation.y = yaw;
    panel.scale.x = -1;
    district.add(panel);
  }

  const surfaces = new Map<string, { color: string; vertices: number[]; indices: number[]; uv: number[]; cast: boolean }>();
  function addMesh(vertices: number[], indices: number[], color: string, uv?: number[], cast = false) {
    if (!vertices.length || !indices.length) return;
    const key = `${color}:${Number(cast)}:${Math.floor(vertices[0] / 120)},${Math.floor(vertices[2] / 120)}`;
    let batch = surfaces.get(key);
    if (!batch) {
      batch = { color, vertices: [], indices: [], uv: [], cast };
      surfaces.set(key, batch);
    }
    const base = batch.vertices.length / 3;
    for (const value of vertices) batch.vertices.push(value);
    for (const index of indices) batch.indices.push(index + base);
    for (const value of uv ?? Array.from({ length: vertices.length / 3 * 2 }, () => 0)) batch.uv.push(value);
  }

  function shell(outline: MapPoint[], base: number, cap: number, facade: string, top: string, modeledFront?: boolean) {
    const ring = orderedRing(outline);
    const vertices: number[] = [];
    const triangles: number[] = [];
    const uv: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (modeledFront && b[1] - a[1] < -.6 * span && b[0] - a[0] < -.6 * span) continue;
      const footA = Math.min(base, campusHeight(...a) - .3);
      const footB = Math.min(base, campusHeight(...b) - .3);
      const length = span / 2.1;
      const index = vertices.length / 3;
      vertices.push(a[0], footA, a[1], a[0], cap, a[1], b[0], footB, b[1], b[0], cap, b[1]);
      triangles.push(index, index + 1, index + 2, index + 2, index + 1, index + 3);
      uv.push(0, footA / 2, 0, cap / 2, length, footB / 2, length, cap / 2);
    }
    addMesh(vertices, triangles, facade, uv, true);
    addMesh(ring.flatMap(([x, z]) => [x, cap, z]), triangulate(ring).flatMap(([a, b, c]) => [c, b, a]),
      top, ring.flatMap(([x, z]) => [x / 5.6, z / 5.6]), true);
  }

  const dx = campusBounds.right - campusBounds.left;
  const dz = campusBounds.front - campusBounds.back;

  function sampled(points: MapPoint[], spacing: number) {
    const output: MapPoint[] = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing);
      for (let j = 0; j < steps; j++) output.push([a[0] + (b[0] - a[0]) * j / steps, a[1] + (b[1] - a[1]) * j / steps]);
    }
    output.push(points[points.length - 1]);
    return output;
  }

  function ribbon(points: MapPoint[], width: number, height: number, color: string, offset = 0) {
    const path = sampled(points, 3);
    const strips = Math.max(1, Math.ceil(width / 2.7));
    const stride = strips + 1;
    const vertices: number[] = [];
    const indices: number[] = [];
    const uv: number[] = [];
    const angledPavers = color === 'gate-pavers' || color === 'sidewalk-pavers';
    let travelled = 0;
    path.forEach(([x, z], i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const length = Math.hypot(dx, dz) || 1;
      if (i) travelled += Math.hypot(x - path[i - 1][0], z - path[i - 1][1]);
      for (let strip = 0; strip <= strips; strip++) {
        const across = (strip / strips - .5) * width + offset;
        const xx = x - dz / length * across;
        const zz = z + dx / length * across;
        vertices.push(xx, campusHeight(xx, zz) + height, zz);
        uv.push(angledPavers ? travelled / 2.4 : xx / 2.4, angledPavers ? across / 2.4 : zz / 2.4);
        if (i && strip < strips) {
          const a = (i - 1) * stride + strip, b = i * stride + strip;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    });
    addMesh(vertices, indices, color, uv);
  }

  const crossingPoints = campusMarkers.filter(marker => marker.kind === 'crossing').map(marker => marker.at);
  function streetKerb(points: MapPoint[], roadEdge: number, side: number) {
    const course = sampled(points, .86);
    const vertices: number[] = [], indices: number[] = [], uv: number[] = [];
    for (let i = 1; i < course.length; i++) {
      const [ax, az] = course[i - 1], [bx, bz] = course[i];
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (length < .05) continue;
      const nx = -dz / length * side, nz = dx / length * side;
      const ramp = crossingPoints.some(([x, z]) => Math.hypot(x - (ax + bx) / 2, z - (az + bz) / 2) < 2.15);
      const top = ramp ? -.081 : .021;
      const profile = [[-.025, -.146], [-.025, top - .029], [.019, top], [.257, top], [.265, -.054]];
      const index = vertices.length / 3;
      for (const [end, seam] of [[course[i - 1], .007], [course[i], -.007]] as const) {
        for (const [inset, y] of profile) {
          const x = end[0] + nx * (roadEdge + inset) + dx / length * seam;
          const z = end[1] + nz * (roadEdge + inset) + dz / length * seam;
          vertices.push(x, campusHeight(x, z) + y, z);
          uv.push(x / 1.3, (z + y) / 1.3);
        }
      }
      for (let j = 0; j < profile.length - 1; j++) {
        const a = index + j, b = a + profile.length;
        if (side > 0) indices.push(a, a + 1, b, a + 1, b + 1, b);
        else indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    addMesh(vertices, indices, 'stone-kerb', uv, true);
  }

  function catchBasin(x: number, z: number, angle: number) {
    const y = campusHeight(x, z);
    const dx = Math.cos(angle), dz = Math.sin(angle);
    box(x, y - .123, z, .60, .064, .368, 'road-iron', -angle);
    box(x, y - .085, z, .52, .017, .293, '#323530', -angle);
    for (let slot = -5; slot <= 5; slot++) {
      box(x + dx * slot * .043, y - .074, z + dz * slot * .043, .021, .026, .28, 'road-iron', -angle);
    }
    box(x, y - .062, z, .51, .017, .026, 'road-iron', -angle);
  }

  function cover(outline: MapPoint[], off: number, color: string, clearDellsam = false,
    skip?: (x: number, z: number) => boolean, spacing: number | ((x: number, z: number) => number) = clearDellsam ? 1.65 : 5) {
    const { vertices, indices, uv } = campusSurface(outline, (x, z) => [x, campusHeight(x, z) + off, z], (x, z) => {
      const [u, v] = color === 'hyedang-pavers' ? hyedangForecourt.project(x, z) : [x, z];
      return [u / 2.8, v / 2.8];
    }, spacing, clearDellsam ? (x, z) => onDellsamDeck(x, z, .42) : skip);
    addMesh(vertices, indices, color, uv);
  }
  // Where a road crosses a stream the water runs under it: the water stops at the carriageway's edges, cut finely
  // there (`spacing`) and coarsely elsewhere.
  function underRoad(outline: MapPoint[]) {
    const { left, right, back, front } = extents(outline);
    const crossing = campusRoutes.filter(line => streetRoutes.has(line.kind) && line.points.some(([x, z]) =>
      x > left - 60 && x < right + 60 && z > back - 60 && z < front + 60));
    const within = (x: number, z: number, margin: number) => crossing.some(line => line.points.some((point, i) =>
      i > 0 && distanceToSegment(x, z, line.points[i - 1], point) < roadWidth(line) / 2 + margin));
    return {
      skip: (x: number, z: number) => within(x, z, .2),
      spacing: (x: number, z: number) => within(x, z, 1) && !within(x, z, -.6) ? .6 : 5,
    };
  }
  const dellsamCourts = new Set([851449667, 851449726, 851449728]);
  for (const area of surveyedAreas) {
    const trailCourt = dellsamCourts.has(area.id);
    // The Beomjeong plaza's paving stops under the fountain's terraces, in pieces small enough to stay out of sight.
    const plaza = area.id === 837268905;
    const fromRim = (x: number, z: number) => Math.hypot(x - fountain.x, z - fountain.z) - fountain.rim;
    if (area.kind === 'paved') {
      cover(area.outline, -.086, trailCourt ? 'dellsam-granite' : plaza ? 'gate-pavers' : brick, trailCourt,
        plaza ? (x, z) => fromRim(x, z) < -1.2 : undefined, plaza ? (x, z) => Math.abs(fromRim(x, z)) < 3 ? 1.2 : 5 : undefined);
    }
    if (area.kind === 'water') {
      const { skip, spacing } = underRoad(area.outline);
      cover(area.outline, -.12, 'fountain-water', false, skip, spacing);
    }
    if (area.kind === 'pitch' && area.id !== stadiumArea.id && area.use !== 'tennis' && !peaceCourts.some(court => court.id === area.id)) {
      cover(area.outline, -.09, '#63836a');
    }
  }

  for (const hall of engineeringHalls) {
    // Concrete-paver walks around the classroom bar and the head block, cut back from the Dellsam deck.
    for (const [u0, u1, v0, v1] of [[-3, 84.2, -3.2, 19.2], [-3, 21.6, 19.2, 53.8]]) {
      cover([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => hall.frame.point(u, v)), -.07, 'sidewalk-pavers', true);
    }
  }
  const routes = campusRoutes.filter(line => line.id !== dellsamRouteId && !modelledRoutes.has(line.id));
  for (const line of routes) {
    let course = line.points;
    if (line.id === dellsamApproachId) {
      course = line.points.slice(dellsam.lower.length);
      const carriageway = [...dellsam.lower, course[0]];
      const edge = 6.45;
      ribbon(carriageway, 10.8, -.13, asphalt, edge - 5.4);
      const sidewalk = [12.6, 21, 49.5, dellsam.junction - .5].map(s => dellsam.point(s, 0));
      ribbon(sidewalk, 2.26, -.011, 'gate-pavers', edge + 1.38);
      streetKerb(sidewalk, edge, 1);
      // The mapped crossing node on this service road is at station 15.2.
      for (let across = -4.04; across < edge - .32; across += .74) {
        ribbon([dellsam.point(15.2, across), dellsam.point(15.2, across + .4)], 2.85, -.096, paint);
      }
      for (const station of [22.6, 48.3]) {
        const [x, z] = dellsam.point(station, edge - .24);
        catchBasin(x, z, -dellsam.yaw);
      }
    }
    if (course.length < 2) continue;
    const road = streetRoutes.has(line.kind);
    const street = road && line.width > 6;
    const entry = campusAvenues.has(line.id);
    const displayWidth = roadWidth(line);
    if (street) ribbon(course, line.width + 2.45, -.215, '#9e9c91');
    ribbon(course, displayWidth, road ? -.13 : -.046,
      road ? asphalt : line.kind === 'path' ? '#a5a292' : line.kind === 'steps' ? pavement : 'sidewalk-pavers');
    if (entry) {
      for (const side of [-1, 1]) {
        ribbon(course, 2.38, -.011, 'gate-pavers', side * (displayWidth / 2 + 1.43));
        streetKerb(course, displayWidth / 2, side);
        const drains = sampled(course, 19);
        for (let i = 1; i < drains.length - 1; i += 2) {
          const [x, z] = drains[i], [endX, endZ] = drains[i + 1];
          const angle = Math.atan2(endZ - z, endX - x);
          const across = side * (displayWidth / 2 - .24);
          if (crossingPoints.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 4)) continue;
          catchBasin(x - Math.sin(angle) * across, z + Math.cos(angle) * across, angle);
        }
      }
      if (displayWidth >= 8 && line.id !== 1158568774) {
        for (const side of [-1, 1]) ribbon(course, .106, -.1, '#d6b261', side * .19);
      }
    }
    if (street && line.width >= 10 && !entry) {
      const dashes = sampled(course, 5.6);
      for (let i = 1; i < dashes.length; i += 2) {
        const [x, z] = dashes[i - 1], [endX, endZ] = dashes[i];
        const length = Math.hypot(endX - x, endZ - z);
        if (length < 2.5) continue;
        const reach = Math.min(.38, 2.4 / length);
        ribbon([[x, z], [x + (endX - x) * reach, z + (endZ - z) * reach]], .12, -.112,
          line.kind === 'secondary' ? '#d1b367' : '#dedacb');
      }
    }
    if (line.crossing) {
      const bars = sampled(course, .74);
      for (let i = 1; i < bars.length; i++) {
        const [x, z] = bars[i - 1], [nx, nz] = bars[i];
        ribbon([[x, z], [x + (nx - x) * .47, z + (nz - z) * .47]], Math.max(2.5, line.width), -.038, paint);
      }
    }
    if (line.kind === 'steps') {
      const tops = sampled(course, .40);
      for (let i = 1; i < tops.length; i++) {
        const [ax, az] = tops[i - 1], [bx, bz] = tops[i];
        const x = (ax + bx) / 2, z = (az + bz) / 2;
        const a = campusHeight(ax, az), b = campusHeight(bx, bz);
        const yaw = -Math.atan2(bz - az, bx - ax);
        box(x, Math.max(a, b) - .11, z, Math.hypot(bx - ax, bz - az) + .025, .22 + Math.abs(b - a), line.width,
          line.id === 837268906 || line.id === 837268907 ? 'plaza-granite' : pavement, yaw);
      }
    }
  }

  const models = new GLTFLoader(assets).setMeshoptDecoder(MeshoptDecoder);
  function loadCampusModel(file: string, add: (asset: THREE.Group) => void) {
    models.load(`/models/${file}.glb`, ({ scene: asset }) => {
      const resources = new Set<{ dispose(): void }>();
      asset.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        node.castShadow = node.receiveShadow = true;
        resources.add(node.geometry);
        const finishes = Array.isArray(node.material) ? node.material : [node.material];
        for (const finish of finishes) {
          resources.add(finish);
          for (const property of Object.values(finish)) {
            if (property instanceof THREE.Texture) resources.add(property);
          }
        }
      });
      if (!isActive()) {
        for (const resource of resources) resource.dispose();
        return;
      }
      for (const resource of resources) keep(resource);
      add(asset);
      redraw();
    }, undefined, error => console.error(`캠퍼스 모델을 불러오지 못했어요: ${file}`, error));
  }

  modelCampusBuildings({
    part, shell, sign, mesh: addMesh,
    beomjeong(at, yaw) {
      loadCampusModel('campus/beomjeong', asset => {
        asset.name = 'Beomjeong Hall facade';
        asset.position.set(...at);
        asset.rotation.y = yaw;
        district.add(asset);
      });
    },
  });
  for (const model of campusModels) {
    loadCampusModel(model.file, asset => {
      for (const placement of model.placements) {
        // Named nodes and repeated placements share the loaded geometry, materials and textures.
        const found = placement.node ? asset.getObjectByName(placement.node) : asset;
        if (!found) {
          console.error(`캠퍼스 모델 ${model.file}에 ${placement.node} 노드가 없어요.`);
          continue;
        }
        const part = placement.node || model.placements.length > 1 ? found.clone() : found;
        part.name = placement.name;
        part.position.set(...placement.at);
        part.rotation.set(0, placement.yaw, 0);
        district.add(part);
      }
    });
  }
  for (const hall of engineeringHalls) {
    // Name plates above the Dellsam-side entrance and the south lobby of the glazed joint.
    const [u, v] = engineeringSite.plan.entrances.northEast;
    const [jointU, jointV] = engineeringSite.plan.entrances.jointSouth;
    const [ux, uz] = engineeringSite.axis;
    const [ex, ez] = hall.frame.point(u + .07, v);
    sign(hall.label, [ex, hall.datum + 4.05, ez], 3.3, .62, Math.atan2(ux, uz), '#2f3836');
    const [jx, jz] = hall.frame.point(jointU, jointV - 2.0);
    sign(hall.label, [jx, hall.datum + 3.75, jz], 2.6, .44, Math.atan2(uz, -ux), '#2f3836');
  }
  for (const hall of eastHalls) {
    // Name plates over the turret doors on the parking road, above their canopies.
    const { at: [x, z], out: [dx, dz], level } = hall.entrances.turret;
    sign(hall.label, [x + dx * .1, hall.datum + level + 3.8, z + dz * .1], 2.4, .5, Math.atan2(dx, dz), '#2f3836');
  }

  // The actual approach has an open intersection and a freestanding split granite tower.
  const towerY = campusHeight(tower.x, tower.z);
  part('column', [tower.x, towerY + .43, tower.z], [5.95, .91, 5.95], 'tower');
  part('octagon', [tower.x, towerY + 1.10, tower.z], [2.05, 1.22, 2.05], '#dbd3bd');
  const bearing = .38;
  for (const side of [-1, 1]) {
    const offset = side * .57;
    box(tower.x + Math.cos(bearing) * offset, towerY + 8.40, tower.z - Math.sin(bearing) * offset,
      .98, 13.65, 1.93, 'tower', bearing);
    part('disc', [tower.x + side * 3.47, towerY + 1.64, tower.z + 1.25], [1.12, 1.12, .27], '#d7d2bc', bearing + side * .29);
    box(tower.x + side * 3.47, towerY + 1.66, tower.z + 1.43, .57, .57, .08, '#8b8c79', bearing + side * .29);
  }
  box(tower.x, towerY + 15.03, tower.z, 2.09, .88, 1.94, 'tower', bearing);
  part('pyramid', [tower.x, towerY + 16.35, tower.z], [1.49, 1.82, 1.49], '#b87d59', bearing + Math.PI / 4);
  sign('DKU', [tower.x + .46, towerY + 12.06, tower.z + 1.16], 2.43, 1.28, bearing, gateBlue);
  sign('1947', [tower.x + .43, towerY + 11.12, tower.z + 1.12], 1.67, .48, bearing, gateBlue);
  sign('단국대학교 죽전캠퍼스', [gate.x - 4, campusHeight(gate.x - 4, gate.z) + 1.25, gate.z + 1], 4.9, .55, .72);

  function circle(x: number, z: number, radius: number, size = 56): MapPoint[] {
    return Array.from({ length: size }, (_, i) => [x + Math.cos(i * Math.PI * 2 / size) * radius, z + Math.sin(i * Math.PI * 2 / size) * radius]);
  }

  function arrivalCrosswalk(x: number, z: number, heading: number, width: number) {
    const dx = Math.cos(heading), dz = Math.sin(heading);
    for (let across = -width / 2 + .3; across < width / 2; across += .87) {
      const ax = x - dz * across, az = z + dx * across;
      ribbon([[ax - dx * 1.82, az - dz * 1.82], [ax + dx * 1.82, az + dz * 1.82]], .46, -.071, paint);
    }
    for (const side of [-1, 1]) {
      const along = side * 3.65;
      const a: MapPoint = [x + dx * along - dz * side * .24, z + dz * along + dx * side * .24];
      const b: MapPoint = [x + dx * along - dz * side * width * .47, z + dz * along + dx * side * width * .47];
      ribbon([a, b], .24, -.074, paint);
      const strip: MapPoint[] = [-1, 1].map(end => [x - dz * side * (width / 2 + .56) + dx * end * 1.66,
        z + dx * side * (width / 2 + .56) + dz * end * 1.66]);
      ribbon(strip, .59, .010, '#d2aa50');
      for (let u = -21; u <= 21; u++) {
        for (let v = -3; v <= 3; v++) {
          const across = side * (width / 2 + .56) + v * .074;
          const tx = x + dx * u * .074 - dz * across, tz = z + dz * u * .074 + dx * across;
          part('column', [tx, campusHeight(tx, tz) + .014, tz], [.0195, .016, .0195], '#e4b954');
        }
      }
    }
  }
  arrivalCrosswalk(-8.6, -36.3, -.75, 16.4);
  arrivalCrosswalk(40.8, -89.1, -.81, 12.3);
  arrivalCrosswalk(19.7, -125.9, -.97, 8.65);
  arrivalCrosswalk(61.3, -109.8, -.79, 5.1);
  arrivalCrosswalk(232.9, -434.3, -.8, roadWidth(campusRoutes.find(route => route.id === 280575868)!));
  arrivalCrosswalk(230.2, -446, -.817, 5.4);

  const islandEdge = circle(tower.x, tower.z, 6.37);
  ribbon([...islandEdge, islandEdge[0]], .19, -.047, '#e8d5a3');
  const hatch: MapPoint[] = [[11.3, -53.5], [16, -56.1], [19.1, -63.9], [16.2, -67.3]];
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    const a: MapPoint = [THREE.MathUtils.lerp(hatch[0][0], hatch[3][0], t), THREE.MathUtils.lerp(hatch[0][1], hatch[3][1], t)];
    const b: MapPoint = [THREE.MathUtils.lerp(hatch[1][0], hatch[2][0], t), THREE.MathUtils.lerp(hatch[1][1], hatch[2][1], t)];
    ribbon([a, b], .12, -.075, '#c8aa5b');
  }
  function roadArrow(x: number, z: number, angle: number) {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const arrow: MapPoint[] = [[-2.15, -.16], [.66, -.16], [.66, -.57], [2.38, 0], [.66, .57], [.66, .16], [-2.15, .16]];
    cover(arrow.map(([along, across]) => [x + dx * along - dz * across, z + dz * along + dx * across]), -.064, paint);
  }
  roadArrow(-16.2, -25.4, -.74);
  roadArrow(-23.2, -30.6, 2.40);
  roadArrow(34.7, -80.1, 2.32);
  roadArrow(16.3, -133.8, -2.18);
  roadArrow(240.4, -425.2, 2.38);
  roadArrow(242.7, -429.0, -.76);

  // The pool and its curving terraces sit below the paved esplanade.
  const fountainY = campusHeight(fountain.x, fountain.z) + .63;
  const waterGeometry = keep(new THREE.CircleGeometry(fountain.radius - .25, 80).rotateX(-Math.PI / 2));
  const water = new THREE.Mesh(waterGeometry, material('fountain-water'));
  const waterUv = waterGeometry.attributes.uv;
  for (let i = 0; i < waterUv.count; i++) waterUv.setXY(i, waterUv.getX(i) * 12, waterUv.getY(i) * 12);
  water.position.set(fountain.x, fountainY - .38, fountain.z);
  water.receiveShadow = true;
  district.add(water);
  const riser = keep(new THREE.MeshStandardMaterial({ color: '#a39f91', roughness: .91, side: THREE.DoubleSide }));
  for (const [radius, width, dy] of [[13.83, .41, -.41], [14.02, .61, -.22], [14.35, .76, -.015], [14.82, .86, .13]]) {
    const wall = new THREE.Mesh(
      keep(new THREE.RingGeometry(radius - width / 2, radius + width / 2, 80).rotateX(-Math.PI / 2)),
      material('plaza-granite'),
    );
    const uv = wall.geometry.attributes.uv;
    const points = wall.geometry.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, points.getX(i) / 2.8, points.getZ(i) / 2.8);
    wall.receiveShadow = true;
    wall.position.set(fountain.x, fountainY + dy, fountain.z);
    district.add(wall);
    const edge = new THREE.Mesh(
      keep(new THREE.CylinderGeometry(radius - width / 2, radius - width / 2, .21, 80, 1, true)),
      riser,
    );
    edge.position.set(fountain.x, fountainY + dy - .1, fountain.z);
    edge.receiveShadow = true;
    district.add(edge);
  }
  // The outer terrace stands on a granite wall down to the ground outside it: a kerb toward the esplanade, and a
  // retaining wall toward the avenue, whose sidewalk keeps its level below the rim (campusLayout.ts).
  {
    const top = fountainY + .135, vertices: number[] = [], indices: number[] = [], uv: number[] = [];
    const steps = 240;
    let previous = -1;
    for (let i = 0; i <= steps; i++) {
      const angle = i / steps * Math.PI * 2;
      const x = fountain.x + Math.cos(angle) * fountain.rim, z = fountain.z + Math.sin(angle) * fountain.rim;
      const outside = campusHeight(fountain.x + Math.cos(angle) * (fountain.rim + .05), fountain.z + Math.sin(angle) * (fountain.rim + .05));
      const index = vertices.length / 3;
      vertices.push(x, top, z, x, outside - .45, z);
      uv.push(i / steps * fountain.rim * Math.PI * 2 / 2.8, top / 2.8, i / steps * fountain.rim * Math.PI * 2 / 2.8, (outside - .45) / 2.8);
      // Outward-facing: top, next top, bottom; next top, next bottom, bottom.
      if (previous >= 0) indices.push(previous, index, previous + 1, index, index + 1, previous + 1);
      previous = index;
    }
    addMesh(vertices, indices, 'plaza-granite', uv, true);
  }
  part('column', [fountain.x, fountainY - .14, fountain.z], [3.14, .49, 3.14], '#545954');
  part('column', [fountain.x, fountainY + .086, fountain.z], [3.44, .15, 3.44], 'plaza-granite');
  const spray: number[] = [];
  for (let i = 0; i < 26; i++) {
    const angle = i * Math.PI * 2 / 26;
    const radial = i < 20 ? 8.65 : .24;
    const peak = i < 20 ? 1.13 : 6.28;
    for (let step = 0; step < 32; step++) {
      const t = step / 31;
      const r = radial + t * (i < 20 ? .75 : .59) + Math.sin(i * 7 + step * 11) * .21 * t;
      spray.push(fountain.x + Math.cos(angle) * r, fountainY - .30 + Math.sin(t * Math.PI) * peak,
        fountain.z + Math.sin(angle) * r);
    }
  }
  const canalSpray: number[] = [];
  for (const [index, station] of [106.9, 110.6, 114.6].entries()) {
    const along = dellsam.junction + station;
    const { center } = dellsam.crossSection(along);
    const [x, z] = dellsam.point(along, center);
    for (let i = 0; i < 99; i++) {
      const t = (i % 37) / 36;
      const spread = .04 + .27 * t ** 2;
      canalSpray.push(x + Math.cos(i * 2.39) * spread, dellsamDeck(along) - .18 + Math.sin(Math.PI * t) * (.64 + index * .12),
        z + Math.sin(i * 2.39) * spread);
    }
  }
  const sprayGeometry = keep(new THREE.BufferGeometry());
  sprayGeometry.setAttribute('position', new THREE.Float32BufferAttribute(spray, 3));
  const droplet = keep(canvasMap(32, 32, ctx => {
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, 'rgba(255,255,255,.79)');
    gradient.addColorStop(.3, 'rgba(251,255,255,.46)');
    gradient.addColorStop(1, 'rgba(240,250,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 32);
  }));
  district.add(new THREE.Points(sprayGeometry, keep(new THREE.PointsMaterial({
    color: '#dbe5e5', map: droplet, size: .41, transparent: true, opacity: .72, depthWrite: false,
  }))));
  const canalSprayGeometry = keep(new THREE.BufferGeometry());
  canalSprayGeometry.setAttribute('position', new THREE.Float32BufferAttribute(canalSpray, 3));
  district.add(new THREE.Points(canalSprayGeometry, keep(new THREE.PointsMaterial({
    color: '#dae9e9', map: droplet, size: .065, transparent: true, opacity: .66, depthWrite: false,
  }))));
  // The esplanade's paving bands follow the rim round to where the wall toward the avenue begins.
  for (const [radius, width, color] of [[16.15, 2.12, 'plaza-granite'], [18.55, 2.61, 'gate-pavers'], [21.2, 2.4, 'plaza-granite']] as const) {
    let run: MapPoint[] = [];
    for (let i = 0; i <= 146; i++) {
      const angle = -.23 + 3.65 * i / 146;
      const point: MapPoint = [fountain.x + Math.cos(angle) * radius, fountain.z + Math.sin(angle) * radius];
      const [inner, outer] = [radius - width / 2, radius + width / 2].map(r =>
        [fountain.x + Math.cos(angle) * r, fountain.z + Math.sin(angle) * r] as const);
      const clear = fountainWall(...point) < .02 && campusCarriageway(...inner) < .02 && campusCarriageway(...outer) < .02;
      if (clear) run.push(point);
      if ((!clear || i === 146) && run.length) {
        // In four strips across, so that the bands follow the fountain's bank down to the esplanade.
        if (run.length > 1) for (let k = 0; k < 4; k++) ribbon(run, width / 4, -.024, color, (k - 1.5) * width / 4);
        run = [];
      }
    }
  }

  const pathLights: [number, number, number][] = [
    [-25, -27, .65], [-2.5, -45, .79], [34.2, -74, .55], [51, -91, .61], [69, -106.2, .77],
    [87.1, -129.8, .75], [108.2, -148.2, .77], [41.4, -112.4, -1.01], [30.7, -125.1, -1.01],
    [20.3, -140.3, -1.19], [5.4, -157.3, -1.14], [-10.8, -182.2, -1.14], [-24, -198.9, -1.19],
  ];
  for (const [x, z, angle] of pathLights) {
    const y = campusHeight(x, z);
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const steel = '#555e5d';
    part('column', [x, y + 3.1, z], [.072, 6.37, .072], steel);
    part('column', [x, y + .19, z], [.154, .43, .154], '#969487');
    box(x + dx * .7, y + 6.15, z + dz * .7, 1.43, .073, .078, steel, -angle);
    box(x + dx * 1.32, y + 6.14, z + dz * 1.32, .50, .11, .27, '#626968', -angle);
    box(x + dx * 1.33, y + 6.08, z + dz * 1.33, .34, .025, .19, '#d7d7c6', -angle);
  }
  for (const bench of campusBenches) {
    const { x, z, yaw } = bench;
    const grade = Math.max(...bench.outline.map(pos => campusHeight(...pos)));
    const trim = bench.type === 'plaza-bench' ? .055 : .13;
    const depth = Math.max(.14, grade - Math.min(...bench.outline.map(pos => campusHeight(...pos))) + .16);
    box(x, grade - depth / 2 - .06, z, bench.type === 'plaza-bench' ? 1.76 + trim : 1.86 + trim,
      depth, (bench.type === 'plaza-bench' ? .545 : .59) + trim, 'dellsam-coping', yaw);
  }
  for (const type of ['plaza-bench', 'timber-bench']) {
    loadCampusModel(`campus/${type}`, model => {
      for (const bench of campusBenches.filter(item => item.type === type)) {
        const instance = model.clone();
        instance.position.set(bench.x, Math.max(...bench.outline.map(pos => campusHeight(...pos))) - .061, bench.z);
        instance.rotation.y = bench.yaw;
        district.add(instance);
      }
    });
  }
  const promenadeLamps: MapPoint[] = [[8, -152.4], [18.2, -137.3], [33.8, -127.3], [50.4, -145.6], [58.4, -160.1], [25.0, -180.9]];
  loadCampusModel('street_lamp_01', lamp => {
    for (const [x, z] of promenadeLamps) {
      const instance = lamp.clone();
      instance.position.set(x, campusHeight(x, z) - .14, z);
      instance.scale.setScalar(.94);
      district.add(instance);
    }
  });
  modelCampusCloseups({ part, sign, cover, ribbon, mesh: addMesh });

  modelPeacePlaza({ part, cover, ribbon, mesh: addMesh });
  loadCampusModel('campus/peace-monument', asset => {
    const figure = asset.getObjectByName('PeaceBear');
    const column = asset.getObjectByName('PeaceColumn');
    if (!figure || !column) {
      console.error('평화의광장의 곰상 또는 기둥 모델을 찾을 수 없어요.');
      return;
    }
    figure.position.set(bear.x, campusHeight(bear.x, bear.z) - .049, bear.z);
    figure.rotation.y = peacePlaza.yaw;
    district.add(figure);
    for (const [x, z] of peaceColumns) {
      const instance = column.clone();
      instance.position.set(x, campusHeight(x, z) - .049, z);
      instance.rotation.y = peacePlaza.yaw;
      district.add(instance);
    }
  });

  const pond = extents(waterfallPool.outline);
  const cliffX = pond.x + 2;
  const cliffZ = pond.front + 1;
  // The waterfall runs down staggered rock shelves into the mapped basin.
  for (let tier = 0; tier < 6; tier++) {
    for (let i = -7; i <= 7; i++) {
      const x = cliffX + i * 2.1;
      const z = cliffZ + tier * 1.85 + Math.sin(i * 1.62) * 1.48;
      const h = 1.3 + tier * .43 + ((i + 8) * 17 % 8) * .33;
      part('rock', [x, campusHeight(x, z) + .35 + tier * .48, z], [2.1, h, 2.25], ['#8a8577', '#766f61', '#aaa18d'][(i + 9) % 3], i * 1.7);
    }
    const x = cliffX + Math.sin(tier) * 1.04;
    const z = cliffZ + tier * 1.85 - 2.2;
    const y = campusHeight(x, z) + .36 + tier * .67;
    for (let strand = -4; strand <= 4; strand++) {
      box(x + strand * .36, y + 1.02 + Math.cos(strand) * .22, z - Math.abs(strand) * .085,
        .16 + tier * .018, 3.0 + tier * .19 - Math.abs(strand) * .12, .22, strand % 2 ? '#d6e5df' : '#b7d5ce');
    }
  }
  const shelter = { x: pond.right + 4.4, z: pond.z - 4.0 };
  const deck = campusHeight(shelter.x, shelter.z);
  part('octagon', [shelter.x, deck + .08, shelter.z], [4.2, .33, 4.2], '#9a8d77');
  part('octagon', [shelter.x, deck + .33, shelter.z], [3.72, .20, 3.72], '#755941');
  for (let j = 0; j < 8; j++) {
    const angle = j * Math.PI / 4;
    part('column', [shelter.x + Math.cos(angle) * 3.19, deck + 1.78, shelter.z + Math.sin(angle) * 3.19], [.19, 2.86, .19], '#946743');
  }
  for (const [height, radius, thickness] of [[3.18, 4.52, .28], [3.52, 4.16, .44], [3.96, 3.55, .53], [4.47, 2.68, .56]]) {
    part('octagon', [shelter.x, deck + height, shelter.z], [radius, thickness, radius], '#3f4648', Math.PI / 8);
  }
  part('cone', [shelter.x, deck + 5.24, shelter.z], [2.47, 1.44, 2.47], '#42494a', Math.PI / 8);
  sign('폭포공원', [park.x, campusHeight(park.x, park.z) + 1.44, park.z], 2.98, .47);

  modelCampusGrounds({ part, cover, ribbon });

  function busShelter(x: number, z: number, label: string) {
    const y = campusHeight(x, z);
    for (const dx of [-1.85, 1.85]) {
      box(x + dx, y + 1.03, z, .12, 2.33, .13, '#495a5b');
      box(x + dx, y + 1.18, z - .49, .10, 1.93, .82, '#64848a');
    }
    box(x, y + 2.30, z - .36, 4, .17, 1.79, '#505e62');
    box(x, y + 2.24, z + .56, 3.88, .19, .11, '#537881');
    box(x, y + .43, z - .56, 2.72, .10, .47, '#8a7562');
    sign(label, [x, y + 2.24, z + .632], 2.38, .17, 0, '#325661');
  }
  for (const marker of campusMarkers) {
    const [x, z] = marker.at;
    if (marker.kind === 'bus' && /단국대/.test(marker.label)) busShelter(x, z, marker.label);
    if (marker.kind === 'statue' && /설립자상|이황좌상/.test(marker.label)) {
      const y = campusHeight(x, z);
      part('octagon', [x, y + .62, z], [1.15, 1.26, 1.15], '#aeab9c');
      part('rock', [x, y + 1.91, z], [.51, .76, .44], '#cecab7');
      part('tree', [x, y + 2.63, z + .04], [.29, .38, .30], '#d0cbba');
    }
  }

  // Build a spatial shortlist for vegetation so it stays off the imported paths and footprints.
  const sections = campusRoutes.flatMap(route => route.points.slice(1).map((b, i) => ({
    a: route.points[i], b, width: roadWidth(route) / 2 + 2.6,
  })));
  const sectionBins = new Map<string, typeof sections>();
  const grid = 28;
  for (const section of sections) {
    const { a, b, width } = section;
    for (let x = Math.floor((Math.min(a[0], b[0]) - width) / grid); x <= Math.floor((Math.max(a[0], b[0]) + width) / grid); x++) {
      for (let z = Math.floor((Math.min(a[1], b[1]) - width) / grid); z <= Math.floor((Math.max(a[1], b[1]) + width) / grid); z++) {
        const cell = `${x},${z}`;
        const bin = sectionBins.get(cell);
        if (bin) bin.push(section);
        else sectionBins.set(cell, [section]);
      }
    }
  }
  let seed = 67153;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const plants: CampusPlant[] = [...plantPeacePlaza(), ...plantCampusCloseups()].filter(({ x, z, base }) =>
    base !== undefined || !outdoorColliders.some(shape => intersectsFootprint(x, z, .75, shape)));
  const frontPines: [number, number, number][] = [
    [36, -65, 1.42], [54, -89, 1.19], [70, -102, 1.12], [74, -117, 1.03], [67, -143, 1.19],
    [32, -26, 1.18], [48, -33, 1.33], [59, -43, 1.01], [34, -42, .97], [50, -19, 1.18], [73, -48, 1.13],
    [5, -163, .91], [3, -176, .97], [12, -184, 1.18], [22, -179, .96], [28, -189, 1.05],
    [40, -192, 1.13], [48, -184, .73], [56, -173, 1.08], [58, -180, .99], [64, -166, .78],
    [67, -175, .94], [73, -169, 1.03], [77, -159, 1.06], [83, -169, .88], [81, -184, 1.10],
    [-5, -123, 1.01], [-21, -140, 1.00], [-29, -154, .94], [-32, -164, .82],
  ];
  frontPines.forEach(([x, z, scale], variant) => plants.push({ x, z, scale, style: 'pine', variant }));
  // Clipped trees and low hedges border the twin stairs and formal lawns.
  for (let i = 0; i < 16; i++) {
    const step = i / 15;
    for (const side of [-1, 1]) {
      const x = 40.9 + step * 22 + side * 7.4;
      const z = -172.1 - step * 22.2 + side * 7.1;
      plants.push({ x, z, style: 'shrub', variant: i + side + 2, scale: i % 5 === 0 ? .31 : .15 });
    }
  }
  function tree(x: number, z: number, scale: number, pine: boolean, variant: number) {
    if (x > -108 && x < 302 && z > -350 && z < 22) {
      plants.push({ x, z, scale, style: pine ? 'pine' : 'broadleaf', variant });
      return;
    }
    const y = campusHeight(x, z);
    const height = (pine ? 7.6 : 4.9) * scale;
    const color = forestry[variant % forestry.length];
    part('column', [x, y + height * .39, z], [.17 * scale, height * .83, .17 * scale], '#665746');
    if (pine) {
      for (let i = 0; i < 4; i++) {
        const angle = i * 2.31 + variant * .31;
        const radial = (i < 3 ? 1.47 : .3) * scale;
        const canopy = (1.71 - i * .13) * scale;
        part('tree', [x + Math.cos(angle) * radial, y + height * (.69 + i * .082), z + Math.sin(angle) * radial],
          [canopy * 1.43, canopy * .63, canopy], color, angle);
      }
    } else {
      part('tree', [x, y + height * .91, z], [1.65 * scale, 1.83 * scale, 1.56 * scale], color, variant * .5);
      part('tree', [x - .78 * scale, y + height * .72, z + .46], [1.14 * scale, 1.35 * scale, 1.28 * scale], color, variant);
      part('tree', [x + .91 * scale, y + height * .78, z - .57], [1.06 * scale, 1.39 * scale, 1.22 * scale], color, variant * .7);
    }
  }
  const noTrees = surveyedAreas.filter(area => ['pitch', 'paved', 'water', 'parking'].includes(area.kind));
  function blocksPlant(x: number, z: number, clearance: number) {
    const [u, v] = historyForecourt.project(x, z);
    const onHistorySteps = u > 1.1 && u < 35.6 && v > -14.4 && v < -.05;
    const [along, across] = hyedangForecourt.project(x, z);
    const onHyedangCourt = along > hyedangCourt.left - 2 && along < hyedangCourt.right + 2 && across > -.2 && across < hyedangCourt.front;
    return onHistorySteps || onHyedangCourt || onPeacePlaza(x, z) || onDellsamDeck(x, z, -.7) || outdoorColliders.some(shape => intersectsFootprint(x, z, clearance, shape)) ||
      noTrees.some(area => inBounds(x, z, area) && pointInPolygon(x, z, area.outline));
  }
  function nearRoute(x: number, z: number, clearance = 0) {
    const bin = sectionBins.get(`${Math.floor(x / grid)},${Math.floor(z / grid)}`);
    return bin?.some(s => distanceToSegment(x, z, s.a, s.b) < s.width + clearance) ?? false;
  }

  // Plant the formal road avenues in addition to the irregular woodland.
  const flowerAvenues = new Set([280575866, 280575867, 280575873]);
  for (const route of campusRoutes.filter(line => campusAvenues.has(line.id))) {
    const points = sampled(route.points, flowerAvenues.has(route.id) ? 8.9 : 11.7);
    for (const side of [-1, 1]) {
      let previous: MapPoint | undefined;
      for (let i = 1; i < points.length - 1; i++) {
        const [x, z] = points[i];
        const [ax, az] = points[i - 1], [bx, bz] = points[i + 1];
        const distance = Math.hypot(bx - ax, bz - az) || 1;
        const offset = (roadWidth(route) / 2 + 3.5) * side;
        const px = x - (bz - az) / distance * offset;
        const pz = z + (bx - ax) / distance * offset;
        if (previous && Math.hypot(px - previous[0], pz - previous[1]) < 7.5) continue;
        if (Math.hypot(px - tower.x, pz - tower.z) < 15 || nearRoute(px, pz) || blocksPlant(px, pz, 1.8)) continue;
        const [u, v] = historyForecourt.project(px, pz);
        const historyApproach = u > -34 && u < 85 && v > -26 && v < 15;
        const style = !historyApproach && flowerAvenues.has(route.id) && (i + side) % 4 !== 0 ? 'cherry' : 'broadleaf';
        plants.push({ x: px, z: pz, style, scale: .77 + rand() * .26, variant: i + (side === 1 ? 13 : 1) });
        previous = [px, pz];
      }
    }
  }
  for (let i = 0; i < 4300; i++) {
    const x = campusBounds.left + rand() * dx, z = campusBounds.back + rand() * dz;
    const inWood = woods.some(area => inBounds(x, z, area) && pointInPolygon(x, z, area.outline));
    if (!inWood && rand() < .74) continue;
    if (Math.hypot(x - tower.x, z - tower.z) < 12 ||
      Math.hypot(x - fountain.x, z - fountain.z) < fountain.radius + 3) continue;
    if (nearRoute(x, z) || blocksPlant(x, z, 3.0) || plants.some(plant => Math.hypot(x - plant.x, z - plant.z) < 4.8)) continue;
    tree(x, z, .61 + rand() * .76, inWood ? i % 6 !== 5 : i % 6 === 2, i);
  }
  plantCampusTrees(district, plants, loader, keep, redraw, isActive);

  for (const batch of surfaces.values()) {
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.vertices, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uv, 2));
    geometry.setIndex(batch.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material(batch.color));
    mesh.castShadow = batch.cast;
    mesh.receiveShadow = true;
    district.add(mesh);
  }

  const color = new THREE.Color();
  for (const { shape, finish, casts, instances } of clusters.values()) {
    const mesh = keep(new THREE.InstancedMesh(shapes[shape], material(finish), instances.length));
    instances.forEach((instance, i) => {
      mesh.setMatrixAt(i, instance.matrix);
      mesh.setColorAt(i, color.set(instance.color));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    district.add(mesh);
  }

  addCampusTerrain(district, loader, keep, redraw, (image, canopy) => {
    if (!isActive()) return;
    addForestCanopy(district, image, canopy, keep, (x, z) => {
      if (pointInPolygon(x, z, campusOutline) && !woods.some(area => inBounds(x, z, area) && pointInPolygon(x, z, area.outline))) return false;
      return !nearRoute(x, z, 3.0) && !blocksPlant(x, z, 2.4);
    }, redraw);
  });
}
