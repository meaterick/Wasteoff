import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { campusHeight } from './campusLayout';

type Keep = <T extends { dispose(): void }>(resource: T) => T;
export type CampusPlant = { x: number; z: number; base?: number; scale: number; style: 'pine' | 'broadleaf' | 'shrub' | 'cherry'; variant: number };

const woodUp = new THREE.Vector3(0, 1, 0);
const pineSilhouette = [
  [0, 0, 0], [-.14, 1.39, .08], [.02, 2.75, -.12], [.25, 4.14, -.18], [.39, 5.52, .08], [.21, 7.01, .14],
];
const leafSilhouette = [
  [0, 0, 0], [.07, 1.15, -.11], [.12, 2.31, .14], [0, 3.40, -.02], [.08, 4.55, -.10], [0, 5.55, 0],
];

function branchingMesh(style: CampusPlant['style'], variant: number) {
  const pine = style === 'pine';
  const shrub = style === 'shrub';
  const trunk = (pine ? pineSilhouette : leafSilhouette).map(position => new THREE.Vector3(...position));
  const branches: THREE.BufferGeometry[] = [];
  const cards: THREE.BufferGeometry[] = [];
  let seed = variant * 481 + 216;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function tube(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number) {
    const direction = b.clone().sub(a);
    const segment = new THREE.CylinderGeometry(rb, ra, direction.length(), sides, 1, true);
    const rotation = new THREE.Quaternion().setFromUnitVectors(woodUp, direction.normalize());
    segment.applyQuaternion(rotation).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    branches.push(segment);
  }
  for (let i = 1; i < trunk.length; i++) {
    const radius = (pine ? .208 : .174) * (1 - (i - 1) / trunk.length);
    tube(trunk[i - 1], trunk[i], radius, i === 5 ? .012 : radius - .024, 8);
  }
  const branchCount = pine ? 16 : shrub ? 9 : 12;
  const twigCount = pine ? 4 : 3;
  for (let i = 0; i < branchCount; i++) {
    const tier = shrub ? 1 + i % 4 : 2 + i % 4;
    const a = trunk[tier].clone().lerp(trunk[tier - 1], random() * .66);
    const angle = i * 2.399 + variant * .9;
    const length = (pine ? 1.8 + (5 - tier) * .36 : 1.52 + (4 - tier) * .14) * (.54 + random() * .58);
    const dx = Math.cos(angle) * length;
    const dz = Math.sin(angle) * length;
    const tip = a.clone().add(new THREE.Vector3(dx, (pine ? .33 : .67) + random() * .65, dz));
    const elbow = a.clone().lerp(tip, .63);
    elbow.y -= pine ? .19 : .06;
    tube(a, elbow, .081 * length, .029 * length, 5);
    tube(elbow, tip, .030 * length, .008, 5);
    for (let sprig = 0; sprig < twigCount; sprig++) {
      const stem = elbow.clone().lerp(tip, sprig / (twigCount + 1));
      const twigAngle = angle + (sprig % 2 === 0 ? .86 : -.86);
      const twig = stem.clone().add(new THREE.Vector3(Math.cos(twigAngle) * .60, .15 + random() * .30, Math.sin(twigAngle) * .60));
      tube(stem, twig, .017, .004, 4);
      for (let spray = 0; spray < (pine ? 8 : 6); spray++) {
        const spread = random() * Math.PI * 2;
        const r = Math.sqrt(random()) * (pine ? .82 : .87);
        const w = pine ? .59 + random() * .44 : .78 + random() * .55;
        const h = pine ? 1.0 + random() * .58 : 1.06 + random() * .70;
        const card = new THREE.PlaneGeometry(w, h);
        card.rotateZ((random() - .5) * 1.63);
        card.rotateX((random() - .5) * 2.15);
        card.rotateY(spread);
        card.translate(twig.x + Math.cos(spread) * r, twig.y + (random() - .38) * (pine ? .62 : 1.22),
          twig.z + Math.sin(spread) * r);
        cards.push(card);
      }
    }
  }
  const bark = mergeGeometries(branches);
  const foliage = mergeGeometries(cards);
  for (const geometry of [...branches, ...cards]) geometry.dispose();
  return { bark, foliage };
}

export function plantCampusTrees(
  root: THREE.Group,
  plants: CampusPlant[],
  loader: THREE.TextureLoader,
  keep: Keep,
  redraw: () => void,
  isActive: () => boolean,
) {
  const bark = keep(new THREE.MeshStandardMaterial({ roughness: .92, color: '#ab967f' }));
  const pine = keep(new THREE.MeshStandardMaterial({ roughness: .94, side: THREE.DoubleSide, alphaTest: .30 }));
  const broadleaf = keep(new THREE.MeshStandardMaterial({ roughness: .88, side: THREE.DoubleSide, alphaTest: .31 }));
  const cherry = keep(new THREE.MeshStandardMaterial({ roughness: .81, side: THREE.DoubleSide, alphaTest: .34 }));
  const map = (name: string, material: THREE.MeshStandardMaterial) => {
    const texture = keep(loader.load(`/textures/campus/${name}.webp`, loaded => {
      if (!isActive()) return;
      loaded.colorSpace = THREE.SRGBColorSpace;
      material.map = loaded;
      material.needsUpdate = true;
      redraw();
    }, undefined, redraw));
    texture.anisotropy = 4;
  };
  map('pine-bark', bark);
  map('pine-needles', pine);
  map('broadleaf', broadleaf);
  map('spring-cherry', cherry);

  const colors = ['#d0ce8a', '#a9c196', '#d8dfb2', '#8da16f', '#f0e5af'];
  const groups = new Map<string, CampusPlant[]>();
  for (const plant of plants) {
    const key = `${plant.style}/${plant.variant % 3}/${Math.floor(plant.x / 96)}/${Math.floor(plant.z / 96)}`;
    const group = groups.get(key);
    if (group) group.push(plant);
    else groups.set(key, [plant]);
  }
  const geometry = new Map<string, ReturnType<typeof branchingMesh>>();
  const place = new THREE.Object3D();
  const tint = new THREE.Color();
  for (const entries of groups.values()) {
    const { style, variant } = entries[0];
    const key = `${style}/${variant % 3}`;
    let model = geometry.get(key);
    if (!model) {
      model = branchingMesh(style, variant % 3);
      keep(model.bark);
      keep(model.foliage);
      geometry.set(key, model);
    }
    const trunk = keep(new THREE.InstancedMesh(model.bark, bark, entries.length));
    const leaves = keep(new THREE.InstancedMesh(model.foliage, style === 'pine' ? pine : style === 'cherry' ? cherry : broadleaf, entries.length));
    entries.forEach(({ x, z, base, scale, variant }, i) => {
      place.position.set(x, base ?? campusHeight(x, z) - .19, z);
      place.rotation.y = variant * 1.31;
      const spread = style === 'shrub' ? scale * 1.7 : scale;
      place.scale.set(spread, scale, spread * (.88 + (variant % 7) * .035));
      place.updateMatrix();
      trunk.setMatrixAt(i, place.matrix);
      leaves.setMatrixAt(i, place.matrix);
      leaves.setColorAt(i, tint.set(style === 'cherry' ? '#f0d3dc' : colors[variant % colors.length]));
    });
    trunk.castShadow = trunk.receiveShadow = true;
    leaves.castShadow = leaves.receiveShadow = true;
    trunk.computeBoundingSphere();
    leaves.computeBoundingSphere();
    root.add(trunk, leaves);
  }
}
