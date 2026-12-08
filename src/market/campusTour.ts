import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCampus } from './campus';
import { campusHeight, canWalkCampus, type MapPoint } from './campusLayout';

export type TourMode = 'aerial' | 'ground';
export type TourDirection = 'forward' | 'back' | 'left' | 'right';
export type CampusPose = { x: number; z: number; yaw: number };

type Stop = { name: string; view: MapPoint; look: MapPoint };
export const tourStops: Stop[] = [
  { name: '정문 · 상징탑', view: [-19, -25], look: [22.5, -68.8] },
  { name: '범정관', view: [36, -160], look: [74, -204] },
  { name: '퇴계기념중앙도서관', view: [168, -299], look: [160, -302] },
  { name: '혜당관', view: [250, -420], look: [242, -405] },
  { name: '평화의광장 · 곰상', view: [257, -437], look: [291.4, -420.9] },
  { name: '폭포공원', view: [456, -312], look: [441, -288] },
  { name: '대운동장', view: [653, -284], look: [651, -330] },
  { name: '행복기숙사', view: [111, -949], look: [113, -986] },
];
const defaultTarget = new THREE.Vector3(165, 113, -322);
const defaultCamera = new THREE.Vector3(-226, 391, 506);
const keys: Record<string, TourDirection> = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

export function mountCampusTour(canvas: HTMLCanvasElement, viewport: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const resources = new Set<{ dispose(): void }>();
  const keep = <T extends { dispose(): void }>(resource: T) => { resources.add(resource); return resource; };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9cc5dd');
  scene.fog = new THREE.FogExp2('#bdd8e6', .00038);
  const ambient = new THREE.HemisphereLight('#e9f5ff', '#a6a991', 1.64);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight('#fff1d9', 2.0);
  const shadowSize = navigator.hardwareConcurrency >= 6 && !matchMedia('(pointer: coarse)').matches ? 2048 : 1024;
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -.00016;
  sun.shadow.normalBias = .15;
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(49, 1, 1.1, 8500);
  camera.position.copy(defaultCamera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.copy(defaultTarget);
  orbit.enableDamping = true;
  orbit.dampingFactor = .15;
  orbit.minDistance = 50;
  orbit.maxDistance = 2800;
  orbit.maxPolarAngle = Math.PI * .49;
  orbit.zoomSpeed = .64;
  orbit.panSpeed = .65;
  orbit.update();

  let mode: TourMode = 'aerial';
  let stopIndex = -1;
  let dirty = true;
  let disposed = false;
  const moveKeys = new Set<string>();
  const pads = new Set<TourDirection>();
  const ground = { x: 0, z: 0, yaw: 0, pitch: 0 };
  let drag: { id: number; x: number; y: number } | undefined;
  let frameId = 0;
  let last = 0;
  let shadowKey = '';
  const direction = new THREE.Vector3();
  const sky = keep(new THREE.TextureLoader().load('/textures/campus/summer-clouds.webp', texture => {
    if (disposed) return;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = texture;
    scene.backgroundRotation.set(-.36, -.7, 0);
    scene.backgroundIntensity = 1.26;
    dirty = true;
  }));
  sky.anisotropy = 4;
  buildCampus(scene, keep, () => {
    if (disposed) return;
    dirty = true;
    renderer.shadowMap.needsUpdate = true;
  }, () => !disposed);

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  resize();

  function lookFromStop(index: number) {
    const { view: [x, z], look: [lx, lz] } = tourStops[Math.max(0, index)];
    ground.x = x;
    ground.z = z;
    ground.yaw = Math.atan2(lx - x, z - lz);
    ground.pitch = .055;
  }

  function setView(next: TourMode, index: number) {
    mode = next;
    stopIndex = index;
    moveKeys.clear();
    pads.clear();
    drag = undefined;
    shadowKey = '';
    orbit.enabled = next === 'aerial';
    camera.fov = next === 'aerial' ? 49 : 65;
    camera.near = next === 'aerial' ? 1.1 : .16;
    camera.updateProjectionMatrix();
    if (next === 'ground') {
      lookFromStop(index);
    } else if (index < 0) {
      orbit.target.copy(defaultTarget);
      camera.position.copy(defaultCamera);
    } else {
      const { look: [x, z] } = tourStops[index];
      const y = campusHeight(x, z);
      orbit.target.set(x, y + 11, z);
      camera.position.set(x - 95, y + 123, z + 175);
    }
    if (orbit.enabled) orbit.update();
    dirty = true;
  }

  function moveOnFoot(dt: number) {
    const held = (id: TourDirection) => pads.has(id) || [...moveKeys].some(code => keys[code] === id);
    const forward = Number(held('forward')) - Number(held('back'));
    const lateral = Number(held('right')) - Number(held('left'));
    if (!forward && !lateral) return false;
    const speed = moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight') ? 7.2 : 3.9;
    const distance = Math.min(.14, dt) * speed / Math.hypot(forward, lateral);
    const dx = (Math.sin(ground.yaw) * forward + Math.cos(ground.yaw) * lateral) * distance;
    const dz = (-Math.cos(ground.yaw) * forward + Math.sin(ground.yaw) * lateral) * distance;
    const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .19));
    for (let i = 0; i < parts; i++) {
      if (canWalkCampus(ground.x + dx / parts, ground.z)) ground.x += dx / parts;
      if (canWalkCampus(ground.x, ground.z + dz / parts)) ground.z += dz / parts;
    }
    return true;
  }

  function lightForView() {
    const focus = mode === 'aerial' ? orbit.target : ground;
    const aerial = mode === 'aerial';
    const wide = aerial && stopIndex < 0;
    const sector = wide ? 600 : aerial ? 150 : 35;
    const x = Math.round(focus.x / sector) * sector;
    const z = Math.round(focus.z / sector) * sector;
    const key = `${mode}/${stopIndex}/${x}/${z}`;
    if (key === shadowKey) return;
    shadowKey = key;
    const base = campusHeight(x, z);
    const extent = wide ? 690 : aerial ? 177 : 54;
    sun.position.set(x - extent * .77, base + extent * 1.45, z + extent * .94);
    sun.target.position.set(x, base, z);
    Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: extent * 4.2 });
    sun.shadow.normalBias = wide ? 1.15 : .14;
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }

  function frame(time: number) {
    if (disposed) return;
    frameId = requestAnimationFrame(frame);
    const dt = (time - (last || time)) / 1000;
    last = time;
    if (!viewport.clientWidth || document.hidden) return;
    if (mode === 'aerial') {
      if (orbit.update()) dirty = true;
    } else {
      if (moveOnFoot(dt)) dirty = true;
      const height = campusHeight(ground.x, ground.z) + 1.7;
      camera.position.set(ground.x, height, ground.z);
      const cosine = Math.cos(ground.pitch);
      camera.lookAt(ground.x + Math.sin(ground.yaw) * cosine, height + Math.sin(ground.pitch), ground.z - Math.cos(ground.yaw) * cosine);
    }
    lightForView();
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
  }
  frameId = requestAnimationFrame(frame);

  function keyDown(event: KeyboardEvent) {
    if (mode !== 'ground' || document.activeElement !== canvas) return;
    if (!keys[event.code] && event.code !== 'ShiftLeft' && event.code !== 'ShiftRight') return;
    event.preventDefault();
    moveKeys.add(event.code);
  }
  function keyUp(event: KeyboardEvent) { moveKeys.delete(event.code); }
  function clear() { moveKeys.clear(); pads.clear(); drag = undefined; }
  function startDrag(event: PointerEvent) {
    if (mode !== 'ground' || event.button !== 0) return;
    canvas.focus({ preventScroll: true });
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const speed = event.pointerType === 'touch' ? .0052 : .0041;
    ground.yaw += (event.clientX - drag.x) * speed;
    ground.pitch = THREE.MathUtils.clamp(ground.pitch - (event.clientY - drag.y) * speed, -1.15, .94);
    drag.x = event.clientX;
    drag.y = event.clientY;
    dirty = true;
  }
  function stopDrag(event: PointerEvent) { if (drag?.id === event.pointerId) drag = undefined; }
  canvas.addEventListener('pointerdown', startDrag);
  canvas.addEventListener('pointermove', moveDrag);
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);
  canvas.addEventListener('blur', clear);
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', clear);

  return {
    setView,
    focus() { canvas.focus({ preventScroll: true }); },
    move(id: TourDirection, pressed: boolean) { if (pressed) pads.add(id); else pads.delete(id); },
    pose(): CampusPose {
      if (mode === 'ground') return ground;
      camera.getWorldDirection(direction);
      return { x: orbit.target.x, z: orbit.target.z, yaw: Math.atan2(direction.x, -direction.z) };
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      observer.disconnect();
      orbit.dispose();
      canvas.removeEventListener('pointerdown', startDrag);
      canvas.removeEventListener('pointermove', moveDrag);
      canvas.removeEventListener('pointerup', stopDrag);
      canvas.removeEventListener('pointercancel', stopDrag);
      canvas.removeEventListener('blur', clear);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', clear);
      sun.shadow.dispose();
      for (const resource of resources) resource.dispose();
      renderer.dispose();
    },
  };
}
