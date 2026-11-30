import assert from 'node:assert/strict';
import test from 'node:test';
import { canStand, counter, destinations, fixtures, room, walk } from '../src/market/layout.ts';

test('shelves, till and storefront block movement but the entry is walkable', () => {
  for (const pose of Object.values(destinations)) assert.ok(canStand(pose.x, pose.z), JSON.stringify(pose));
  assert.equal(canStand(fixtures.snacks.x, fixtures.snacks.z), false);
  assert.equal(canStand(counter.x, counter.z), false);
  assert.equal(canStand(3, room.front), false);
  assert.equal(canStand(0, room.front), true);
  assert.ok(walk({ x: 0, z: room.front - .15 }, 0, .30).z > room.front);
  const nearShelf = { x: fixtures.snacks.x + fixtures.snacks.width / 2 + .29, z: 0 };
  assert.equal(walk(nearShelf, -.13, .08).x, nearShelf.x);
  assert.equal(walk(nearShelf, -.13, .08).z, .08);
});
