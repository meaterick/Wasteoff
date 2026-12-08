export type Movement = 'forward' | 'back' | 'left' | 'right';
export type WalkInput = { x: number; y: number };
export type TouchLook = { sensitivity: number; invertX: boolean; invertY: boolean };
export type TouchSettings = TouchLook & { padSide: 'left' | 'right' };

const moveKeys: Record<Movement, readonly string[]> = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
};
export const walkingKeys = new Set([...Object.values(moveKeys).flat(),
  'ShiftLeft', 'ShiftRight', 'KeyC', 'ControlLeft']);
export const eyeHeight = 1.63;
export const mouseLookRate = .0022;
export const walkFieldOfView = (aspect: number) => aspect < .92 ? 76 : 66;
export const clampPitch = (pitch: number) => Math.max(-.89, Math.min(.67, pitch));
export const isPointerSpike = (x: number, y: number) => Math.abs(x) > 180 || Math.abs(y) > 180;
const touchDefaults: TouchSettings = { sensitivity: 1, invertX: false, invertY: false, padSide: 'left' };

export function readTouchSettings(): TouchSettings {
  try { return { ...touchDefaults, ...JSON.parse(localStorage.getItem('wasteoff-touch-v2') ?? '{}') }; }
  catch { return { ...touchDefaults }; }
}

export function saveTouchSettings(settings: TouchSettings) {
  try { localStorage.setItem('wasteoff-touch-v2', JSON.stringify(settings)); } catch { /* Storage is optional. */ }
}

export function readMouseSensitivity() {
  try { return Number(localStorage.getItem('wasteoff-sensitivity')) || 1; } catch { return 1; }
}

export function isTouchDevice() {
  return typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0
    || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches));
}

export function dragLook(dx: number, dy: number, touch: boolean, settings: TouchLook) {
  const rate = touch ? .0052 * settings.sensitivity : .0041;
  return [dx * rate * (touch && settings.invertX ? -1 : 1), dy * rate * (touch && settings.invertY ? -1 : 1)] as const;
}

export function createWalkMotion() {
  return { velocity: { x: 0, z: 0 }, height: 0, vertical: 0, eye: eyeHeight, fovKick: 0, phase: 0 };
}

type Motion = ReturnType<typeof createWalkMotion>;

export function jump(motion: Motion) {
  if (motion.height > 0) return false;
  motion.vertical = 3.4;
  motion.height = .0001;
  return true;
}

export function stepWalkMotion(
  motion: Motion, keys: ReadonlySet<string>, pad: ReadonlySet<Movement>, stick: WalkInput,
  paused: boolean, yaw: number, dt: number, move: (dx: number, dz: number) => { x: boolean; z: boolean },
) {
  const has = (direction: Movement) => pad.has(direction) || moveKeys[direction].some(code => keys.has(code));
  const analog = !paused && Math.hypot(stick.x, stick.y) > .12;
  const forward = paused ? 0 : analog ? -stick.y : Number(has('forward')) - Number(has('back'));
  const side = paused ? 0 : analog ? stick.x : Number(has('right')) - Number(has('left'));
  const magnitude = Math.hypot(forward, side);
  const tilt = analog ? Math.min(1, (magnitude - .12) / .78) : 1;
  const crouching = !paused && (keys.has('KeyC') || keys.has('ControlLeft'));
  const sprint = !crouching && forward > 0 && (keys.has('ShiftLeft') || keys.has('ShiftRight') || (analog && magnitude > .97));
  const topSpeed = crouching ? 1.35 : sprint ? 4.8 : 2.7;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const scale = magnitude ? topSpeed * tilt / magnitude : 0;
  const wantX = (sin * forward + cos * side) * scale;
  const wantZ = (-cos * forward + sin * side) * scale;
  const blend = 1 - Math.exp(-(motion.height > 0 ? 2 : magnitude ? 12 : 14) * dt);
  const { velocity } = motion;
  velocity.x += (wantX - velocity.x) * blend;
  velocity.z += (wantZ - velocity.z) * blend;
  if (Math.abs(velocity.x) < .003) velocity.x = 0;
  if (Math.abs(velocity.z) < .003) velocity.z = 0;
  let walking = 0;
  if (velocity.x || velocity.z) {
    const moved = move(velocity.x * dt, velocity.z * dt);
    if (!moved.x) velocity.x = 0;
    if (!moved.z) velocity.z = 0;
    walking = Number(moved.x || moved.z);
    motion.phase += dt * Math.hypot(velocity.x, velocity.z) * 3.4;
  }
  if (motion.height > 0 || motion.vertical > 0) {
    motion.vertical -= 9.8 * dt;
    motion.height = Math.max(0, motion.height + motion.vertical * dt);
    if (motion.height === 0) motion.vertical = 0;
    walking = 1;
  }
  const eyeTarget = crouching ? 1.12 : eyeHeight;
  if (Math.abs(motion.eye - eyeTarget) > .002) {
    motion.eye += (eyeTarget - motion.eye) * (1 - Math.exp(-10 * dt));
    walking = 1;
  }
  const kickTarget = sprint && walking ? 7 : 0;
  if (Math.abs(motion.fovKick - kickTarget) > .05) {
    motion.fovKick += (kickTarget - motion.fovKick) * (1 - Math.exp(-6 * dt));
    walking = 1;
  }
  return walking;
}

export function walkView(motion: Motion) {
  const sway = Math.min(1, Math.hypot(motion.velocity.x, motion.velocity.z) / 2.6);
  const bob = motion.height > 0 ? 0 : Math.sin(motion.phase) * .028 * sway;
  return { height: motion.eye + motion.height + bob, roll: Math.cos(motion.phase * .5) * .006 * sway, sway };
}
