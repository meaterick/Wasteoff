# 죽전캠퍼스 지도 자료

- 건물 외곽선, 도로·계단, 공원과 운동장, 노외 주차장 윤곽, 정류장·조형물 좌표는 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)의 [2026-12-07 지도 추출 범위](https://www.openstreetmap.org/export#map=16/37.3202/127.1285)에서 가져왔습니다. OpenStreetMap 원자료와 정리한 지도 데이터의 해당 부분에는 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)이 적용됩니다. 게임은 데이터를 묶어서 배포하며 실행 중 지도 서비스를 호출하지 않습니다.
- 시설명과 안내 지도 위치는 [단국대학교 공식 캠퍼스맵](https://www.dankook.ac.kr/web/kor/campusmap)의 죽전 시설 목록으로 대조했습니다. 시설 안내 표지와 건물 윤곽의 중심은 실제 데이터에서도 서로 다를 수 있습니다.
- 고도는 [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)의 [N37E127 높이 타일](https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E127.hgt.gz)에서 읽었습니다. 한국에 해당하는 SRTM 계열 입력은 약 30m 간격입니다. 게임의 10m 격자는 이를 보간한 값이며 원 자료의 해상도가 높아지는 것은 아닙니다. 캠퍼스 체험의 지형은 실험 지도와 별개이며, 오르막과 주변 산지는 같은 고도 자료로 연결합니다.
- 항공 시점의 지표는 [Copernicus Sentinel-2](https://sentinels.copernicus.eu/web/sentinel/missions/sentinel-2) 자료를 사용합니다. 2025년 6월 22일 장면 `S2A_52SCG_20250622_0_L2A`를 잘라 재투영하고 색을 조정했습니다. 같은 장면의 가시광 적색과 근적외선으로 식생 밀도를 계산해 숲을 배치했습니다. Contains modified Copernicus Sentinel data 2025. [공개 장면 메타데이터](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2A_52SCG_20250622_0_L2A)
- 구름 파노라마는 Greg Zaal의 [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)를 WebP로 바꿔 사용합니다. [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- 범정관, 퇴계기념중앙도서관, 혜당관, 인문관·상경관·사범관, 상징탑, 평화의광장, 폭포공원, 곰상과 들샘길의 외관은 2007–2010년 Wikimedia Commons 사진을 참고해 모델링했습니다. [범정관](https://commons.wikimedia.org/wiki/File:0_DankookU_2.jpg) · [도서관](https://commons.wikimedia.org/wiki/File:0_DankookU_4a.jpg) · [혜당관](https://commons.wikimedia.org/wiki/File:2_dankook_9.jpg) · [인문관](https://commons.wikimedia.org/wiki/File:0_DankookU_3.jpg) · [상징탑](https://commons.wikimedia.org/wiki/File:2_dankook_o.JPG) · [정문 광장](https://commons.wikimedia.org/wiki/File:1_dankook_06.jpg) · [평화의광장](https://commons.wikimedia.org/wiki/File:0_DankookUy_2.JPG) · [폭포공원](https://commons.wikimedia.org/wiki/File:1_DankookU_2.jpg) · [곰상](https://commons.wikimedia.org/wiki/File:2_dankook_8.jpg) · [들샘길](https://commons.wikimedia.org/wiki/File:2_dankook_4.JPG)
- 상징탑의 화강석 텍스처는 HanKooKin의 [상징탑 사진](https://commons.wikimedia.org/wiki/File:2_dankook_o.JPG)에서 해당 재질 부분을 잘라 타일로 가공했습니다. 원본은 Wikimedia Commons에서 퍼블릭 도메인으로 표시됩니다.
- 범정관의 전면 회랑, 양 끝의 돌출부와 팔각 지붕, 쌍계단과 분수는 HanKooKin의 [범정관 정면](https://commons.wikimedia.org/wiki/File:2_dankook_0.jpg)과 [광장에서 본 범정관](https://commons.wikimedia.org/wiki/File:0_DankookU_2.jpg)을 대조해 모델링했습니다. 화강석 타일에는 두 번째 사진에서 채취한 석재 표면을 사용했습니다. 두 원본은 Wikimedia Commons에서 퍼블릭 도메인으로 표시됩니다.
- 폴리헤이븐의 [Pine Tree 01](https://polyhaven.com/a/pine_tree_01)과 [Tree Small 02](https://polyhaven.com/a/tree_small_02)에서 나무껍질과 잎의 색상·투명도 이미지를 추출했습니다. 정문의 소나무와 관목용 가지와 줄기 메시는 별도로 제작했습니다. [Grass Ground](https://polyhaven.com/a/grass_ground)와 [Grey Roof Tiles 02](https://polyhaven.com/a/grey_roof_tiles_02)는 잔디와 범정관 지붕에 사용했습니다. 네 자료 모두 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)입니다.
- 산책로 가로등에는 폴리헤이븐의 [Street Lamp 01](https://polyhaven.com/a/street_lamp_01) CC0 모델을 사용했습니다.
- 전체 전경은 죽전캠퍼스 안내도의 시설 배치와 정문 쪽에서 내려다본 시점을 바탕으로 잡았습니다. 운동장 타원과 주차장 경계는 지도 윤곽을 따릅니다. 트랙 차선과 관중석, 옥상 설비, 주차 구획과 차량은 입체로 구성했습니다.
- 산지의 수관 질감과 봄철 가로수의 꽃은 [paint-campus-canopy.py](../scripts/paint-campus-canopy.py)로 생성합니다. 산지 수관을 배치하는 범위에는 Sentinel-2에서 계산한 식생 밀도를 사용합니다.
- 건물의 등록 높이가 있으면 그 값을, 등록 층수만 있으면 용도별 층고로 환산한 값을 씁니다. 두 값이 빠진 건물의 높이와 사진의 사각지대에 있는 입면, 조경, 시설물 치수는 추정했습니다.
- 길의 종단·횡단 경사와 비탈면은 위 고도 자료와 OSM 길 폭으로 계산한 추정값입니다. 고도 자료가 캠퍼스 조성 전 지형이므로 깎기와 쌓기의 양은 실제와 다를 수 있습니다. 계산 방법은 [작업 매뉴얼](jukjeon-map-workflow.md#길과-지형)에 있습니다.
- 범정관 앞 분수는 사진에서 북서쪽 도로 쪽 수면이 도로와 비슷한 높이이고, 범정관 쪽으로 단을 이루며 올라갑니다. 게임의 분수는 아직 고도 자료의 높이에 놓여 있습니다. 그래서 도로 쪽에 실제에 없는 옹벽이 서 있습니다.

지도 데이터는 [campusSurvey.json](../src/market/campusSurvey.json)에 있습니다. 추출에 쓴 OSM 경계 상자는 `127.1225,37.3145,127.1345,37.3258`입니다. 학교 공식 지도에서 죽전 시설 목록을 받아 `python scripts/import-jukjeon.py map.osm facilities.json N37E127.hgt.gz src/market/campusSurvey.json`으로 다시 생성할 수 있습니다.

범정관의 [Blender 생성 스크립트](../scripts/model-beomjeong.py)는 창 안쪽 깊이, 석재 이음매, 회랑, 팔각 지붕을 모델링합니다. 메시의 접촉 그림자를 정점 색상으로 굽고 재질과 함께 [GLB](../public/models/campus/beomjeong.glb)로 내보냅니다. 저장소 루트에서 `blender --background --factory-startup --python scripts/model-beomjeong.py`를 실행하면 Blender 4.3에서 재생성할 수 있습니다.

## 단국역사관 근접 시점

- 단국역사관과 콘서트홀은 대학 개관 기사에 실린 항공 사진과 출입구 사진, OSM 외곽선을 대조해 모델링했습니다. 사비석 상부, 안쪽으로 들어간 세로창, 산화 스테인리스 하부 기둥, 정면 계단, 옥상 설비와 정원을 포함합니다. 사진에서 확인하기 어려운 후면과 치수는 추정했습니다. [단국대학교 개관 기사](https://dankook.ac.kr/-550?p_p_id=dku_bbs_web_BbsPortlet&_dku_bbs_web_BbsPortlet_action=view_message&_dku_bbs_web_BbsPortlet_bbsMessageId=14555)
- 사비석과 혜당관 벽돌(`engineering-brick`)은 Poly Haven의 [Concrete Wall 004](https://polyhaven.com/a/concrete_wall_004), [Brick Wall 09](https://polyhaven.com/a/brick_wall_09) CC0 재질을 가공했습니다. glTF의 물리 기반 재질에 색과 노멀 맵을 연결하고, 창틀과 기둥의 접촉 그림자는 Blender에서 굽습니다. [Khronos glTF 재질 가이드](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_010_Materials.md)

[재질 가공 스크립트](../scripts/prepare-campus-landmark-materials.py)에 위 두 재질의 1k Diffuse와 OpenGL Normal 다운로드 폴더를 전달합니다. `blender --background --factory-startup --python-exit-code 1 --python scripts/model-dankook-history.py`로 [역사관 GLB](../public/models/campus/dankook-history.glb)를 재생성할 수 있습니다.

## 보행로와 시설물

- 평화의광장 사진을 바탕으로 낮은 석재 벤치, 광장의 동심원과 방사형 포장 무늬, 붉은 보도와 횡단보도 입구를 모델링했습니다. 횡단보도는 OSM 좌표도 대조했습니다. 사진에 나오지 않는 벤치 좌표와 배수구 간격은 추정했습니다. [평화의광장 사진](https://commons.wikimedia.org/wiki/File:0_DankookUy_2.JPG)
- 퇴계기념중앙도서관은 녹색 유리 연결부, 곡면 캐노피, 화단과 계단, 전면 광장의 격자 포장을 사진에서 확인해 만들었습니다. 혜당관, 인문관, 중앙도서관과 공학관 등은 창틀·창턱·입면 깊이를 메시로 구성했습니다. [도서관 입구](https://commons.wikimedia.org/wiki/File:0_DankookU_4a.jpg) · [도서관과 들샘길](https://commons.wikimedia.org/wiki/File:2_dankook_r.jpg) · [혜당관](https://commons.wikimedia.org/wiki/File:2_dankook_9.jpg)
- 보도와 연석은 Poly Haven의 [Concrete Pavers 03](https://polyhaven.com/a/concrete_pavers_03), [Concrete Pavement 03](https://polyhaven.com/a/concrete_pavement_03) CC0 표면 스캔의 1k 색상과 OpenGL 노멀 맵을 768px WebP로 변환해 사용합니다. 연석 단면과 이음매, 점형 유도 블록, 배수 그릴은 별도 메시입니다.
- 석재 벤치와 목재 벤치는 [Blender 스크립트](../scripts/build-campus-benches.py)로 생성합니다. [Wood Floor Deck](https://polyhaven.com/a/wood_floor_deck) CC0 1k 색상과 노멀 JPEG를 각각 `wood_floor_deck-Diffuse.jpg`, `wood_floor_deck-nor_gl.jpg`로 저장한 폴더를 전달합니다. `blender --background --factory-startup --python-exit-code 1 --python scripts/build-campus-benches.py -- /path/to/materials`로 GLB 두 개를 재생성할 수 있습니다.

## 혜당관 학생회관

- OSM 윤곽선 위에 높이가 다른 양쪽 날개와 중앙동을 배치했습니다. 사진을 대조해 상층 벽돌, 하층 석재, 깊게 들어간 녹색 창과 격자 창틀, 유리 출입구와 양옆 계단을 만들었습니다. Esri 항공사진은 옥상과 테라스의 배치를 확인하는 데 사용했습니다. 창과 계단의 세부 치수, 가려진 입면은 사진에 맞춰 추정했습니다. [혜당관 전경](https://commons.wikimedia.org/wiki/File:2_dankook_9.jpg) · [들샘길에서 본 혜당관](https://blog.naver.com/kmu2333/222996791982) · [출입구와 계단](https://blog.naver.com/yuine15/223282943515) · [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9)
- Blender 모델의 계단 치수는 [혜당관 배치 데이터](../src/market/hyedangSite.json)에 있습니다. 지상 탐방은 같은 치수로 보행 높이와 난간 충돌을 계산합니다. 벽돌과 석재는 위에 기록한 Poly Haven CC0 재질을 사용합니다.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/model-hyedang.py -- /tmp/hyedang-raw.glb
npx --yes --package=gltfpack@0.18.0 gltfpack -i /tmp/hyedang-raw.glb -o public/models/campus/hyedang.glb -cc -vp 16 -vt 15
```

## 퇴계기념중앙도서관과 들샘길

- 도서관의 네 동은 OSM 외곽선과 항공사진의 배치를 따릅니다. 정면 사진에 보이는 석재 줄눈과 오목한 창, 녹색 유리 연결부, 3층 출입구의 곡면 캐노피를 모델링했습니다. 옥상 설비와 열린 테라스의 파고라도 두었습니다. 캐노피·계단의 세부 치수와 사진의 사각지대는 추정했습니다. [도서관 정면](https://commons.wikimedia.org/wiki/File:0_DankookU_4a.jpg) · [들샘길 쪽 외관](https://commons.wikimedia.org/wiki/File:2_dankook_r.jpg) · [3층 출입구 사진](https://blog.naver.com/money1950/223366687885) · [테라스 공사 사진](https://blog.naver.com/designmago/223542371110)
- 들샘길은 하단 교차로부터 계단이 시작하는 접점까지 약 **65.9m**, 그 접점부터 평화의광장 쪽 도로까지 약 **287.6m**입니다. 맵의 수평 중심선은 약 **353.5m**로, 두 OSM 선형을 합산한 값입니다. 공개 답사 자료의 356m와 219단은 전체 구간의 형태를 검토하는 참고값으로 사용했습니다. [하단 접근로](https://www.openstreetmap.org/way/280575869) · [계단 구간](https://www.openstreetmap.org/way/280575876) · [공개 답사 자료](https://blog.naver.com/kim37479/224380008522)
- 항공사진과 지상 사진을 대조해 하단 접근로의 보도, 상단까지 이어지는 수로·수조·계단참, 징검 구간을 배치했습니다. 하단 횡단보도는 지도에 표시된 위치를 사용합니다. SRTM으로 구간별 높이를 맞추고, 개별 단수 배분과 디딤판 높이는 추정했습니다. [하단 횡단보도](https://www.openstreetmap.org/node/10981795908) · [단국대 캠퍼스 갤러리](https://www.dankook.ac.kr/web/kor/-565?p_p_id=dku_bbs_web_BbsPortlet&_dku_bbs_web_BbsPortlet_action=view_message&_dku_bbs_web_BbsPortlet_bbsMessageId=20415) · [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) · [들샘길 사진](https://commons.wikimedia.org/wiki/File:2_dankook_4.JPG)

도서관 모델은 [건물 배치와 진입 계단 치수](../src/market/librarySite.json)를 지상 탐방과 공유합니다.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/model-library.py -- /tmp/library-raw.glb
npx --yes --package=gltfpack@0.18.0 gltfpack -i /tmp/library-raw.glb -o public/models/campus/library.glb -cc -vp 16 -vt 15
```

## 평화의광장

- 들샘길 쪽 교차로와 동쪽 교차로 사이의 OSM 도로 중심선은 약 **118.3m**입니다. 항공사진에서 광장 양쪽의 동심원 중심, 곰상 받침, 중앙 원형 포장과 곡면 벽을 확인했습니다. 양쪽 동심원 중심 사이 거리는 약 **68.2m**이고 중앙 원형 석재 포장의 지름은 약 **29.2m**입니다. 포장 치수와 개별 시설물의 높이는 사진에서 추정했습니다. [항공사진](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) · [도로 중심선](https://www.openstreetmap.org/way/280575868)
- 두 횡단보도와 곰상 받침을 기준점으로 찍어 사진을 정합했습니다. 이 절단 이미지의 기준점 맞춤 오차는 RMS 약 **0.62m**였습니다. 이 값은 사용한 세 기준점과 사진 간의 편차입니다. [들샘길 쪽 횡단보도](https://www.openstreetmap.org/node/10981795914) · [동쪽 횡단보도](https://www.openstreetmap.org/node/10981795924) · [곰상 지도 위치](https://www.openstreetmap.org/node/7702016451)
- 지상 사진을 바탕으로 청동 곰의 전진 자세, 층을 이룬 화강석 받침, 홈이 파인 네 개 기둥, 곡면 벽과 낮은 화단을 만들었습니다. 뒤쪽 농구장과 운동 공간의 경계는 OSM을, 바닥 색과 통로 배치는 항공사진을 따릅니다. [평화의광장 전경](https://commons.wikimedia.org/wiki/File:0_DankookUy_2.JPG) · [곰상과 석주](https://commons.wikimedia.org/wiki/File:2_dankook_8.jpg)
- [평화의광장 배치 데이터](../src/market/peacePlazaSite.json)의 미터 좌표로 포장 색상과 노멀 맵을 생성합니다. 동일한 외곽선과 높이 데이터를 지면 메시, 보행과 충돌에 사용합니다. 곰상 받침의 명판은 HanKooKin의 퍼블릭 도메인 사진에서 잘라 원근을 보정했습니다. [명판 원본 사진](https://commons.wikimedia.org/wiki/File:2_dankook_8.jpg)

Pillow와 NumPy가 설치된 환경에서 아래 명령으로 에셋을 다시 생성할 수 있습니다.

```sh
python scripts/bake-peace-paving.py
blender --background --factory-startup --python-exit-code 1 --python scripts/model-peace-monument.py -- /tmp/peace-monument-raw.glb
npx --yes --package=gltfpack@0.18.0 gltfpack -i /tmp/peace-monument-raw.glb -o public/models/campus/peace-monument.glb -cc -vp 16 -vt 15 -kn
```

곰상 명판 재질도 다시 만들려면 포장 생성 명령에 `--plaque-reference /path/to/bear-original.jpg`를 추가합니다. GLB에서 곰상과 재사용 기둥을 배치할 때 `PeaceBear`, `PeaceColumn` 노드 이름을 사용합니다. 사진 정합 도구의 실행법과 입력 형식은 [작업 매뉴얼](jukjeon-map-workflow.md#사진을-좌표에-맞추는-방법)에 있습니다.

## 제1·2·3공학관

- 세 동은 같은 설계입니다. 5층 강의동(길이 **80.7m**, 폭 **16.5m**)과 유리 연결부, 남서쪽 끝에 유리 통로로 이어진 머리동(**18.4 × 29.0m**)으로 이루어집니다. Esri 항공사진(z19)에서 세 동의 지붕을 강의동 축으로 돌려 잘라 내고, 배럴 천창의 중심이 겹치도록 맞춘 뒤 픽셀별 중앙값으로 겹쳐 외곽, 연결부, 옥탑, 천창, 옥상 설비 위치를 쟀습니다. OSM 외곽선은 약 8m 길고 1.4° 돌아가 있어 실측 평면으로 바꿨습니다. 세 동의 간격은 축 직각 방향으로 약 56.3m입니다. [제1공학관](https://www.openstreetmap.org/way/455430335) · [제2공학관](https://www.openstreetmap.org/way/455430336) · [제3공학관](https://www.openstreetmap.org/way/455430337) · [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9)
- 입면은 남서쪽 옥상에서 찍은 공학관 사진을 대조해 만들었습니다. 연어색 벽돌, 칸마다 선 벽돌 기둥, 깊게 들어간 쌍창과 짙은 창틀, 돌 창턱, 화강석 기단, 옥상 위로 솟은 유리 계단탑과 경사 유리 지붕, 벽돌 옥탑, 흰 배럴 천창이 사진에서 확인한 요소입니다. 층고(1층 4.2m, 상층 3.8m, 파라펫 1.0m, 총 20.4m), 가려진 입면의 창 배치와 출입구 세부는 추정했습니다.
- 바닥 높이는 강의동과 머리동을 따로 잡았습니다. 머리동이 경사 아래쪽에 있어 동마다 0.6–2.7m 낮습니다. 지면은 각 동 둘레를 그 바닥 높이로 고르고 7m에 걸쳐 원래 지형으로 되돌립니다. 다섯 출입구 앞은 모두 해당 동의 바닥 높이와 0.4m 이내입니다.
- 벽돌 텍스처는 사진 촬영물이 아니라 [재질 생성 스크립트](../scripts/bake-campus-materials.py)로 만든 절차적 타일입니다. 한국 표준 벽돌(190 × 57mm, 줄눈 10mm)의 길이 쌓기로 2m 타일 한 장에 10장 × 30켜를 그리고, 벽돌 면과 줄눈 색은 공학관 사진에서 측정했습니다.

치수는 [공학관 배치 데이터](../src/market/engineeringSite.json)에 있고 Blender 모델, 보행 충돌, 지면 높이, 간판이 같은 값을 씁니다. GLB에는 `EngineeringBar`, `EngineeringHead` 두 노드가 들어 있고 런타임이 세 동에 복제해 배치합니다.

```sh
python3 scripts/bake-campus-materials.py
npm run campus:models -- engineering
```

## 인문관·상경관·사범관

- 주차장 도로 동쪽 언덕에 빗 모양으로 늘어선 세 강의동입니다. 동마다 6층 벽돌 날개동이 도로 쪽 다이아몬드 계단탑에서 끝나고, 흰 띠를 두른 유리 코어가 한 층 높은 동쪽 동(바닥 +4.0m)과 이어집니다. 동쪽 동은 언덕을 깎고 앉았고 마당 쪽에는 회랑과 옥상 테라스가 있는 낮은 동이 붙습니다. Esri 항공사진(z19, 약 0.24m/px)을 측량 격자에 맞춰 지붕 모서리로 평면을 쟀고, OSM 외곽선은 최대 7m 어긋나고 계단탑이 빠져 있어 실측 평면으로 바꿨습니다. [인문관](https://www.openstreetmap.org/way/825154288) · [상경관](https://www.openstreetmap.org/way/825154287) · [사범관](https://www.openstreetmap.org/way/825154286) · [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9)
- 입면은 HanKooKin의 2007–2010년 사진을 대조했습니다. 칸마다 선 벽돌 기둥, 밝은 석재 테두리의 정사각 창과 짙은 녹색 유리, 두겁돌 얹은 파라펫, 화강석 기단, 회색 피라미드 지붕과 유리 랜턴을 얹은 계단탑이 사진에서 확인한 요소입니다. 유리 코어는 날개동 지붕보다 한 층 높이 솟고 맨 위 흰 띠가 동쪽 동 파라펫과 같은 높이이며, 인문관과 사범관 코어 위에는 옥탑이 있습니다. [0_DankookU_3](https://commons.wikimedia.org/wiki/File:0_DankookU_3.jpg) · [1_DankookU_4](https://commons.wikimedia.org/wiki/File:1_DankookU_4.jpg) · [2_dankook_x](https://commons.wikimedia.org/wiki/File:2_dankook_x.JPG) · [2_dankook_f](https://commons.wikimedia.org/wiki/File:2_dankook_f.jpg)
- 인문관 광장(상경관 쪽에서 내려다본 사진 0_DankookU_3)은 회랑 바닥 높이(바닥 +4.0m)에 맞췄습니다. 밝은 화강석 정사각판(2.5m)을 45°로 놓고 붉은 벽돌 띠(0.45m)로 두른 포장, 계단에서 날개동까지 휘어 도는 흰 옹벽과 난간, 목조 정자 두 동을 사진에서 확인했습니다. 도로로 내려가는 계단은 [OSM 계단](https://www.openstreetmap.org/way/1448533216)(x 264–276.5)을 따라 25단(단높이 약 15cm)으로 만들었고, 광장 위 보행로(OSM 1448533214, 851449675)도 같은 높이를 지납니다. 광장은 상경관 1층 포디움 지붕으로 이어지며 그 서쪽은 화단입니다(항공사진). 계단 폭, 옹벽 곡선, 정자 위치는 사진과 항공사진에서 읽은 값이라 오차가 1m 안팎일 수 있습니다. 사진 시점의 카메라 정합은 수렴하지 않아 평면은 항공사진 기준입니다.
- 지면은 동마다 바닥 높이(datum)를 두고 고릅니다. 출입구 앞 원형 패드, 잔디·마당·광장 패드(사각형 또는 다각형, 계단처럼 [서, 동] 높이 쌍을 주면 x를 따라 경사로)로 깎거나 메운 뒤 6m에 걸쳐 원래 지형으로 되돌리고, 낮은 지붕 아래는 캡으로 지면만 낮춥니다. [campusLayout.ts](../src/market/campusLayout.ts)와 모델 스크립트가 같은 수치를 쓰고, 땅에 묻히는 창은 모델에서 뺍니다. 모델이 직접 그리는 OSM 경로(광장 계단)는 절차적 길에서 빠집니다.
- 벽돌은 공학관과 같은 절차적 타일에 세 동 사진에서 잰 더 옅은 황갈색을 입힌 `east-brick` 변형입니다. 사범관 남쪽 동 높이(3층)는 상경관이 그 지붕에 드리운 그림자로 정했고, 옥탑 위치와 서비스동 세부는 추정입니다.

치수는 [동쪽 강의동 배치 데이터](../src/market/eastHallsSite.json)에 있고 Blender 모델, 보행 충돌, 지면 높이, 간판이 같은 값을 씁니다. GLB에는 `Inmun`, `Sanggyeong`, `Sabeom` 세 노드가 있으며, 노드 원점은 각 동 바운딩 박스의 바닥 중심입니다. 빌드는 원점이 배치 데이터의 `origin`에서 벗어나면 멈춥니다.

```sh
python3 scripts/bake-campus-materials.py east-brick
npm run campus:models -- east-halls
```

## 모델이 없는 건물

모델이 없는 건물은 OSM 외곽선과 층수에서 절차적으로 만듭니다. 벽돌관과 기숙사, 사회과학관은 공학관과 같은 벽돌, 석재 기단과 두겁돌, 깊은 창과 짙은 창틀, 벽돌 기둥을 쓰고, 정면에 유리 로비와 캐노피, 옥상에 루버 달린 기계실을 둡니다. 사회과학관과 기숙사의 정면에는 유리 계단탑을 둡니다. 이 디테일은 건물마다 입면을 확인한 것이 아니라 공학관 사진에서 확인한 캠퍼스 공통 양식을 적용한 추정입니다. 석조 건물의 외장에는 단국역사관과 같은 사비석 재질을 쓰고, 유리 외벽 건물에는 멀리언과 층 띠를 둡니다. 스타일 지정과 생성 규칙은 [작업 매뉴얼](jukjeon-map-workflow.md#5-모델이-없는-건물-절차적-입면)에 있습니다.

