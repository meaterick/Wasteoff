import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeAvatar } from './avatar';
import { buildCampus } from './campus';
import { campusHeight, canWalkCampus } from './campusLayout';
import { campusPlaces as tourStops } from './campusPlaces';
import { clampPitch, createWalkMotion, dragLook, eyeHeight, isPointerSpike, jump, mouseLookRate, readMouseSensitivity, readTouchSettings,
  stepWalkMotion, walkingKeys, walkFieldOfView, walkView, type Movement, type TouchLook } from './walkControls';
export { campusPlaces as tourStops } from './campusPlaces';

export type TourMode = 'aerial' | 'ground';
export type TourDirection = Movement;
export type GroundCamera = 'first' | 'third';
export type CampusPose = { x: number; z: number; yaw: number };

export type TourMarker = { index: number; x: number; y: number };
export const campusOverview = -1;
export const entranceView = -2;
export const centralView = -3;
// A camera placed by survey coordinates, used by the development preview and shot list.
export const framedView = -4;
export type SurveyFrame = { position: [x: number, y: number, z: number]; focus: [x: number, y: number, z: number]; fov?: number };

const wideTarget = new THREE.Vector3(190, 61, 419);
const wideCamera = new THREE.Vector3(-154, 500, -377);
const centralTarget = new THREE.Vector3(156, 58, 291);
const centralCamera = new THREE.Vector3(-112, 212, -206);
const entranceTarget = new THREE.Vector3(48, 21, 162);
const entranceCamera = new THREE.Vector3(-8, 66, -27);

export function mountCampusTour(
  canvas: HTMLCanvasElement,
  viewport: HTMLElement,
  mark: (markers: TourMarker[]) => void,
  firstFrame: () => void,
  controls: { onCamera: (camera: GroundCamera) => void; onLock: (locked: boolean) => void; onMap: () => void; onPause: (paused: boolean) => void },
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
  const avatar = makeAvatar(keep);
  avatar.object.visible = false;
  scene.add(avatar.object);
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
  const stick = { x: 0, y: 0 };
  const ground = { x: 0, z: 0, yaw: 0, pitch: 0 };
  let motion = createWalkMotion();
  let groundCamera: GroundCamera = 'first';
  let touch: TouchLook = readTouchSettings();
  let sensitivity = readMouseSensitivity() * mouseLookRate;
  let lockUnavailable = !canvas.requestPointerLock;
  let lockPending = false;
  let locked = false;
  let releasingLock = false;
  let paused = false;
  let walkingLast = false;
  let drag: { id: number; x: number; y: number; distance: number } | undefined;
  let frameId = 0;
  let last = 0;
  let shadowKey = '';
  let framed: Required<SurveyFrame> | undefined;
  let afterRender: (() => void)[] = [];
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
  sky.wrapS = THREE.RepeatWrapping;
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
        // Keep the mip level continuous where the panorama's longitude wraps.
        vec2 dx = dFdx(skyUV), dy = dFdy(skyUV);
        dx.x -= floor(dx.x + .5);
        dy.x -= floor(dy.x + .5);
        vec3 clouds = textureGrad(skyPhoto, skyUV, dx, dy).rgb * 1.12;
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
    const aerial = tourStops[stopIndex]?.aerial;
    const nominal = stopIndex === campusOverview ? 40 : stopIndex === centralView ? 42 :
      stopIndex === entranceView ? 39 : stopIndex === framedView && framed ? framed.fov : aerial?.fov ?? 46;
    const fitAspect = stopIndex === campusOverview ? 1.57 : aerial?.fitAspect;
    if (mode === 'ground') {
      camera.fov = walkFieldOfView(camera.aspect) + motion.fovKick;
    } else if (fitAspect) {
      // Keep both ends of the map or route in frame on narrow screens.
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(nominal / 2));
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight * Math.max(1, fitAspect / camera.aspect)));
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
    clear();
    setPaused(false);
    motion = createWalkMotion();
    avatar.object.visible = next === 'ground' && groundCamera === 'third';
    if (next === 'aerial') unlock();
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
    } else if (index === framedView && framed) {
      orbit.target.set(framed.focus[0], framed.focus[1], -framed.focus[2]);
      camera.position.set(framed.position[0], framed.position[1], -framed.position[2]);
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

  function walkCampus(dx: number, dz: number) {
    const x = dx !== 0 && canWalkCampus(ground.x + dx, ground.z);
    if (x) ground.x += dx;
    // Survey coordinates increase northward. The camera and walking physics use -Z for north.
    const z = dz !== 0 && canWalkCampus(ground.x, ground.z - dz);
    if (z) ground.z -= dz;
    return { x, z };
  }

  function projectGround(walking: number) {
    const base = campusHeight(ground.x, ground.z);
    const fx = Math.sin(ground.yaw), fz = Math.cos(ground.yaw);
    if (groundCamera === 'first') {
      const view = walkView(motion);
      const height = base + view.height;
      const cosine = Math.cos(ground.pitch);
      camera.position.set(ground.x, height, -ground.z);
      camera.lookAt(ground.x + fx * cosine, height + Math.sin(ground.pitch), -ground.z - fz * cosine);
      camera.rotateZ(view.roll);
      return;
    }
    const shoulderX = fz * .34, shoulderZ = -fx * .34;
    const camY = base + 2.4 + motion.height + (motion.eye - eyeHeight) * .7;
    let distance = .53;
    for (let candidate = .64; candidate <= 2.64; candidate += .14) {
      const x = ground.x - fx * candidate + shoulderX, z = ground.z - fz * candidate + shoulderZ;
      if (!canWalkCampus(x, z) || campusHeight(x, z) + .22 > camY) break;
      distance = candidate;
    }
    camera.position.set(ground.x - fx * distance + shoulderX, camY, -(ground.z - fz * distance + shoulderZ));
    camera.lookAt(ground.x + fx * 1.4, base + motion.eye + motion.height + Math.sin(ground.pitch) * 3.8 - .16, -ground.z - fz * 1.4);
    avatar.object.position.set(ground.x, base + motion.height, -ground.z);
    avatar.object.rotation.y = -ground.yaw;
    avatar.object.scale.y = 1 - (eyeHeight - motion.eye) * .38;
    avatar.pose(motion.phase, walking, false);
  }

  function lightForView() {
    const focus = mode === 'aerial' ? orbit.target : ground;
    const aerial = mode === 'aerial';
    const wide = aerial && stopIndex === campusOverview;
    const entrance = aerial && stopIndex === entranceView;
    const central = aerial && stopIndex === centralView;
    const closeup = aerial && tourStops[stopIndex]?.aerial?.fov !== undefined;
    // A framed camera fits the shadow frustum to its own viewing distance.
    const reach = aerial && stopIndex === framedView ? THREE.MathUtils.clamp(camera.position.distanceTo(orbit.target) * .78, 48, 520) : 0;
    const sector = reach ? Math.max(24, reach / 3) : wide ? 185 : central ? 110 : entrance ? 54 : closeup ? 36 : aerial ? 115 : 35;
    const x = Math.round(focus.x / sector) * sector;
    const z = Math.round((aerial ? -focus.z : focus.z) / sector) * sector;
    const key = `${mode}/${stopIndex}/${x}/${z}/${Math.round(reach)}`;
    if (key === shadowKey) return;
    shadowKey = key;
    const base = campusHeight(x, z);
    const extent = reach || (wide ? 689 : central ? 420 : entrance ? 134 : closeup ? 102 : aerial ? 149 : 54);
    sun.position.set(x + extent * .64, base + extent * 1.34, -z - extent * .79);
    sun.target.position.set(x, base, -z);
    Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: extent * 4.2 });
    sun.shadow.normalBias = reach ? THREE.MathUtils.clamp(reach / 900, .05, .6) : wide ? .68 : central ? .40 : entrance ? .18 : aerial ? .12 : .045;
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }

  function frame(time: number) {
    if (disposed) return;
    frameId = requestAnimationFrame(frame);
    const dt = Math.min((time - (last || time)) / 1000, .04);
    last = time;
    if (!ready || !viewport.clientWidth || document.hidden) return;
    if (mode === 'aerial') {
      if (orbit.update()) dirty = true;
    } else {
      const previousKick = motion.fovKick;
      const walking = stepWalkMotion(motion, moveKeys, pads, stick, paused, ground.yaw, dt, walkCampus);
      if (walking || walkingLast) dirty = true;
      walkingLast = Boolean(walking);
      if (motion.fovKick !== previousKick) setProjection();
      if (dirty) projectGround(walking);
    }
    lightForView();
    if (!dirty) return;
    dirty = false;
    skydome.position.copy(camera.position);
    renderer.render(scene, camera);
    if (afterRender.length) {
      const waiting = afterRender;
      afterRender = [];
      for (const resolve of waiting) resolve();
    }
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
    if (mode !== 'ground' || (document.activeElement !== canvas && !locked)) return;
    if (event.code === 'Escape') { setPaused(true); unlock(); return; }
    if (paused) return;
    if (!walkingKeys.has(event.code) && !['Space', 'KeyV', 'KeyM'].includes(event.code)) return;
    event.preventDefault();
    if (event.code === 'Space') { if (!event.repeat) jumpOnFoot(); return; }
    if (event.code === 'KeyV') { if (!event.repeat) toggleCamera(); return; }
    if (event.code === 'KeyM') { if (!event.repeat) { unlock(); controls.onMap(); } return; }
    moveKeys.add(event.code);
  }
  function keyUp(event: KeyboardEvent) { moveKeys.delete(event.code); }
  function clear() {
    moveKeys.clear(); pads.clear();
    stick.x = stick.y = 0;
    motion.velocity.x = motion.velocity.z = 0;
    drag = undefined;
    dirty = true;
  }
  function jumpOnFoot() { if (mode === 'ground' && !paused && jump(motion)) dirty = true; }
  function toggleCamera() {
    if (mode !== 'ground') return;
    groundCamera = groundCamera === 'first' ? 'third' : 'first';
    avatar.object.visible = groundCamera === 'third';
    controls.onCamera(groundCamera);
    if (groundCamera === 'third') unlock();
    dirty = true;
  }
  function lock() {
    if (lockUnavailable || lockPending || mode !== 'ground' || groundCamera !== 'first') return;
    lockPending = true;
    try { void Promise.resolve(canvas.requestPointerLock()).catch(lockFailed); }
    catch { lockFailed(); }
  }
  function lockFailed() {
    if (!lockPending) return;
    lockPending = false;
    lockUnavailable = true;
  }
  function unlock() {
    if (document.pointerLockElement === canvas) {
      releasingLock = true;
      document.exitPointerLock();
    }
  }
  function setPaused(next: boolean) {
    if (paused === next) return;
    paused = next;
    controls.onPause(next);
    if (next) clear();
  }
  function lockChanged() {
    lockPending = false;
    const next = document.pointerLockElement === canvas;
    const requestedRelease = releasingLock;
    if (!next) releasingLock = false;
    if (locked === next) return;
    if (next && (mode !== 'ground' || groundCamera !== 'first')) { unlock(); return; }
    locked = next;
    controls.onLock(next);
    if (!next) {
      if (mode === 'ground' && !requestedRelease) setPaused(true);
      clear();
    }
  }
  function startDrag(event: PointerEvent) {
    if (mode !== 'ground' || paused || event.button !== 0 || drag || (!event.isPrimary && event.pointerType !== 'touch')) return;
    canvas.focus({ preventScroll: true });
    if (locked) return;
    if (event.pointerType === 'mouse' && groundCamera === 'first' && !lockUnavailable) { lock(); return; }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    canvas.setPointerCapture(event.pointerId);
  }
  function look(dx: number, dy: number) {
    ground.yaw += dx;
    ground.pitch = clampPitch(ground.pitch - dy);
    dirty = true;
  }
  function moveDrag(event: PointerEvent) {
    if (locked) {
      if (!isPointerSpike(event.movementX, event.movementY)) look(event.movementX * sensitivity, event.movementY * sensitivity);
      return;
    }
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.distance += Math.abs(dx) + Math.abs(dy);
    if (drag.distance > 3) look(...dragLook(dx, dy, event.pointerType === 'touch', touch));
  }
  function stopDrag(event: PointerEvent) { if (drag?.id === event.pointerId) drag = undefined; }
  canvas.addEventListener('pointerdown', startDrag);
  canvas.addEventListener('pointermove', moveDrag);
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);
  canvas.addEventListener('lostpointercapture', stopDrag);
  canvas.addEventListener('blur', clear);
  document.addEventListener('pointerlockchange', lockChanged);
  document.addEventListener('pointerlockerror', lockFailed);
  document.addEventListener('visibilitychange', clear);
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', clear);

  return {
    setView,
    /** Place the aerial camera by survey metres (x east, y up, z north), as written in the shot list. */
    frame(view: SurveyFrame) {
      framed = { fov: 42, ...view };
      setView('aerial', framedView);
    },
    /** Stand at a survey point facing a bearing (radians from north, clockwise) with an optional pitch. */
    walkTo(x: number, z: number, yaw: number, pitch = .055) {
      setView('ground', Math.max(0, stopIndex));
      Object.assign(ground, { x, z, yaw, pitch });
      dirty = true;
    },
    /** The current view in survey metres, for copying into the shot list. */
    describe(): { mode: 'ground'; at: [number, number]; yaw: number; pitch: number } | ({ mode: 'aerial' } & Required<SurveyFrame>) {
      const round = (value: number, digits = 1) => +value.toFixed(digits);
      if (mode === 'ground') {
        return { mode, at: [round(ground.x), round(ground.z)], yaw: round(ground.yaw, 3), pitch: round(ground.pitch, 3) };
      }
      const survey = (v: THREE.Vector3): [number, number, number] => [round(v.x), round(v.y), round(-v.z)];
      return { mode, position: survey(camera.position), focus: survey(orbit.target), fov: round(camera.fov) };
    },
    /** Resolves after the next frame has been drawn with every queued asset in place. */
    rendered() {
      dirty = true;
      return new Promise<void>(resolve => afterRender.push(resolve));
    },
    /** Draw calls and triangles of the last frame (shadow passes included), to keep added detail within budget. */
    stats() {
      const { render, memory } = renderer.info;
      return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures };
    },
    setLabels(visible: boolean) { labels = visible; dirty = true; },
    focus() { canvas.focus({ preventScroll: true }); },
    resume(withMouse: boolean) {
      setPaused(false);
      canvas.focus({ preventScroll: true });
      if (withMouse) lock();
    },
    toggleCamera,
    jump: jumpOnFoot,
    setStick(x: number, y: number) { stick.x = x; stick.y = y; },
    setTouch(settings: TouchLook) { touch = settings; },
    setSensitivity(multiplier: number) { sensitivity = multiplier * mouseLookRate; },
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
      canvas.removeEventListener('lostpointercapture', stopDrag);
      canvas.removeEventListener('blur', clear);
      document.removeEventListener('pointerlockchange', lockChanged);
      document.removeEventListener('pointerlockerror', lockFailed);
      document.removeEventListener('visibilitychange', clear);
      unlock();
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', clear);
      sun.shadow.dispose();
      for (const resource of resources) resource.dispose();
      renderer.dispose();
    },
  };
}
