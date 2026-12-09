import * as THREE from 'three';
import {
  campusBounds, campusBuildings, campusHeight, campusRegraded, dellsam, extents, horizonBounds, hyedangCourt, hyedangForecourt,
  hyedangPodium, hyedangStairs, libraryCourt, libraryForecourt, librarySteps, peaceOutline, type MapPoint,
} from './campusLayout';
import { adaptiveGrid } from './campusMesh';

export type Keep = <T extends { dispose(): void }>(resource: T) => T;

const groundSize = [campusBounds.right - campusBounds.left, campusBounds.front - campusBounds.back] as const;
const horizonSize = [horizonBounds.right - horizonBounds.left, horizonBounds.front - horizonBounds.back] as const;

function shadeAtBuildingBases() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const u = canvas.width / groundSize[0];
  const v = canvas.height / groundSize[1];
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const building of campusBuildings) {
    ctx.beginPath();
    for (const [i, [x, z]] of building.outline.entries()) {
      const px = (x - campusBounds.left) * u;
      const py = (campusBounds.front - z) * v;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.lineWidth = 9.5;
    ctx.strokeStyle = '#a9a9a9';
    ctx.filter = 'blur(5px)';
    ctx.stroke();
    ctx.strokeStyle = '#929292';
    ctx.lineWidth = 2.5;
    ctx.filter = 'blur(1.4px)';
    ctx.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

function coveredTerrain() {
  const point = libraryForecourt.point;
  function rectangle(left: number, right: number, start: number, end: number) {
    return [point(left + .07, start + .07), point(right - .07, start + .07),
      point(right - .07, end - .07), point(left + .07, end - .07)];
  }
  const edges: [MapPoint[], MapPoint[]] = [[], []];
  const intervals = Math.ceil(dellsam.top - dellsam.junction);
  for (let i = 0; i <= intervals; i++) {
    const along = dellsam.junction + .08 + (dellsam.top - dellsam.junction - .16) * i / intervals;
    const { left, right } = dellsam.crossSection(along);
    edges[0].push(dellsam.point(along, left + .17));
    edges[1].push(dellsam.point(along, right - .17));
  }
  const areas = [
    [...edges[0], ...edges[1].reverse()],
    rectangle(libraryCourt.left, libraryCourt.right, libraryCourt.front, librarySteps.outer + .16),
    rectangle(librarySteps.left, librarySteps.right, librarySteps.outer - .11, librarySteps.landing + .13),
    rectangle(libraryCourt.left, librarySteps.right, librarySteps.landing - .07, libraryCourt.back),
  ];
  const peace = extents(peaceOutline);
  areas.push(peaceOutline.map(([x, z]) => [peace.x + (x - peace.x) * .996, peace.z + (z - peace.z) * .996]));
  const bounds = extents(areas.flat());
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  for (const outline of areas) {
    ctx.beginPath();
    outline.forEach(([x, z], i) => {
      const u = (x - bounds.left) * canvas.width / bounds.width;
      const v = (bounds.front - z) * canvas.height / bounds.depth;
      if (i === 0) ctx.moveTo(u, v);
      else ctx.lineTo(u, v);
    });
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return { texture, region: new THREE.Vector4(bounds.left, bounds.back, bounds.width, bounds.depth) };
}

export function addCampusTerrain(
  district: THREE.Group,
  loader: THREE.TextureLoader,
  keep: Keep,
  redraw: () => void,
  onForestMask: (image: HTMLImageElement, canopy: THREE.Texture) => void,
) {
  function load(file: string, repeat = false, color = true, onLoad?: (texture: THREE.Texture) => void) {
    const texture = keep(loader.load(`/textures/campus/${file}.webp`, asset => {
      onLoad?.(asset);
      redraw();
    }, undefined, redraw));
    texture.anisotropy = 8;
    if (color) texture.colorSpace = THREE.SRGBColorSpace;
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  const satellite = load('terrain-jukjeon');
  const canopy = load('woodland-canopy', true);
  const forest = load('forest-cover', false, false, texture => onForestMask(texture.image as HTMLImageElement, canopy));
  const grass = load('lawn-grass', true);
  const contact = keep(shadeAtBuildingBases());
  const covered = coveredTerrain();
  keep(covered.texture);
  const geographicValues = new THREE.Vector4(horizonBounds.left, horizonBounds.back, ...horizonSize);
  const campusValues = new THREE.Vector4(campusBounds.left, campusBounds.back, ...groundSize);
  const [hx, hz] = hyedangForecourt.point(0, 0);
  const [ex, ez] = hyedangForecourt.point(1, 0);
  const hyedangAxes = new THREE.Vector4(hx, hz, ex - hx, ez - hz);
  const hyedangPaving = new THREE.Vector4(hyedangCourt.left + .04, hyedangCourt.sideBack + .04, hyedangCourt.right - .04, hyedangCourt.front - .04);
  const hyedangDeck = new THREE.Vector4(hyedangStairs.bands[0][0] + .05, hyedangPodium.back + .04,
    hyedangStairs.bands[1][1] - .05, hyedangCourt.sideBack + .10);

  const terrain = keep(new THREE.MeshStandardMaterial({ color: '#809169', map: grass, roughness: 1, envMapIntensity: .12 }));
  terrain.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      campusSatellite: { value: satellite },
      campusForest: { value: forest },
      campusCanopy: { value: canopy },
      campusContact: { value: contact },
      campusGeography: { value: geographicValues },
      campusRegion: { value: campusValues },
      coveredSurface: { value: covered.texture },
      coveredRegion: { value: covered.region },
      hyedangAxes: { value: hyedangAxes },
      hyedangPaving: { value: hyedangPaving },
      hyedangDeck: { value: hyedangDeck },
    });
    shader.vertexShader = 'varying vec3 districtPosition;\nvarying vec3 worldTerrainPosition;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ndistrictPosition = position;\nworldTerrainPosition = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = `uniform sampler2D campusSatellite;
      uniform sampler2D campusForest;
      uniform sampler2D campusCanopy;
      uniform sampler2D campusContact;
      uniform vec4 campusGeography;
      uniform vec4 campusRegion;
      uniform sampler2D coveredSurface;
      uniform vec4 coveredRegion;
      uniform vec4 hyedangAxes;
      uniform vec4 hyedangPaving;
      uniform vec4 hyedangDeck;
      varying vec3 districtPosition;
      varying vec3 worldTerrainPosition;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 q = districtPosition.xz;
      vec2 pavedUV = (q - coveredRegion.xy) / coveredRegion.zw;
      if (all(greaterThan(pavedUV, vec2(0.0))) && all(lessThan(pavedUV, vec2(1.0))) && texture2D(coveredSurface, pavedUV).a > .50) discard;
      // The coarse terrain is underlaid by the modeled slab and its stairs here.
      vec2 offset = q - hyedangAxes.xy;
      vec2 local = vec2(dot(offset, hyedangAxes.zw), dot(offset, vec2(-hyedangAxes.w, hyedangAxes.z)));
      if ((all(greaterThan(local, hyedangPaving.xy)) && all(lessThan(local, hyedangPaving.zw))) ||
          (all(greaterThan(local, hyedangDeck.xy)) && all(lessThan(local, hyedangDeck.zw)))) discard;
      vec2 geoUV = (q - campusGeography.xy) / campusGeography.zw;
      vec3 aerial = texture2D(campusSatellite, geoUV).rgb;
      float density = texture2D(campusForest, geoUV).r;
      vec2 siteUV = (q - campusRegion.xy) / campusRegion.zw;
      float inside = step(0.0, siteUV.x) * step(siteUV.x, 1.0) * step(0.0, siteUV.y) * step(siteUV.y, 1.0);
      float range = distance(cameraPosition, worldTerrainPosition);
      float woodland = smoothstep(.55, .83, density);
      vec3 foliage = texture2D(campusCanopy, q / 154.0).rgb;
      foliage *= .74 + .29 * sin(q.x * .017 + cos(q.y * .011)) * sin(q.y * .016 - sin(q.x * .027));
      vec3 garden = diffuseColor.rgb * (.93 + .06 * sin(q.x * .152) * cos(q.y * .12));
      float satelliteMix = mix(.67, 1.0, smoothstep(130.0, 900.0, range));
      float mapWeight = mix(satelliteMix, .08 + .19 * smoothstep(220.0, 790.0, range), inside);
      vec3 groundColor = mix(garden, aerial * .77, mapWeight);
      vec3 woodlandColor = mix(foliage, aerial * .51, .26);
      float shade = mix(1.0, texture2D(campusContact, clamp(siteUV, 0.0, 1.0)).r, inside);
      diffuseColor.rgb = mix(groundColor, woodlandColor, woodland) * shade;
    `);
  };

  function lay(mesh: THREE.BufferGeometry) {
    const positions = mesh.attributes.position;
    const uv = new Float32Array(positions.count * 2);
    for (let i = 0; i < positions.count; i++) {
      uv[i * 2] = positions.getX(i) / 3.4;
      uv[i * 2 + 1] = positions.getZ(i) / 3.4;
    }
    mesh.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    mesh.computeVertexNormals();
    const earth = new THREE.Mesh(mesh, terrain);
    earth.receiveShadow = true;
    district.add(earth);
  }
  function patch(left: number, right: number, back: number, front: number, spacing: number, drop: number) {
    const width = right - left;
    const length = front - back;
    const mesh = keep(new THREE.PlaneGeometry(width, length, Math.ceil(width / spacing), Math.ceil(length / spacing)));
    mesh.rotateX(-Math.PI / 2);
    mesh.translate((right + left) / 2, 0, (back + front) / 2);
    const positions = mesh.attributes.position;
    for (let i = 0; i < positions.count; i++) positions.setY(i, campusHeight(positions.getX(i), positions.getZ(i)) - drop);
    lay(mesh);
  }
  const { left, right, back, front } = campusBounds;
  const rim = 3;
  // The campus at 5.4 m, its cells split to 2.7 and 1.35 m where the graded ways and grounds bend the ground: within
  // 14 cm above or 30 cm below it, so the slopes of a cutting don't stand up through the road laid in it.
  const field = adaptiveGrid(left - rim, right + rim, back - rim, front + rim, 5.4, 2,
    (x, z) => campusHeight(x, z) - .37, .14, .3, campusRegraded);
  const campus = keep(new THREE.BufferGeometry());
  campus.setAttribute('position', new THREE.BufferAttribute(field.positions, 3));
  campus.setIndex(new THREE.BufferAttribute(field.indices, 1));
  lay(campus);
  patch(horizonBounds.left, left, horizonBounds.back, horizonBounds.front, 34, .58);
  patch(right, horizonBounds.right, horizonBounds.back, horizonBounds.front, 34, .58);
  patch(left, right, horizonBounds.back, back, 34, .58);
  patch(left, right, front, horizonBounds.front, 34, .58);
}
