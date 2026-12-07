import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Point = [number, number, number];
type Joint = [x: number, y: number, z: number, radius: number];

// The right hand crosses the handle in thumb–index order from left to right.
// Each digit bends separately: proximal joint, middle joint, and distal pad.
const fingers: Joint[][] = [
  [[-.010, .207, .028, .0105], [-.016, .209, .003, .0097], [-.017, .197, -.021, .0088], [-.015, .178, -.025, .0076], [-.013, .169, -.010, .0073]],
  [[.013, .208, .027, .0113], [.010, .212, .001, .0102], [.009, .197, -.025, .0094], [.011, .177, -.026, .0082], [.013, .167, -.008, .0077]],
  [[.034, .204, .030, .0103], [.033, .207, .003, .0096], [.033, .193, -.025, .0086], [.035, .174, -.024, .0077], [.038, .167, -.007, .0069]],
  [[.054, .198, .035, .0089], [.057, .201, .011, .0081], [.057, .189, -.018, .0072], [.059, .175, -.021, .0064], [.062, .169, -.008, .0059]],
];
const thumb: Joint[] = [[.017, .201, .067, .016], [-.009, .205, .052, .0135], [-.030, .213, .030, .0115], [-.042, .209, .013, .0094]];
const wrist: Joint[] = [[.119, .186, .131, .024], [.096, .189, .098, .021], [.071, .194, .070, .022]];
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function smoothUnion(a: number, b: number, softness: number) {
  const blend = Math.max(0, softness - Math.abs(a - b)) / softness;
  return Math.min(a, b) - softness * .25 * blend * blend;
}

/** A tapered capsule with enough overlap to soften transitions around the joints. */
function segments(joints: Joint[]) {
  return joints.slice(1).map(([bx, by, bz, tip], i) => {
    const [ax, ay, az, base] = joints[i];
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const inverseLength = 1 / (dx * dx + dy * dy + dz * dz);
    return { ax, ay, az, dx, dy, dz, inverseLength, base, taper: tip - base };
  });
}

function distanceTo(x: number, y: number, z: number, links: ReturnType<typeof segments>) {
  let distance = Infinity;
  for (const link of links) {
    const px = x - link.ax, py = y - link.ay, pz = z - link.az;
    const along = clamp((px * link.dx + py * link.dy + pz * link.dz) * link.inverseLength);
    const dx = px - link.dx * along, dy = py - link.dy * along, dz = pz - link.dz * along;
    distance = smoothUnion(distance, Math.sqrt(dx * dx + dy * dy + dz * dz) - link.base - along * link.taper, .003);
  }
  return distance;
}

function palmDistance(x: number, y: number, z: number) {
  const center = .025 + (z - .039) * .72;
  const a = (x - center) / .041;
  const b = (y - .195 - (z - .039) * .07) / .018;
  const c = (z - .044) / .052;
  // Approximate ellipsoid distance preserves the flatter back of the hand.
  const length = Math.sqrt(a * a + b * b + c * c);
  const scale = Math.sqrt((a / .041) ** 2 + (b / .018) ** 2 + (c / .052) ** 2);
  return scale > 1e-6 ? length * (length - 1) / scale : -.018;
}

function handSurface(paint: THREE.Material) {
  const resolution = 52;
  const low = new THREE.Vector3(-.070, .144, -.047);
  const high = new THREE.Vector3(.165, .252, .173);
  const extent = high.clone().sub(low);
  const digits = fingers.map(segments);
  const thumbLinks = segments(thumb);
  const wristLinks = segments(wrist);
  const field = new MarchingCubes(resolution, paint, false, false, 24_000);
  field.isolation = 0;
  let offset = 0;
  for (let zi = 0; zi < resolution; zi++) {
    const z = low.z + zi * extent.z / resolution;
    const fingerBlend = .001 + .006 * clamp((z + .002) / .017);
    for (let yi = 0; yi < resolution; yi++) {
      const y = low.y + yi * extent.y / resolution;
      for (let xi = 0; xi < resolution; xi++) {
        const x = low.x + xi * extent.x / resolution;
        let distance = smoothUnion(palmDistance(x, y, z), distanceTo(x, y, z, wristLinks), .014);
        distance = smoothUnion(distance, distanceTo(x, y, z, thumbLinks), .006);
        for (const digit of digits) {
          const finger = distanceTo(x, y, z, digit);
          distance = smoothUnion(distance, finger, fingerBlend);
        }
        field.field[offset++] = -distance;
      }
    }
  }
  field.update();
  const count = Math.min(field.count, field.positionArray.length / 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(field.positionArray.slice(0, count * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(field.normalArray.slice(0, count * 3), 3));
  field.geometry.dispose();
  geometry.scale(extent.x / 2, extent.y / 2, extent.z / 2);
  geometry.translate(low.x + extent.x / 2, low.y + extent.y / 2, low.z + extent.z / 2);

  const points = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const base = new THREE.Color('#c28d75');
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    const dorsal = clamp(normals.getY(i));
    let knuckle = 0;
    for (const finger of fingers) {
      const [kx, , kz] = finger[1];
      knuckle = Math.max(knuckle, 1 - Math.hypot((x - kx) / .013, (z - kz) / .014));
    }
    const mottling = Math.sin(x * 440 + Math.sin(z * 310)) * Math.sin(y * 292 - z * 170);
    tint.copy(base).multiplyScalar(1 + .09 * dorsal - .047 * knuckle + .018 * mottling);
    tint.r *= 1 + .045 * knuckle + .027 * (1 - dorsal);
    tint.g *= 1 - .032 * knuckle;
    colors.set([tint.r, tint.g, tint.b], i * 3);
    uv.set([(x + .15 * y) * 12, (z + .34 * y) * 9], i * 2);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

function pores() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let seed = 5837;
  for (let i = 0; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = 110 + (seed >>> 27);
    data.set([noise, noise, noise, 255], i);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** A curved nail plate following the surface of the last finger segment. */
function nailPlate(joints: Joint[], outward: Point) {
  const [x, y, z, radius] = joints[joints.length - 1];
  const tip = new THREE.Vector3(x, y, z);
  const [fx, fy, fz] = joints[joints.length - 2];
  const from = new THREE.Vector3(fx, fy, fz);
  const direction = tip.clone().sub(from).normalize();
  const top = new THREE.Vector3(...outward);
  top.addScaledVector(direction, -top.dot(direction)).normalize();
  const across = new THREE.Vector3().crossVectors(direction, top).normalize();
  const point = new THREE.Vector3();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const bed = new THREE.Color('#b87967');
  const edge = new THREE.Color('#deb6a0');
  const shade = new THREE.Color();
  const cuts = 18;
  const rings = 4;
  for (let ring = 0; ring <= rings; ring++) {
    const spread = Math.max(.01, ring / rings);
    for (let i = 0; i < cuts; i++) {
      const angle = i * Math.PI * 2 / cuts;
      const s = Math.cos(angle) * spread;
      const t = Math.sin(angle) * spread;
      point.copy(tip)
        .addScaledVector(direction, radius * (.65 * t - .30))
        .addScaledVector(across, radius * .67 * s)
        .addScaledVector(top, radius * (1.03 - .26 * s * s - .12 * Math.max(0, t) ** 2));
      positions.push(point.x, point.y, point.z);
      shade.copy(bed).lerp(edge, .47 + .4 * t);
      colors.push(shade.r, shade.g, shade.b);
      if (ring === 0) continue;
      const inner = (ring - 1) * cuts + i;
      const innerNext = (ring - 1) * cuts + (i + 1) % cuts;
      indices.push(inner, innerNext, inner + cuts, innerNext, innerNext + cuts, inner + cuts);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  if (new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal'), cuts * 2).dot(top) < 0) {
    for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
  }
  return geometry;
}

export function createGrippingHand() {
  const object = new THREE.Group();
  const bumpMap = pores();
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .57, bumpMap, bumpScale: .00065 });
  const nails = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .38 });
  const surface = handSurface(skin);
  const plates = [...fingers.map(finger => nailPlate(finger, [0, -1, -.4])), nailPlate(thumb, [-.1, 1, 0])];
  const plate = mergeGeometries(plates);
  plates.forEach(geometry => geometry.dispose());
  object.add(new THREE.Mesh(surface, skin));
  if (plate) object.add(new THREE.Mesh(plate, nails));
  return {
    object,
    dispose() {
      surface.dispose();
      plate?.dispose();
      bumpMap.dispose();
      skin.dispose();
      nails.dispose();
    },
  };
}
