import type { Department, Destination } from '../catalog.ts';

type Rectangle = { x: number; z: number; width: number; depth: number; height: number };
export type Position = { x: number; z: number };
export type Pose = Position & { yaw: number };

/** 매장 확대 배율: 바닥 가로·세로와 진열대 길이를 늘립니다(높이·상품 크기는 그대로). */
export const S = 1.75;
const sc = (value: number) => Math.round(value * S * 1000) / 1000;

export const room = { left: sc(-6.6), right: sc(6.6), rear: sc(-6.6), front: sc(6.55), ceiling: 4.1, pavement: sc(6.55) + 2.45 };

/** 진열대: 위치는 배율대로, 긴 변만 늘립니다. */
function stretch(f: Rectangle & { rotation: number }) {
  const longWidth = f.width >= f.depth;
  return { ...f, x: sc(f.x), z: sc(f.z), width: longWidth ? sc(f.width) : f.width, depth: longWidth ? f.depth : sc(f.depth) };
}

export const fixtures: Record<Department, Rectangle & { rotation: number }> = {
  fresh: stretch({ x: -3.48, z: -6.0, width: 5.45, depth: 1.05, height: 2.30, rotation: 0 }),
  drinks: stretch({ x: 3.55, z: -6.0, width: 5.25, depth: 1.05, height: 2.30, rotation: 0 }),
  rescue: stretch({ x: -6.25, z: -2.40, width: 0.94, depth: 3.60, height: 2.04, rotation: Math.PI / 2 }),
  snacks: stretch({ x: -2.21, z: -0.19, width: 1.0, depth: 4.35, height: 1.57, rotation: Math.PI / 2 }),
  noodles: stretch({ x: 2.16, z: -0.19, width: 1.0, depth: 4.35, height: 1.57, rotation: -Math.PI / 2 }),
  freezer: stretch({ x: 6.15, z: -1.53, width: 1.08, depth: 3.26, height: 1.00, rotation: -Math.PI / 2 }),
};
// 벽에 붙는 진열대는 벽에서 띄우지 않습니다.
fixtures.fresh.z = room.rear + fixtures.fresh.depth / 2 + .1;
fixtures.drinks.z = room.rear + fixtures.drinks.depth / 2 + .1;
fixtures.rescue.x = room.left + fixtures.rescue.width / 2 + .1;
fixtures.freezer.x = room.right - fixtures.freezer.width / 2 - .1;

export const counter: Rectangle = { x: sc(4.55), z: sc(4.04), width: 3.44, depth: 1.05, height: 1.18 };
export const fixturesOutside = [
  { x: room.left + .72, z: sc(3.43), width: 0.83, depth: 2.2, height: 1.43 },
  { x: sc(-4.60), z: room.front - .75, width: 2.18, depth: 0.64, height: 0.99 },
  { x: room.right - .95, z: room.front - .64, width: 0.84, depth: 0.79, height: 1.02 },
  { x: sc(-3.40), z: room.front + 1.94, width: 1.70, depth: 0.54, height: 0.89 },
];

const front = (f: Rectangle, dx: number, dz: number, yaw: number): Pose => ({ x: Math.round((f.x + dx) * 100) / 100, z: Math.round((f.z + dz) * 100) / 100, yaw });
export const destinations: Record<Destination, Pose> = {
  entrance: { x: 0.05, z: room.front - 2.0, yaw: 0.10 },
  fresh: front(fixtures.fresh, 0, 2.0, 0),
  drinks: front(fixtures.drinks, 0, 2.0, 0),
  rescue: front(fixtures.rescue, 1.6, 0, -Math.PI / 2),
  snacks: front(fixtures.snacks, 1.44, 0, -Math.PI / 2),
  noodles: front(fixtures.noodles, -1.44, 0, Math.PI / 2),
  freezer: front(fixtures.freezer, -1.4, 0, Math.PI / 2),
  register: front(counter, -.07, -1.46, Math.PI),
};

export const colliders: Rectangle[] = [
  ...Object.values(fixtures), counter, ...fixturesOutside,
  // 앞쪽 유리벽(가운데 출입구 2.2m만 열림)
  { x: (room.left - 1.1) / 2, z: room.front, width: -1.1 - room.left, depth: 0.20, height: room.ceiling },
  { x: (room.right + 1.1) / 2, z: room.front, width: room.right - 1.1, depth: 0.20, height: room.ceiling },
];

export function canStand(x: number, z: number, radius = 0.26) {
  if (x < room.left + radius || x > room.right - radius
    || z < room.rear + radius || z > room.pavement - radius) return false;
  return !colliders.some(rectangle => {
    const dx = Math.max(0, Math.abs(x - rectangle.x) - rectangle.width / 2);
    const dz = Math.max(0, Math.abs(z - rectangle.z) - rectangle.depth / 2);
    return dx * dx + dz * dz < radius * radius;
  });
}

export function walk(position: Position, dx: number, dz: number): Position {
  const x = canStand(position.x + dx, position.z) ? position.x + dx : position.x;
  const z = canStand(x, position.z + dz) ? position.z + dz : position.z;
  return { x, z };
}

export function cameraClear(x: number, z: number, y: number) {
  if (x < room.left + 0.15 || x > room.right - 0.15 || z < room.rear + 0.18 || z > room.pavement) return false;
  return !colliders.some(rectangle => y <= rectangle.height + 0.2
    && Math.abs(x - rectangle.x) < rectangle.width / 2 + 0.15
    && Math.abs(z - rectangle.z) < rectangle.depth / 2 + 0.15);
}
