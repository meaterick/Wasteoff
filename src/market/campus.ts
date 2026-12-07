import * as THREE from 'three';
import {
  campusBounds, campusBuildings, campusHeight, campusRoutes, futsal, gate, gatePiers, homes, outdoorColliders,
  plaza, stadium, stream, tennis, waterfall, type CampusShape,
} from './campusLayout';
import { canvasMap } from './textures';

type Point = [number, number, number];
type Keep = <T extends { dispose(): void }>(resource: T) => T;

const greens = ['#477258', '#527d59', '#65834c', '#426451', '#75935f', '#7e8b55'];
const granite = '#b9ac98';
const trim = '#d9d4c9';
const slate = '#343e46';
const blue = '#183953';
const glass = '#59798a';
const glazing = ['#486675', '#5f8290', '#73929a', '#819ea4'];
const pavement = '#b0aea5';
const wood = '#806649';

export function buildCampus(scene: THREE.Scene, keep: Keep, redraw: () => void) {
  const district = new THREE.Group();
  district.name = 'Dankook University Jukjeon';
  scene.add(district);

  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const material = (color: string) => {
    let existing = materials.get(color);
    if (!existing) {
      existing = keep(new THREE.MeshStandardMaterial({ color, roughness: .88, envMapIntensity: .13 }));
      materials.set(color, existing);
    }
    return existing;
  };
  const shapes = {
    box: keep(new THREE.BoxGeometry(1, 1, 1)),
    crown: keep(new THREE.IcosahedronGeometry(1, 1)),
    rock: keep(new THREE.IcosahedronGeometry(1, 0)),
    pole: keep(new THREE.CylinderGeometry(.9, 1, 1, 7)),
  };
  type Shape = keyof typeof shapes;
  const batches = new Map<string, { shape: Shape; instances: { color: string; matrix: THREE.Matrix4 }[] }>();
  const piece = new THREE.Object3D();
  function part(shape: Shape, color: string, size: Point, at: Point, yaw = 0) {
    // Chunk repeated elements so long streets and groves outside the camera can be culled.
    const key = `${shape}:${Math.floor(at[0] / 45)},${Math.floor(at[2] / 45)}`;
    let batch = batches.get(key);
    if (!batch) {
      batch = { shape, instances: [] };
      batches.set(key, batch);
    }
    piece.position.set(...at);
    piece.rotation.set(0, yaw, 0);
    piece.scale.set(...size);
    piece.updateMatrix();
    batch.instances.push({ color, matrix: piece.matrix.clone() });
  }
  const box = (color: string, size: Point, at: Point, yaw = 0) => part('box', color, size, at, yaw);
  const pole = (color: string, r: number, h: number, x: number, y: number, z: number) =>
    part('pole', color, [r, h, r], [x, y, z]);

  function sign(title: string, subtitle: string, x: number, y: number, z: number, w: number, h: number, yaw = 0, color = blue) {
    const map = keep(canvasMap(Math.round(Math.min(1536, 224 * w / h)), 224, ctx => {
      const width = ctx.canvas.width;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, width, 224);
      ctx.fillStyle = '#a7c3ce';
      ctx.fillRect(8, 206, width - 16, 3);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f7f6ec';
      ctx.font = '850 108px Pretendard, "Noto Sans KR", sans-serif';
      ctx.fillText(title, width / 2, subtitle ? 81 : 111, width - 30);
      if (subtitle) {
        ctx.font = '650 33px Pretendard, "Noto Sans KR", sans-serif';
        ctx.fillText(subtitle, width / 2, 165, width - 34);
      }
    }));
    const material = keep(new THREE.MeshBasicMaterial({
      map,
      toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1,
    }));
    const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    district.add(mesh);
  }

  const ground = keep(new THREE.PlaneGeometry(campusBounds.right - campusBounds.left + 8, campusBounds.front - campusBounds.back + 8, 96, 112));
  ground.rotateX(-Math.PI / 2);
  ground.translate((campusBounds.left + campusBounds.right) / 2, -.27, (campusBounds.front + campusBounds.back) / 2);
  const vertices = ground.attributes.position;
  const groundColors: number[] = [];
  const groundUV = ground.attributes.uv;
  const meadow = new THREE.Color();
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i);
    const z = vertices.getZ(i);
    vertices.setY(i, vertices.getY(i) + campusHeight(x, z));
    groundUV.setXY(i, x / 3, z / 3);
    const patch = Math.sin(x * .12) * Math.cos(z * .1) * .065 + Math.sin(x * .61 - z * .73) * .019;
    meadow.set('#76936c').offsetHSL(patch * .13, patch, patch * .48);
    groundColors.push(meadow.r, meadow.g, meadow.b);
  }
  ground.setAttribute('color', new THREE.Float32BufferAttribute(groundColors, 3));
  ground.computeVertexNormals();
  const grass = keep(canvasMap(96, 96, ctx => {
    let noise = 137;
    const pixels = ctx.createImageData(96, 96);
    for (let i = 0; i < pixels.data.length; i += 4) {
      noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
      const light = 208 + (noise >>> 26) * .73;
      pixels.data.set([light, light, light, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
  }));
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  const field = new THREE.Mesh(ground, keep(new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 1, envMapIntensity: .18 })));
  field.receiveShadow = true;
  district.add(field);

  const textures = new THREE.TextureLoader();
  for (const [color, normal] of [['#515e63', 'asphalt_02'], [pavement, 'concrete_tiles']]) {
    const texture = keep(textures.load(`/textures/${normal}_nor_gl.webp`, redraw, undefined, redraw));
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    const coating = material(color);
    coating.normalMap = texture;
    coating.normalScale.set(.45, .45);
  }
  function surface(points: [number, number][], width: number, level: number, color: string) {
    const path: THREE.Vector2[] = [];
    for (let i = 1; i < points.length; i++) {
      const a = new THREE.Vector2(...points[i - 1]);
      const b = new THREE.Vector2(...points[i]);
      const steps = Math.ceil(a.distanceTo(b) / 2.5);
      for (let step = 0; step < steps; step++) path.push(a.clone().lerp(b, step / steps));
    }
    path.push(new THREE.Vector2(...points[points.length - 1]));
    const coordinates: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];
    path.forEach((point, i) => {
      const v = path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
      for (const side of [-1, 1]) {
        const x = point.x - v.y * side * width / 2;
        const z = point.y + v.x * side * width / 2;
        coordinates.push(x, campusHeight(x, z) + level, z);
        uv.push(x / 2.4, z / 2.4);
      }
      if (i) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    });
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.receiveShadow = true;
    district.add(mesh);
  }

  for (const route of campusRoutes) {
    if (route.kind === 'road') {
      surface(route.points, route.width + 2.2, -.19, '#a2aaa4');
      surface(route.points, route.width, -.15, '#515e63');
    } else {
      surface(route.points, route.width, -.125, pavement);
    }
  }
  for (let x = -86; x < 370; x += 5.8) {
    if (Math.abs(x) < 6 || Math.abs(x - gate.x) < 5) continue;
    box('#cdb686', [2.7, .013, .10], [x, -.13, 17.45]);
  }
  for (let z = -5; z < 11; z += 3.6) box('#ded7b6', [.11, .013, 1.75], [gate.x, -.129, z]);

  const palettes = {
    stone: ['#b0a18d', '#ac9985', '#c7b9aa'],
    brick: ['#8a6254', '#9a6d5e', '#a37969'],
    glass: ['#748b91', '#697a82', '#8a9b9a'],
    library: ['#bda688'],
    hall: ['#ad9a87', '#978979'],
    home: ['#afb0a0', '#9b7462', '#c2b4a4', '#8c9994', '#ab927f'],
  };
  for (const [index, b] of [...campusBuildings, ...homes].entries()) {
    const { x, z, width: w, depth: d, height: h, floors } = b;
    const housing = b.style === 'home';
    const facing = housing && z > 12 ? -1 : 1;
    const y = campusHeight(x, z);
    const palette = palettes[b.style];
    const wall = palette[index % palette.length];
    const floor = h / floors;
    box('#8b8677', [w + .22, 3.8, d + .24], [x, y - 1.7, z]);
    box(wall, [w, h, d], [x, y + h / 2, z]);
    box(slate, [w + .76, .34, d + .76], [x, y + h + .14, z]);
    box(wall, [w * .29, .82, d * .39], [x + w * .18, y + h + .52, z - d * .16]);

    if (b.style === 'library' || b.style === 'glass') {
      const sheet = b.style === 'library' ? .42 : .73;
      box('#365761', [w * sheet, h * .83, .29], [x, y + h * .47, z + d / 2 + .15]);
      for (let ox = -w * sheet / 2; ox <= w * sheet / 2 + .1; ox += 1.35) {
        box('#a9b2aa', [.12, h * .83, .16], [x + ox, y + h * .47, z + d / 2 + .32]);
      }
    }

    for (let level = 0; level < floors; level++) {
      const wy = y + floor * (level + .57);
      const n = Math.floor(w / (housing ? 2.05 : 2.78));
      const color = level % 2 ? trim : '#c3bbab';
      box(color, [w + .13, .105, d + .13], [x, y + floor * level + .21, z]);
      for (const face of [-1, 1]) {
        for (let j = 0; j < n; j++) {
          const ox = (j - (n - 1) / 2) * w / n;
          if (housing && level === 0 && face === facing && Math.abs(ox) < 1.3) continue;
          if (!housing && level === 0 && face === 1 && Math.abs(ox) < 1.55) continue;
          const window = glazing[(index + level * 7 + j * 3) % glazing.length];
          box(window, [housing ? 1.29 : 1.7, floor * .51, .06], [x + ox, wy, z + face * (d / 2 + .08)]);
        }
        const count = Math.floor(d / (housing ? 2.6 : 3.15));
        for (let j = 0; j < count; j++) {
          const oz = (j - (count - 1) / 2) * d / count;
          box(glazing[(index + j + level) % glazing.length], [.07, floor * .5, housing ? 1.18 : 1.58], [x + face * (w / 2 + .06), wy, z + oz]);
        }
      }
    }

    const entranceZ = z + facing * (d / 2 + .1);
    const doorW = housing ? 1.4 : Math.min(5.5, w * .28);
    box(slate, [doorW, 2.55, .14], [x, y + 1.28, entranceZ]);
    box(glass, [doorW * .74, 1.68, .16], [x, y + 1.46, entranceZ + facing * .05]);
    box(trim, [doorW + 1.25, .14, 1.45], [x, y + 2.76, entranceZ + facing * .55]);
    if (!housing) {
      const stepsZ = entranceZ + 1.08;
      for (let step = 0; step < 3; step++) {
        box(granite, [doorW + 2, .23 + step * .15, .46], [x, y - .06 + step * .07, stepsZ - step * .44]);
      }
    }
    if (!housing || [31, 34, 36].includes(index)) {
      const signWidth = Math.min(w * .65, b.landmark ? 16 : 10);
      sign(b.label, b.style === 'library' ? 'TOEGYE MEMORIAL LIBRARY' : '', x, y + (b.landmark ? 4.2 : 3.38),
        entranceZ + facing * .025, signWidth, b.landmark ? 1.5 : .95, facing === -1 ? Math.PI : 0);
    }
    if (b.label === '범정관') {
      for (const dx of [-6.7, -4.5, 4.5, 6.7]) box(trim, [.66, h * .83, .94], [x + dx, y + h * .4, entranceZ + .28]);
      box(granite, [17, .58, 2], [x, y + h * .84, entranceZ + .55]);
      sign('DANKOOK', 'UNIVERSITY', x, y + h - 1.78, entranceZ + .12, 10, 1.75);
    }
  }

  const gateY = campusHeight(gate.x, gate.z);
  for (const p of gatePiers) {
    box(granite, [p.width, p.height, p.depth], [p.x, gateY + p.height / 2, p.z]);
    box(trim, [p.width + .37, .27, p.depth + .36], [p.x, gateY + .15, p.z]);
    box(blue, [p.width + .15, 1.03, p.depth + .14], [p.x, gateY + p.height - .58, p.z]);
    for (const face of [-1, 1]) box('#587a8c', [.17, 3.3, .075], [p.x, gateY + 3.31, p.z + face * 1.39]);
  }
  box('#36536a', [11.1, 1.22, 1.05], [gate.x, gateY + 6.15, gate.z]);
  for (const face of [-1, 1]) sign('단국대학교', 'DANKOOK UNIVERSITY · 죽전캠퍼스', gate.x, gateY + 6.17, gate.z + face * .54, 8.8, 1.17, face < 0 ? Math.PI : 0);
  for (const [x, z, label, subtitle, yaw] of [
    [5.4, 21.2, '단국대학교 정문  →', 'DANKOOK UNIVERSITY', 0],
    [22, -9, '단국대학교', '죽전캠퍼스', 0],
    [36.4, -48, '범정관  ·  중앙도서관', 'MAIN CAMPUS  ↑', 0],
    [120, -181, '평화의광장  →', 'PEACE SQUARE', 0],
    [225, -141, '폭포공원', 'WATERFALL PARK', 0],
    [307, -117, '대운동장', 'ATHLETIC FIELD', 0],
    [99, -318, '기숙사  ·  무용관', 'RESIDENCE HALLS', 0],
  ] as const) {
    const y = campusHeight(x, z);
    for (const s of [-1, 1]) pole(slate, .055, 2.09, x + s * 1.5, y + 1.02, z);
    box(blue, [3.34, .57, .12], [x, y + 2.13, z]);
    sign(label, subtitle, x, y + 2.13, z + .066, 3.30, .55, yaw);
  }

  const landscaping = (shape: { x: number; z: number; width: number; depth: number }, color: string, level = -.08) => {
    surface([[shape.x, shape.z - shape.depth / 2], [shape.x, shape.z + shape.depth / 2]], shape.width, level, color);
  };
  landscaping(plaza, '#c9b9a4');
  for (let j = -4; j <= 4; j++) {
    surface([[plaza.x - 20.5, plaza.z + j * 3.2], [plaza.x + 20.5, plaza.z + j * 3.2]], .09, -.073, '#a49179');
  }
  const statueX = 160;
  const statueZ = -190;
  const statueY = campusHeight(statueX, statueZ);
  box('#908779', [3.2, .25, 2.7], [statueX, statueY + .02, statueZ]);
  box('#b7a799', [2.55, .76, 2.1], [statueX, statueY + .49, statueZ]);
  const bronze = '#4c463d';
  part('crown', bronze, [.70, .83, .52], [statueX, statueY + 1.67, statueZ]);
  part('crown', bronze, [.45, .42, .40], [statueX, statueY + 2.27, statueZ + .21]);
  part('crown', '#625645', [.27, .22, .31], [statueX, statueY + 2.16, statueZ + .48]);
  for (const side of [-1, 1]) {
    part('crown', bronze, [.15, .18, .14], [statueX + side * .32, statueY + 2.55, statueZ + .19]);
    part('crown', bronze, [.24, .54, .28], [statueX + side * .58, statueY + 1.46, statueZ + .05], side * .24);
    part('crown', bronze, [.35, .21, .38], [statueX + side * .39, statueY + 1.02, statueZ + .35]);
  }
  sign('곰상', '', statueX, statueY + .52, statueZ + 1.065, 1.2, .32);
  sign('평화의광장', 'PEACE SQUARE', 144, campusHeight(144, -185) + 1.25, -185, 4.5, .86);

  landscaping(waterfall, '#2d6672', -.09);
  landscaping(stream, '#3e7883', -.075);
  for (const [shape, edge] of [[waterfall, 1.25], [stream, .45]] as const) {
    surface([[shape.x - shape.width / 2, shape.z - shape.depth / 2], [shape.x - shape.width / 2, shape.z + shape.depth / 2]], edge, -.04, '#a09a84');
    surface([[shape.x + shape.width / 2, shape.z - shape.depth / 2], [shape.x + shape.width / 2, shape.z + shape.depth / 2]], edge, -.04, '#a09a84');
  }
  for (let i = 0; i < 31; i++) {
    const x = waterfall.x + ((i * 9.21) % 27) - 13.5;
    const z = waterfall.z - 7.4 + Math.cos(i * .82) * 1.57;
    const h = 1.2 + (i * 31 % 11) * .35;
    part('rock', ['#8b887b', '#747a70', '#aba496'][i % 3], [2.2, h, 1.6], [x, campusHeight(x, z) + h * .26, z], i);
  }
  for (let i = -5; i <= 5; i++) {
    const x = waterfall.x + i * .34;
    const z = waterfall.z - 6.7 + Math.abs(i) * .07;
    const y = campusHeight(x, z);
    box(i % 2 ? '#c6e4df' : '#e8eae6', [.22, 2.7 - Math.abs(i) * .15, .33], [x, y + 1.17, z]);
    box('#87b8b4', [.22, .04, 3.3 - Math.abs(i) * .24], [x, y + .02, z + 1.7]);
  }
  // Artificial stream footbridges.
  for (const z of [-144.5, -157]) {
    const y = campusHeight(stream.x, z);
    box(pavement, [6.3, .20, 2.35], [stream.x, y + .04, z]);
    for (const side of [-1, 1]) box('#687772', [6.15, .09, .12], [stream.x, y + .61, z + side * 1.12]);
  }

  function playingField(shape: CampusShape | typeof stadium, turf: string, w: number, d: number) {
    const { x, z } = shape;
    const line = '#e3e7d5';
    const mark = (points: [number, number][], weight = .11) => surface(points, weight, -.035, line);
    landscaping({ x, z, width: w, depth: d }, turf, -.057);
    for (const dx of [-1, 1]) mark([[x + dx * w / 2, z - d / 2], [x + dx * w / 2, z + d / 2]]);
    for (const dz of [-1, 0, 1]) mark([[x - w / 2, z + dz * d / 2], [x + w / 2, z + dz * d / 2]]);
    return mark;
  }
  landscaping(stadium, '#954e4a', -.09);
  const paint = playingField(stadium, '#4c7759', 54, 33);
  const ring = (x: number, z: number, rx: number, rz: number): [number, number][] =>
    Array.from({ length: 49 }, (_, i) => [x + Math.cos(i / 48 * Math.PI * 2) * rx, z + Math.sin(i / 48 * Math.PI * 2) * rz]);
  paint(ring(stadium.x, stadium.z, 3.9, 3.9));
  for (let lane = 0; lane < 3; lane++) {
    const { x, z } = stadium;
    const inset = lane * .8;
    surface([[x - 34 + inset, z - 23 + inset], [x + 34 - inset, z - 23 + inset], [x + 34 - inset, z + 23 - inset],
      [x - 34 + inset, z + 23 - inset], [x - 34 + inset, z - 23 + inset]], .115, -.044, '#e3dac5');
  }
  playingField(futsal, '#557965', 25, 15);
  playingField(tennis, '#687c91', 23, 13);
  for (const offset of [-17, 0, 17]) {
    for (let tier = 0; tier < 4; tier++) {
      const x = stadium.x + offset;
      const z = stadium.z - 26 - tier * .85;
      box(tier % 2 ? '#a6ada5' : '#82998f', [16, .26 + tier * .22, .91], [x, campusHeight(x, z) + .08 + tier * .11, z]);
    }
  }
  for (const x of [stadium.x - 35, stadium.x + 35]) for (const z of [stadium.z - 24, stadium.z + 24]) {
    const y = campusHeight(x, z);
    pole(slate, .105, 12.3, x, y + 6, z);
    box('#eee4cd', [1.9, .38, .49], [x, y + 12.03, z]);
  }

  function nearRoute(x: number, z: number, margin: number) {
    return campusRoutes.some(route => route.points.slice(1).some(([bx, bz], i) => {
      const [ax, az] = route.points[i];
      const dx = bx - ax;
      const dz = bz - az;
      const fraction = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - ax - dx * fraction, z - az - dz * fraction) < route.width / 2 + margin;
    }));
  }

  let seed = 24381;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const over = (x: number, z: number, shape: { x: number; z: number; width: number; depth: number }, pad: number) =>
    Math.abs(x - shape.x) < shape.width / 2 + pad && Math.abs(z - shape.z) < shape.depth / 2 + pad;
  function tree(x: number, z: number, scale: number, color: string) {
    const y = campusHeight(x, z);
    const h = 4.1 * scale;
    pole('#695b49', .125 * scale, h * .9, x, y + h * .4, z);
    const r = (.99 + random() * .38) * scale;
    part('crown', color, [r * .94, r * 1.3, r], [x, y + h, z], random() * Math.PI);
    part('crown', color, [r * .75, r * .84, r * .79], [x - r * .53, y + h * .79, z + r * .33], random() * Math.PI);
    part('crown', color, [r * .66, r * .81, r * .71], [x + r * .52, y + h * .85, z - r * .38], random() * Math.PI);
  }
  for (let i = 0; i < 1050; i++) {
    const x = campusBounds.left + random() * (campusBounds.right - campusBounds.left);
    const z = campusBounds.back + random() * (campusBounds.front - campusBounds.back);
    if ((Math.abs(x) < 20 && z > -24 && z < 31) || (Math.abs(x - gate.x) < 14 && z > -30 && z < 4)) continue;
    if (nearRoute(x, z, 2.6) || [...outdoorColliders, plaza, stadium, tennis, futsal].some(shape => over(x, z, shape, 4.4))) continue;
    tree(x, z, .64 + random() * 1.27, greens[i % greens.length]);
  }
  for (const [x, z] of [[7, 26], [-6, 23], [-17, 20.1], [9, 8], [16, 8], [31, 9], [19, -10], [32, -12], [18, -26], [36, -24],
    [58, -76], [76, -78], [93, -118], [109, -117], [133, -189], [165, -205], [174, -201], [220, -143], [238, -145]] as const) {
    tree(x, z, .88, greens[Math.abs(x + z) % greens.length | 0]);
  }

  for (const [x, z] of [[-22, 12.7], [17, 12.7], [31, 12.7], [50, 12.7], [18, -2], [32, -14], [32, -35], [36, -55],
    [59, -80], [95, -116], [116, -129], [128, -176], [128, -197], [169, -209], [217, -146], [249, -173], [109, -347]] as const) {
    const y = campusHeight(x, z);
    pole(slate, .075, 4, x, y + 1.87, z);
    box(slate, [.63, .092, .20], [x + .22, y + 3.92, z]);
    box('#eee5d1', [.38, .09, .24], [x + .4, y + 3.86, z]);
  }
  for (const [x, z, yaw] of [[-4.8, 22.2, 0], [33, -21, Math.PI / 2], [52, -77, 0], [110, -117, 0], [138, -186, 0], [155, -211, 0], [248, -156, Math.PI / 2]] as const) {
    const y = campusHeight(x, z);
    box(wood, [2.1, .11, .55], [x, y + .43, z], yaw);
    for (const s of [-1, 1]) box(slate, [.12, .45, .43], [x + Math.cos(yaw) * s * .73, y + .17, z - Math.sin(yaw) * s * .73], yaw);
  }

  const instanceColor = new THREE.Color();
  for (const batch of batches.values()) {
    const mesh = keep(new THREE.InstancedMesh(shapes[batch.shape], material('#ffffff'), batch.instances.length));
    batch.instances.forEach(({ color, matrix }, index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, instanceColor.set(color));
    });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    district.add(mesh);
  }
}
