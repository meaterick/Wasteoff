import assert from 'node:assert/strict';
import test from 'node:test';
import {
  campusBounds, campusBuildings, campusHeight, campusRoutes, canWalkCampus, dellsam, dellsamDeck, dorm, gate,
  historyBase, historyForecourt, horizonBounds, pointInPolygon,
  hyedangBase, hyedangForecourt, hyedangPodium, hyedangStairs,
  surveyElevation, tower, waterfallPool,
} from '../src/market/campusLayout.ts';
import { canStand, homePose, room, walk } from '../src/market/layout.ts';

test('the experiment remains the original house and mart, independently of the tour', () => {
  let position = { x: homePose.x, z: homePose.z };
  while (position.z >= room.front - 1) {
    const next = walk(position, 0, -.2);
    assert.ok(next.z < position.z);
    position = next;
  }
  assert.equal(canStand(position.x, position.z), true);
  assert.equal(canStand(room.right + 2, 0), false);
  assert.equal(canStand(gate.x, gate.z), false);
  assert.equal(canWalkCampus(gate.x, gate.z), true);
});

test('surveyed footprints preserve recesses, heights, roads and the surrounding hills', () => {
  const library = campusBuildings.find(building => building.id === 455430339);
  assert.equal(library.label, '퇴계기념중앙도서관');
  assert.equal(library.floors, 6);
  assert.equal(library.outline.length, 28);
  assert.ok(pointInPolygon(183, -273, library.outline));
  assert.equal(canWalkCampus(183, -273), false);
  assert.ok(170 >= library.left && 170 <= library.right && -303 >= library.back && -303 <= library.front);
  assert.equal(canWalkCampus(170, -303), true, 'the library courtyard is walkable within the building bounding rectangle');
  assert.equal(campusBuildings.find(building => building.id === 455430338).floors, 5);
  assert.ok(campusBuildings.length >= 70);
  assert.ok(campusRoutes.some(route => route.label === '죽전로' && route.kind === 'tertiary'));
  assert.ok(campusRoutes.some(route => route.id === 280575876 && route.kind === 'steps' && route.points.length > 8));
  assert.ok(tower.z < gate.z && tower.x > gate.x && surveyElevation(tower.x, tower.z) > surveyElevation(gate.x, gate.z));
  assert.ok(campusHeight(dorm.x, dorm.z) > 60);
  assert.ok(horizonBounds.right - horizonBounds.left > 6_000);
  assert.ok(Math.abs(surveyElevation(campusBounds.right - .01, -330) - surveyElevation(campusBounds.right + .01, -330)) < .05);
  assert.ok(waterfallPool.outline.length > 10);
  assert.equal(canWalkCampus(campusBounds.right + 1, -330), false);
});

test('the tour links the entrance and campus landmark courtyards', () => {
  const queue = [[-14, -30]];
  const targets = new Set(['66,-196', '166,-298', '260,-434', '450,-334', '650,-330', '110,-948']);
  const visited = new Set(['-14,-30']);
  for (let i = 0; i < queue.length && targets.size; i++) {
    const [x, z] = queue[i];
    targets.delete(`${x},${z}`);
    for (const [dx, dz] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
      const nx = x + dx, nz = z + dz;
      const key = `${nx},${nz}`;
      if (!visited.has(key) && canWalkCampus(nx, nz) && canWalkCampus(x + dx / 2, z + dz / 2)) {
        visited.add(key);
        queue.push([nx, nz]);
      }
    }
  }
  assert.deepEqual([...targets], []);
});

test('walking follows the new landmark stairs and preserves both banks of the Dellsam canal', () => {
  for (const distance of [14, 23, 40, 67, 88, 102]) {
    assert.equal(canWalkCampus(...dellsam.point(distance, 0)), false);
    for (const side of [-3.8, 3.8]) {
      const bank = dellsam.point(distance, side);
      assert.equal(canWalkCampus(...bank), true);
      assert.ok(Math.abs(campusHeight(...bank) - dellsamDeck(distance)) < .001);
    }
  }
  const approach = historyForecourt.point(19, -5);
  assert.equal(canWalkCampus(...approach), true);
  assert.ok(campusHeight(...approach) > historyBase + 1.3);
  assert.equal(canWalkCampus(...historyForecourt.point(19, 5)), false);
});

test('Hyedang forecourt connects to both modeled flights and keeps the railings solid', () => {
  const { point } = hyedangForecourt;
  const { bands, toe, landing, rise } = hyedangStairs;
  for (const [left, right] of bands) {
    const lane = left + (right - left) / 4;
    assert.equal(canWalkCampus(...point(lane, toe + 1)), true);
    for (let v = toe; v > landing - .5; v -= .25) {
      assert.equal(canWalkCampus(...point(lane, v)), true);
    }
    assert.ok(Math.abs(campusHeight(...point(lane, landing - .1)) - hyedangBase - rise) < .001);
    assert.equal(canWalkCampus(...point((left + right) / 2, (toe + landing) / 2)), false);
  }
  const entrance = (hyedangPodium.left + hyedangPodium.right) / 2;
  assert.equal(canWalkCampus(...point(entrance, hyedangPodium.front + 1)), true);
  assert.equal(canWalkCampus(...point(entrance, hyedangPodium.front)), false);
});
