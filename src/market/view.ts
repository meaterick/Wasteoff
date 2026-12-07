import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Destination, Item } from '../catalog';
import { cameraClear, colliders, destinations, fixtures, homePose, room, walk, type Pose } from './layout';
import type { ShelfTag } from './textures';
import { buildWorld, type OtherShopper, type Target } from './world';

export type CameraMode = 'first' | 'third';
/** 그래픽 품질. high: GPU 후처리(앰비언트 오클루전·블룸)와 고해상도 그림자, low: 후처리 없음 */
export type Quality = 'high' | 'medium' | 'low';

/** 기기에 맞는 기본 품질: 터치 기기나 코어가 적은 기기는 낮춥니다. */
export function defaultQuality(): Quality {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  // 휴대폰은 '낮음'으로 시작합니다(렉 방지). PC는 코어 수로 나눕니다. 어느 쪽이든 실제 프레임을 보고 해상도를 자동 조절합니다.
  if (coarse) return 'low';
  return cores >= 8 ? 'high' : 'medium';
}
export type Movement = 'forward' | 'back' | 'left' | 'right';
type Keys = Record<Movement, string[]>;
const moveKeys: Keys = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
};
const navigationKeys = new Set(Object.values(moveKeys).flat().concat('KeyE', 'KeyQ', 'ShiftLeft', 'ShiftRight', 'KeyV', 'Space', 'KeyC', 'ControlLeft'));
const reach = 2.80;
const EYE = 1.63;
const CROUCH_EYE = 1.12;
const interactables = Object.entries(fixtures).map(([id, fixture]) => ({
  id: id as Destination, x: fixture.x, z: fixture.z, width: fixture.width, depth: fixture.depth,
}));

type Options = {
  canvas: HTMLCanvasElement;
  viewport: HTMLElement;
  items: Item[];
  onPose?: (pose: Pose) => void;
  onAim: (target: Target | null) => void;
  onInspect: (target: Target) => void;
  onMode: () => void;
  onLost: () => void;
  /** 상품을 바로 집기(창 없이). front: 앞쪽(먼저 들어온 것), back: 뒤쪽에서 꺼내기 */
  onPick?: (sku: string, where: 'front' | 'back') => void;
  /** 밖에서 걸어 마트 문 안으로 들어왔을 때(그날 첫 방문 처리용) */
  onEnterStore?: () => void;
  quality?: Quality;
};

function targetId(target: Target | null) {
  if (!target) return '';
  return target.type === 'item' ? target.sku : target.id;
}

export function mountWorld({ canvas, viewport, items, onPose, onAim, onInspect, onMode, onLost, onEnterStore, onPick, quality: initialQuality = defaultQuality() }: Options) {
  // 외장·고성능 GPU를 우선 요청하고, 톤 매핑·환경 반사·그림자·후처리를 GPU에서 처리합니다.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = initialQuality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.86;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0f1a24');
  scene.fog = new THREE.Fog('#16222d', 34, 70);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = environment;
  scene.environmentIntensity = 0.32;
  // 실내 매장 HDRI(Poly Haven CC0)로 반사·간접광을 바꿉니다. 받기 전에는 기본 실내 환경을 씁니다.
  new RGBELoader().load('/textures/decor_shop_1k.hdr', hdr => {
    if (disposed) { hdr.dispose(); return; }
    const next = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    environment.dispose();
    environment = next;
    scene.environment = next;
    scene.environmentIntensity = 0.55;
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  });
  scene.add(new THREE.HemisphereLight('#fff6e8', '#8d978c', 0.95));
  const overhead = new THREE.DirectionalLight('#fff4e0', 1.9);
  overhead.position.set(-3, 11, 5);
  overhead.castShadow = true;
  overhead.shadow.mapSize.set(2048, 2048);
  Object.assign(overhead.shadow.camera, { left: -room.right - 1, right: room.right + 1, top: room.front + 1, bottom: room.rear - 1, near: .50, far: 32 });
  overhead.shadow.normalBias = .021;
  overhead.shadow.bias = -.00030;
  overhead.shadow.radius = 2;
  scene.add(overhead);
  const fill = new THREE.DirectionalLight('#c6dce2', .48);
  fill.position.set(4, 3.3, -6);
  scene.add(fill);

  let dirty = true;
  // 텍스처·모델이 들어오면 다시 그리고, 그림자도 새로 굽습니다.
  const world = buildWorld(scene, items, () => { dirty = true; renderer.shadowMap.needsUpdate = true; });
  let others: (OtherShopper & { shownX: number; shownZ: number; shownYaw: number })[] = [];
  let lastPose = { x: NaN, z: NaN, yaw: NaN, at: 0 };
  // 가까운 면을 너무 작게 잡으면 먼 곳의 겹친 면이 깜빡여서 0.1m로 둡니다(장바구니는 0.5m 앞).
  const camera = new THREE.PerspectiveCamera(66, 1, .1, 75);
  scene.add(camera);

  // 1인칭 손에 든 장바구니(FPS 게임의 무기 자리). 담은 개수만큼 상자가 쌓이고, 걸으면 흔들립니다.
  const basket = new THREE.Group();
  const basketMaterials: THREE.Material[] = [];
  const basketGeometries: THREE.BufferGeometry[] = [];
  const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: .45, ...extra });
    basketMaterials.push(material);
    return material;
  };
  const geo = <T extends THREE.BufferGeometry>(geometry: T) => { basketGeometries.push(geometry); return geometry; };
  const red = mat('#c8372d', { roughness: .38 });
  const grip = mat('#2a2d31', { roughness: .7 });
  const skin = mat('#c99474', { roughness: .62 });
  const sleeve = mat('#3f5163', { roughness: .8 });
  for (const [w, h, d, x, y, z] of [[.42, .02, .28, 0, -.12, 0], [.42, .16, .015, 0, -.045, .14], [.42, .16, .015, 0, -.045, -.14], [.015, .16, .28, .21, -.045, 0], [.015, .16, .28, -.21, -.045, 0]] as const) {
    const part = new THREE.Mesh(geo(new THREE.BoxGeometry(w, h, d)), red);
    part.position.set(x, y, z);
    basket.add(part);
  }
  for (let i = -3; i <= 3; i++) {
    const slot = new THREE.Mesh(geo(new THREE.BoxGeometry(.012, .1, .017)), grip);
    slot.position.set(i * .055, -.05, -.142);
    basket.add(slot);
  }
  const handle = new THREE.Mesh(geo(new THREE.TorusGeometry(.13, .012, 8, 24, Math.PI)), grip);
  handle.position.set(0, .03, 0);
  basket.add(handle);
  const hand = new THREE.Mesh(geo(new THREE.SphereGeometry(.032, 16, 12)), skin);
  hand.scale.set(1.25, .75, 1.5);
  hand.position.set(.03, .155, .0);
  basket.add(hand);
  const arm = new THREE.Mesh(geo(new THREE.CylinderGeometry(.032, .04, .42, 12)), sleeve);
  arm.rotation.set(-1.25, 0, -.2);
  arm.position.set(.07, .2, .22);
  basket.add(arm);
  const goods = Array.from({ length: 8 }, (_, index) => {
    const colors = ['#e3c35a', '#5b8fd4', '#e8e4da', '#d65f4b', '#6aa56b', '#b884c9', '#f0a04b', '#7fb6c2'];
    const item = new THREE.Mesh(geo(new THREE.BoxGeometry(.11, .09 + (index % 3) * .02, .075)), mat(colors[index]));
    item.position.set(-.13 + (index % 4) * .085, -.06 + Math.floor(index / 4) * .07, (index % 2 ? .05 : -.04));
    item.rotation.y = (index % 3 - 1) * .25;
    item.visible = false;
    basket.add(item);
    return item;
  });
  basket.scale.setScalar(.7);
  camera.add(basket);
  let basketCount = 0;

  // 후처리: 앰비언트 오클루전(구석·진열대 사이 그늘)과 조명 번짐. 품질에 따라 켜고 끕니다.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: initialQuality === 'high' ? 4 : 2 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12 });
  ao.blendIntensity = 0.85;
  composer.addPass(ao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let quality: Quality = initialQuality;
  // 동적 해상도: 프레임이 늦어지면 렌더 해상도를 낮추고, 여유가 생기면 다시 올립니다(렉 방지).
  let scale = 1;
  let aoAuto = true;
  const maxRatio = () => Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1.25);
  const minScale = () => quality === 'low' ? .55 : .5;
  function applyRatio() {
    const ratio = Math.max(.5, maxRatio() * scale);
    if (Math.abs(renderer.getPixelRatio() - ratio) < .01) return;
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
    resize();
  }
  function applyQuality() {
    scale = 1;
    aoAuto = true;
    applyRatio();
    ao.enabled = quality === 'high';
    bloom.enabled = quality !== 'low';
    const size = quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 1024;
    if (overhead.shadow.mapSize.x !== size) {
      overhead.shadow.mapSize.set(size, size);
      overhead.shadow.map?.dispose();
      overhead.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  const position: Pose = { ...destinations.entrance };
  const ray = new THREE.Raycaster();
  const cursor = new THREE.Vector2();
  const blockedSpace = colliders.map(rectangle => new THREE.Box3(
    new THREE.Vector3(rectangle.x - rectangle.width / 2, 0, rectangle.z - rectangle.depth / 2),
    new THREE.Vector3(rectangle.x + rectangle.width / 2, rectangle.height, rectangle.z + rectangle.depth / 2),
  ));
  const hitPoint = new THREE.Vector3();
  const keys = new Set<string>();
  const touch = new Set<Movement>();
  let mode: CameraMode = 'first';
  let pitch = -.052;
  // FPS식 이동: 속도는 가속·감속으로 부드럽게, 점프·앉기·달리기·걸을 때 시야 흔들림
  const velocity = { x: 0, z: 0 };
  let height = 0;
  let vertical = 0;
  let eye = EYE;
  let fovKick = 0;
  let paused = false;
  let carrying = false;
  let doorOpen = 1;
  let movingLast = false;
  let phase = 0;
  let last = 0;
  let animation = 0;
  let aimed: Target | null = null;
  let disposed = false;
  let drag: { id: number; x: number; y: number; distance: number } | undefined;

  let sensitivity = .0022;
  // 터치 조작 설정(메뉴에서 바꿈): 감도 배수, 좌우·상하 반전
  let touchSettings = { sensitivity: 1, invertX: false, invertY: false };
  // 화면 조이스틱 입력(-1~1, 위가 -y)
  const stick = { x: 0, y: 0 };
  const has = (direction: Movement) => touch.has(direction) || moveKeys[direction].some(key => keys.has(key));

  function projectCamera() {
    const fx = Math.sin(position.yaw);
    const fz = -Math.cos(position.yaw);
    const pitchCos = Math.cos(pitch);
    const speed = Math.hypot(velocity.x, velocity.z);
    const bob = height > 0 ? 0 : Math.sin(phase) * .028 * Math.min(1, speed / 2.6);
    const view = eye + height + bob;
    if (mode === 'first') {
      camera.position.set(position.x, view, position.z);
      camera.lookAt(position.x + fx * pitchCos, view + Math.sin(pitch), position.z + fz * pitchCos);
      camera.rotateZ(Math.cos(phase * .5) * .006 * Math.min(1, speed / 2.6));
      const sway = Math.min(1, speed / 2.6);
      basket.position.set(.36 + Math.cos(phase * .5) * .012 * sway, -.47 + Math.abs(Math.sin(phase)) * .018 * sway - (eye < EYE - .1 ? .04 : 0), -.7);
      basket.rotation.set(.18, -.32 + Math.cos(phase * .5) * .03 * sway, 0);
    } else {
      const camY = 2.40;
      const shoulderX = -fz * .34;
      const shoulderZ = fx * .34;
      let distance = .53;
      for (let candidate = .64; candidate <= 2.64; candidate += .14) {
        const x = position.x - fx * candidate + shoulderX;
        const z = position.z - fz * candidate + shoulderZ;
        if (!cameraClear(x, z, camY) || (position.z < room.front - .3 && z > room.front - .15)) break;
        distance = candidate;
      }
      camera.position.set(position.x - fx * distance + shoulderX, camY, position.z - fz * distance + shoulderZ);
      camera.lookAt(position.x + fx * 1.4, EYE + Math.sin(pitch) * 3.8 - .16, position.z + fz * 1.4);
    }
    camera.updateMatrixWorld();
  }

  function hitAt(x: number, y: number) {
    cursor.set(x, y);
    ray.setFromCamera(cursor, camera);
    for (const hit of ray.intersectObjects(world.targets, false)) {
      if (Math.hypot(hit.point.x - position.x, hit.point.z - position.z) > reach) continue;
      const target = hit.object.userData.target as Target;
      if (blockedSpace.some(box => ray.ray.intersectBox(box, hitPoint)
        && hitPoint.distanceTo(ray.ray.origin) + 0.11 < hit.distance)) continue;
      return target;
    }
    return null;
  }

  function nearby(): Target | null {
    const register = destinations.register;
    if (Math.hypot(position.x - register.x, position.z - register.z) < 1.12) return { type: 'area', id: 'register' };
    const fx = Math.sin(position.yaw);
    const fz = -Math.cos(position.yaw);
    let candidate: Destination | undefined;
    let nearest = 1.37;
    for (const area of interactables) {
      const dx = area.x - position.x;
      const dz = area.z - position.z;
      if (dx * fx + dz * fz < .12) continue;
      const range = Math.hypot(Math.max(0, Math.abs(dx) - area.width / 2), Math.max(0, Math.abs(dz) - area.depth / 2));
      if (range < nearest) {
        nearest = range;
        candidate = area.id;
      }
    }
    return candidate ? { type: 'area', id: candidate } : null;
  }

  function choose(target = aimed, where: 'front' | 'back' = 'front') {
    if (paused || !target) return;
    // 상품은 창을 띄우지 않고 바로 집습니다(마우스 잠금·이동 유지).
    if (target.type === 'item') { onPick?.(target.sku, where); return; }
    if (target.id !== 'register') return;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    keys.clear();
    touch.clear();
    onInspect(target);
  }

  function resize() {
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    camera.aspect = aspect;
    baseFov = aspect < .92 ? 76 : 66;
    camera.fov = baseFov + fovKick;
    dirty = true;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    ao.setSize(width, height);
  }
  let baseFov = 66;
  applyQuality();
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  resize();

  // 연속으로 그린 프레임 간격의 평균(초). 1초마다 보고 해상도를 조절합니다.
  let average = 1 / 60;
  let renderedLast = false;
  let checkAt = 0;
  let calm = 0;
  let slow = 0;
  function adapt(time: number, gap: number) {
    if (renderedLast && gap > 0 && gap < .25) average += (gap - average) * .1;
    if (time < checkAt) return;
    checkAt = time + 1000;
    // 해상도를 자주 바꾸면 화면이 깜빡이므로, 2초 연속 느릴 때만 낮추고 8초 연속 여유로울 때만 올립니다.
    if (average > 1 / 40) {
      calm = 0;
      if (++slow < 2) return;
      slow = 0;
      if (quality === 'high' && ao.enabled && aoAuto) { ao.enabled = false; aoAuto = false; average = 1 / 50; return; }
      if (scale > minScale()) { scale = Math.max(minScale(), scale - .15); applyRatio(); average = 1 / 50; }
    } else if (average < 1 / 57 && scale < 1) {
      slow = 0;
      if (++calm >= 8) { calm = 0; scale = Math.min(1, scale + .1); applyRatio(); }
    } else { calm = 0; slow = 0; }
  }

  let aimAt = 0;
  let aimPose = '';
  function frame(time: number) {
    if (disposed) return;
    animation = requestAnimationFrame(frame);
    const gap = (time - (last || time)) / 1000;
    const dt = Math.min(gap, .04);
    last = time;
    if (!viewport.clientWidth || document.hidden) { renderedLast = false; return; }
    adapt(time, gap);

    // 조이스틱(아날로그)이 움직이면 그 방향·세기를 쓰고, 아니면 키보드·방향 버튼(디지털)을 씁니다.
    const analog = !paused && Math.hypot(stick.x, stick.y) > .12;
    const forward = paused ? 0 : analog ? -stick.y : Number(has('forward')) - Number(has('back'));
    const side = paused ? 0 : analog ? stick.x : Number(has('right')) - Number(has('left'));
    const magnitude = Math.hypot(forward, side);
    // 살짝 밀면 천천히, 끝까지 밀면 달리기
    const tilt = analog ? Math.min(1, (magnitude - .12) / .78) : 1;
    const crouching = !paused && (keys.has('KeyC') || keys.has('ControlLeft'));
    const sprint = !crouching && magnitude > 0 && forward > 0 && (keys.has('ShiftLeft') || keys.has('ShiftRight') || (analog && magnitude > .97));
    const topSpeed = crouching ? 1.35 : sprint ? 4.8 : 2.7;
    const sin = Math.sin(position.yaw);
    const cos = Math.cos(position.yaw);
    const wantX = magnitude ? (sin * forward + cos * side) / magnitude * topSpeed * tilt : 0;
    const wantZ = magnitude ? (-cos * forward + sin * side) / magnitude * topSpeed * tilt : 0;
    // 땅에서는 빨리 붙고(가속 12/s, 멈춤 14/s), 공중에서는 조금만 조정합니다.
    const grip = height > 0 ? 2 : magnitude ? 12 : 14;
    const blend = 1 - Math.exp(-grip * dt);
    velocity.x += (wantX - velocity.x) * blend;
    velocity.z += (wantZ - velocity.z) * blend;
    if (Math.abs(velocity.x) < .003) velocity.x = 0;
    if (Math.abs(velocity.z) < .003) velocity.z = 0;
    let walking = 0;
    if (velocity.x || velocity.z) {
      const next = walk(position, velocity.x * dt, velocity.z * dt);
      if (next.x === position.x) velocity.x = 0;
      if (next.z === position.z) velocity.z = 0;
      walking = Number(next.x !== position.x || next.z !== position.z);
      // 마트 출입문을 지나 안으로 들어오면 알립니다.
      if (onEnterStore && position.z >= room.front - .25 && next.z < room.front - .25 && Math.abs(next.x) < 1.3) onEnterStore();
      position.x = next.x;
      position.z = next.z;
      phase += dt * Math.hypot(velocity.x, velocity.z) * 3.4;
    }
    if (height > 0 || vertical > 0) {
      vertical -= 9.8 * dt;
      height = Math.max(0, height + vertical * dt);
      if (height === 0) vertical = 0;
      walking = 1;
    }
    const eyeTarget = crouching ? CROUCH_EYE : EYE;
    if (Math.abs(eye - eyeTarget) > .002) { eye += (eyeTarget - eye) * (1 - Math.exp(-10 * dt)); walking = 1; }
    const kickTarget = sprint && walking ? 7 : 0;
    if (Math.abs(fovKick - kickTarget) > .05) {
      fovKick += (kickTarget - fovKick) * (1 - Math.exp(-6 * dt));
      camera.fov = baseFov + fovKick;
      camera.updateProjectionMatrix();
      walking = 1;
    }
    const openTarget = Math.abs(position.x) < 1.85 && Math.abs(position.z - room.front) < 2.05 ? 1 : 0;
    const nextDoor = Math.abs(openTarget - doorOpen) < .012 ? openTarget
      : doorOpen + (openTarget - doorOpen) * (1 - Math.exp(-8 * dt));
    const doorMoving = nextDoor !== doorOpen;
    doorOpen = nextDoor;
    let othersMoving = false;
    for (const other of others) {
      const blend = 1 - Math.exp(-10 * dt);
      const dx = other.x - other.shownX;
      const dz = other.z - other.shownZ;
      if (Math.abs(dx) + Math.abs(dz) > .002) othersMoving = true;
      other.shownX += dx * blend;
      other.shownZ += dz * blend;
      other.shownYaw += (other.yaw - other.shownYaw) * blend;
    }
    if (onPose && time - lastPose.at > 250
      && (!Number.isFinite(lastPose.x) || Math.abs(position.x - lastPose.x) > .02 || Math.abs(position.z - lastPose.z) > .02 || Math.abs(position.yaw - lastPose.yaw) > .05)) {
      lastPose = { x: position.x, z: position.z, yaw: position.yaw, at: time };
      onPose({ ...position });
    }
    // 사람 모델이 보이면(3인칭·다른 참가자·직원) 동작을 위해 매 프레임 그립니다.
    // 사람 보이기 판정은 이번 프레임 시점으로 합니다(지난 프레임 시점이면 화면 끝에서 깜빡임).
    projectCamera();
    if (world.animate(dt, camera)) dirty = true;
    if (!dirty && !walking && !movingLast && !doorMoving && !othersMoving) { renderedLast = false; return; }
    renderedLast = true;
    movingLast = Boolean(walking);
    world.setOthers(others.map(other => ({ id: other.id, x: other.shownX, z: other.shownZ, yaw: other.shownYaw })), dt);
    dirty = false;
    world.setDoor(doorOpen);
    projectCamera();
    world.player.object.visible = mode === 'third';
    basket.visible = mode === 'first' && !paused;
    world.player.object.position.set(position.x, 0, position.z);
    world.player.object.rotation.y = -position.yaw;
    world.player.object.position.y = height;
    world.player.pose(phase, walking, carrying);
    world.playerShadow.visible = mode === 'third';
    world.playerShadow.position.set(position.x, .008, position.z);
    // 조준 대상 찾기(광선 검사)는 시점이 바뀌었을 때만, 많아도 초당 약 12번만 합니다.
    const viewKey = `${position.x.toFixed(2)},${position.z.toFixed(2)},${position.yaw.toFixed(3)},${pitch.toFixed(3)},${mode},${paused}`;
    if (viewKey !== aimPose && time - aimAt > 80) {
      aimPose = viewKey;
      aimAt = time;
      const target = paused ? null : hitAt(0, 0) ?? nearby();
      if (targetId(target) !== targetId(aimed)) {
        aimed = target;
        onAim(target);
      }
    } else if (viewKey !== aimPose) dirty = true; // 잠시 뒤 다시 검사
    if (quality === 'low') renderer.render(scene, camera);
    else composer.render(dt);
  }
  scene.updateMatrixWorld(true);
  projectCamera();
  animation = requestAnimationFrame(frame);

  function clearControls() {
    keys.clear();
    touch.clear();
    stick.x = 0;
    stick.y = 0;
  }

  function keyDown(event: KeyboardEvent) {
    if (!navigationKeys.has(event.code) || paused) return;
    if (document.activeElement !== canvas && document.activeElement !== document.body && document.pointerLockElement !== canvas) return;
    event.preventDefault();
    if (event.code === 'KeyE' || event.code === 'KeyQ') {
      if (!event.repeat) choose(aimed, event.code === 'KeyQ' ? 'back' : 'front');
      return;
    }
    if (event.code === 'KeyV') {
      if (!event.repeat) onMode();
      return;
    }
    if (event.code === 'Space') {
      if (!event.repeat && height === 0) { vertical = 3.4; height = .0001; dirty = true; }
      return;
    }
    keys.add(event.code);
  }
  function keyUp(event: KeyboardEvent) { keys.delete(event.code); }

  function look(dx: number, dy: number, speed: number) {
    position.yaw += dx * speed;
    dirty = true;
    pitch = THREE.MathUtils.clamp(pitch - dy * speed, -.89, .67);
  }

  function pointerDown(event: PointerEvent) {
    // 터치는 조이스틱을 누른 채 두 번째 손가락으로도 시선을 돌릴 수 있게(주 포인터가 아니어도) 받습니다.
    if (paused || event.button !== 0 || (!event.isPrimary && event.pointerType !== 'touch')) return;
    if (drag && drag.id !== event.pointerId) return; // 이미 다른 손가락으로 돌리는 중
    canvas.focus({ preventScroll: true });
    // 마우스: 화면을 누르면 게임처럼 마우스를 잠가 시점을 돌립니다(Esc로 해제).
    if (event.pointerType === 'mouse' && document.pointerLockElement !== canvas && mode === 'first') {
      void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
      return;
    }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    canvas.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent) {
    if (!paused && document.pointerLockElement === canvas) {
      // 마우스를 잠그거나 전체 화면으로 바뀌는 순간 브라우저가 보내는 큰 튐은 버립니다.
      if (Math.abs(event.movementX) > 180 || Math.abs(event.movementY) > 180) return;
      look(event.movementX, event.movementY, sensitivity);
    } else if (!paused && drag?.id === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.distance += Math.abs(dx) + Math.abs(dy);
      // 터치는 설정에 따라 반전(기본: 화면을 끌듯이 반대로)하고 감도를 곱합니다.
      const touchInput = event.pointerType === 'touch';
      const sx = touchInput && touchSettings.invertX ? -1 : 1;
      const sy = touchInput && touchSettings.invertY ? -1 : 1;
      if (drag.distance > 3) look(dx * sx, dy * sy, touchInput ? .0052 * touchSettings.sensitivity : .0041);
    }
  }

  function pointerEnd(event: PointerEvent) {
    if (event.pointerId !== drag?.id) return;
    const distance = drag.distance;
    drag = undefined;
    if (event.type !== 'pointerup' || distance > 7) return;
    if (document.pointerLockElement === canvas) {
      choose(aimed, event.shiftKey ? 'back' : 'front');
      return;
    }
    const bounds = canvas.getBoundingClientRect();
    const target = hitAt((event.clientX - bounds.left) * 2 / bounds.width - 1, 1 - (event.clientY - bounds.top) * 2 / bounds.height);
    if (target) choose(target, event.shiftKey ? 'back' : 'front');
  }

  addEventListener('keydown', keyDown);
  addEventListener('keyup', keyUp);
  addEventListener('blur', clearControls);
  canvas.addEventListener('blur', clearControls);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('lostpointercapture', pointerEnd);

  return {
    go(destination: Destination) {
      Object.assign(position, destinations[destination]);
      velocity.x = 0;
      velocity.z = 0;
      dirty = true;
      // 코너로 이동하면 진열된 상품 가운데를 바라보게 합니다(바로 집을 수 있게).
      pitch = destination === 'freezer' ? -.7 : destination === 'register' ? -.15 : destination === 'entrance' ? -.052
        : destination === 'fresh' || destination === 'drinks' ? -.2 : -.32;
      clearControls();
      canvas.focus({ preventScroll: true });
    },
    /** 집 안(하루를 시작하는 곳)으로 옮깁니다. */
    goHome() {
      Object.assign(position, homePose);
      velocity.x = 0;
      velocity.z = 0;
      pitch = -.04;
      dirty = true;
      clearControls();
    },
    changeCamera(next: CameraMode) { mode = next; dirty = true; },
    setPaused(next: boolean) {
      paused = next;
      dirty = true;
      if (paused) {
        clearControls();
        drag = undefined;
        if (document.pointerLockElement === canvas) document.exitPointerLock();
      }
    },
    setInventory(next: Record<string, number>, holding: boolean, count = 0) {
      carrying = holding;
      basketCount = count;
      goods.forEach((item, index) => { item.visible = index < Math.min(goods.length, basketCount); });
      world.setStock(next);
      dirty = true;
    },
    setTags(next: Record<string, ShelfTag | undefined>) {
      world.setTags(next);
      dirty = true;
    },
    setOthers(next: OtherShopper[]) {
      const previous = new Map(others.map(other => [other.id, other]));
      others = next.map(other => {
        const known = previous.get(other.id);
        return { ...other, shownX: known?.shownX ?? other.x, shownZ: known?.shownZ ?? other.z, shownYaw: known?.shownYaw ?? other.yaw };
      });
      dirty = true;
    },
    /** 조이스틱: x 오른쪽 +, y 아래 + (각 -1~1). 손을 떼면 0,0 */
    setStick(x: number, y: number) {
      stick.x = Math.max(-1, Math.min(1, x));
      stick.y = Math.max(-1, Math.min(1, y));
      if (x || y) dirty = true;
    },
    move(direction: Movement, held: boolean) {
      if (held) touch.add(direction);
      else touch.delete(direction);
    },
    interact(where: 'front' | 'back' = 'front') { choose(aimed, where); },
    setQuality(next: Quality) { quality = next; applyQuality(); },
    /** 미니맵용 현재 위치 */
    pose() { return { x: position.x, z: position.z, yaw: position.yaw }; },
    setSensitivity(next: number) { sensitivity = next; },
    setTouch(next: { sensitivity: number; invertX: boolean; invertY: boolean }) { touchSettings = { ...next }; },
    jump() { if (height === 0) { vertical = 3.4; height = .0001; dirty = true; } },
    /** 마우스를 잠급니다. 거절되면(예: Esc 직후 너무 빨리 다시 누름) 문서에 pointerlockerror가 옵니다. */
    async lock() {
      canvas.focus({ preventScroll: true });
      try { await canvas.requestPointerLock(); } catch { document.dispatchEvent(new Event('pointerlockerror')); }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      cancelAnimationFrame(animation);
      observer.disconnect();
      removeEventListener('keydown', keyDown);
      removeEventListener('keyup', keyUp);
      removeEventListener('blur', clearControls);
      canvas.removeEventListener('blur', clearControls);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerEnd);
      canvas.removeEventListener('pointercancel', pointerEnd);
      canvas.removeEventListener('lostpointercapture', pointerEnd);
      world.dispose();
      overhead.shadow.dispose();
      composer.dispose();
      basketMaterials.forEach(material => material.dispose());
      basketGeometries.forEach(geometry => geometry.dispose());
      target.dispose();
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}

export function aimLabel(target: Target | null, items: Item[]) {
  if (!target) return '';
  if (target.type === 'item') return items.find(item => item.sku === target.sku)?.name ?? '';
  if (target.id === 'register') return '계산대';
  return '';
}
