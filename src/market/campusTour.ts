import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCampus } from './campus';
import { campusHeight, canWalkCampus } from './campusLayout';
import { campusPlaces as tourStops } from './campusPlaces';
export { campusPlaces as tourStops } from './campusPlaces';

export type TourMode = 'aerial' | 'ground';
export type TourDirection = 'forward' | 'back' | 'left' | 'right';
export type CampusPose = { x: number; z: number; yaw: number };

export type TourMarker = { index: number; x: number; y: number };
export const campusOverview = -1;
export const entranceView = -2;
export const centralView = -3;

const wideTarget = new THREE.Vector3(190, 61, 419);
const wideCamera = new THREE.Vector3(-154, 500, -377);
const centralTarget = new THREE.Vector3(156, 58, 291);
const centralCamera = new THREE.Vector3(-112, 212, -206);
const entranceTarget = new THREE.Vector3(48, 21, 162);
const entranceCamera = new THREE.Vector3(-8, 66, -27);
const keys: Record<string, TourDirection> = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

export function mountCampusTour(
  canvas: HTMLCanvasElement,
  viewport: HTMLElement,
  mark: (markers: TourMarker[]) => void,
  firstFrame: () => void,
) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.01;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const resources = new Set<{ dispose(): void }>();
  const keep = <T extends { dispose(): void }>(resource: T) => { resources.add(resource); return resource; };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9cc5dd');
  const haze = new THREE.Color('#b8cedc');
  scene.fog = new THREE.FogExp2(haze, .00047);
  const ambient = new THREE.HemisphereLight('#e6f0ff', '#9da18c', 1.29);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight('#fff0d4', 2.53);
  const shadowSize = navigator.hardwareConcurrency >= 6 && !matchMedia('(pointer: coarse)').matches ? 3072 : 1536;
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -.00016;
  sun.shadow.normalBias = .15;
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(49, 1, 1.1, 8500);
  camera.position.copy(wideCamera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.copy(wideTarget);
  orbit.enableDamping = true;
  orbit.dampingFactor = .15;
  orbit.minDistance = 50;
  orbit.maxDistance = 2800;
  orbit.maxPolarAngle = Math.PI * .49;
  orbit.zoomSpeed = .64;
  orbit.panSpeed = .65;
  orbit.update();

  let mode: TourMode = 'aerial';
  let stopIndex = campusOverview;
  let labels = false;
  let ready = false;
  let painted = false;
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
  const projected = new THREE.Vector3();
  const assets = new THREE.LoadingManager();
  assets.onLoad = () => { ready = true; dirty = true; };
  const sky = keep(new THREE.TextureLoader(assets).load('/textures/campus/summer-clouds.webp', texture => {
    if (disposed) return;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = texture;
    scene.environmentIntensity = .72;
    scene.environmentRotation.y = 2.18;
    dirty = true;
  }));
  sky.anisotropy = 4;
  const skydome = new THREE.Mesh(keep(new THREE.SphereGeometry(6900, 24, 16)), keep(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { skyPhoto: { value: sky }, horizon: { value: haze } },
    vertexShader: `
      varying vec3 skyRay;
      void main() {
        skyRay = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D skyPhoto;
      uniform vec3 horizon;
      varying vec3 skyRay;
      void main() {
        vec3 ray = normalize(skyRay);
        float bearing = atan(ray.z, ray.x) / 6.2831853 + .153;
        float elevation = asin(clamp(ray.y, -.999, .999));
        vec2 skyUV = vec2(fract(bearing), .5 + max(0.0, elevation + .09) / 3.1415926);
        vec3 clouds = texture2D(skyPhoto, skyUV).rgb * 1.12;
        gl_FragColor = vec4(mix(horizon, clouds, smoothstep(-.05, .21, ray.y)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })));
  skydome.frustumCulled = false;
  skydome.renderOrder = -1;
  scene.add(skydome);
  buildCampus(scene, keep, () => {
    if (disposed) return;
    dirty = true;
    renderer.shadowMap.needsUpdate = true;
  }, () => !disposed, assets);

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    setProjection();
    dirty = true;
  }

  function setProjection() {
    const nominal = stopIndex === campusOverview ? 40 : stopIndex === centralView ? 42 :
      stopIndex === entranceView ? 39 : tourStops[stopIndex]?.aerial?.fov ?? 46;
    if (mode === 'ground') {
      camera.fov = 65;
    } else if (stopIndex === campusOverview) {
      // Keep the horizontal span between the athletics ground and the western
      // campus buildings when the viewer is narrow.
      const minAspect = 1.57;
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(nominal / 2));
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight * Math.max(1, minAspect / camera.aspect)));
    } else {
      camera.fov = THREE.MathUtils.clamp(nominal * (1.25 / camera.aspect) ** .67, nominal, 74);
    }
    camera.near = mode === 'aerial' ? 1.1 : .16;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  resize();

  function lookFromStop(index: number) {
    const { view: [x, z], look: [lx, lz] } = tourStops[Math.max(0, index)];
    ground.x = x;
    ground.z = z;
    ground.yaw = Math.atan2(lx - x, lz - z);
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
    setProjection();
    if (next === 'ground') {
      lookFromStop(index);
    } else if (index === entranceView) {
      orbit.target.copy(entranceTarget);
      camera.position.copy(entranceCamera);
    } else if (index === campusOverview) {
      orbit.target.copy(wideTarget);
      camera.position.copy(wideCamera);
    } else if (index === centralView) {
      orbit.target.copy(centralTarget);
      camera.position.copy(centralCamera);
    } else {
      const { look: [x, z], aerial } = tourStops[index];
      const y = campusHeight(x, z);
      const [fx, fy, fz] = aerial?.focus ?? [x, y + 11, z];
      orbit.target.set(fx, fy, -fz);
      const [cx, cy, cz] = aerial?.position ?? [x - 85, y + 94, z + 139];
      camera.position.set(cx, cy, -cz);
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
    const dz = (Math.cos(ground.yaw) * forward - Math.sin(ground.yaw) * lateral) * distance;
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
    const wide = aerial && stopIndex === campusOverview;
    const entrance = aerial && stopIndex === entranceView;
    const central = aerial && stopIndex === centralView;
    const closeup = aerial && tourStops[stopIndex]?.aerial?.fov !== undefined;
    const sector = wide ? 185 : central ? 110 : entrance ? 54 : closeup ? 36 : aerial ? 115 : 35;
    const x = Math.round(focus.x / sector) * sector;
    const z = Math.round((aerial ? -focus.z : focus.z) / sector) * sector;
    const key = `${mode}/${stopIndex}/${x}/${z}`;
    if (key === shadowKey) return;
    shadowKey = key;
    const base = campusHeight(x, z);
    const extent = wide ? 689 : central ? 420 : entrance ? 134 : closeup ? 102 : aerial ? 149 : 54;
    sun.position.set(x + extent * .64, base + extent * 1.34, -z - extent * .79);
    sun.target.position.set(x, base, -z);
    Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: extent * 4.2 });
    sun.shadow.normalBias = wide ? .68 : central ? .40 : entrance ? .18 : .12;
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }

  function frame(time: number) {
    if (disposed) return;
    frameId = requestAnimationFrame(frame);
    const dt = (time - (last || time)) / 1000;
    last = time;
    if (!ready || !viewport.clientWidth || document.hidden) return;
    if (mode === 'aerial') {
      if (orbit.update()) dirty = true;
    } else {
      if (moveOnFoot(dt)) dirty = true;
      const height = campusHeight(ground.x, ground.z) + 1.7;
      camera.position.set(ground.x, height, -ground.z);
      const cosine = Math.cos(ground.pitch);
      camera.lookAt(ground.x + Math.sin(ground.yaw) * cosine, height + Math.sin(ground.pitch), -ground.z - Math.cos(ground.yaw) * cosine);
    }
    lightForView();
    if (!dirty) return;
    dirty = false;
    skydome.position.copy(camera.position);
    renderer.render(scene, camera);
    if (!painted) {
      painted = true;
      firstFrame();
    }
    if (labels && mode === 'aerial') {
      const width = viewport.clientWidth, height = viewport.clientHeight;
      mark(tourStops.flatMap(({ marker: [x, y, z] }, index) => {
        projected.set(x, y, -z).project(camera);
        if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > .97 || Math.abs(projected.y) > .95) return [];
        return [{ index, x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2 }];
      }));
    } else {
      mark([]);
    }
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
    setLabels(visible: boolean) { labels = visible; dirty = true; },
    focus() { canvas.focus({ preventScroll: true }); },
    move(id: TourDirection, pressed: boolean) { if (pressed) pads.add(id); else pads.delete(id); },
    pose(): CampusPose {
      if (mode === 'ground') return ground;
      camera.getWorldDirection(direction);
      return { x: orbit.target.x, z: -orbit.target.z, yaw: Math.atan2(direction.x, -direction.z) };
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
