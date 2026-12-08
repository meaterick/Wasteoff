import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { campusHeight, horizonBounds } from './campusLayout';
import type { Keep } from './campusTerrain';

const forestTints = ['#d7e5c2', '#f6eec1', '#c1d3bd', '#e6ebcb', '#c8dec5', '#d7d6b4'];

function crownGeometry(detail: number) {
  const branches = [];
  for (let i = 0; i < 5; i++) {
    const angle = i * 2.399963;
    const branch = new THREE.IcosahedronGeometry(1, i === 0 ? detail : 0);
    const size = i === 0 ? .82 : .49 + .11 * Math.cos(i * 3.3);
    const offset = i === 0 ? .07 : .53;
    branch.scale(size, size * (.77 + .16 * Math.sin(i * 1.88)), size * .94)
      .rotateY(angle * .42)
      .translate(Math.cos(angle) * offset, .29 - i * .036, Math.sin(angle) * offset);
    // Share the canopy grain across all lobes instead of exposing a hard UV seam.
    const positions = branch.attributes.position;
    const uv = branch.attributes.uv;
    for (let j = 0; j < positions.count; j++) uv.setXY(j, positions.getX(j) * .54 + .5, positions.getZ(j) * .51 + positions.getY(j) * .24 + .5);
    branches.push(branch);
  }
  const texture = mergeGeometries(branches);
  for (const branch of branches) branch.dispose();
  return texture;
}

export function addForestCanopy(
  root: THREE.Group,
  source: HTMLImageElement,
  texture: THREE.Texture,
  keep: Keep,
  isClear: (x: number, z: number) => boolean,
  redraw: () => void,
) {
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  if (!width || !height) return;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(source, 0, 0);
  const sourcePixels = ctx.getImageData(0, 0, width, height).data;
  const { left, right, front, back } = horizonBounds;
  const fine = keep(crownGeometry(1));
  const coarse = keep(crownGeometry(0));
  const finish = keep(new THREE.MeshStandardMaterial({
    map: texture, color: '#cdd6bf', roughness: .98, envMapIntensity: .07,
  }));
  const placements = new Map<string, { detailed: boolean; trees: { matrix: THREE.Matrix4; color: string }[] }>();
  const transform = new THREE.Object3D();
  let seed = 529631;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  for (const [x0, x1, z0, z1, step] of [
    [-565, 1120, -1245, 335, 13.1],
    [-1475, -565, -2230, 740, 23],
    [1120, 2060, -2230, 740, 23],
    [-565, 1120, -2230, -1245, 23],
    [-565, 1120, 335, 740, 23],
  ]) {
    const detailed = step < 15;
    for (let z = z0 + step / 2; z < z1; z += step) {
      for (let x = x0 + step / 2; x < x1; x += step) {
        const px = x + (random() - .5) * step * .86;
        const pz = z + (random() - .5) * step * .86;
        const u = Math.floor((px - left) / (right - left) * width);
        const v = Math.floor((front - pz) / (front - back) * height);
        const coverage = sourcePixels[(v * width + u) * 4] / 255;
        if (coverage < .77 || random() > coverage || !isClear(px, pz)) continue;
        const radius = (detailed ? 4.0 : 8.5) + random() * (detailed ? 5.1 : 6.25);
        const vertical = radius * (.65 + random() * .40);
        transform.position.set(px, campusHeight(px, pz) + vertical * .49, pz);
        transform.rotation.set(0, random() * 2 * Math.PI, (random() - .5) * .12);
        transform.scale.set(radius, vertical, radius * (.86 + random() * .28));
        transform.updateMatrix();
        const key = `${detailed}/${Math.floor(px / 230)}/${Math.floor(pz / 230)}`;
        let bank = placements.get(key);
        if (!bank) {
          bank = { detailed, trees: [] };
          placements.set(key, bank);
        }
        bank.trees.push({ matrix: transform.matrix.clone(), color: forestTints[Math.floor(random() * forestTints.length)] });
      }
    }
  }
  const tint = new THREE.Color();
  for (const { detailed, trees } of placements.values()) {
    const canopy = keep(new THREE.InstancedMesh(detailed ? fine : coarse, finish, trees.length));
    trees.forEach(({ matrix, color }, i) => {
      canopy.setMatrixAt(i, matrix);
      canopy.setColorAt(i, tint.set(color));
    });
    canopy.receiveShadow = true;
    canopy.computeBoundingSphere();
    root.add(canopy);
  }
  redraw();
}
