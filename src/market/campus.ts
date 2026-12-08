import * as THREE from 'three';
import { modelCampusBuildings, orderedRing, triangulate, type CampusPart, type Vector } from './campusArchitecture';
import {
  administrationFountain as fountain, bear, campusAreas, campusBounds, campusHeight, campusMarkers, campusOutline, campusRoutes, gate,
  horizonBounds, outdoorColliders, park, plaza, pointInPolygon, stadiumArea, tower, waterfallPool, distanceToSegment, extents, type MapPoint,
} from './campusLayout';
import { canvasMap } from './textures';

type Keep = <T extends { dispose(): void }>(resource: T) => T;

const forestry = ['#526a39', '#52634d', '#49704d', '#66774a', '#64794d', '#6e8053'];
const asphalt = '#626967';
const pavement = '#b2afa3';
const brick = '#a87864';
const paint = '#ede7d8';
const gateBlue = '#29537a';
const streetRoutes = new Set(['secondary', 'tertiary', 'residential', 'service', 'primary', 'living_street', 'unclassified']);
const surveyedAreas = campusAreas.map(area => ({ ...area, ...extents(area.outline) }));
const woods = surveyedAreas.filter(area => area.kind === 'wood');
const inBounds = (x: number, z: number, shape: ReturnType<typeof extents>) =>
  x > shape.left && x < shape.right && z > shape.back && z < shape.front;

export function buildCampus(scene: THREE.Scene, keep: Keep, redraw: () => void, isActive: () => boolean) {
  const district = new THREE.Group();
  district.name = 'Jukjeon Campus — surveyed map';
  scene.add(district);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const material = (color: string) => {
    let mat = materials.get(color);
    if (!mat) {
      mat = keep(new THREE.MeshStandardMaterial({
        color: color === 'hyedang' ? '#b87c5b' : color === 'tower' ? '#c6bdad' : color,
        roughness: .84, envMapIntensity: .18,
      }));
      materials.set(color, mat);
    }
    return mat;
  };

  const loader = new THREE.TextureLoader();
  for (const [key, file, normal] of [
    ['hyedang', 'campus/hyedang-brick', false], ['tower', 'campus/tower-granite', false],
    [asphalt, 'asphalt_02_nor_gl', true], [pavement, 'concrete_tiles_nor_gl', true],
  ] as const) {
    const tex = keep(loader.load(`/textures/${file}.webp`, texture => {
      if (!isActive()) return;
      const mat = material(key);
      if (normal) {
        mat.normalMap = texture;
        mat.normalScale.set(.49, .49);
      } else {
        texture.colorSpace = THREE.SRGBColorSpace;
        mat.map = texture;
      }
      mat.needsUpdate = true;
      redraw();
    }, undefined, redraw));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
  }

  const shapes: Record<CampusPart, THREE.BufferGeometry> = {
    box: keep(new THREE.BoxGeometry(1, 1, 1)),
    tree: keep(new THREE.SphereGeometry(1, 10, 7)),
    rock: keep(new THREE.IcosahedronGeometry(1, 0)),
    column: keep(new THREE.CylinderGeometry(1, 1, 1, 10)),
    octagon: keep(new THREE.CylinderGeometry(1, 1, 1, 8)),
    cone: keep(new THREE.ConeGeometry(1, 1, 8)),
    pyramid: keep(new THREE.ConeGeometry(1, 1, 4)),
    disc: keep(new THREE.CylinderGeometry(1, 1, 1, 24).rotateX(Math.PI / 2)),
  };
  const clusters = new Map<string, { shape: CampusPart; finish: string; instances: { matrix: THREE.Matrix4; color: string }[] }>();
  const transform = new THREE.Object3D();
  function part(shape: CampusPart, at: Vector, size: Vector, color: string, rotation = 0) {
    const finish = color === 'tower' ? 'tower' : '#ffffff';
    const key = `${shape}:${finish}:${Math.floor(at[0] / 80)},${Math.floor(at[2] / 80)}`;
    let group = clusters.get(key);
    if (!group) {
      group = { shape, finish, instances: [] };
      clusters.set(key, group);
    }
    transform.position.set(...at);
    transform.rotation.set(0, rotation, 0);
    transform.scale.set(...size);
    transform.updateMatrix();
    group.instances.push({ matrix: transform.matrix.clone(), color: finish === 'tower' ? '#ffffff' : color });
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, yaw = 0) =>
    part('box', [x, y, z], [w, h, d], color, yaw);

  function sign(title: string, at: Vector, width: number, height: number, yaw = 0, color = '#263f49') {
    const map = keep(canvasMap(Math.round(Math.min(1400, 170 * width / height)), 170, ctx => {
      const w = ctx.canvas.width;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, 170);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f4f1e5';
      ctx.font = '760 108px Pretendard, "Noto Sans KR", sans-serif';
      ctx.fillText(title, w / 2, 89, w - 22);
    }));
    const panel = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), keep(new THREE.MeshBasicMaterial({
      map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1,
    })));
    panel.position.set(...at);
    panel.rotation.y = yaw;
    district.add(panel);
  }

  const surfaces = new Map<string, { color: string; vertices: number[]; indices: number[]; uv: number[]; cast: boolean }>();
  function addMesh(vertices: number[], indices: number[], color: string, uv?: number[], cast = false) {
    if (!vertices.length || !indices.length) return;
    const key = `${color}:${Number(cast)}:${Math.floor(vertices[0] / 120)},${Math.floor(vertices[2] / 120)}`;
    let batch = surfaces.get(key);
    if (!batch) {
      batch = { color, vertices: [], indices: [], uv: [], cast };
      surfaces.set(key, batch);
    }
    const base = batch.vertices.length / 3;
    for (const value of vertices) batch.vertices.push(value);
    for (const index of indices) batch.indices.push(index + base);
    for (const value of uv ?? Array.from({ length: vertices.length / 3 * 2 }, () => 0)) batch.uv.push(value);
  }

  function shell(outline: MapPoint[], base: number, cap: number, facade: string, top: string) {
    const ring = orderedRing(outline);
    const vertices: number[] = [];
    const triangles: number[] = [];
    const uv: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const footA = Math.min(base, campusHeight(...a) - .3), footB = Math.min(base, campusHeight(...b) - .3);
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.1;
      const index = vertices.length / 3;
      vertices.push(a[0], footA, a[1], a[0], cap, a[1], b[0], footB, b[1], b[0], cap, b[1]);
      triangles.push(index, index + 1, index + 2, index + 2, index + 1, index + 3);
      uv.push(0, footA / 2, 0, cap / 2, length, footB / 2, length, cap / 2);
    }
    addMesh(vertices, triangles, facade, uv, true);
    addMesh(ring.flatMap(([x, z]) => [x, cap, z]), triangulate(ring).flatMap(([a, b, c]) => [c, b, a]), top, undefined, true);
  }

  const dx = campusBounds.right - campusBounds.left;
  const dz = campusBounds.front - campusBounds.back;
  const ground = keep(new THREE.PlaneGeometry(dx + 8, dz + 8, Math.ceil(dx / 6), Math.ceil(dz / 6)));
  ground.rotateX(-Math.PI / 2);
  ground.translate((campusBounds.left + campusBounds.right) / 2, -.37, (campusBounds.front + campusBounds.back) / 2);
  const vertices = ground.attributes.position;
  const uv = ground.attributes.uv;
  const tint = new THREE.Color();
  const cols: number[] = [];
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i);
    const z = vertices.getZ(i);
    vertices.setY(i, campusHeight(x, z) - .37);
    uv.setXY(i, x / 3.2, z / 3.2);
    const wooded = woods.some(area => inBounds(x, z, area) && pointInPolygon(x, z, area.outline));
    const inside = pointInPolygon(x, z, campusOutline);
    const variation = Math.sin(x * .052) * Math.cos(z * .061) * .045 + Math.sin(x * .73 - z * .69) * .016;
    tint.set(wooded ? '#586d49' : inside ? '#829571' : '#878d75').offsetHSL(variation * .17, variation * .5, variation);
    cols.push(tint.r, tint.g, tint.b);
  }
  ground.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  ground.computeVertexNormals();
  const grain = keep(canvasMap(128, 128, ctx => {
    let seed = 3131;
    const pixels = ctx.createImageData(128, 128);
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const shade = 189 + (seed >>> 26);
      pixels.data.set([shade, shade, shade, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
  }));
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  const groundMesh = new THREE.Mesh(ground, keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 1, envMapIntensity: .14 })));
  groundMesh.receiveShadow = true;
  district.add(groundMesh);

  // The immediate campus uses the dense grid. The surrounding hills continue on the wider survey tile.
  const geo = horizonBounds;
  const terrainPhoto = keep(loader.load('/textures/campus/terrain-jukjeon.webp', texture => {
    if (!isActive()) return;
    texture.colorSpace = THREE.SRGBColorSpace;
    const body = groundMesh.material;
    body.onBeforeCompile = shader => {
      shader.uniforms.terrainPhoto = { value: texture };
      shader.vertexShader = 'varying vec3 tourWorldPosition;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n tourWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = 'uniform sampler2D terrainPhoto;\n varying vec3 tourWorldPosition;\n' + shader.fragmentShader.replace('#include <color_fragment>',
        `#include <color_fragment>
          vec2 geoUv = (tourWorldPosition.xz - vec2(${geo.left}.0, ${geo.back}.0)) / vec2(${geo.right - geo.left}.0, ${geo.front - geo.back}.0);
          vec3 aerial = texture2D(terrainPhoto, clamp(geoUv, 0.0, 1.0)).rgb;
          float aerialMix = mix(0.28, 0.92, smoothstep(12.0, 255.0, distance(cameraPosition, tourWorldPosition)));
          diffuseColor.rgb = mix(diffuseColor.rgb, aerial, aerialMix);`);
    };
    body.needsUpdate = true;
    backdropMaterial.color.set('#ffffff');
    backdropMaterial.map = texture;
    backdropMaterial.needsUpdate = true;
    redraw();
  }, undefined, redraw));
  terrainPhoto.anisotropy = 8;
  const backdropMaterial = keep(new THREE.MeshStandardMaterial({ color: '#637b57', roughness: 1, envMapIntensity: .20 }));
  const fringe: [number, number, number, number][] = [
    [geo.left, campusBounds.left, geo.back, geo.front],
    [campusBounds.right, geo.right, geo.back, geo.front],
    [campusBounds.left, campusBounds.right, geo.back, campusBounds.back],
    [campusBounds.left, campusBounds.right, campusBounds.front, geo.front],
  ];
  for (const [left, right, back, front] of fringe) {
    const width = right - left;
    const length = front - back;
    const mesh = keep(new THREE.PlaneGeometry(width, length, Math.ceil(width / 32), Math.ceil(length / 32)));
    mesh.rotateX(-Math.PI / 2);
    mesh.translate((right + left) / 2, -.52, (front + back) / 2);
    const vertices = mesh.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i), z = vertices.getZ(i);
      vertices.setY(i, campusHeight(x, z) - .52);
      mesh.attributes.uv.setXY(i, (x - geo.left) / (geo.right - geo.left), (z - geo.back) / (geo.front - geo.back));
    }
    mesh.computeVertexNormals();
    const patch = new THREE.Mesh(mesh, backdropMaterial);
    patch.receiveShadow = true;
    district.add(patch);
  }

  function sampled(points: MapPoint[], spacing: number) {
    const output: MapPoint[] = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing);
      for (let j = 0; j < steps; j++) output.push([a[0] + (b[0] - a[0]) * j / steps, a[1] + (b[1] - a[1]) * j / steps]);
    }
    output.push(points[points.length - 1]);
    return output;
  }

  function ribbon(points: MapPoint[], width: number, height: number, color: string) {
    const path = sampled(points, 3);
    const strips = Math.max(1, Math.ceil(width / 2.7));
    const stride = strips + 1;
    const vertices: number[] = [];
    const indices: number[] = [];
    const uv: number[] = [];
    path.forEach(([x, z], i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const length = Math.hypot(dx, dz) || 1;
      for (let strip = 0; strip <= strips; strip++) {
        const across = (strip / strips - .5) * width;
        const xx = x - dz / length * across;
        const zz = z + dx / length * across;
        vertices.push(xx, campusHeight(xx, zz) + height, zz);
        uv.push(xx / 2.4, zz / 2.4);
        if (i && strip < strips) {
          const a = (i - 1) * stride + strip, b = i * stride + strip;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    });
    addMesh(vertices, indices, color, uv);
  }

  function cover(outline: MapPoint[], off: number, color: string) {
    const vertices: number[] = [];
    const indices: number[] = [];
    const uv: number[] = [];
    const middle = (a: MapPoint, b: MapPoint): MapPoint => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    function tile(a: MapPoint, b: MapPoint, c: MapPoint, depth: number) {
      if (depth) {
        const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        tile(a, ab, ca, depth - 1); tile(ab, b, bc, depth - 1); tile(ca, bc, c, depth - 1); tile(ab, bc, ca, depth - 1);
        return;
      }
      const i = vertices.length / 3;
      for (const [x, z] of [a, c, b]) {
        vertices.push(x, campusHeight(x, z) + off, z);
        uv.push(x / 2.8, z / 2.8);
      }
      indices.push(i, i + 1, i + 2);
    }
    for (const [a, b, c] of triangulate(outline)) tile(outline[a], outline[b], outline[c], 4);
    addMesh(vertices, indices, color, uv);
  }
  for (const area of surveyedAreas) {
    if (area.kind === 'paved') cover(area.outline, -.086, area.id === 837268905 ? pavement : brick);
    if (area.kind === 'water') cover(area.outline, -.12, '#497d81');
    if (area.kind === 'pitch') cover(area.outline, -.09, area.id === stadiumArea.id ? '#945751' : area.use === 'tennis' ? '#627d83' : '#63836a');
  }

  for (const line of campusRoutes) {
    if (line.points.length < 2) continue;
    const road = streetRoutes.has(line.kind);
    const street = road && line.width > 6;
    if (street) ribbon(line.points, line.width + 2.45, -.215, '#9e9c91');
    ribbon(line.points, line.width, road ? -.13 : -.046,
      road ? asphalt : line.kind === 'path' ? '#a5a292' : pavement);
    if (street && line.width >= 10) {
      const dashes = sampled(line.points, 5.6);
      for (let i = 1; i < dashes.length; i += 2) {
        const [x, z] = dashes[i - 1], [endX, endZ] = dashes[i];
        const length = Math.hypot(endX - x, endZ - z);
        if (length < 2.5) continue;
        const reach = Math.min(.38, 2.4 / length);
        ribbon([[x, z], [x + (endX - x) * reach, z + (endZ - z) * reach]], .12, -.112,
          line.kind === 'secondary' ? '#d1b367' : '#dedacb');
      }
    }
    if (line.crossing) {
      const bars = sampled(line.points, .74);
      for (let i = 1; i < bars.length; i++) {
        const [x, z] = bars[i - 1], [nx, nz] = bars[i];
        ribbon([[x, z], [x + (nx - x) * .47, z + (nz - z) * .47]], Math.max(2.5, line.width), -.038, paint);
      }
    }
    if (line.kind === 'steps') {
      const tops = sampled(line.points, .40);
      for (let i = 1; i < tops.length; i++) {
        const [ax, az] = tops[i - 1], [bx, bz] = tops[i];
        const x = (ax + bx) / 2, z = (az + bz) / 2;
        const a = campusHeight(ax, az), b = campusHeight(bx, bz);
        const yaw = -Math.atan2(bz - az, bx - ax);
        box(x, Math.max(a, b) - .11, z, Math.hypot(bx - ax, bz - az) + .025, .22 + Math.abs(b - a), line.width, pavement, yaw);
      }
    }
  }

  modelCampusBuildings({ part, shell, sign });

  // The actual approach has an open intersection and a freestanding split granite tower.
  const towerY = campusHeight(tower.x, tower.z);
  part('column', [tower.x, towerY + .43, tower.z], [5.95, .91, 5.95], 'tower');
  part('octagon', [tower.x, towerY + 1.10, tower.z], [2.05, 1.22, 2.05], '#dbd3bd');
  const bearing = .38;
  for (const side of [-1, 1]) {
    const offset = side * .57;
    box(tower.x + Math.cos(bearing) * offset, towerY + 8.40, tower.z - Math.sin(bearing) * offset,
      .98, 13.65, 1.93, 'tower', bearing);
    part('disc', [tower.x + side * 3.47, towerY + 1.64, tower.z + 1.25], [1.12, 1.12, .27], '#d7d2bc', bearing + side * .29);
    box(tower.x + side * 3.47, towerY + 1.66, tower.z + 1.43, .57, .57, .08, '#8b8c79', bearing + side * .29);
  }
  box(tower.x, towerY + 15.03, tower.z, 2.09, .88, 1.94, 'tower', bearing);
  part('pyramid', [tower.x, towerY + 16.35, tower.z], [1.49, 1.82, 1.49], '#b87d59', bearing + Math.PI / 4);
  sign('DKU', [tower.x + .46, towerY + 12.06, tower.z + 1.16], 2.43, 1.28, bearing, gateBlue);
  sign('1947', [tower.x + .43, towerY + 11.12, tower.z + 1.12], 1.67, .48, bearing, gateBlue);
  sign('단국대학교 죽전캠퍼스', [gate.x - 4, campusHeight(gate.x - 4, gate.z) + 1.25, gate.z + 1], 4.9, .55, .72);

  function circle(x: number, z: number, radius: number, size = 56): MapPoint[] {
    return Array.from({ length: size }, (_, i) => [x + Math.cos(i * Math.PI * 2 / size) * radius, z + Math.sin(i * Math.PI * 2 / size) * radius]);
  }
  // Fountain and Dellsam watercourse aligned to the paved paths shown in the archival photos.
  const fountainY = campusHeight(fountain.x, fountain.z);
  part('column', [fountain.x, fountainY - .27, fountain.z], [8.1, .53, 8.1], '#4c5250');
  part('column', [fountain.x, fountainY + .008, fountain.z], [7.62, .06, 7.62], '#497780');
  part('column', [fountain.x, fountainY + .21, fountain.z], [2.8, .48, 2.8], '#4c514d');
  for (let i = 0; i < 18; i++) {
    const angle = i * Math.PI * 2 / 18;
    part('column', [fountain.x + 2.45 * Math.cos(angle), fountainY + .80, fountain.z + 2.45 * Math.sin(angle)], [.022, .70, .022], '#bad5d6');
  }
  part('column', [fountain.x, fountainY + 2.44, fountain.z], [.073, 4.16, .073], '#d1e5e2');
  ribbon([[97, -311], [107, -321], [112, -327], [115.7, -332], [121.5, -333], [129, -338], [137, -347]], 2.25, -.007, '#487f83');

  cover(circle(plaza.x, plaza.z, 24.9), -.058, '#ccbba7');
  for (const [i, radius] of [5.3, 8.9, 13.1, 17.2, 21.6, 24.7].entries()) {
    const ring = circle(plaza.x, plaza.z, radius);
    ribbon([...ring, ring[0]], i % 2 ? 1.22 : .39, -.043, i % 2 ? '#af8575' : '#e3d7c2');
  }
  const bearY = campusHeight(bear.x, bear.z);
  for (const [i, width] of [4.65, 3.6, 3.33, 2.98].entries()) {
    box(bear.x, bearY + .15 + i * .30, bear.z, width, .31, width * .86, i % 2 ? '#c6c7be' : '#d7d5c6', -.48);
  }
  const bearAt = (along: number, up: number, side: number): Vector =>
    [bear.x + along * .89 + side * .46, bearY + up, bear.z + along * .46 - side * .89];
  part('tree', bearAt(0, 2.54, 0), [1.29, .66, .57], '#69604e', -.48);
  part('tree', bearAt(1.04, 2.61, 0), [.63, .58, .46], '#756650', -.48);
  part('tree', bearAt(1.60, 2.58, 0), [.41, .34, .34], '#685848', -.48);
  part('tree', bearAt(1.91, 2.49, 0), [.27, .17, .23], '#4d473a', -.48);
  for (const side of [-1, 1]) {
    part('tree', bearAt(1.53, 2.88, side * .20), [.14, .17, .12], '#6b5e48', -.48);
    for (const end of [-1, 1]) {
      part('tree', bearAt(end * .82, 1.83, side * .44), [.22, .64, .2], '#5b5445', -.48);
      part('tree', bearAt(end * .82 + .15, 1.28, side * .44), [.29, .135, .22], '#5b5445', -.48);
    }
  }
  sign('평화의광장', [plaza.x + 3, campusHeight(plaza.x + 3, plaza.z + 15) + 1.17, plaza.z + 15], 3.5, .57, .6);

  const pond = extents(waterfallPool.outline);
  const cliffX = pond.x + 2;
  const cliffZ = pond.front + 1;
  // The waterfall runs down staggered rock shelves into the mapped basin.
  for (let tier = 0; tier < 6; tier++) {
    for (let i = -7; i <= 7; i++) {
      const x = cliffX + i * 2.1;
      const z = cliffZ + tier * 1.85 + Math.sin(i * 1.62) * 1.48;
      const h = 1.3 + tier * .43 + ((i + 8) * 17 % 8) * .33;
      part('rock', [x, campusHeight(x, z) + .35 + tier * .48, z], [2.1, h, 2.25], ['#8a8577', '#766f61', '#aaa18d'][(i + 9) % 3], i * 1.7);
    }
    const x = cliffX + Math.sin(tier) * 1.04;
    const z = cliffZ + tier * 1.85 - 2.2;
    const y = campusHeight(x, z) + .36 + tier * .67;
    for (let strand = -4; strand <= 4; strand++) {
      box(x + strand * .36, y + 1.02 + Math.cos(strand) * .22, z - Math.abs(strand) * .085,
        .16 + tier * .018, 3.0 + tier * .19 - Math.abs(strand) * .12, .22, strand % 2 ? '#d6e5df' : '#b7d5ce');
    }
  }
  const shelter = { x: pond.right + 4.4, z: pond.z - 4.0 };
  const deck = campusHeight(shelter.x, shelter.z);
  part('octagon', [shelter.x, deck + .08, shelter.z], [4.2, .33, 4.2], '#9a8d77');
  part('octagon', [shelter.x, deck + .33, shelter.z], [3.72, .20, 3.72], '#755941');
  for (let j = 0; j < 8; j++) {
    const angle = j * Math.PI / 4;
    part('column', [shelter.x + Math.cos(angle) * 3.19, deck + 1.78, shelter.z + Math.sin(angle) * 3.19], [.19, 2.86, .19], '#946743');
  }
  for (const [height, radius, thickness] of [[3.18, 4.52, .28], [3.52, 4.16, .44], [3.96, 3.55, .53], [4.47, 2.68, .56]]) {
    part('octagon', [shelter.x, deck + height, shelter.z], [radius, thickness, radius], '#3f4648', Math.PI / 8);
  }
  part('cone', [shelter.x, deck + 5.24, shelter.z], [2.47, 1.44, 2.47], '#42494a', Math.PI / 8);
  sign('폭포공원', [park.x, campusHeight(park.x, park.z) + 1.44, park.z], 2.98, .47);

  const centre = extents(stadiumArea.outline);
  const tangent = new THREE.Vector2(1, .93).normalize();
  const sportPoint = (along: number, across: number): MapPoint =>
    [centre.x + along * tangent.x - across * tangent.y, centre.z + along * tangent.y + across * tangent.x];
  const pitch = [sportPoint(-50, -27), sportPoint(50, -27), sportPoint(50, 27), sportPoint(-50, 27)];
  cover(pitch, -.044, '#577e58');
  const line = (points: MapPoint[]) => ribbon(points, .14, -.02, '#e9eadd');
  line([...pitch, pitch[0]]);
  line([sportPoint(0, -27), sportPoint(0, 27)]);
  const ring = circle(0, 0, 9.15, 40).map(([a, b]) => sportPoint(a, b));
  line([...ring, ring[0]]);
  for (const end of [-1, 1]) {
    line([sportPoint(end * 50, -17), sportPoint(end * 34, -17), sportPoint(end * 34, 17), sportPoint(end * 50, 17)]);
    const a = sportPoint(end * 50, -3.66), b = sportPoint(end * 50, 3.66);
    const [centerX, centerZ] = sportPoint(end * 50, 0);
    for (const [x, z] of [a, b]) part('column', [x, campusHeight(x, z) + 1.12, z], [.058, 2.43, .058], paint);
    box(centerX, campusHeight(centerX, centerZ) + 2.32, centerZ, .12, .11, 7.32, paint, -Math.atan2(tangent.y, tangent.x));
  }

  function busShelter(x: number, z: number, label: string) {
    const y = campusHeight(x, z);
    for (const dx of [-1.85, 1.85]) {
      box(x + dx, y + 1.03, z, .12, 2.33, .13, '#495a5b');
      box(x + dx, y + 1.18, z - .49, .10, 1.93, .82, '#64848a');
    }
    box(x, y + 2.30, z - .36, 4, .17, 1.79, '#505e62');
    box(x, y + 2.24, z + .56, 3.88, .19, .11, '#537881');
    box(x, y + .43, z - .56, 2.72, .10, .47, '#8a7562');
    sign(label, [x, y + 2.24, z + .632], 2.38, .17, 0, '#325661');
  }
  for (const marker of campusMarkers) {
    const [x, z] = marker.at;
    if (marker.kind === 'bus' && /단국대/.test(marker.label)) busShelter(x, z, marker.label);
    if (marker.kind === 'statue' && /설립자상|이황좌상/.test(marker.label)) {
      const y = campusHeight(x, z);
      part('octagon', [x, y + .62, z], [1.15, 1.26, 1.15], '#aeab9c');
      part('rock', [x, y + 1.91, z], [.51, .76, .44], '#cecab7');
      part('tree', [x, y + 2.63, z + .04], [.29, .38, .30], '#d0cbba');
    }
  }

  // Build a spatial shortlist for vegetation so it stays off the imported paths and footprints.
  const sections = campusRoutes.flatMap(route => route.points.slice(1).map((b, i) => ({
    a: route.points[i], b, width: route.width / 2 + 2.6,
  })));
  const sectionBins = new Map<string, typeof sections>();
  const grid = 28;
  for (const section of sections) {
    const { a, b, width } = section;
    for (let x = Math.floor((Math.min(a[0], b[0]) - width) / grid); x <= Math.floor((Math.max(a[0], b[0]) + width) / grid); x++) {
      for (let z = Math.floor((Math.min(a[1], b[1]) - width) / grid); z <= Math.floor((Math.max(a[1], b[1]) + width) / grid); z++) {
        const cell = `${x},${z}`;
        const bin = sectionBins.get(cell);
        if (bin) bin.push(section);
        else sectionBins.set(cell, [section]);
      }
    }
  }
  let seed = 67153;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function tree(x: number, z: number, scale: number, pine: boolean, variant: number) {
    const y = campusHeight(x, z);
    const height = (pine ? 7.6 : 4.9) * scale;
    const color = forestry[variant % forestry.length];
    part('column', [x, y + height * .39, z], [.17 * scale, height * .83, .17 * scale], '#665746');
    if (pine) {
      for (let i = 0; i < 4; i++) {
        const angle = i * 2.31 + variant * .31;
        const radial = (i < 3 ? 1.47 : .3) * scale;
        const canopy = (1.71 - i * .13) * scale;
        part('tree', [x + Math.cos(angle) * radial, y + height * (.69 + i * .082), z + Math.sin(angle) * radial],
          [canopy * 1.43, canopy * .63, canopy], color, angle);
      }
    } else {
      part('tree', [x, y + height * .91, z], [1.65 * scale, 1.83 * scale, 1.56 * scale], color, variant * .5);
      part('tree', [x - .78 * scale, y + height * .72, z + .46], [1.14 * scale, 1.35 * scale, 1.28 * scale], color, variant);
      part('tree', [x + .91 * scale, y + height * .78, z - .57], [1.06 * scale, 1.39 * scale, 1.22 * scale], color, variant * .7);
    }
  }
  const noTrees = surveyedAreas.filter(area => ['pitch', 'paved', 'water'].includes(area.kind));
  for (let i = 0; i < 4300; i++) {
    const x = campusBounds.left + rand() * dx, z = campusBounds.back + rand() * dz;
    const inWood = woods.some(area => inBounds(x, z, area) && pointInPolygon(x, z, area.outline));
    if (!inWood && rand() < .74) continue;
    if (Math.hypot(x - tower.x, z - tower.z) < 12 ||
      Math.hypot(x - fountain.x, z - fountain.z) < 12 || Math.hypot(x - plaza.x, z - plaza.z) < 33) continue;
    const bin = sectionBins.get(`${Math.floor(x / grid)},${Math.floor(z / grid)}`);
    if (bin?.some(s => distanceToSegment(x, z, s.a, s.b) < s.width)) continue;
    if (outdoorColliders.some(shape => Math.abs(x - shape.x) < shape.width / 2 + 4 && Math.abs(z - shape.z) < shape.depth / 2 + 4)) continue;
    if (noTrees.some(area => inBounds(x, z, area) && pointInPolygon(x, z, area.outline))) continue;
    tree(x, z, .61 + rand() * .76, inWood ? i % 6 !== 5 : i % 6 === 2, i);
  }

  for (const batch of surfaces.values()) {
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.vertices, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uv, 2));
    geometry.setIndex(batch.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material(batch.color));
    mesh.castShadow = batch.cast;
    mesh.receiveShadow = true;
    district.add(mesh);
  }

  const color = new THREE.Color();
  for (const { shape, finish, instances } of clusters.values()) {
    const mesh = keep(new THREE.InstancedMesh(shapes[shape], material(finish), instances.length));
    instances.forEach((instance, i) => {
      mesh.setMatrixAt(i, instance.matrix);
      mesh.setColorAt(i, color.set(instance.color));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = shape === 'tree' || shape === 'cone' || shape === 'octagon' || shape === 'pyramid' || finish === 'tower';
    mesh.receiveShadow = true;
    district.add(mesh);
  }

  // NIR/visible vegetation cover controls the larger mixed crowns outside the detailed paths.
  keep(loader.load('/textures/campus/forest-cover.webp', texture => {
    if (!isActive()) return;
    const mask = texture.image as HTMLImageElement;
    const sample = document.createElement('canvas');
    sample.width = mask.width;
    sample.height = mask.height;
    const context = sample.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(mask, 0, 0);
    const density = context.getImageData(0, 0, mask.width, mask.height).data;
    const crowns = new Map<string, { matrix: THREE.Matrix4; color: THREE.Color }[]>();
    const shade = new THREE.Color();
    const placement = new THREE.Object3D();
    for (let z = -2350; z <= 1480; z += 22) {
      for (let x = -1510; x <= 1930; x += 22) {
        const px = x + (rand() - .5) * 17;
        const pz = z + (rand() - .5) * 17;
        const col = Math.floor((px - geo.left) / (geo.right - geo.left) * mask.width);
        const row = Math.floor((geo.front - pz) / (geo.front - geo.back) * mask.height);
        const cover = density[(row * mask.width + col) * 4] / 255;
        if (cover < .73 || rand() > .13 + cover * .83) continue;
        const near = px > campusBounds.left && px < campusBounds.right && pz > campusBounds.back && pz < campusBounds.front;
        if (near && !woods.some(area => inBounds(px, pz, area) && pointInPolygon(px, pz, area.outline))) continue;
        const bin = sectionBins.get(`${Math.floor(px / grid)},${Math.floor(pz / grid)}`);
        if (bin?.some(section => distanceToSegment(px, pz, section.a, section.b) < section.width + 8)) continue;
        const radius = 6.6 + rand() * 6.3;
        const altitude = campusHeight(px, pz);
        placement.position.set(px, altitude + 2.7 + rand() * 2.8, pz);
        placement.scale.set(radius, radius * .50, radius * (1.04 + rand() * .26));
        placement.rotation.y = rand() * Math.PI;
        placement.updateMatrix();
        shade.set(forestry[Math.floor(rand() * forestry.length)]).offsetHSL((rand() - .5) * .026, .063, (rand() - .5) * .14);
        const key = `${Math.floor(px / 240)},${Math.floor(pz / 240)}`;
        const bank = crowns.get(key) ?? [];
        bank.push({ matrix: placement.matrix.clone(), color: shade.clone() });
        crowns.set(key, bank);
      }
    }
    const canopy = keep(new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * .84));
    for (const instances of crowns.values()) {
      const trees = keep(new THREE.InstancedMesh(canopy, material('#ffffff'), instances.length));
      instances.forEach(({ matrix, color }, i) => {
        trees.setMatrixAt(i, matrix);
        trees.setColorAt(i, color);
      });
      trees.computeBoundingSphere();
      trees.receiveShadow = true;
      district.add(trees);
    }
    redraw();
  }, undefined, redraw));
}
