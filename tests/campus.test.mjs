import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  bear, campusBounds, campusBuildings, campusHeight, campusRoutes, canWalkCampus, dellsam, dellsamDeck, dellsamLength, dellsamSections, dorm, gate,
  historyBase, historyForecourt, horizonBounds, pointInPolygon,
  hyedangBase, hyedangForecourt, hyedangPodium, hyedangStairs,
  libraryBase, libraryForecourt, libraryPorch, librarySteps,
  onPeacePlaza, peaceColumns, peaceCourts, peaceGardens, peacePlaza, peaceWall, surveyElevation, tower, waterfallPool,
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

test('Dellsam follows both surveyed ways, with passable banks and dry crossings between them', () => {
  assert.deepEqual(dellsam.point(0, 0), [-25.7, -193.3]);
  const top = dellsam.point(dellsamLength, 0);
  assert.ok(Math.hypot(top[0] - 226, top[1] + 441.5) < .01);
  assert.ok(Math.abs(dellsamLength - 353.516) < .01);
  assert.ok(dellsam.junction > 65 && dellsam.junction < 67);
  assert.equal(dellsamSections.reduce((count, segment) => count + segment.steps, 0), 219);
  assert.ok(dellsamDeck(dellsamLength) - dellsamDeck(0) > 40);
  const foot = dellsam.junction;
  for (let station = 0; station < foot; station += .5) {
    assert.equal(canWalkCampus(...dellsam.point(station, 1.1)), true, `lower approach at ${station.toFixed(1)}m`);
  }
  for (let station = foot + 1; station < dellsam.top - 1; station += .5) {
    const { left, right, center, water, bridge } = dellsam.crossSection(station);
    for (const offset of [left + 1.2, right - 1.2]) {
      const at = dellsam.point(station, offset);
      assert.equal(canWalkCampus(...at), true, `bank at ${station.toFixed(1)}m`);
      assert.ok(Math.abs(campusHeight(...at) - dellsamDeck(station)) < .13);
    }
    if (water) assert.equal(canWalkCampus(...dellsam.point(station, center)), bridge, `water at ${station.toFixed(1)}m`);
  }
});

test('walking follows the History Hall stairs', () => {
  const approach = historyForecourt.point(19, -5);
  assert.equal(canWalkCampus(...approach), true);
  assert.ok(campusHeight(...approach) > historyBase + 1.3);
  assert.equal(canWalkCampus(...historyForecourt.point(19, 5)), false);
});

test('both library entry flights meet the modeled third-floor threshold', () => {
  const at = v => libraryForecourt.point(1.0, v);
  const lower = campusHeight(...at(librarySteps.outer));
  const landing = campusHeight(...at((librarySteps.landing + libraryPorch.outer) / 2));
  const entrance = campusHeight(...at(libraryPorch.inner + .4));
  assert.ok(Math.abs(landing - lower - librarySteps.rise) < .002);
  assert.ok(Math.abs(entrance - landing - libraryPorch.rise) < .002);
  assert.ok(Math.abs(entrance - libraryBase) < .002);
  assert.equal(canWalkCampus(...at(libraryPorch.inner + .4)), true);
  assert.equal(canWalkCampus(...at(.3)), false);
});

test('Peace Plaza connects the road frontage and monument while blocking the surveyed solid features', () => {
  const route = [[10.8,-9.95],[18,-11.1],[37,-12.3],[50,-14.4],[62,-14.3],[78,-13.2],[93,-11.1],[106,-10.55]];
  for (let i = 1; i < route.length; i++) {
    const [[ax, az], [bx, bz]] = [route[i - 1], route[i]];
    for (let t = 0; t <= 1; t += .025) {
      const at = peacePlaza.point(ax + (bx - ax) * t, az + (bz - az) * t);
      assert.equal(onPeacePlaza(...at), true);
      assert.equal(canWalkCampus(...at), true);
    }
  }
  for (const [u, v] of [[61,-18],[61,-22],[54.8,-34.5],[67,-36.5],[60.8,-53.9]]) {
    assert.equal(canWalkCampus(...peacePlaza.point(u, v)), true);
  }
  const centre = peaceWall[Math.floor(peaceWall.length / 2)];
  assert.equal(canWalkCampus((centre.inner[0] + centre.outer[0]) / 2, (centre.inner[1] + centre.outer[1]) / 2), false);
  assert.equal(canWalkCampus(bear.x, bear.z), false);
  for (const at of peaceColumns) assert.equal(canWalkCampus(...at), false);
  for (const garden of peaceGardens) {
    const [u, v] = garden.plants[0];
    assert.equal(canWalkCampus(...peacePlaza.point(u, v)), false);
  }
  for (const court of peaceCourts) {
    const heights = court.outline.map(p => campusHeight(...p));
    assert.ok(Math.max(...heights) - Math.min(...heights) < .002);
    assert.equal(canWalkCampus(court.x, court.z), true);
  }
});

test('the packed Peace Plaza monument retains the named parts and a standard plaque texture', () => {
  const glb = readFileSync(new URL('../public/models/campus/peace-monument.glb', import.meta.url));
  const model = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  for (const name of ['PeaceBear', 'PeaceColumn']) {
    assert.ok(model.nodes.some(node => node.name === name && node.children.length > 0));
  }
  assert.equal(model.textures.length, 1);
  assert.equal(model.images[model.textures[0].source]?.mimeType, 'image/png');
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
