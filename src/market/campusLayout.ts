// 학교 공식 캠퍼스맵의 시설 위치를 정문 기준으로 환산했습니다.
// https://www.dankook.ac.kr/web/kor/campusmap
export const campusBounds = { left: -91, right: 375, front: 55, back: -467 };
type Point = [x: number, z: number];
export type CampusShape = { x: number; z: number; width: number; depth: number; height: number };
export type BuildingStyle = 'stone' | 'brick' | 'glass' | 'library' | 'hall' | 'home';
type Building = CampusShape & { label: string; style: BuildingStyle; floors: number; landmark?: boolean };

const site = (east: number, south: number): Point => [25 + east, -18 - south];
const makeBuilding = (label: string, [x, z]: Point, width: number, depth: number, floors: number, style: BuildingStyle, landmark = false): Building =>
  ({ label, x, z, width, depth, height: floors * (style === 'home' ? 2.85 : 3.25), floors, style, landmark });

export const gate = { x: 25, z: -18 };
export const plaza = { x: 149, z: -198, width: 41, depth: 32 };
export const waterfall = { x: 230, z: -157, width: 27, depth: 18 };
export const stadium = { x: 322, z: -151, width: 70, depth: 48 };
export const stream = { x: 85, z: -150, width: 3.8, depth: 30 };
export const tennis = { x: 196, z: -154, width: 25, depth: 16 };
export const futsal = { x: 83, z: -194, width: 28, depth: 17 };

export const campusBuildings = [
  makeBuilding('범정관', site(42, 74), 30, 17, 6, 'stone', true),
  makeBuilding('퇴계기념중앙도서관', site(77, 113), 37, 23, 5, 'library', true),
  makeBuilding('혜당관', site(114, 150), 24, 18, 4, 'brick', true),
  makeBuilding('소프트웨어 ICT관', site(79, 26), 25, 15, 5, 'glass'),
  makeBuilding('미디어센터', site(84, 57), 22, 14, 4, 'brick'),
  makeBuilding('사범관', site(139, 31), 24, 15, 5, 'brick'),
  makeBuilding('상경관', site(137, 56), 28, 16, 5, 'stone'),
  makeBuilding('인문관', site(140, 86), 29, 19, 5, 'brick'),
  makeBuilding('중재관', site(145, 116), 30, 18, 5, 'stone'),
  makeBuilding('사회과학관', site(1, 99), 25, 16, 5, 'brick'),
  makeBuilding('제1공학관', site(22, 119), 24, 13, 5, 'stone'),
  makeBuilding('제2공학관', site(40, 137), 25, 14, 5, 'brick'),
  makeBuilding('제3공학관', site(48, 159), 25, 14, 5, 'stone'),
  makeBuilding('복지관', site(-21, 74), 24, 16, 4, 'stone'),
  makeBuilding('글로컬산학협력관', site(-69, 72), 23, 16, 5, 'glass'),
  makeBuilding('파워플랜트', site(-70, 89), 21, 12, 2, 'stone'),
  makeBuilding('주차빌딩', site(-19, 154), 33, 19, 3, 'stone'),
  makeBuilding('종합실험동', site(3, 173), 21, 16, 3, 'glass'),
  makeBuilding('국제관', site(61, 207), 27, 17, 5, 'glass'),
  makeBuilding('석주선기념박물관', site(108, 212), 24, 19, 3, 'hall', true),
  makeBuilding('난파음악관', site(155, 219), 31, 19, 4, 'hall'),
  makeBuilding('단국역사관', site(176, 190), 23, 13, 3, 'stone'),
  makeBuilding('미술관', site(216, 182), 27, 16, 4, 'hall'),
  makeBuilding('학군단', site(232, 227), 19, 13, 3, 'stone'),
  makeBuilding('체육관', site(278, 198), 49, 31, 3, 'hall', true),
  makeBuilding('연민기념관', site(115, 264), 22, 17, 2, 'hall'),
  makeBuilding('집현재2', site(-1, 269), 28, 17, 6, 'brick'),
  makeBuilding('집현재1', site(49, 328), 32, 21, 7, 'brick'),
  makeBuilding('웅비홀', site(54, 368), 29, 22, 8, 'stone'),
  makeBuilding('무용관', site(83, 368), 18, 18, 3, 'hall'),
  makeBuilding('행복기숙사', site(56, 421), 40, 20, 9, 'brick', true),
];

export const homes = [
  makeBuilding('단대로 103', [-12, 29], 9, 10, 3, 'home'),
  makeBuilding('단대로 105', [-25, 28], 10, 11, 2, 'home'),
  makeBuilding('단대로 107', [-39, 28], 10, 10, 3, 'home'),
  makeBuilding('단대로 109', [-56, 28], 13, 11, 3, 'home'),
  makeBuilding('단대로 104', [13, 31], 8, 11, 3, 'home'),
  makeBuilding('단대로 106', [39, 31], 10, 10, 2, 'home'),
  makeBuilding('단대로 108', [55, 31], 12, 11, 3, 'home'),
  makeBuilding('단대로 110', [71, 31], 11, 10, 3, 'home'),
  makeBuilding('단대로 112', [86, 31], 10, 9, 2, 'home'),
  makeBuilding('죽전빌라', [53, 1], 15, 12, 4, 'home'),
  makeBuilding('단대빌라', [-28, 1], 14, 13, 4, 'home'),
];

type Route = { points: Point[]; width: number; kind: 'road' | 'walk' };
const road = (points: Point[], width = 7): Route => ({ points, width, kind: 'road' });
const walk = (points: Point[], width = 4): Route => ({ points, width, kind: 'walk' });
export const campusRoutes = [
  road([[-91, 17.45], [375, 17.45]], 4.6),
  road([[25, 54], [25, -18], [29, -43], [43, -61], [40, -89], [44, -110], [65, -126], [68, -139], [79, -145]]),
  road([[43, -61], [70, -52], [106, -58], [125, -66], [140, -91], [146, -120], [145, -146], [156, -157], [157, -180]]),
  road([[79, -145], [81, -169], [109, -175], [122, -190], [112, -214], [113, -240], [122, -252], [124, -278],
    [103, -306], [96, -345], [126, -370], [124, -408], [118, -422]]),
  road([[146, -120], [174, -119], [190, -119], [206, -126], [249, -130], [279, -123], [306, -113], [353, -111]]),
  road([[249, -130], [258, -154], [255, -183], [274, -193], [290, -195], [323, -194], [346, -184]]),
  road([[40, -89], [24, -101], [3, -108], [-21, -117], [-47, -129], [-63, -145], [-50, -170]]),
  road([[3, -108], [-6, -132], [-12, -162], [-17, -185], [-6, -223], [10, -250]]),
  walk([[-88, 22.1], [375, 22.1]], 2.2),
  walk([[-88, 12.8], [375, 12.8]], 2.2),
  walk([[20, 13], [17, -18], [24, -43], [35, -59], [34, -83], [43, -104], [64, -110], [94, -111], [120, -119], [140, -141]]),
  walk([[44, -110], [67, -108], [67, -103.5]]),
  walk([[43, -61], [58, -74], [65, -78]]),
  walk([[120, -119], [125, -124], [125, -142], [119, -159], [119, -180], [149, -198], [173, -188], [195, -177], [220, -173], [245, -168], [258, -154]]),
  walk([[81, -167], [90, -168], [90, -183], [88, -206], [92, -212], [119, -205]]),
  walk([[149, -198], [150, -218], [151, -243], [126, -248]]),
  walk([[122, -190], [113, -174], [107, -151], [94, -144.5], [74, -144.5], [64, -147]]),
  walk([[275, -124], [295, -123], [322, -123], [352, -121]]),
  walk([[290, -195], [298, -190], [321, -185]]),
  walk([[96, -345], [110, -361], [123, -375], [122, -400], [116, -423], [104, -425], [81, -427]]),
];

export const campusLandmarks = [
  { label: '정문', ...gate },
  { label: '범정관', x: 67, z: -92 },
  { label: '중앙도서관', x: 102, z: -131 },
  { label: '혜당관', x: 139, z: -168 },
  { label: '평화의광장', x: plaza.x, z: plaza.z },
  { label: '폭포공원', x: waterfall.x, z: waterfall.z },
  { label: '대운동장', x: stadium.x, z: stadium.z },
  { label: '체육관', x: 303, z: -216 },
  { label: '행복기숙사', x: 81, z: -439 },
] as const;

const smooth = (edge0: number, edge1: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

export function campusHeight(x: number, z: number) {
  const hill = smooth(18, 215, -z);
  const terrain = 13 * hill + 12 * smooth(150, 440, -z) + hill * (2.2 * Math.sin(x / 48) + 1.5 * Math.sin((z + 30) / 35));
  return terrain;
}

export const gatePiers: CampusShape[] = [-1, 1].map(side => (
  { x: gate.x + side * 5.35, z: gate.z, width: 1.9, depth: 2.7, height: 6.8 }
));

export const outdoorColliders: CampusShape[] = [
  ...homes, ...campusBuildings, ...gatePiers,
  { ...waterfall, height: 1.1 },
  { x: stream.x, z: -163.6, width: stream.width, depth: 6.8, height: .65 },
  { x: stream.x, z: -150.9, width: stream.width, depth: 10.8, height: .65 },
  { x: stream.x, z: -139.25, width: stream.width, depth: 8.5, height: .65 },
  { x: 160, z: -190, width: 3, depth: 2.6, height: 2.7 },
];
