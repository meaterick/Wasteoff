import {
  bear, campusBuildings, campusHeight, campusRoutes, canWalkCampus, dellsam, dellsamDeck, dellsamMiddle, facility, peacePlaza,
  historyBase, historyForecourt, historyHallId, hyedangBase, hyedangForecourt, hyedangHallId, type MapPoint,
  libraryBase, libraryForecourt, libraryId,
} from './campusLayout';

type SurveyPosition = [x: number, y: number, z: number];
type Aerial = { position: SurveyPosition; focus?: SurveyPosition; fov?: number; fitAspect?: number };
type Place = {
  name: string;
  label: string;
  view: MapPoint;
  look: MapPoint;
  marker: SurveyPosition;
  aerial?: Aerial;
};

function closestWalkway([x, z]: MapPoint): MapPoint {
  let best: MapPoint | undefined;
  let score = Infinity;
  for (const route of campusRoutes) {
    for (let i = 1; i < route.points.length; i++) {
      const [ax, az] = route.points[i - 1], [bx, bz] = route.points[i];
      const dx = bx - ax, dz = bz - az;
      const segment = dx * dx + dz * dz;
      if (!segment) continue;
      const along = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / segment));
      const px = ax + dx * along, pz = az + dz * along;
      const distance = Math.hypot(px - x, pz - z) + (route.kind === 'steps' ? 16 : 0);
      if (distance < score && canWalkCampus(px, pz)) {
        score = distance;
        best = [px, pz];
      }
    }
  }
  if (best) return best;
  return [-19, -25];
}

function place(name: string, label: string, id: number, buildingId?: number, view?: MapPoint, aerial?: Aerial): Place {
  const position = facility(id);
  const building = buildingId ? campusBuildings.find(item => item.id === buildingId) : undefined;
  const look: MapPoint = [position.x, position.z];
  const x = building?.x ?? position.x, z = building?.z ?? position.z;
  const height = campusHeight(x, z) + (building?.height ?? 0) + (buildingId === 455430338 ? 12 : 4);
  return { name, label, view: view ?? closestWalkway(look), look, marker: [x, height, z], aerial };
}

const surveyView = ([x, z]: MapPoint, y: number): SurveyPosition => [x, y, z];
const historyAerial: Aerial = {
  position: surveyView(historyForecourt.point(-28.5, -53.8), historyBase + 41.8),
  focus: surveyView(historyForecourt.point(27, 9), historyBase + 10.6),
  fov: 41,
};
const canalAerial: Aerial = {
  position: surveyView(dellsam.point(164, -87), dellsamDeck(dellsamMiddle) + 261),
  focus: surveyView(dellsam.point(175, 3), dellsamDeck(dellsamMiddle) + 4.2),
  fov: 47,
  fitAspect: 1.7,
};
const libraryAerial: Aerial = {
  position: surveyView(libraryForecourt.point(-67, -78), libraryBase + 40.8),
  focus: surveyView(libraryForecourt.point(-1, 9), libraryBase + 6.3),
  fov: 38,
};
const peaceGround = peacePlaza.point(51.7, -20.1);
const peaceGrade = campusHeight(bear.x, bear.z);
const peaceAerial: Aerial = {
  position: surveyView(peacePlaza.point(-19, 62), peaceGrade + 48),
  focus: surveyView(peacePlaza.point(55, -39), peaceGrade + 1.5),
  fov: 42,
  fitAspect: 1.52,
};
const hyedangAerial: Aerial = {
  position: surveyView(hyedangForecourt.point(-20, 75), hyedangBase + 45.5),
  focus: surveyView(hyedangForecourt.point(43.0, -15.5), hyedangBase + 10.1),
  fov: 43,
};

// Earlier entries get priority when aerial labels overlap.
export const campusPlaces = [
  place('정문 · 상징탑', '정문', 1023, undefined, [-19, -25]),
  place('범정관', '범정관', 1007, 455430338, [36.2, -175.3], { position: [6, 60, -133] }),
  { ...place('퇴계기념중앙도서관', '중앙도서관', 1016, libraryId, libraryForecourt.point(-.7, -32.8), libraryAerial),
    look: libraryForecourt.point(.2, -.34), marker: surveyView(libraryForecourt.point(0, 8), libraryBase + 17.6) },
  { ...place('혜당관 · 학생회관', '혜당관', 1019, hyedangHallId, hyedangForecourt.point(19.5, 33.5), hyedangAerial),
    look: hyedangForecourt.point(37.8, -2.5), marker: surveyView(hyedangForecourt.point(47, -20), hyedangBase + 24.3) },
  { ...place('평화의광장 · 곰상', '평화의광장', 961, undefined, peaceGround, peaceAerial),
    look: [bear.x, bear.z] as MapPoint, marker: [bear.x, peaceGrade + 4.2, bear.z] as SurveyPosition },
  place('폭포공원', '폭포공원', 904, undefined, [456, -312]),
  place('대운동장', '대운동장', 921, undefined, [653, -284], { position: [447, 151, -237] }),
  place('행복기숙사', '행복기숙사', 1642, 757042592, [111, -949]),
  place('체육관 · 공연예술센터', '체육관', 1017, 280575856),
  place('인문관', '인문관', 1014, 825154288),
  place('사회과학관', '사회과학관', 1015, 455430334),
  place('소프트웨어 ICT관', '소프트웨어 ICT관', 1005, 455430340),
  place('제1공학관', '제1공학관', 1002, 455430335),
  place('제2공학관', '제2공학관', 1003, 455430336),
  place('제3공학관', '제3공학관', 1004, 455430337),
  place('미술관', '미술관', 1008, 824829166),
  place('난파음악관', '난파음악관', 1013, 757042595),
  place('석주선기념박물관', '석주선기념박물관', 1009, 455428873),
  place('상경관', '상경관', 1011, 825154287),
  place('사범관', '사범관', 1010, 825154286),
  place('중재관 · 법학동', '법학동', 1161, 824829170),
  place('주차빌딩', '주차빌딩', 1026, 280575862),
  place('미디어센터', '미디어센터', 1006, 455430341),
  place('복지관 · 죽전치과병원', '복지관', 1346, 455428201),
  place('글로컬산학협력관', '글로컬산학협력관', 1481, 280575863),
  place('국제관', '국제관', 1621, 824829171),
  place('종합실험동', '종합실험동', 1001, 825154291),
  place('단국역사관', '단국역사관', 1869, historyHallId, historyForecourt.point(19.0, -13.15), historyAerial),
  place('학군단', '학군단', 1018, 280575906),
  place('연민기념관', '연민기념관', 1012, 757042596),
  place('웅비홀', '웅비홀', 1281, 1182250400),
  place('집현재', '집현재', 1020, 757042593),
  place('테니스장', '테니스장', 1261),
  { ...place('들샘길 · 하단', '들샘길', 1342, undefined, dellsam.point(8.8, 4.85), canalAerial),
    look: dellsam.point(36, 3.6), marker: surveyView(dellsam.point(15.2, 3), dellsamDeck(15.2) + 3) },
  { ...place('들샘길 · 중앙도서관 앞', '들샘길 중간', 1342, undefined, dellsam.point(dellsamMiddle, 5.89), canalAerial),
    look: dellsam.point(dellsamMiddle + 24, 2.6), marker: surveyView(dellsam.point(dellsamMiddle, 6), dellsamDeck(dellsamMiddle) + 3) },
  { ...place('들샘길 · 평화의광장 쪽 상단', '들샘길 상단', 1342, undefined, dellsam.point(dellsam.top - 3.5, 5.76), canalAerial),
    look: dellsam.point(dellsam.top - 34, 2.5), marker: surveyView(dellsam.point(dellsam.top - 4, 5.76), dellsamDeck(dellsam.top) + 3) },
];
