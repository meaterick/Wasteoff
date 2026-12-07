import assert from 'node:assert/strict';
import test from 'node:test';
import { campusBounds, campusBuildings, campusHeight, campusRoutes, gate, outdoorColliders, plaza, stadium, waterfall } from '../src/market/campusLayout.ts';
import { cameraClear, canStand, homePose, isInsideMart, room, walk } from '../src/market/layout.ts';

test('the existing house door and crossing still lead to the mart entrance', () => {
  let position = { x: homePose.x, z: homePose.z };
  while (position.z >= room.front - 1) {
    const next = walk(position, 0, -.2);
    assert.ok(next.z < position.z);
    position = next;
  }
  assert.ok(isInsideMart(position));
  assert.equal(campusHeight(position.x, position.z), 0);
  assert.equal(canStand(room.right, 0), false);
  assert.equal(canStand(room.right + 2, 0), true);
  assert.ok(walk({ x: room.right - .6, z: 1 }, 2, 0).x < room.right, 'a long frame cannot cross the mart wall');
});

test('the campus landmarks share one walkable map with the residential street', () => {
  const steps = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const queue = [[0, Math.round(homePose.z)]];
  const visited = new Set();
  const targets = [
    [gate.x, gate.z], [67, -78], [102, -116], [plaza.x, plaza.z],
    [waterfall.x, waterfall.z + 15], [stadium.x, stadium.z], [81, -424],
  ];
  const key = (x, z) => (z - campusBounds.back) * (campusBounds.right - campusBounds.left + 1) + x - campusBounds.left;
  for (let i = 0; i < queue.length && targets.length; i++) {
    const [x, z] = queue[i];
    const target = targets.findIndex(([tx, tz]) => tx === x && tz === z);
    if (target !== -1) targets.splice(target, 1);
    for (const [dx, dz] of steps) {
      const nx = x + dx;
      const nz = z + dz;
      const id = key(nx, nz);
      if (!visited.has(id) && canStand(nx, nz)) {
        visited.add(id);
        queue.push([nx, nz]);
      }
    }
  }
  assert.deepEqual(targets, []);
  const library = campusBuildings.find(building => building.label === '퇴계기념중앙도서관');
  assert.equal(canStand(library.x, library.z), false);
  assert.equal(canStand(campusBounds.right + 1, stadium.z), false);
  assert.ok(campusHeight(plaza.x, plaza.z) > 10);
  assert.equal(cameraClear(plaza.x, plaza.z, campusHeight(plaza.x, plaza.z) - .2), false);
  for (const route of campusRoutes) {
    for (const [i, [x, z]] of route.points.slice(1).entries()) {
      const [fromX, fromZ] = route.points[i];
      const steps = Math.ceil(Math.hypot(x - fromX, z - fromZ));
      for (let j = 0; j <= steps; j++) {
        const px = fromX + (x - fromX) * j / steps;
        const pz = fromZ + (z - fromZ) * j / steps;
        assert.ok(!outdoorColliders.some(shape =>
          Math.abs(shape.x - px) < shape.width / 2 && Math.abs(shape.z - pz) < shape.depth / 2),
        `The marked route intersects scenery near ${Math.round(px)}, ${Math.round(pz)}`);
      }
    }
  }
});
