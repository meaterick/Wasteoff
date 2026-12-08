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

/**
 * 집: 마트 앞 길 건너편. 하루는 집에서 시작해 길을 건너 마트 문으로 들어가면 '방문'이 됩니다.
 * front는 길 쪽 벽(가운데에 문), 안쪽은 front~back.
 */
export const house = { left: -3.6, right: 3.6, front: room.front + 9.6, back: room.front + 15.4, door: 0.62, height: 2.7 };
export const homePose: Pose = { x: 0, z: house.back - 1.7, yaw: 0 };
/** 집 안 가구(부딪힘용, 그리기는 world.ts) */
export const houseFurniture: (Rectangle & { kind: string })[] = [
  { kind: 'sofa', x: -2.55, z: house.back - 1.6, width: .9, depth: 2.1, height: .8 },
  { kind: 'table', x: -1.2, z: house.back - 1.55, width: .7, depth: 1.1, height: .45 },
  { kind: 'kitchen', x: 2.85, z: house.back - 2.0, width: .65, depth: 2.6, height: .92 },
  { kind: 'fridge', x: 2.85, z: house.back - .45, width: .72, depth: .7, height: 1.85 },
  { kind: 'shoes', x: -1.6, z: house.front + .35, width: 1.1, depth: .35, height: .9 },
  { kind: 'door', x: -house.door + .05, z: house.front + .62, width: .08, depth: house.door * 2 - .1, height: 2.1 },
];

const front = (f: Rectangle, dx: number, dz: number, yaw: number): Pose => ({ x: Math.round((f.x + dx) * 100) / 100, z: Math.round((f.z + dz) * 100) / 100, yaw });
export const destinations: Record<Destination, Pose> = {
  entrance: { x: 0.05, z: room.front - 2.0, yaw: 0.10 },
  fresh: front(fixtures.fresh, 0, 2.0, 0),
  drinks: front(fixtures.drinks, 0, 2.0, 0),
  rescue: front(fixtures.rescue, 1.6, 0, -Math.PI / 2),
  snacks: front(fixtures.snacks, 1.44, 0, -Math.PI / 2),
  noodles: front(fixtures.noodles, -1.44, 0, Math.PI / 2),
  freezer: front(fixtures.freezer, -1.1, 0, Math.PI / 2),
  register: front(counter, -.07, -1.46, Math.PI),
};

/**
 * 실사 3D 소품(Poly Haven CC0 모델, public/models/*.glb). 장식용이며 살 수 없습니다.
 * footprint는 바닥에서 차지하는 크기(m)로, 걸을 때 부딪힘에 씁니다(0이면 통과).
 */
export type Prop = { model: string; x: number; z: number; y?: number; rotation: number; scale: number; footprint: [number, number] };
const stockX = room.right - .3;
export const props: Prop[] = [
  // 오른쪽 벽 재고 선반 두 칸과 그 위 상자
  { model: 'steel_frame_shelves_01', x: stockX, z: 1.2, rotation: -Math.PI / 2, scale: .1, footprint: [.52, 1.12] },
  { model: 'steel_frame_shelves_01', x: stockX, z: 2.4, rotation: -Math.PI / 2, scale: .1, footprint: [.52, 1.12] },
  ...[[1.0, .03], [1.4, .03], [2.2, .74], [2.65, .74], [1.25, 1.46], [2.45, 1.46]].map(([z, y]) => ({ model: 'cardboard_box_01', x: stockX + .02, z, y, rotation: Math.PI / 2, scale: 1, footprint: [0, 0] as [number, number] })),
  // 베이커리 앞 상자 진열(플라스틱 상자 3단)
  ...[0, .27, .54].map(y => ({ model: 'plastic_crate_01', x: room.left + 1.45, z: sc(2.2), y, rotation: .15, scale: 1, footprint: [.36, .46] as [number, number] })),
  ...[0, .27].map(y => ({ model: 'plastic_crate_01', x: room.left + 1.45, z: sc(2.2) + .5, y, rotation: -.1, scale: 1, footprint: [.36, .46] as [number, number] })),
  // 직원 문 옆 손수레와 상자
  { model: 'hand_truck', x: 1.25, z: room.rear + .55, rotation: -.4, scale: 1, footprint: [.62, .7] },
  { model: 'cardboard_box_01', x: -1.15, z: room.rear + .42, rotation: .2, scale: 1, footprint: [.42, .5] },
  { model: 'cardboard_box_01', x: -1.15, z: room.rear + .42, y: .33, rotation: -.25, scale: 1, footprint: [0, 0] },
  // 통로의 미끄럼 주의 표지, 입구 화분, 천장 보안 카메라, 바깥 가로등
  { model: 'WetFloorSign_01', x: 1.0, z: sc(-3.2), rotation: .6, scale: 1, footprint: [.34, .4] },
  { model: 'potted_plant_02', x: -2.05, z: room.front - .65, rotation: 0, scale: 1.25, footprint: [.8, .8] },
  { model: 'potted_plant_02', x: 2.05, z: room.front - .65, rotation: 2.4, scale: 1.25, footprint: [.8, .8] },
  { model: 'security_camera_01', x: room.left + .4, y: room.ceiling - .35, z: room.rear + .4, rotation: Math.PI * .75, scale: 1, footprint: [0, 0] },
  { model: 'security_camera_01', x: room.right - .4, y: room.ceiling - .35, z: room.front - .5, rotation: -Math.PI * .25, scale: 1, footprint: [0, 0] },
  { model: 'street_lamp_01', x: room.left + .8, z: room.front + 3.4, rotation: Math.PI / 2, scale: 1, footprint: [.3, .3] },
  { model: 'street_lamp_01', x: room.right - .8, z: room.front + 3.4, rotation: -Math.PI / 2, scale: 1, footprint: [.3, .3] },
];

export const colliders: Rectangle[] = [
  ...props.filter(prop => prop.footprint[0] > 0 && (prop.y ?? 0) < .1).map(prop => {
    const turned = Math.abs(Math.sin(prop.rotation)) > .7;
    const [w, d] = prop.footprint;
    return { x: prop.x, z: prop.z, width: turned ? d : w, depth: turned ? w : d, height: 1.2 };
  }),
  ...Object.values(fixtures), counter, ...fixturesOutside,
  // 앞쪽 유리벽(가운데 출입구 2.2m만 열림)
  { x: (room.left - 1.1) / 2, z: room.front, width: -1.1 - room.left, depth: 0.20, height: room.ceiling },
  { x: (room.right + 1.1) / 2, z: room.front, width: room.right - 1.1, depth: 0.20, height: room.ceiling },
  // 집 앞벽(가운데 문만 열림)과 그 양옆 건물 줄
  { x: (house.left - house.door) / 2, z: house.front, width: house.right - house.door, depth: 0.22, height: house.height },
  { x: (house.right + house.door) / 2, z: house.front, width: house.right - house.door, depth: 0.22, height: house.height },
  { x: (room.left + house.left) / 2, z: house.front, width: house.left - room.left, depth: 0.4, height: 4 },
  { x: (room.right + house.right) / 2, z: house.front, width: room.right - house.right, depth: 0.4, height: 4 },
  ...houseFurniture,
];

/** 걸을 수 있는 곳: 매장 안, 매장 앞 인도·길·건너편 인도, 집 안. 경계의 벽·문은 위 colliders가 막습니다. */
function walkable(x: number, z: number, radius: number) {
  if (x >= room.left + radius && x <= room.right - radius && z >= room.rear + radius && z <= house.front) return true;
  return x >= house.left + radius && x <= house.right - radius && z >= house.front && z <= house.back - radius;
}

export function canStand(x: number, z: number, radius = 0.26) {
  if (!walkable(x, z, radius)) return false;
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
  if (!walkable(x, z, 0.15)) return false;
  return !colliders.some(rectangle => y <= rectangle.height + 0.2
    && Math.abs(x - rectangle.x) < rectangle.width / 2 + 0.15
    && Math.abs(z - rectangle.z) < rectangle.depth / 2 + 0.15);
}
