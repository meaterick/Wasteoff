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
import { eastHallHeight, eastHalls, engineeringHalls, engineeringHeight, modelledRoutes } from '../src/market/campusLayout.ts';
import { administrationFountain as fountain, campusWayProfiles, fountainWall, streetRoutes } from '../src/market/campusLayout.ts';
import { modelCampusBuildings } from '../src/market/campusArchitecture.ts';
import { campusModels, modelledBuildings } from '../src/market/campusModels.ts';
import engineeringSite from '../src/market/engineeringSite.json' with { type: 'json' };

const glbJson = file => {
  const glb = readFileSync(new URL(`../public/models/${file}.glb`, import.meta.url));
  return JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
};
const readJson = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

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

test('the three engineering halls take the measured plan and open onto ground at their floor levels', () => {
  assert.deepEqual(engineeringHalls.map(hall => hall.label), ['제1공학관', '제2공학관', '제3공학관']);
  assert.equal(engineeringHeight, 20.4);
  const outward = { northEast: [2, 0], jointSouth: [0, -2], jointNorth: [0, 2], head: [2, 0], southWest: [-2, 0] };
  for (const hall of engineeringHalls) {
    const building = campusBuildings.find(item => item.id === hall.id);
    assert.equal(building.outline, hall.outline, `${hall.label} uses the remeasured outline`);
    assert.equal(building.height, engineeringHeight);
    assert.ok(modelledBuildings.has(hall.id));
    assert.equal(canWalkCampus(...hall.frame.point(40, 8)), false, `${hall.label} classroom bar is solid`);
    assert.equal(canWalkCampus(...hall.frame.point(9, 35)), false, `${hall.label} head block is solid`);
    for (const [name, [u, v]] of Object.entries(engineeringSite.plan.entrances)) {
      const [x, z] = hall.frame.point(u + outward[name][0], v + outward[name][1]);
      const floor = name === 'head' ? hall.headDatum : hall.datum;
      assert.equal(canWalkCampus(x, z), true, `${hall.label} ${name} door is reachable`);
      assert.ok(Math.abs(campusHeight(x, z) - floor) < .4, `${hall.label} ${name} door meets the ground`);
    }
  }
});

test('인문관, 상경관 and 사범관 take their measured outlines, stay solid and open onto ground at their door levels', () => {
  assert.deepEqual(eastHalls.map(hall => hall.label), ['인문관', '상경관', '사범관']);
  assert.ok(Math.abs(eastHallHeight - 23.1) < 1e-9);
  for (const hall of eastHalls) {
    const building = campusBuildings.find(item => item.id === hall.id);
    assert.equal(building.outline, hall.outline, `${hall.label} uses the remeasured outline`);
    assert.equal(building.height, eastHallHeight);
    assert.ok(modelledBuildings.has(hall.id));
    for (const mass of hall.masses) {
      const xs = mass.outline.map(([x]) => x), zs = mass.outline.map(([, z]) => z);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
      assert.ok(pointInPolygon(x, z, mass.outline), `${hall.label} ${mass.name} centre lies in it`);
      assert.equal(canWalkCampus(x, z), false, `${hall.label} ${mass.name} is solid`);
      const deck = mass.deck ?? mass.base + 4.0 + 3.6 * (mass.floors - 1);
      if (mass.kind === 'glass' || deck > 16) continue;
      // A plaza roof carries the paving on over the building, so the ground may come right up under its deck.
      const roof = hall.datum + deck - (mass.roof === 'plaza' ? .05 : .5);
      for (let px = Math.min(...xs) + .5; px < Math.max(...xs); px += 1.5) {
        for (let pz = Math.min(...zs) + .5; pz < Math.max(...zs); pz += 1.5) {
          if (pointInPolygon(px, pz, mass.outline)) assert.ok(campusHeight(px, pz) < roof, `the ground stays under the ${hall.label} ${mass.name} roof`);
        }
      }
    }
    for (const [name, { at: [x, z], out: [dx, dz], level }] of Object.entries(hall.entrances)) {
      assert.equal(canWalkCampus(x + dx * 2, z + dz * 2), true, `${hall.label} ${name} door is reachable`);
      assert.ok(Math.abs(campusHeight(x + dx * 2, z + dz * 2) - hall.datum - level) < .4, `${hall.label} ${name} door meets the ground`);
    }
  }
});

test('인문관 plaza lies level with its arcade and the OSM steps climb to it from the road', () => {
  const hall = readJson('src/market/eastHallsSite.json').halls.find(item => item.label === '인문관');
  const pad = name => hall.pads.find(item => item.name === name);
  const plaza = pad(hall.plaza.pad), steps = pad(hall.plaza.steps);
  const floor = hall.datum + plaza.level - .12;
  for (const [x, z] of [[290, -200], [285, -203], [299, -212], [300, -195], ...hall.plaza.pavilions]) {
    assert.ok(pointInPolygon(x, z, plaza.outline), `${x}, ${z} lies on the plaza`);
    assert.equal(canWalkCampus(x, z), true, `the plaza is walkable at ${x}, ${z}`);
    assert.ok(Math.abs(campusHeight(x, z) - floor) < .02, `the plaza is level at ${x}, ${z}`);
  }
  const [x0, x1, z0, z1] = steps.rect;
  for (const z of [z0 + .5, (z0 + z1) / 2, z1 - .5]) {
    let below = -Infinity;
    for (let x = x0; x <= x1 + 1e-9; x += (x1 - x0) / 20) {
      const height = campusHeight(x, z);
      assert.equal(canWalkCampus(x, z), true, `the steps are walkable at ${x.toFixed(1)}, ${z}`);
      assert.ok(height > below, `the steps climb east at ${x.toFixed(1)}, ${z}`);
      below = height;
    }
    assert.ok(Math.abs(campusHeight(x0, z) - (hall.datum + steps.level[0] - .12)) < .06, 'the steps start at the road');
    assert.ok(Math.abs(campusHeight(x1, z) - floor) < .06, 'the steps arrive at the plaza');
  }
  // The model draws the mapped steps, so the procedural paths must not lay a second flight over them.
  for (const id of hall.plaza.routes) {
    const route = campusRoutes.find(line => line.id === id);
    assert.ok(route && modelledRoutes.has(id), `${id} is a mapped route the model draws`);
    assert.ok(route.points.every(([x, z]) => x >= x0 - 1 && x <= x1 + 1 && z >= z0 && z <= z1), `${id} lies on the modelled steps`);
  }
});

test('the graded ways share their nodes, climb within reason and arrive at the grounds laid over them', () => {
  // Ways that meet at a mapped node are laid at one height there.
  const nodes = new Map();
  for (const profile of campusWayProfiles) {
    if (profile.steps) continue;
    let run = 0;
    profile.points.forEach(([x, z], i) => {
      if (i) run += Math.hypot(x - profile.points[i - 1][0], z - profile.points[i - 1][1]);
      const k = profile.stations.findIndex(station => Math.abs(station - run) < 1e-3);
      if (k < 0) return;
      const key = `${Math.round(x * 100)},${Math.round(z * 100)}`;
      nodes.set(key, [...nodes.get(key) ?? [], { id: profile.id, height: profile.heights[k] }]);
    });
  }
  const shared = [...nodes.values()].filter(list => new Set(list.map(entry => entry.id)).size > 1);
  assert.ok(shared.length > 100);
  for (const list of shared) {
    const heights = list.map(entry => entry.height);
    assert.ok(Math.max(...heights) - Math.min(...heights) < .01, `ways ${list.map(entry => entry.id)} meet at one height`);
  }
  // No carriageway as drawn climbs more steeply than a short ramp over 2 m, even where it joins a wider way or runs
  // onto a forecourt, a deck or a building's pad.
  for (const route of campusRoutes) {
    if (!streetRoutes.has(route.kind) || route.bridge || modelledRoutes.has(route.id)) continue;
    for (let i = 1; i < route.points.length; i++) {
      const [ax, az] = route.points[i - 1], [bx, bz] = route.points[i], length = Math.hypot(bx - ax, bz - az);
      let before = NaN;
      for (let t = 0; t <= length; t += 2) {
        const x = ax + (bx - ax) * t / length, z = az + (bz - az) * t / length;
        if (x < campusBounds.left || x > campusBounds.right || z < campusBounds.back || z > campusBounds.front) {
          before = NaN;
          continue;
        }
        const height = campusHeight(x, z);
        assert.ok(!(Math.abs(height - before) / 2 > .35), `${route.id} climbs within 35% at ${x.toFixed(0)}, ${z.toFixed(0)}`);
        before = height;
      }
    }
  }
  // The turning loop at 사범관's west door is raised to the door instead of the door's pad bulging it.
  const hall = eastHalls.find(item => item.label === '사범관');
  const loop = campusRoutes.find(route => route.id === 1448530753).points.map(([x, z]) => campusHeight(x, z));
  const door = hall.datum + hall.entrances.turret.level;
  assert.ok(Math.max(...loop) > door - .2 && Math.min(...loop) > door - 1, 'the loop lies at the door');
  // The fountain stands on a wall toward the avenue, which runs past it level across, and slopes to the plaza.
  assert.equal(fountainWall(fountain.x - 10, fountain.z + 10), 1);
  assert.equal(fountainWall(fountain.x + 10, fountain.z - 10), 0);
  const avenue = campusWayProfiles.find(profile => profile.id === 280575868);
  for (let i = 1; i < avenue.points.length; i++) {
    const [ax, az] = avenue.points[i - 1], [bx, bz] = avenue.points[i], length = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / length, nz = (bx - ax) / length, reach = avenue.half - .3;
    for (let t = 0; t <= length; t += 1) {
      const x = ax + (bx - ax) * t / length, z = az + (bz - az) * t / length;
      if (Math.hypot(x - fountain.x, z - fountain.z) > 35) continue;
      const centre = campusHeight(x, z);
      for (const side of [-1, 1]) {
        assert.ok(Math.abs(campusHeight(x + nx * reach * side, z + nz * reach * side) - centre) < .15, `the avenue is level across at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    }
  }
});

test('every registered campus model has a build entry and the named nodes it is placed by', () => {
  const manifest = readJson('scripts/campus-models.json');
  for (const model of manifest.models) assert.ok(readFileSync(new URL(`../${model.script}`, import.meta.url)).length, model.script);
  for (const model of campusModels) {
    const entry = manifest.models.find(item => item.output === `public/models/${model.file}.glb`);
    assert.ok(entry, `${model.file} is built by scripts/campus-models.json`);
    const nodes = new Set(glbJson(model.file).nodes.map(node => node.name));
    for (const placement of model.placements) {
      assert.ok(Number.isFinite(placement.yaw) && placement.at.every(Number.isFinite), placement.name);
      if (placement.node) {
        assert.ok(nodes.has(placement.node), `${model.file} has ${placement.node}`);
        assert.ok(entry.keepNames && entry.nodes.includes(placement.node), `${placement.node} survives gltfpack`);
      }
    }
    for (const id of model.replaces) assert.ok(campusBuildings.some(building => building.id === id), `${model.file} replaces ${id}`);
  }
});

test('the procedural halls are finite, detailed, and leave the modelled buildings to their models', () => {
  const triangles = new Map();
  const points = [];
  const count = (finish, n) => triangles.set(finish, (triangles.get(finish) ?? 0) + n);
  modelCampusBuildings({
    part(shape, at, size, color) {
      assert.ok([...at, ...size].every(Number.isFinite), `${shape} ${color}`);
      count(color, 12);
      points.push(at);
    },
    shell(outline, base, roof) { assert.ok(roof > base); },
    mesh(vertices, indices, finish) {
      assert.ok(vertices.every(Number.isFinite), finish);
      assert.ok(indices.every(index => index * 3 < vertices.length), finish);
      count(finish, indices.length / 3);
      for (let i = 0; i < vertices.length; i += 3) points.push([vertices[i], vertices[i + 1], vertices[i + 2]]);
    },
    beomjeong() {},
    sign() {},
  });
  for (const finish of ['campus-brick', 'warm-brick', 'stone-plinth', 'stone-cladding', 'glazing-hall', 'glazing-tower', 'plant-louvre', 'window-frame']) {
    assert.ok(triangles.get(finish) > 0, `${finish} is used`);
  }
  for (const hall of engineeringHalls) {
    const inside = points.filter(([x, , z]) => {
      const [u, v] = hall.frame.project(x, z);
      return u > 2 && u < 78 && v > 2 && v < 14.5;
    });
    assert.equal(inside.length, 0, `${hall.label} is not generated procedurally`);
  }
  for (const hall of eastHalls) {
    const inside = points.filter(([x, , z]) => pointInPolygon(x, z, hall.outline));
    assert.equal(inside.length, 0, `${hall.label} is not generated procedurally`);
  }
  const total = [...triangles.values()].reduce((sum, n) => sum + n, 0);
  assert.ok(total < 1_600_000, `procedural buildings stay within budget (${total} triangles)`);
});

test('campus shots are uniquely named views the preview can frame', () => {
  const { shots } = readJson('scripts/campus-shots.json');
  const names = new Set();
  for (const shot of shots) {
    assert.match(shot.name, /^[a-z0-9-]+$/);
    assert.ok(!names.has(shot.name), `${shot.name} is unique`);
    names.add(shot.name);
    const kinds = [shot.tour, shot.stop, shot.position && shot.focus, shot.at].filter(Boolean);
    assert.equal(kinds.length, 1, `${shot.name} has exactly one kind of view`);
    if (shot.at) assert.equal(canWalkCampus(...shot.at), true, `${shot.name} stands on walkable ground`);
  }
});
