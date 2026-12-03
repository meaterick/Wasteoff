import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import atlasUrl from '../assets/package-labels.webp';
import { departments, type Destination, type Item } from '../catalog';
import { makeAvatar } from './avatar';
import { loadHumans, type Human, type HumanKit } from './human';
import { counter, fixtures, house, houseFurniture, props, room, S } from './layout';
import { canvasMap, labelMap, priceMap, signMap, type ShelfTag } from './textures';

export type Target = { type: 'item'; sku: string } | { type: 'area'; id: Destination };
export type OtherShopper = { id: number; x: number; z: number; yaw: number };
type P = [number, number, number];
type Stocked = { meshes: THREE.InstancedMesh[]; shown: number };
const floorWidth = room.right - room.left;
const floorDepth = room.front - room.rear;
const MAX_OTHERS = 16;

export function buildWorld(scene: THREE.Scene, items: Item[], onTexturesReady: () => void) {
  const resources = new Set<{ dispose(): void }>();
  const keep = <T extends { dispose(): void }>(resource: T): T => { resources.add(resource); return resource; };
  const coat = (color: string, options: THREE.MeshStandardMaterialParameters = {}) =>
    keep(new THREE.MeshStandardMaterial({ color, roughness: 0.66, ...options }));
  // 간판·가격표·라벨처럼 면 바로 앞에 붙는 것은 깊이를 살짝 당겨 깜빡임(겹친 면 싸움)을 막습니다.
  const flat = (options: THREE.MeshBasicMaterialParameters) => keep(new THREE.MeshBasicMaterial({ toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, ...options }));
  const loader = new THREE.TextureLoader();
  const sources = new Map<string, Promise<Record<'diff' | 'nor_gl' | 'arm', THREE.Texture>>>();
  const walls = coat('#e9e9df');
  const trim = coat('#dedfd4', { roughness: 0.49 });
  const black = coat('#272f2e');
  const pine = coat('#264b3c', { roughness: 0.5 });
  const green = coat('#66816c');
  const steel = pbr('metal_plate', 1, 1, { tint: '#d4dbd8', metalness: 0.85, roughness: 0.4, envMapIntensity: 1.2, normal: .4, detailOnly: true });
  const shades = coat('#a9b3a5');
  const lateShelf = coat('#bd8747', { roughness: 0.51 });
  const shelfWhite = coat('#e4e8dc', { roughness: 0.45 });
  const light = coat('#fafaf0', { emissive: '#fff7e3', emissiveIntensity: 0.82 });
  const glass = keep(new THREE.MeshPhysicalMaterial({
    color: '#b8d4d1', metalness: 0.18, roughness: 0.12, transparent: true, opacity: 0.18, depthWrite: false, clearcoat: 0.7,
  }));
  const targets: THREE.Mesh[] = [];
  const stocks = new Map<string, Stocked>();
  const tags = new Map<string, { item: Item; materials: THREE.MeshBasicMaterial[]; key: string; map: THREE.Texture }>();
  const hitMat = flat({ visible: false });

  function put(geometry: THREE.BufferGeometry, material: THREE.Material, position: P, parent: THREE.Object3D = scene) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    parent.add(mesh);
    return mesh;
  }

  function box(w: number, h: number, d: number, material: THREE.Material, position: P,
    parent: THREE.Object3D = scene, radius = 0, cast = true) {
    const geometry = radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d);
    const mesh = put(keep(geometry), material, position, parent);
    mesh.castShadow = cast && !material.transparent;
    mesh.receiveShadow = !material.transparent;
    return mesh;
  }

  function panel(w: number, h: number, material: THREE.Material, position: P, parent: THREE.Object3D = scene) {
    return put(keep(new THREE.PlaneGeometry(w, h)), material, position, parent);
  }

  function horizontal(w: number, d: number, material: THREE.Material, position: P) {
    const mesh = panel(w, d, material, position);
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  function sign(title: string, subtitle: string, w: number, h: number, position: P,
    parent: THREE.Object3D = scene, bg = '#234538', fg = '#f1f4e7') {
    return panel(w, h, flat({ map: keep(signMap(title, subtitle, bg, fg, w / h)) }), position, parent);
  }

  function fixtureTarget(w: number, h: number, d: number, y: number, z: number, target: Target,
    parent: THREE.Object3D, x = 0) {
    const hit = box(w, h, d, hitMat, [x, y, z], parent, 0, false);
    hit.receiveShadow = false;
    hit.userData.target = target;
    targets.push(hit);
  }

  // 실사 재질(Poly Haven CC0, 1k): 색·노멀·AO/거칠기/금속(arm) 맵. 불러오는 동안은 단색으로 보입니다.
  function source(id: string) {
    if (!sources.has(id)) {
      const load = (kind: 'diff' | 'nor_gl' | 'arm') => new Promise<THREE.Texture>(resolve => {
        const texture = keep(loader.load(`/textures/${id}_${kind}.webp`, () => resolve(texture), undefined, () => resolve(texture)));
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = 8;
        if (kind === 'diff') texture.colorSpace = THREE.SRGBColorSpace;
      });
      sources.set(id, Promise.all([load('diff'), load('nor_gl'), load('arm')]).then(([diff, nor_gl, arm]) => ({ diff, nor_gl, arm })));
    }
    return sources.get(id)!;
  }
  /** boost: 스캔 색이 어두울 때 밝히는 배율, detailOnly: 색은 쓰지 않고 요철·거칠기만 씁니다. */
  function pbr(id: string, u: number, v: number, options: THREE.MeshStandardMaterialParameters & { tint?: string; normal?: number; boost?: number; detailOnly?: boolean } = {}) {
    const { tint = '#ffffff', normal = 1, boost = 1, detailOnly = false, ...rest } = options;
    const material = keep(new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0, ...rest }));
    material.color.multiplyScalar(boost);
    void source(id).then(maps => {
      const repeat = (texture: THREE.Texture) => {
        const copy = keep(texture.clone());
        copy.repeat.set(u, v);
        copy.needsUpdate = true;
        return copy;
      };
      if (!detailOnly) material.map = repeat(maps.diff);
      material.normalMap = repeat(maps.nor_gl);
      material.normalScale.set(normal, normal);
      const arm = repeat(maps.arm);
      material.aoMap = arm;
      material.aoMapIntensity = .6;
      material.roughnessMap = arm;
      material.metalnessMap = rest.metalness ? arm : null;
      material.needsUpdate = true;
      onTexturesReady();
    });
    return material;
  }
  function surface(kind: 'porcelain' | 'pavement' | 'asphalt', u: number, v: number) {
    if (kind === 'porcelain') return pbr('long_white_tiles', u / 3.2, v / 3.2, { tint: '#f4f2ec', roughness: .55, envMapIntensity: 1.3, normal: .8 });
    if (kind === 'pavement') return pbr('concrete_tiles', u / 2.2, v / 2.2, { roughness: 1 });
    return pbr('asphalt_02', u / 1.6, v / 1.6, { tint: '#8d9096' });
  }

  const zc = (room.rear + room.front) / 2;
  const top = room.ceiling;
  horizontal(floorWidth, floorDepth, surface('porcelain', floorWidth / 1.1, floorDepth / 1.1), [0, 0, zc]);
  horizontal(floorWidth + 4.5, 3.75, surface('pavement', 16 * S, 2.9), [0, -0.041, room.front + 1.8]);
  horizontal(54 * S, 28, surface('asphalt', 27 * S, 14), [0, -0.15, room.front + 15.25]);
  box(floorWidth + 10, 0.12, 0.32, trim, [0, -0.092, room.front + 3.75], scene, 0.02);
  const plasterBack = pbr('white_plaster_02', (floorWidth + .26) / 2.4, top / 2.4, { tint: '#f2f0e8', normal: .6, boost: 1.75 });
  const plasterSide = pbr('white_plaster_02', (floorDepth + .08) / 2.4, top / 2.4, { tint: '#f2f0e8', normal: .6, boost: 1.75 });
  box(floorWidth + 0.26, top, 0.18, plasterBack, [0, top / 2, room.rear - 0.03]);
  for (const x of [room.left - .06, room.right + .06]) {
    box(0.19, top, floorDepth + 0.08, plasterSide, [x, top / 2, zc]);
    box(0.054, 0.20, floorDepth, pine, [x < 0 ? x + 0.116 : x - 0.116, .14, zc]);
    box(0.041, 0.09, floorDepth, green, [x < 0 ? x + 0.108 : x - 0.108, top - .56, zc]);
  }
  box(floorWidth, .11, floorDepth + .24, pbr('ceiling_interior', floorWidth / 3, floorDepth / 3, { tint: '#fbfaf4', emissive: '#d9d7c9', emissiveIntensity: .12, normal: .5, boost: 2.0 }), [0, top + 0.045, zc], scene, 0, false);
  // 천장 격자와 조명: 매장 크기에 맞춰 일정 간격으로 놓습니다.
  for (let x = Math.ceil(room.left / 1.45) * 1.45; x < room.right; x += 1.45) box(.018, .022, floorDepth, shades, [x, top - .012, zc], scene, 0, false);
  for (let z = Math.ceil(room.rear / 1.45) * 1.45; z < room.front; z += 1.45) box(floorWidth, .023, .016, shades, [0, top - .012, z], scene, 0, false);
  const lampXs: number[] = [];
  const lampZs: number[] = [];
  for (let x = room.left + 2.2; x <= room.right - 2.1; x += 3.05) lampXs.push(x);
  for (let z = room.rear + 2.0; z <= room.front - 1.6; z += 3.1) lampZs.push(z);
  for (const x of lampXs) for (const z of lampZs) {
    box(0.66, .055, 1.30, trim, [x, top - .063, z], scene, 0.018, false);
    box(0.585, .028, 1.23, light, [x, top - .104, z], scene, 0.012, false);
  }
  for (const z of [zc - 2.95 * S, zc + 2.95 * S]) {
    box(0.95, .055, .95, trim, [0, top - .07, z], scene, .022, false);
    for (let j = -3; j <= 3; j++) box(.71, .014, .015, shades, [0, top - .106, z + j * .089], scene, 0, false);
  }

  box(floorWidth, .14, .07, pine, [0, 2.64, room.rear + .115]);
  box(floorWidth, .067, .07, lateShelf, [0, 2.53, room.rear + .116]);
  sign('WASTEOFF MART', '가상 실험 매장  ·  FRESH DAILY', 4.35 * 1.2, .65 * 1.2, [fixtures.fresh.x, 3.1, room.rear + .124], scene, '#e8ede1', '#214a3a');
  sign('DAIRY & DRINKS', '우유·음료', 3.30 * 1.2, .63 * 1.2, [fixtures.drinks.x, 3.1, room.rear + .124], scene, '#e8ede1', '#214a3a');

  // 앞쪽 유리벽, 가운데 자동문, 간판
  const door = new THREE.Group();
  door.position.z = room.front;
  scene.add(door);
  const glazing = room.right - 1.1;
  for (const side of [-1, 1]) {
    const x = side * (1.1 + glazing / 2);
    box(glazing, top - .82, .047, glass, [x, (top - .82) / 2 + .14, 0], door);
    box(glazing, .13, .17, pine, [x, .15, 0], door);
    box(glazing, .076, .122, pine, [x, 1.115, 0], door);
    box(glazing, .12, .16, pine, [x, top - .65, 0], door);
  }
  for (let x = 1.1; x <= room.right + .01; x += glazing / Math.max(1, Math.round(glazing / 1.8))) {
    for (const side of [-1, 1]) box(.086, top - .7, .15, pine, [side * x, (top - .7) / 2 + .02, 0], door, .014);
  }
  box(floorWidth + .2, .53, .27, pine, [0, top - .3, .035], door, .02, false);
  box(floorWidth + .22, .064, .284, lateShelf, [0, top - .57, .04], door, 0, false);
  sign('WASTEOFF MART', '24 HOURS', 3.39 * 1.3, .46 * 1.3, [-.55, top - .29, .177], door, '#2a4c3e', '#e5f3d9');
  box(2.10, .042, .53, steel, [0, .012, .025], door, 0, false);
  box(.30, .070, .11, black, [0, 2.65, -.12], door, .017, false);
  const sliding = [-1, 1].map(side => {
    const pane = new THREE.Group();
    pane.position.set(side * .535, 0, .046);
    door.add(pane);
    box(1.04, 2.30, .021, glass, [0, 1.23, 0], pane, 0, false);
    for (const x of [-.511, .511]) box(.027, 2.32, .061, steel, [x, 1.23, 0], pane, .008, false);
    for (const y of [.079, 2.391]) box(1.049, .043, .061, steel, [0, y, 0], pane, .009, false);
    box(1.026, .067, .028, green, [0, 1.167, .019], pane, .004, false);
    return pane;
  });
  const mat = flat({ map: keep(signMap('WELCOME', 'WASTEOFF CAMPUS', '#2a3b33', '#c7d2b7', 2.9)) });
  horizontal(2.5, .86, mat, [0, .006, room.front - .73]);

  const night = ['#1b2632', '#232b37', '#2d3342'].map(color => coat(color, { roughness: .91 }));
  const windowLight = coat('#d3b17a', { emissive: '#d99864', emissiveIntensity: .42 });
  const street = room.front + 11.15;
  for (let i = 0; i < 16; i++) {
    const x = i * 3.53 - 28;
    if (Math.abs(x) < house.right + 1.9) continue; // 가운데는 참가자의 집
    const h = 3.4 + (i * 17 % 7) * .69;
    box(3.04, h, 2.3, night[i % 3], [x, h / 2 - .10, street], scene, 0, false);
    for (let oy = 1.1; oy < h - .15; oy += .81) for (let ox = -1.05; ox <= 1.1; ox += .66) {
      if (Math.floor((ox + 3) * 10 + oy * 17 + i * 5) % 3) box(.32, .35, .02, windowLight, [x + ox, oy, street - 1.16], scene, .01, false);
    }
  }
  for (let i = -7; i <= 7; i++) box(1.0, .006, .08, coat('#c9ab70'), [i * 2.66, -.136, room.front + 6], scene, 0, false);

  // 길 건너편 인도와 횡단보도(집 ↔ 마트)
  horizontal(floorWidth + 4.5, house.front - (room.front + 8.0), surface('pavement', 16 * S, 1.6), [0, -0.041, (room.front + 8.0 + house.front) / 2]);
  box(floorWidth + 10, 0.12, 0.32, trim, [0, -0.092, room.front + 8.0], scene, 0.02);
  const zebra = coat('#e9ebe4', { roughness: .8 });
  for (let z = room.front + 4.15; z < room.front + 7.8; z += .62) box(2.4, .012, .34, zebra, [0, -.13, z], scene, 0, false);

  // 참가자의 집: 길 쪽 벽 가운데 문, 안에는 소파·탁자·부엌·냉장고·신발장
  const hw = house.right - house.left;
  const hd = house.back - house.front;
  const hz = (house.front + house.back) / 2;
  const plaster = coat('#efe6d6', { roughness: .9 });
  const outer = coat('#c9b79a', { roughness: .85 });
  const floorWood = coat('#a07850', { roughness: .62 });
  const darkWood = coat('#5b4330', { roughness: .6 });
  const fabric = coat('#5f7d8c', { roughness: .95 });
  const white = coat('#f3f3ef', { roughness: .5 });
  const lamp = coat('#fff4dc', { emissive: '#ffe9c2', emissiveIntensity: 1.1 });
  horizontal(hw, hd, floorWood, [0, .004, hz]);
  box(hw + .3, .14, hd + .3, outer, [0, house.height + .07, hz], scene, 0, false); // 지붕
  box(hw + .7, .1, .5, darkWood, [0, house.height - .1, house.front - .25], scene, 0, false); // 처마
  // 바깥은 베이지, 안쪽은 밝은 벽지(얇은 판을 안쪽에 덧댐)
  for (const [x, z, w, d] of [[house.left, hz + .06, .2, hd - .12], [house.right, hz + .06, .2, hd - .12], [0, house.back, hw - .2, .2]] as const) box(w, house.height, d, outer, [x, house.height / 2, z], scene, 0, false);
  box(.02, house.height - .02, hd - .24, plaster, [house.left + .125, house.height / 2, hz], scene, 0, false);
  box(.02, house.height - .02, hd - .24, plaster, [house.right - .125, house.height / 2, hz], scene, 0, false);
  box(hw - .24, house.height - .02, .02, plaster, [0, house.height / 2, house.back - .125], scene, 0, false);
  const side = house.right - house.door;
  for (const sign of [-1, 1]) {
    const x = sign * (house.door + side / 2);
    box(side, house.height, .22, outer, [x, house.height / 2, house.front], scene, 0, false);
    box(side - .04, house.height - .02, .02, plaster, [x, house.height / 2, house.front + .13], scene, 0, false);
    box(1.3, .9, .04, lamp, [sign * 2.2, 1.55, house.front - .12], scene, 0, false); // 불 켜진 창
    box(1.42, .06, .1, darkWood, [sign * 2.2, 1.07, house.front - .14], scene, 0, false);
  }
  box(house.door * 2, house.height - 2.15, .22, outer, [0, (house.height + 2.15) / 2, house.front], scene, 0, false); // 문 위
  for (const x of [-house.door, house.door]) box(.08, 2.15, .26, darkWood, [x, 1.075, house.front], scene, 0, false);
  box(.06, 2.1, house.door * 2 - .1, darkWood, [-house.door + .05, 1.05, house.front + .62], scene, 0, false); // 안으로 열린 문
  horizontal(1.1, .6, fabric, [0, .008, house.front - .5]); // 현관 매트
  sign('우리 집', 'HOME · 101', 1.1, .32, [1.05, 2.35, house.front - .12], scene, '#3d2f24', '#f4e6cf');
  box(.6, .04, .6, lamp, [0, house.height - .03, hz], scene, 0, false); // 천장 등
  box(.5, .04, .5, lamp, [0, house.height - .03, house.back - 1.3], scene, 0, false);
  const homeLight = new THREE.PointLight('#ffdcae', 7, 9, 1.6);
  homeLight.position.set(0, house.height - .3, hz);
  scene.add(homeLight);
  for (const item of houseFurniture) {
    if (item.kind === 'sofa') {
      box(item.width, .42, item.depth, fabric, [item.x, .21, item.z], scene, .06);
      box(.22, .8, item.depth, fabric, [item.x - item.width / 2 + .11, .4, item.z], scene, .06);
      for (const dz of [-1, 1]) box(item.width, .58, .2, fabric, [item.x, .29, item.z + dz * (item.depth / 2 - .1)], scene, .05);
    } else if (item.kind === 'table') {
      box(item.width, .05, item.depth, floorWood, [item.x, item.height, item.z], scene, .01);
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) box(.05, item.height, .05, darkWood, [item.x + dx * (item.width / 2 - .06), item.height / 2, item.z + dz * (item.depth / 2 - .06)]);
      horizontal(1.8, 2.2, coat('#b9a58c', { roughness: 1 }), [item.x - .5, .006, item.z]);
    } else if (item.kind === 'kitchen') {
      box(item.width, item.height - .04, item.depth, white, [item.x, (item.height - .04) / 2, item.z], scene, .01);
      box(item.width + .04, .04, item.depth + .04, darkWood, [item.x, item.height - .02, item.z], scene, .01);
      box(.4, .02, .5, coat('#9aa3a8', { metalness: .6, roughness: .35 }), [item.x, item.height + .005, item.z - .5], scene, 0, false);
      box(.1, .55, item.depth, white, [item.x + .28, 1.75, item.z], scene, 0, false); // 위 수납장
    } else if (item.kind === 'fridge') {
      box(item.width, item.height, item.depth, coat('#d9dde0', { metalness: .3, roughness: .35 }), [item.x, item.height / 2, item.z], scene, .03);
      box(.03, .5, .04, darkWood, [item.x - item.width / 2 - .01, 1.2, item.z + .2], scene, 0, false);
    } else if (item.kind === 'shoes') {
      box(item.width, item.height, item.depth, floorWood, [item.x, item.height / 2, item.z], scene, .02);
    }
  }

  const atlas = keep(new THREE.TextureLoader().load(atlasUrl, onTexturesReady, undefined, onTexturesReady));
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  const packageMaps = new Map<number, THREE.Texture>();
  function mapFor(item: Item) {
    if (item.art < 0) return keep(labelMap(item));
    const existing = packageMaps.get(item.art);
    if (existing) return existing;
    const texture = keep(atlas.clone());
    texture.repeat.set(.2475, .3298);
    texture.offset.set(item.art % 4 / 4 + .00125, (2 - Math.floor(item.art / 4)) / 3 + .0017);
    texture.needsUpdate = true;
    packageMaps.set(item.art, texture);
    return texture;
  }

  const sizeFor: Record<Item['form'], P> = {
    tray: [.37, .067, .244], wedge: [.186, .171, .105], roll: [.278, .068, .10], cup: [.128, .137, .128],
    bag: [.184, .237, .057], bar: [.143, .060, .092], bottle: [.076, .27, .076], can: [.073, .144, .073], carton: [.083, .185, .068],
  };

  function stock(item: Item, group: THREE.Group, shelfPositions: P[], stand: boolean) {
    const [w, h, d] = sizeFor[item.form];
    const container = coat(item.form === 'tray' ? '#343835' : item.color, { roughness: item.form === 'can' ? .33 : .57 });
    const print = coat('#ffffff', { map: mapFor(item), roughness: .59, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    const parts: [THREE.BufferGeometry, THREE.Material, P, number][] = [];

    // 실제 포장 모양: 병(어깨·목·뚜껑), 캔(위아래 테두리), 컵(위가 넓은 용기와 뚜껑), 우유팩(지붕 모양 윗부분), 과자 봉지(빵빵한 베개 모양)
    const lathe = (points: [number, number][], segments = 12) => keep(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments));
    if (item.form === 'bottle') {
      const r = w / 2;
      parts.push([lathe([[0, -h / 2], [r * .9, -h / 2], [r, -h / 2 + .012], [r, h * .12], [r * .93, h * .2], [r * .55, h * .33], [r * .4, h * .4], [r * .38, h / 2 - .018], [0, h / 2 - .018]]), container, [0, 0, 0], 0]);
      parts.push([keep(new THREE.CylinderGeometry(r * 1.012, r * 1.012, h * .42, 14, 1, true, -.9, 1.8)), print, [0, -h * .1, 0], 0]);
      parts.push([keep(new THREE.CylinderGeometry(r * .42, r * .42, .022, 12)), steel, [0, h / 2 - .007, 0], 0]);
    } else if (item.form === 'can') {
      const r = w / 2;
      parts.push([lathe([[0, -h / 2 + .004], [r * .82, -h / 2], [r * .9, -h / 2 + .006], [r, -h / 2 + .014], [r, h / 2 - .014], [r * .88, h / 2 - .004], [r * .86, h / 2], [r * .8, h / 2 - .006], [0, h / 2 - .006]]), steel, [0, 0, 0], 0]);
      parts.push([keep(new THREE.CylinderGeometry(r * 1.008, r * 1.008, h - .034, 14, 1, true, -1.2, 2.4)), print, [0, 0, 0], 0]);
    } else if (item.form === 'cup') {
      const r = w / 2;
      parts.push([lathe([[0, -h / 2], [r * .74, -h / 2], [r * .78, -h / 2 + .01], [r * .97, h / 2 - .012], [r * 1.04, h / 2 - .006], [r * 1.04, h / 2], [0, h / 2]]), container, [0, 0, 0], 0]);
      parts.push([keep(new THREE.CylinderGeometry(r * .985, r * .8, h * .62, 14, 1, true, -.9, 1.8)), print, [0, -h * .06, 0], 0]);
      parts.push([keep(new THREE.CylinderGeometry(r * 1.02, r * 1.02, .006, 14)), white, [0, h / 2 + .002, 0], 0]);
    } else if (item.form === 'wedge') {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -h / 2);
      shape.lineTo(w / 2, -h / 2);
      shape.lineTo(.013, h / 2);
      shape.quadraticCurveTo(0, h / 2 + .014, -.013, h / 2);
      shape.closePath();
      const face = keep(new THREE.ShapeGeometry(shape));
      const uv = face.getAttribute('uv');
      const p = face.getAttribute('position');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, (p.getY(i) + h / 2) / (h + .02));
      parts.push([keep(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false })), container, [0, 0, -d * .5], 0]);
      parts.push([face, print, [0, 0, d * .5 + .001], 0]);
    } else if (item.form === 'carton') {
      // 우유팩: 몸통 + 지붕(앞뒤로 기운 면) + 위 접합부
      const bodyH = h * .78;
      parts.push([keep(new THREE.BoxGeometry(w, bodyH, d)), container, [0, -h / 2 + bodyH / 2, 0], 0]);
      const roof = new THREE.Shape();
      roof.moveTo(-d / 2, 0); roof.lineTo(d / 2, 0); roof.lineTo(.004, h - bodyH - .012); roof.lineTo(-.004, h - bodyH - .012); roof.closePath();
      const gable = keep(new THREE.ExtrudeGeometry(roof, { depth: w, bevelEnabled: false }));
      gable.rotateY(Math.PI / 2);
      gable.translate(-w / 2, -h / 2 + bodyH, 0);
      parts.push([gable, container, [0, 0, 0], 0]);
      parts.push([keep(new THREE.BoxGeometry(w, .014, .008)), container, [0, h / 2 - .007, 0], 0]);
      parts.push([keep(new THREE.PlaneGeometry(w * .9, bodyH * .9)), print, [0, -h / 2 + bodyH / 2, d / 2 + .001], 0]);
    } else if (item.form === 'bag') {
      // 과자 봉지: 공기가 찬 베개 모양 + 위아래 접착 띠
      parts.push([keep(new RoundedBoxGeometry(w, h - .02, d, 2, Math.min(d * .48, .03))), container, [0, -.004, 0], 0]);
      for (const y of [-h / 2 + .006, h / 2 - .014]) parts.push([keep(new THREE.BoxGeometry(w * .98, .016, d * .35)), container, [0, y, 0], 0]);
      parts.push([keep(new THREE.PlaneGeometry(w * .86, h * .74)), print, [0, -.004, d / 2 + .001], 0]);
    } else {
      const body = keep(new THREE.BoxGeometry(w, h, d));
      parts.push([body, container, [0, 0, 0], 0]);
      if (stand) {
        parts.push([keep(new THREE.PlaneGeometry(w * .91, h * .90)), print, [0, 0, d / 2 + .001], 0]);
      } else {
        parts.push([keep(new THREE.PlaneGeometry(w * .92, d * .93)), print, [0, h / 2 + .001, 0], -Math.PI / 2]);
      }
    }

    const dummy = new THREE.Object3D();
    const meshes = parts.map(([geometry, material, offset, rot]) => {
      const mesh = keep(new THREE.InstancedMesh(geometry, material, shelfPositions.length));
      shelfPositions.forEach(([x, y, z], i) => {
        dummy.position.set(x + offset[0], y + h / 2 + offset[1], z + offset[2]);
        dummy.rotation.set(rot, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    });
    stocks.set(item.sku, { meshes, shown: shelfPositions.length });
  }

  for (const department of departments) {
    const layout = fixtures[department.id];
    const rotated = layout.rotation !== 0;
    const w = rotated ? layout.depth : layout.width;
    const d = rotated ? layout.width : layout.depth;
    const g = new THREE.Group();
    g.rotation.y = layout.rotation;
    g.position.set(layout.x, 0, layout.z);
    scene.add(g);
    const merch = items.filter(item => item.department === department.id);
    if (!merch.length) continue;
    const freezer = department.id === 'freezer';
    const cool = department.id === 'drinks' || department.id === 'fresh' || department.id === 'rescue';
    const late = department.id === 'rescue';
    const frame = late ? lateShelf : pine;
    // 냉동고는 유리 뚜껑(0.98m) 아래 안쪽 바닥에 담고, 선반은 층 간격 안에 들어가는 상품만 올립니다.
    const levels = freezer ? [.6] : cool ? [.29, .71, 1.13, 1.55] : [.26, .58, .90, 1.22];
    const { height } = layout;

    box(w, .17, d, frame, [0, .097, 0], g, .026);
    box(w, height - .18, .078, cool ? shades : shelfWhite, [0, height / 2, -d / 2 + .07], g);
    for (const x of [-w / 2 + .053, w / 2 - .053]) box(.106, height, d, frame, [x, height / 2, 0], g, .024);
    if (freezer) {
      box(w, .76, .09, shelfWhite, [0, .44, d / 2 - .047], g, .024);
      box(w - .13, .059, d - .05, glass, [0, .98, 0], g, .024);
      box(w - .2, .04, d - .14, shelfWhite, [0, .58, 0], g, 0, false); // 냉동고 안쪽 바닥
      box(w - .2, .38, .03, shelfWhite, [0, .78, -d / 2 + .08], g, 0, false); // 안쪽 뒷벽
      const label = sign('FROZEN', '냉동 보관', 1.57, .29, [0, .59, d / 2 + .003], g, '#234538', '#e1f0e6');
      label.renderOrder = 1;
      for (const x of [-w / 4, w / 4]) box(.071, .079, .26, steel, [x, .986, .14], g, .022);
    } else {
      box(w, cool ? .24 : .17, d, frame, [0, height - .09, 0], g, .022);
      sign(department.label, department.name, Math.min(w - .2, 2.8), cool ? .203 : .141,
        [-Math.max(0, (w - 2.98) / 2), height - .084, d / 2 + .006], g,
        late ? '#b5793d' : '#264b3c', '#f4f1dd');
    }
    if (cool) {
      for (let column = 1; column < merch.length; column++) {
        const x = (column / merch.length - .5) * (w - .15);
        box(.048, height - .31, .048, steel, [x, height / 2 - .05, d / 2 - .033], g, .008);
        if (department.id === 'drinks') box(.043, .71, .088, steel, [x + .075, .96, d / 2 + .019], g, .014);
      }
      for (const x of [-w / 2 + .14, w / 2 - .14]) {
        box(.032, height - .43, .039, light, [x, height / 2 - .08, d / 2 - .081], g, 0, false);
      }
    }

    for (const y of freezer ? [] : levels) {
      box(w - .17, .062, d - .087, shelfWhite, [0, y, 0], g, .014);
      box(w - .184, .060, .045, steel, [0, y - .009, d / 2 - .031], g, .01);
      if (cool) box(w - .20, .019, .041, light, [0, y + .026, d / 2 - .085], g, 0, false);
    }

    const bayWidth = (w - .22) / merch.length;
    merch.forEach((item, index) => {
      const center = (index - (merch.length - 1) / 2) * bayWidth;
      const [itemW] = sizeFor[item.form];
      // 칸 폭 안에 들어가는 만큼만 옆으로 놓습니다(이웃 칸·진열대 밖으로 안 나가게).
      const slotsAcross = Math.max(1, Math.floor((bayWidth - .08 + .026) / (itemW + .026)));
      const placements: P[] = [];
      // 위 선반(또는 머리 간판·냉동고 뚜껑) 아래로 들어가는 층에만 놓습니다.
      const ceiling = (y: number) => {
        const above = levels.filter(level => level > y);
        if (above.length) return Math.min(...above) - .031;
        return freezer ? .98 - .03 : height - (cool ? .21 : .175);
      };
      const itemH = sizeFor[item.form][1] + (item.form === 'bottle' || item.form === 'cup' || item.form === 'can' ? .025 : 0);
      const fitting = levels.filter(y => y + .037 + itemH <= ceiling(y) - .008);
      const usable = fitting.length ? fitting : [Math.min(...levels)];
      const levelOrder = [...usable].sort((a, b) => Math.abs(a - 1.11) - Math.abs(b - 1.11));
      const setbacks = freezer || cool ? [.174, .406] : [.165, .321];
      for (const setback of setbacks) {
        for (const y of levelOrder) {
          for (let i = 0; i < slotsAcross; i++) {
            const x = center + (i - (slotsAcross - 1) / 2) * (itemW + .026);
            placements.push([x, y + .037, d / 2 - setback]);
          }
        }
      }
      stock(item, g, placements, item.form !== 'tray' && item.form !== 'roll' && item.form !== 'bar');
      const priceMaterials: THREE.MeshBasicMaterial[] = [];
      const firstMap = keep(priceMap(item));
      // 층마다 같은 가격표라 재질 하나를 나눠 써서(합치기 대상) 그리기 호출을 줄입니다.
      const material = flat({ map: firstMap });
      priceMaterials.push(material);
      for (const y of freezer ? [] : levels) panel(.267, .098, material, [center, y - .015, d / 2 - .004], g);
      if (freezer) panel(.267, .098, material, [center, .3, d / 2 + .004], g);
      tags.set(item.sku, { item, materials: priceMaterials, key: '', map: firstMap });
      fixtureTarget(bayWidth - .085, freezer ? .36 : height - .30, freezer ? d - .1 : .10,
        freezer ? .8 : height / 2 - .025, freezer ? 0 : d / 2 + .013, { type: 'item', sku: item.sku }, g, center);
    });
    if ((department.id === 'snacks' || department.id === 'noodles') && merch[0]) {
      const featured = merch[0];
      const endZ = layout.z + layout.depth / 2;
      box(.786, 1.06, .044, shelfWhite, [layout.x, .80, endZ + .023], scene, .021);
      panel(.74, .74, coat('#ffffff', { map: mapFor(featured) }), [layout.x, .943, endZ + .047]);
      sign('NEW', featured.label, .71, .234, [layout.x, .427, endZ + .047], scene, '#f2eee1', '#2e5540');
      box(.857, .069, .11, steel, [layout.x, 1.389, endZ + .022], scene, .015);
    }
    if (department.id === 'drinks') {
      const frost = keep(new THREE.MeshPhysicalMaterial({
        color: '#a5bfba', roughness: .17, opacity: .104, transparent: true, depthWrite: false,
      }));
      for (let i = 0; i < merch.length; i++) {
        const x = (i - (merch.length - 1) / 2) * bayWidth;
        box(bayWidth - .049, height - .395, .024, frost, [x, 1.073, d / 2 + .017], g, .008, false);
      }
    }
  }

  const notices = [
    { department: 'noodles', x: room.left + .054, z: 1.31 * S, rotation: Math.PI / 2, title: 'HOT MEAL', subtitle: '라면·즉석식품' },
    { department: 'drinks', x: room.right - .054, z: 2.6 * S, rotation: -Math.PI / 2, title: 'COLD & FRESH', subtitle: '우유·음료 코너' },
  ];
  for (const notice of notices) {
    const product = items.find(item => item.department === notice.department && item.art >= 0)
      ?? items.find(item => item.department === notice.department);
    if (!product) continue;
    const group = new THREE.Group();
    group.position.set(notice.x, 2.33, notice.z);
    group.rotation.y = notice.rotation;
    scene.add(group);
    box(.87, .99, .031, black, [0, 0, -.025], group, .013, false);
    panel(.80, .75, coat('#ffffff', { map: mapFor(product) }), [0, .097, 0], group);
    sign(notice.title, notice.subtitle, .80, .198, [0, -.371, .002], group, '#e5e9d8', '#254538');
  }
  const backDoor = new THREE.Group();
  backDoor.position.set(-.20, 0, room.rear + .125);
  scene.add(backDoor);
  box(.90, 2.18, .041, steel, [0, 1.09, 0], backDoor, .01, false);
  box(.80, 2.04, .045, coat('#b1b5ac'), [0, 1.045, .026], backDoor, .014, false);
  box(.119, .035, .081, black, [.239, 1.021, .086], backDoor, .011, false);
  sign('STAFF ONLY', '직원 전용', .60, .175, [0, 1.55, .051], backDoor, '#e9e9e0', '#303d32');

  const wood = coat('#8b745a', { roughness: .7 });
  const counterTop = coat('#555d56', { roughness: .37 });
  const till = new THREE.Group();
  till.position.set(counter.x, 0, counter.z);
  scene.add(till);
  box(counter.width, 1.04, counter.depth, pine, [0, .55, 0], till, .065);
  box(counter.width + .05, .087, counter.depth + .06, counterTop, [0, 1.115, 0], till, .036);
  box(counter.width - .08, .09, .046, steel, [0, .13, -counter.depth / 2 - .001], till, .015);
  for (let i = 0; i < 18; i++) box(.037, .68, .025, wood, [-1.56 + .18 * i, .55, -.531], till, .007);

  const registerSign = sign('CHECKOUT', '계산대  ·  POS', 1.46, .35, [0, .76, -.556], till, '#264b3c', '#e8f4d8');
  registerSign.rotation.y = Math.PI;
  box(.21, .082, .26, black, [.43, 1.196, -.173], till, .026);
  box(.158, .010, .175, coat('#233c36', { emissive: '#427764', emissiveIntensity: .29 }), [.43, 1.241, -.182], till, .016);
  box(.36, .035, .27, steel, [.95, 1.172, -.071], till, .018);
  const scan = coat('#712013', { emissive: '#e84c31', emissiveIntensity: .75 });
  box(.23, .008, .014, scan, [.95, 1.194, -.073], till, .006, false);
  box(.24, .168, .24, black, [-1.22, 1.248, .21], till, .025);
  box(.15, .018, .098, walls, [-1.22, 1.342, .153], till, .004, false);
  fixtureTarget(counter.width, 1.70, counter.depth + .035, .86, 0, { type: 'area', id: 'register' }, till);

  const clerk = makeAvatar(keep, 'clerk');
  clerk.object.position.set(counter.x + .32, 0, counter.z + .89);
  scene.add(clerk.object);

  // Microwave and coffee station, basket stand and seating by the windows.
  const cx = room.left + .71;
  const cz = 3.42 * S;
  box(.78, .91, 2.17, pine, [cx, .46, cz], scene, .04);
  box(.91, .075, 2.26, counterTop, [cx, .95, cz], scene, .025);
  for (const dz of [-.55, .09, .67]) {
    box(.51, .35, .47, steel, [cx - .01, 1.166, cz + dz], scene, .025);
    box(.041, .215, .34, black, [cx + .264, 1.166, cz + dz], scene, .017);
    box(.04, .160, .055, trim, [cx + .294, 1.174, cz + dz - .12], scene, .012);
  }
  const self = sign('셀프 코너', 'HEAT & EAT', 1.73, .39, [room.left + .126, 1.83, cz + .04], scene, '#e9eee0', '#2d513e');
  self.rotation.y = Math.PI / 2;
  const sx = -4.60 * S;
  const sz = room.front - .75;
  box(2.18, .083, .64, wood, [sx, .97, sz], scene, .026);
  for (const dx of [-.88, .90]) box(.09, .94, .08, black, [sx + dx, .47, sz + .01], scene, .012);
  for (const dx of [-.67, .06, .78]) {
    const seat = put(keep(new THREE.CylinderGeometry(.218, .225, .108, 18)), pine, [sx + dx, .56, sz - .12]);
    seat.castShadow = true;
    put(keep(new THREE.CylinderGeometry(.042, .07, .54, 12)), steel, [sx + dx, .28, sz - .12]);
  }
  const bx = room.right - .95;
  const bz = room.front - .64;
  box(.68, .72, .56, pine, [bx, .37, bz], scene, .033);
  for (let i = 0; i < 5; i++) box(.68, .05, .56, i % 2 ? green : pine, [bx, .74 + i * .045, bz], scene, .017);
  const ox = -3.4 * S;
  const oz = room.front + 1.94;
  box(1.7, .07, .40, wood, [ox, .47, oz], scene, .017);
  box(1.7, .19, .065, wood, [ox, .71, oz + .21], scene, .012);
  for (const dx of [-.7, .7]) box(.076, .47, .33, black, [ox + dx, .22, oz]);

  const shadow = keep(canvasMap(64, 64, ctx => {
    const ink = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    ink.addColorStop(0, '#17252890');
    ink.addColorStop(1, '#17252800');
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, 64, 64);
  }));
  const shadowMaterial = flat({ map: shadow, transparent: true, depthWrite: false });
  const playerShadow = horizontal(.88, .85, shadowMaterial, [0, .008, 0]);
  const player = makeAvatar(keep);
  scene.add(player.object);
  const others = Array.from({ length: MAX_OTHERS }, (_, index) => {
    const avatar = makeAvatar(keep, 'other', index);
    avatar.object.visible = false;
    scene.add(avatar.object);
    const mark = horizontal(.8, .78, shadowMaterial, [0, .007, 0]);
    mark.visible = false;
    return { avatar, mark, phase: 0, last: { x: 0, z: 0 } };
  });

  // 움직이지 않는 벽·진열대·조명 등은 재질과 구역(8m 칸)별로 한 덩어리로 합쳐 그리기 호출을 크게 줄입니다.
  mergeStatic(scene, [door, ...sliding, player.object, clerk.object, playerShadow, ...others.flatMap(slot => [slot.avatar.object, slot.mark])], keep);

  // 실사 소품 모델(Poly Haven CC0): 모델마다 한 번 받아 위치마다 복제합니다. 실패해도 매장은 그대로 씁니다.
  const gltf = new GLTFLoader();
  gltf.setMeshoptDecoder(MeshoptDecoder);
  const placed = new THREE.Group();
  scene.add(placed);
  const models = new Map<string, Promise<THREE.Object3D | null>>();
  const modelOf = (name: string) => {
    if (!models.has(name)) {
      models.set(name, gltf.loadAsync(`/models/${name}.glb`).then(result => {
        result.scene.traverse(child => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const material of materials) {
            resources.add(material);
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.add(value);
          }
          resources.add(mesh.geometry);
        });
        return result.scene;
      }).catch(() => null));
    }
    return models.get(name)!;
  };
  // 계산대 위 실물 금전등록기
  void modelOf('CashRegister_01').then(model => {
    if (!model) return;
    const register = model.clone();
    register.position.set(-.6, 1.16, .05);
    register.rotation.y = Math.PI;
    till.add(register);
    onTexturesReady();
  });
  for (const prop of props) {
    void modelOf(prop.model).then(model => {
      if (!model) return;
      const copy = model.clone();
      copy.position.set(prop.x, prop.y ?? 0, prop.z);
      copy.rotation.y = prop.rotation;
      copy.scale.setScalar(prop.scale);
      placed.add(copy);
      onTexturesReady();
    });
  }

  // 실사풍 사람: 불러오면 단순 모델 대신 씁니다(플레이어·직원·다른 참가자).
  const humans: { slot: { object: THREE.Object3D; pose: (phase: number, walking: number, carrying: boolean) => void }; human: Human; wait: number }[] = [];
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const probe = new THREE.Sphere(new THREE.Vector3(), 1.1);
  let kit: HumanKit | null = null;
  const slots = [player, clerk, ...others.map(slot => slot.avatar)];
  void loadHumans().then(loaded => {
    if (!loaded) return;
    kit = loaded;
    slots.forEach((slot, index) => {
      const human = loaded.make(index);
      for (const child of [...slot.object.children]) child.visible = false;
      slot.object.add(human.object);
      slot.pose = (_phase: number, walking: number) => human.setWalking(walking > 0);
      humans.push({ slot, human, wait: 0 });
    });
    onTexturesReady();
  });

  return {
    player,
    /** 사람 동작을 진행합니다. 움직이는 사람이 보이면 true(계속 다시 그리기). */
    animate(dt: number, camera: THREE.Camera) {
      // 화면 밖이거나 멀리 있는 사람은 그리지도, 동작을 계산하지도 않습니다. 먼 사람은 동작을 덜 자주 계산합니다.
      frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      let visible = false;
      for (const entry of humans) {
        const { slot, human } = entry;
        if (!slot.object.visible) continue;
        slot.object.getWorldPosition(probe.center);
        probe.center.y += .9;
        const distance = probe.center.distanceTo(camera.position);
        const shown = distance < 26 && frustum.intersectsSphere(probe);
        human.object.visible = shown;
        if (!shown) { entry.wait = 0; continue; }
        visible = true;
        entry.wait += dt;
        const every = distance > 12 ? 1 / 15 : distance > 6 ? 1 / 30 : 0;
        if (entry.wait >= every) { human.update(entry.wait); entry.wait = 0; }
      }
      return visible;
    },
    playerShadow,
    targets,
    /** 다른 참가자의 위치(같은 마트)를 표시합니다. */
    setOthers(list: OtherShopper[], dt: number) {
      others.forEach((slot, index) => {
        const other = list[index];
        slot.avatar.object.visible = !!other;
        slot.mark.visible = !!other;
        if (!other) return;
        const moved = Math.hypot(other.x - slot.last.x, other.z - slot.last.z) > .01;
        slot.phase += moved ? dt * 8 : 0;
        slot.last = { x: other.x, z: other.z };
        slot.avatar.object.position.set(other.x, 0, other.z);
        slot.avatar.object.rotation.y = -other.yaw;
        slot.avatar.pose(slot.phase, moved ? 1 : 0, false);
        slot.mark.position.set(other.x, .007, other.z);
      });
    },
    /** 가격표에 오늘의 임박 할인·적립 표시를 붙입니다. */
    setTags(next: Record<string, ShelfTag | undefined>) {
      for (const [sku, entry] of tags) {
        const tag = next[sku];
        const key = tag ? `${tag.kind}:${tag.rate}` : '';
        if (key === entry.key) continue;
        entry.key = key;
        const map = keep(priceMap(entry.item, tag));
        for (const material of entry.materials) {
          material.map = map;
          material.needsUpdate = true;
        }
        resources.delete(entry.map);
        entry.map.dispose();
        entry.map = map;
      }
    },
    setDoor(open: number) {
      sliding.forEach((pane, index) => { pane.position.x = (index ? 1 : -1) * (.535 + 1.014 * open); });
    },
    setStock(quantities: Record<string, number>) {
      for (const [sku, { meshes, shown }] of stocks) {
        const count = Math.min(shown, quantities[sku] ?? 0);
        for (const mesh of meshes) {
          if (mesh.count !== count) {
            mesh.count = count;
            mesh.computeBoundingSphere();
          }
        }
      }
    },
    dispose() {
      kit?.dispose();
      resources.forEach(resource => resource.dispose());
    },
  };
}

/**
 * 정적 메시 합치기. 움직이거나(문·사람) 숨김·투명·인스턴스 메시는 그대로 두고,
 * 나머지는 월드 좌표로 옮겨 (재질, 그림자 설정, 8m 칸)마다 하나의 메시로 만듭니다.
 */
function mergeStatic(scene: THREE.Scene, dynamic: THREE.Object3D[], keep: <T extends { dispose(): void }>(resource: T) => T) {
  scene.updateMatrixWorld(true);
  const skip = new Set(dynamic);
  const buckets = new Map<string, { material: THREE.Material; cast: boolean; receive: boolean; parts: THREE.BufferGeometry[] }>();
  const merged: THREE.Mesh[] = [];
  const center = new THREE.Vector3();
  const visit = (object: THREE.Object3D) => {
    if (skip.has(object) || !object.visible) return;
    for (const child of [...object.children]) visit(child);
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const material = mesh.material;
    if (Array.isArray(material) || !material.visible || material.transparent || mesh.userData.target) return;
    const source = mesh.geometry;
    if (!source.getAttribute('position') || !source.getAttribute('normal')) return;
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
    geometry.clearGroups();
    geometry.applyMatrix4(mesh.matrixWorld);
    // 거울상(음수 배율)으로 놓인 메시는 면 방향이 뒤집히므로 삼각형 꼭짓점 순서를 바꿉니다.
    if (mesh.matrixWorld.determinant() < 0) {
      for (const attribute of Object.values(geometry.attributes) as THREE.BufferAttribute[]) {
        const size = attribute.itemSize;
        const array = attribute.array;
        for (let i = 0; i < attribute.count; i += 3) for (let k = 0; k < size; k++) {
          const a = (i + 1) * size + k;
          const b = (i + 2) * size + k;
          const swap = array[a];
          array[a] = array[b];
          array[b] = swap;
        }
      }
    }
    geometry.computeBoundingBox();
    geometry.boundingBox!.getCenter(center);
    const key = `${material.uuid}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${Math.floor(center.x / 8)},${Math.floor(center.z / 8)}`;
    let bucket = buckets.get(key);
    if (!bucket) { bucket = { material, cast: mesh.castShadow, receive: mesh.receiveShadow, parts: [] }; buckets.set(key, bucket); }
    bucket.parts.push(geometry);
    merged.push(mesh);
  };
  visit(scene);
  for (const mesh of merged) mesh.removeFromParent();
  for (const bucket of buckets.values()) {
    const geometry = bucket.parts.length === 1 ? bucket.parts[0] : mergeGeometries(bucket.parts, false);
    if (bucket.parts.length > 1) bucket.parts.forEach(part => part.dispose());
    if (!geometry) continue;
    const mesh = new THREE.Mesh(keep(geometry), bucket.material);
    mesh.castShadow = bucket.cast;
    mesh.receiveShadow = bucket.receive;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
}
