import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Point = [number, number, number];

function roundedSlot(left: number, bottom: number, width: number, height: number, r: number) {
  const right = left + width;
  const top = bottom + height;
  const path = new THREE.Path();
  path.moveTo(left + r, bottom);
  path.lineTo(right - r, bottom);
  path.quadraticCurveTo(right, bottom, right, bottom + r);
  path.lineTo(right, top - r);
  path.quadraticCurveTo(right, top, right - r, top);
  path.lineTo(left + r, top);
  path.quadraticCurveTo(left, top, left, top - r);
  path.lineTo(left, bottom + r);
  path.quadraticCurveTo(left, bottom, left + r, bottom);
  return path;
}

/** Camera-space shopping basket and gripping hand. Static pieces share draws by material. */
export function createFirstPersonBasket() {
  const object = new THREE.Group();
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const up = new THREE.Vector3(0, 1, 0);

  function material(color: string, roughness: number, metalness = 0) {
    const paint = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    materials.push(paint);
    return paint;
  }
  function place(geometry: THREE.BufferGeometry, paint: THREE.Material, position: Point = [0, 0, 0], rotation?: THREE.Quaternion) {
    if (rotation) geometry.applyQuaternion(rotation);
    geometry.translate(...position);
    const mesh = geometry.index ? geometry.toNonIndexed() : geometry;
    if (mesh !== geometry) geometry.dispose();
    const group = parts.get(paint) ?? [];
    group.push(mesh);
    parts.set(paint, group);
  }
  function box(size: Point, radius: number, paint: THREE.Material, position: Point) {
    place(new RoundedBoxGeometry(...size, 1, radius), paint, position);
  }
  function tube(points: Point[], radius: number, paint: THREE.Material, closed = false) {
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), closed);
    place(new THREE.TubeGeometry(curve, points.length * 3, radius, 8, closed), paint);
  }
  function contour(width: number, depth: number, y: number, radius: number, paint: THREE.Material) {
    const corners = roundedSlot(-width / 2, -depth / 2, width, depth, radius * 2.4).getPoints(4);
    // getPoints repeats the start point. TubeGeometry closes the curve itself.
    corners.pop();
    tube(corners.map(({ x, y: z }) => [x, y, z]), radius, paint, true);
  }

  const plastic = material('#346e65', .34);
  const rim = material('#216258', .28);
  const grip = material('#273239', .61);
  const hardware = material('#a7b8bd', .34, .75);
  const skin = material('#bc8262', .58);
  const nail = material('#d5a68b', .49);
  const denim = material('#304659', .88);
  const cuff = material('#233346', .82);
  const stitch = material('#7e95a4', .9);

  // Top and bottom rails frame actual openings in the tapered sidewalls.
  box([.346, .018, .216], .008, plastic, [0, -.133, 0]);
  contour(.366, .234, -.119, .009, rim);
  contour(.444, .294, .032, .012, rim);
  function wall(width: number, floorWidth: number, offset: number, slope: number, holes: number, angle: number) {
    const panel = new THREE.Shape();
    panel.moveTo(-floorWidth / 2, -.075);
    panel.lineTo(floorWidth / 2, -.075);
    panel.lineTo(width / 2, .075);
    panel.lineTo(-width / 2, .075);
    panel.closePath();
    const pitch = floorWidth / holes;
    for (let i = 0; i < holes; i++) {
      panel.holes.push(roundedSlot(-floorWidth / 2 + pitch * (i + .24), -.045, pitch * .52, .09, .008));
    }
    const geometry = new THREE.ExtrudeGeometry(panel, { depth: .006, bevelEnabled: true, bevelSegments: 1, bevelSize: .002, bevelThickness: .002, curveSegments: 5 });
    geometry.translate(0, 0, -.003);
    geometry.rotateX(slope);
    geometry.translate(0, -.045, offset);
    geometry.rotateY(angle);
    place(geometry, plastic);
  }
  wall(.438, .351, .131, .19, 7, 0);
  wall(.438, .351, .131, .19, 7, Math.PI);
  wall(.286, .224, .201, .25, 5, Math.PI / 2);
  wall(.286, .224, .201, .25, 5, -Math.PI / 2);

  // A full-width carry handle connects to the rim at both ends.
  tube([[-.214, .036, 0], [-.187, .103, 0], [-.124, .158, 0], [-.054, .186, 0], [.054, .186, 0], [.124, .158, 0], [.187, .103, 0], [.214, .036, 0]], .009, hardware);
  tube([[-.081, .174, 0], [-.050, .186, 0], [0, .190, 0], [.050, .186, 0], [.081, .174, 0]], .016, grip);
  const alongX = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(1, 0, 0));
  for (const side of [-1, 1]) {
    box([.023, .038, .051], .008, rim, [side * .215, .028, 0]);
    place(new THREE.CylinderGeometry(.01, .01, .024, 12), hardware, [side * .218, .037, 0], alongX);
  }
  for (let i = -4; i <= 4; i++) {
    const x = i * .015;
    place(new THREE.CylinderGeometry(.0168, .0168, .0028, 12), grip, [x, .19 - x * x * 2, 0], alongX);
  }

  // Sleeve, wrist, knuckles and individual fingers curled around the grip.
  function tapered(start: Point, end: Point, profile: [number, number][], paint: THREE.Material) {
    const axis = new THREE.Vector3(...end).sub(new THREE.Vector3(...start));
    const length = axis.length();
    const rotation = new THREE.Quaternion().setFromUnitVectors(up, axis.normalize());
    place(new THREE.LatheGeometry(profile.map(([radius, along]) => new THREE.Vector2(radius, along * length)), 16), paint, start, rotation);
  }
  tapered([.085, .194, .045], [.121, .183, .125], [[0, 0], [.024, .12], [.025, .66], [.027, .96], [0, 1]], skin);
  tapered([.109, .185, .108], [.252, .132, .445], [[0, 0], [.032, .025], [.032, .12], [.037, .48], [.047, .96], [0, 1]], denim);
  tapered([.105, .186, .102], [.132, .177, .169], [[0, 0], [.033, .06], [.034, .18], [.034, .82], [.035, .94], [0, 1]], cuff);
  tapered([.110, .184, .116], [.114, .183, .127], [[.034, 0], [.035, .25], [.035, .70], [.034, 1]], stitch);

  function oval(size: Point, position: Point, paint: THREE.Material) {
    place(new THREE.SphereGeometry(1, 14, 10).scale(...size), paint, position);
  }
  oval([.044, .024, .041], [.048, .205, .026], skin);
  for (let i = 0; i < 4; i++) {
    const x = .009 + i * .021;
    const y = .195 - i * .003;
    tube([[x, y + .021, .024], [x, y + .022, -.004], [x, y + .010, -.025], [x, y - .013, -.025], [x, y - .023, -.009]], .0105 - i * .0007, skin);
    oval([.0105 - i * .0007, .009, .010], [x, y - .023, -.009], skin);
    oval([.0068 - i * .0004, .003, .0075], [x, y - .025, -.016], nail);
  }
  tube([[.082, .204, .046], [.074, .220, .030], [.054, .231, .012], [.032, .226, -.001]], .013, skin);
  oval([.013, .011, .011], [.032, .226, -.001], skin);
  oval([.009, .003, .008], [.032, .235, -.001], nail);

  for (const [paint, pieces] of parts) {
    const geometry = mergeGeometries(pieces);
    pieces.forEach(piece => piece.dispose());
    if (!geometry) throw new Error('장바구니 모델을 합치지 못했어요.');
    geometries.push(geometry);
    object.add(new THREE.Mesh(geometry, paint));
  }

  const preset = ['#e3c35a', '#5b8fd4', '#e8e4da', '#d65f4b', '#6aa56b', '#b884c9', '#f0a04b', '#7fb6c2'];
  const goods = preset.map((color, i) => {
    const height = .079 + (i % 3) * .018;
    const geometry = new RoundedBoxGeometry(.077, height, .070, 1, .009);
    geometries.push(geometry);
    const pack = new THREE.Mesh(geometry, material(color, .65));
    pack.position.set(-.116 + (i % 4) * .076, -.122 + height / 2 + Math.floor(i / 4) * .064, i % 2 ? .046 : -.047);
    pack.rotation.set(.06 * (i % 2), (i % 3 - 1) * .25, -.06 * (i % 3 - 1));
    pack.visible = false;
    object.add(pack);
    return pack;
  });

  return {
    object,
    setCount(count: number) { goods.forEach((item, i) => { item.visible = i < count; }); },
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(paint => paint.dispose());
    },
  };
}
