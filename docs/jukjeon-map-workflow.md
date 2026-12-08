# 죽전캠퍼스 3D 맵 작업 매뉴얼

이 매뉴얼은 Wasteoff의 **운영자 대시보드 캠퍼스 체험**에 건물과 보행로를 추가하거나 개선할 때 사용한다. 참가자 실험의 집→마트 흐름은 그대로 두고, 지상 탐방에는 기존 마트 조작을 사용한다.

## 0. 작업 순서 요약

| 단계 | 명령·파일 | 결과 |
| --- | --- | --- |
| 미리보기 | `npm run dev` 후 `/campus-preview.html` | 로그인 없이 캠퍼스만 띄우고 시점 목록, 현재 시점 복사, 드로우콜·삼각형 수를 본다 |
| 시점 등록 | [campus-shots.json](../scripts/campus-shots.json) | 비교할 항공·지상 시점에 이름을 붙인다 |
| 전후 비교 | `npm run campus:shots -- <이름>` | `.campus-shots/`에 PNG를 저장하고 시점별 드로우콜·삼각형 수를 출력한다 |
| 실측 | `src/market/<건물>Site.json` | 평면 치수, 층고, 바닥 높이를 Blender와 런타임이 함께 쓴다 |
| 모델링 | `scripts/model-<건물>.py` + [campuskit.py](../scripts/campuskit.py) | 창호·기둥·계단탑을 메시로 만들고 접촉 그림자를 굽는다 |
| 빌드 | `npm run campus:models -- <이름>` | [campus-models.json](../scripts/campus-models.json)에 따라 Blender 실행, gltfpack 압축, 노드 검사 |
| 배치 | [campusModels.ts](../src/market/campusModels.ts) | GLB(또는 GLB 속 노드)를 측량 좌표에 놓고 대체할 OSM 건물을 지정한다 |
| 나머지 건물 | [campusArchitecture.ts](../src/market/campusArchitecture.ts) | 스타일 프로필로 벽돌·석재 입면을 절차적으로 만든다 |
| 검증 | `npm test`, `npm run build` | 보행, 출입구 높이, 모델 노드, 삼각형 예산, 시점 목록을 검사한다 |

한 번의 수정 → 확인 주기는 보통 `npm run campus:shots -- <이름>` 한 번이다. 개발 서버가 이미 떠 있으면 `--url http://127.0.0.1:5173/`을 붙여 재사용한다.

## 1. 기존 구현과 참고 자료 확인

- [지도 자료와 모델 생성 명령](jukjeon-map.md)에서 자료 출처와 재생성 방법을 확인한다.
- [캠퍼스 지도 데이터](../src/market/campusSurvey.json)에서 건물 외곽선과 도로·계단 좌표를 찾고, [캠퍼스 배치 코드](../src/market/campusLayout.ts)에서 좌표계, 보행 높이(`campusHeight`)와 충돌(`canWalkCampus`)을 확인한다. 좌표는 측량 미터로 x가 동쪽, z가 북쪽이다. 화면의 장면은 `scale.z = -1`로 뒤집혀 있으므로 코드에서는 측량 좌표를 그대로 쓴다.
- 건물 모델은 [공학관 스크립트](../scripts/model-engineering.py)와 [공학관 배치 데이터](../src/market/engineeringSite.json)가 가장 최신 예시다. 보행로는 [들샘길 거리·경사 계산](../src/market/dellsamSurvey.ts)과 [근접 메시 구현](../src/market/campusCloseups.ts)을 참고한다.

## 2. 위치·길이·높이 대조

1. **위치** — 공식 캠퍼스맵에서 시설명을 확인한다. OpenStreetMap 외곽선과 경로를 항공사진에 맞춰 건물 모서리, 출입구, 교차로, 수로 위치를 짚는다. 지상 사진에서 건물 정면과 계단 배치를 다시 확인한다.
2. **길이** — 시작점과 끝점을 먼저 정의한다. 접근로, 계단, 참 등 구간 경계를 기록하고 지도 중심선의 각 선분 길이를 미터 단위로 합산한다. 지도에서 계산한 수평 거리와 경사를 따라 이동한 거리는 구분해 기록한다.
3. **높이** — 고도 자료로 전체 경사와 주변 지형을 맞춘다. 건물은 동마다 바닥 높이(datum)를 정하고, 출입구 앞 지면을 그 높이로 고른다(아래 4절). 사진이나 고도 자료로 세부 치수를 확인하기 어려우면 추정값이라고 표시한다.

### 항공사진으로 평면 재기

OSM 외곽선은 길이와 방향이 수 m, 1–2°씩 틀어진 경우가 많다. 같은 설계의 건물이 여러 동이면 아래처럼 재면 오차가 줄어든다.

1. 항공사진을 측량 좌표에 맞춘다(아래 사진 정합 도구). 지붕의 천창, 옥탑, 모서리처럼 선명한 요소를 기준점으로 쓴다.
2. 건물 축을 따라 사진을 회전해 동별로 잘라 낸다. 같은 요소(예: 배럴 천창)의 중심이 겹치도록 정렬한 뒤 픽셀별 중앙값으로 쌓으면 나무 그림자나 차량이 지워진다.
3. 겹친 이미지에서 외곽, 연결부, 옥탑, 천창의 치수를 축 방향 미터(u, v)로 읽어 `<건물>Site.json`의 `plan`에 적는다. 축 벡터(`axis`), 동별 원점(`origin`), 바닥 높이(`datum`)도 같은 파일에 둔다.

높은 건물은 항공사진에서 지붕이 벽 밑동보다 수 m 밀려 보일 수 있다(정사 보정이 지면 기준). 지붕 모서리로 잰 평면은 Blender에서 항공사진 평면에 겹쳐 출입구, 계단, 보행로 끝점과 함께 다시 확인한다. 인문관·상경관·사범관이 이렇게 잰 예다. [동쪽 강의동 산정 근거](jukjeon-map.md#인문관상경관사범관)

공학관은 이 방법으로 강의동 80.7 × 16.5 m, 머리동 18.4 × 29 m를 쟀다. OSM 외곽선보다 약 8 m 짧고 1.4° 돌아가 있다. [공학관 산정 근거](jukjeon-map.md#제123공학관)

### 들샘길 예시

| 구간 | 지도상 수평 거리 |
| --- | ---: |
| 하단 교차로에서 계단 시작점까지 | 65.9m |
| 계단 시작점에서 평화의광장 쪽 도로까지 | 287.6m |
| 합계 | **353.5m** |

공개 답사 자료의 약 356m와 비교했다. 모델은 자료에 나온 총 219단을 반영했고, 각 구간의 단수 배분과 디딤판 높이는 사진과 고도 자료를 바탕으로 추정했다. [하단 접근로](https://www.openstreetmap.org/way/280575869) · [계단 구간](https://www.openstreetmap.org/way/280575876) · [공개 답사 자료](https://blog.naver.com/kim37479/224380008522)

### 사진을 좌표에 맞추는 방법

[사진 정합 도구](../scripts/calibrate-campus-reference.py)는 기준점을 사용해 위에서 내려다본 참조 이미지를 회전·확대하고, 캠퍼스 미터 좌표에 맞춘 격자를 만든다. 지상 사진은 입면과 재질을 확인하는 데 사용한다.

1. 사진과 지도 양쪽에서 식별할 수 있는 기준점을 최소 세 개 고른다. 교차로, 모서리, 조형물처럼 대상 구역을 둘러싸는 점을 선택한다.
2. JSON의 `anchors`에 기준점의 `name`, 원본 이미지 좌상단을 기준으로 한 픽셀 좌표 `pixel`, 지도 좌표 `world`를 적는다. 이미지를 다시 자르면 픽셀 좌표를 다시 읽는다. `paths`에 이름과 좌표열을 넣으면 지도상 선분 길이도 출력한다.
3. 출력 격자로 중심과 외곽선을 읽는다. 특정 기준점의 편차가 크면 같은 지점을 골랐는지 다시 확인한다. 기준점 오차는 이미지 정합 상태를 점검하는 데 사용한다.

```sh
python scripts/calibrate-campus-reference.py aerial.jpg anchors.json /tmp/campus-grid.jpg --grid 5 --pixels-per-metre 6
```

입력 JSON 형식은 아래와 같다. 픽셀 좌표는 참조 이미지마다 달라진다.

```json
{
  "anchors": [
    {"name": "들샘길 쪽 횡단보도", "pixel": [64, 47], "world": [232.9, -434.3]},
    {"name": "동쪽 횡단보도", "pixel": [758, 41], "world": [301.5, -363.2]},
    {"name": "곰상 받침 중심", "pixel": [419, 275], "world": [290.3, -420.2]}
  ],
  "paths": [
    {"name": "교차로 사이 도로", "points": [[226, -441.5], [232.9, -434.3], [268.2, -397.8], [301.5, -363.2], [308.1, -356.4]]}
  ]
}
```

평화의광장은 이 세 기준점으로 정합하고 동심원과 화단 경계를 [광장 배치 데이터](../src/market/peacePlazaSite.json)에 기록했다. 포장 색과 줄눈 노멀 맵은 [포장 생성 스크립트](../scripts/bake-peace-paving.py)로 다시 만들 수 있다. [평화의광장 산정 근거](jukjeon-map.md#평화의광장)

## 3. Blender 모델 만들기

### 공용 키트

새 스크립트는 [campuskit.py](../scripts/campuskit.py)를 가져다 쓴다. 재질 등록, 면·상자·원기둥·볼트 생성, 창이 뚫린 벽과 커튼월, 이름 붙은 노드, 접촉 그림자 굽기와 GLB 내보내기가 들어 있다. 좌표는 건물 축 기준 미터(u: 길이 방향, v: 깊이 방향, h: 높이)다.

```python
import campuskit as kit

site = kit.site('engineeringSite.json')                 # src/market/의 배치 데이터를 그대로 읽는다
model = kit.Model()
model.material('Brick', 'b9876a', .86, diffuse='dku-brick.webp', normal='dku-brick-normal.webp', uv=2.0)
model.material('Glass', '6f8479', .12, shadow=False)    # 유리는 그림자를 굽지 않는다
with model.group('EngineeringBar'):                     # 런타임에서 따로 배치할 노드
    south = model.facade((0, 0), (80.7, 0))             # 평면 두 점 사이의 입면, 바깥은 a→b의 오른쪽
    south.wall_with_openings('Brick', .45, 19.4, openings)
    south.window(2.0, 4.0, 1.4, 3.3, 'Brick', 'Glass')  # 깊은 측벽, 창턱, 창틀이 달린 창
model.occluder(...)                                     # 그림자 계산에만 쓰고 내보내지 않는 면
model.export(kit.output('/tmp/engineering-raw.glb'), ray_length=1.8, strength=.5)
```

- **재질** — 텍스처는 `public/textures/campus/`의 파일을 쓴다. `uv`는 텍스처 한 장이 덮는 미터 수다. 벽돌은 [재질 생성 스크립트](../scripts/bake-campus-materials.py)가 표준 벽돌 치수(190 × 57 mm, 줄눈 10 mm)로 만든 2 m 타일과 노멀 맵을 쓴다(`python3 scripts/bake-campus-materials.py`).
- **접촉 그림자** — `export`는 큰 면을 2.5 m 격자로 나눈 뒤 정점마다 짧은 광선을 쏘아 정점 색에 굽는다. 너무 어두우면 `strength`나 `ray_length`를 줄인다.
- **배치 데이터 공유** — 평면 치수와 층고는 스크립트에 상수로 쓰지 말고 `<건물>Site.json`에 둔다. 런타임은 같은 파일로 외곽선, 지면 높이, 간판 위치를 계산하므로 모델과 보행 충돌이 어긋나지 않는다.
- **반복되는 동** — 같은 설계가 여러 동이면 동 하나를 이름 붙은 노드로 내보내고 런타임에서 복제한다. 공학관은 `EngineeringBar`, `EngineeringHead` 두 노드를 세 동에 배치해 GPU 자원을 한 벌만 쓴다. 노드 이름은 gltfpack의 `-kn`(manifest의 `keepNames`)으로 보존한다.

### 한 번에 빌드하기

[campus-models.json](../scripts/campus-models.json)에 모델을 등록하면 `npm run campus:models -- <이름>`이 Blender 실행, gltfpack 압축(`-cc -vp 16 -vt 15`), 필수 노드 검사, 크기와 메시 수 출력을 한 번에 한다. 인자 없이 실행하면 등록된 모델 목록을 보여 준다. `all`은 추가 입력이 필요 없는 모델을 모두 다시 만든다.

```sh
npm run campus:models -- engineering
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender npm run campus:models -- library hyedang
CAMPUS_BPY_PYTHON=/path/to/venv/bin/python npm run campus:models -- engineering   # pip install bpy 환경
npm run campus:models -- benches --input ~/Downloads/wood_floor_deck
```

Blender 4.3 이상이 필요하다. Blender를 설치할 수 없는 환경(CI, 클라우드)에서는 `pip install bpy`로 만든 Python을 `CAMPUS_BPY_PYTHON`에 지정한다.

Windows에서는 `BLENDER`에 실행 파일 경로를 준다(`BLENDER="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" npm run campus:models -- east-halls`). npx가 `.cmd` 스크립트라 셸 없이 실행할 수 없으므로, 빌드 스크립트는 Windows에서 npm의 `npx-cli.js`를 node로 직접 실행해 gltfpack을 부른다. 모델 스크립트가 `--preview`를 지원하면(예: [model-east-halls.py](../scripts/model-east-halls.py)) 출력 경로 뒤에 붙여 접촉 그림자 굽기와 원점 검사를 건너뛰고 열린 Blender에서 빠르게 확인할 수 있다.

## 4. 런타임 배치와 지면

- **모델 등록** — [campusModels.ts](../src/market/campusModels.ts)에 파일, 대체할 OSM 건물 id(`replaces`), 배치(`placements`)를 적는다. 배치는 측량 좌표의 원점, 바닥 높이, 방향(yaw)이며 `node`를 주면 GLB 속 그 노드만 놓는다. `replaces`에 든 건물은 절차적 생성에서 빠지고 보행 충돌에는 그대로 남는다.
- **외곽선 교체** — 실측 평면이 OSM과 다르면 [campusLayout.ts](../src/market/campusLayout.ts)의 `remeasured`처럼 배치 데이터에서 만든 외곽선으로 바꾼다. 보행 충돌과 지면 접촉 그림자가 새 외곽선을 따른다.
- **바닥 높이와 지면** — 경사지에 놓인 건물은 `campusHeight`에서 외곽 주변을 바닥 높이로 깎고(최대 2 m까지 메움) 7 m에 걸쳐 원래 지형으로 되돌린다. 동마다 바닥 높이가 다르면 두 동까지의 거리 제곱으로 섞어 각 동의 벽 앞에서는 자기 높이를 유지한다. 출입구 앞 2 m 지점이 바닥 높이와 0.4 m 이내인지 테스트로 확인한다.
- **패드와 캡** — 출입구 높이가 여럿인 건물은 배치 데이터의 `grading`, `pads`, `caps`로 지면을 고른다(인문관·상경관·사범관). 패드는 사각형(`rect`)이나 다각형(`outline`)이고, `level`을 `[서, 동]` 쌍으로 주면 x를 따라 경사로가 된다(광장 계단). 패드끼리는 거리 제곱의 역수로 섞이고 `grading.blend` 미터에 걸쳐 원래 지형으로 돌아간다. 캡은 낮은 지붕 아래 지면을 낮추기만 한다. 같은 계산이 `campusHeight`(TS)와 모델 스크립트(Python)에 있으므로 한쪽을 고치면 다른 쪽도 고치고, 여러 점에서 두 값이 같은지 확인한다.
- **모델이 그리는 경로** — 계단처럼 모델이 직접 만든 OSM 경로는 배치 데이터에 id를 적어(`plaza.routes`) `modelledRoutes`에 넣는다. 그러면 `campus.ts`가 그 경로의 포장 띠와 절차적 계단을 그리지 않아 두 계단이 겹치지 않는다. 지도와 보행 데이터에는 그대로 남는다.
- **포장과 간판** — 건물 둘레의 포장은 `campus.ts`의 `cover`로 지형에 붙인다. 간판은 출입구 좌표에서 바깥 법선 방향으로 `sign`을 놓는다.
- **시점** — [탐방 위치 설정](../src/market/campusPlaces.ts)에서 항공 시점과 지상 시점을 지정한다. 긴 경로는 항공 화면에 양 끝을 넣고, 지상에서는 하단·중간·상단을 각각 확인할 수 있게 한다.

## 5. 모델이 없는 건물: 절차적 입면

모델이 없는 건물은 [campusArchitecture.ts](../src/market/campusArchitecture.ts)가 OSM 외곽선과 층수로 만든다. 건물별 스타일은 [campusLayout.ts](../src/market/campusLayout.ts)의 `styles`에서 정하고, 스타일마다 프로필이 재질과 디테일을 정한다.

| 프로필 항목 | 효과 |
| --- | --- |
| `recessed` | 벽 앞에 0.28–0.36 m 두께의 외피를 두르고 창을 파 넣는다. 벽돌·석재 측벽(reveal), 창턱, 창틀, 유리를 만든다. 외피·기단·파라펫은 모서리에서 연귀(mitre)로 맞물린다 |
| `piers` | n칸마다, 그리고 볼록한 모서리마다 벽돌 기둥을 세운다(공학관 입면의 리듬) |
| `towers` | 정면에 유리 계단탑 두 개를 세우고 경사 유리 지붕을 씌운다 |
| `frame` | 창틀 재질. 벽돌관은 공학관과 같은 짙은 회녹색 프레임을 쓴다 |
| `foundation`, `trim` | 기단과 두겁돌 재질. 기단 아랫단은 지면을 따라 내려가 경사지에서도 건물이 뜨지 않는다 |

벽돌관에는 정면 중앙의 유리 로비와 돌 캐노피, 루버가 달린 벽돌 기계실과 실외기가 함께 생긴다. 재질 색과 텍스처는 `campus.ts`의 `facadeMaterials`와 텍스처 목록에서 바꾼다. 텍스처 이름을 프로필에 쓰면 면 좌표가 미터 단위라 벽돌 줄눈이 건물마다 같은 크기로 나온다.

새 디테일을 넣을 때는 다음을 지킨다.

- 면은 `surface`(법선을 주면 감기 방향을 맞춘다)와 `block`(면 기준 상자, 연귀 끝 지원)으로 만든다. 텍스처가 있는 재질을 `part('box')`에 쓰면 단위 상자의 UV 때문에 늘어나 보이므로 평범한 색에만 쓴다.
- 같은 재질은 자동으로 한 메시로 합쳐지고 `part`는 인스턴싱되므로 재질 종류를 늘리기보다 기존 재질을 재사용한다.
- 테스트는 절차적 건물 전체가 160만 삼각형 안에 들어야 통과한다. 늘어난 양은 `npm run campus:shots`의 삼각형 수로도 확인한다.

## 6. 검증과 기록

1. `npm test`를 실행한다. 캠퍼스 테스트는 보행 경로, 출입구와 지면 높이, 등록 모델의 빌드 항목과 노드, 절차적 건물의 유효성과 삼각형 예산, 시점 목록을 검사한다.
2. `npm run build`를 실행한다.
3. `npm run campus:shots -- <관련 시점>`으로 변경 전후를 비교한다. 개요 시점 기준 드로우콜 약 2,100, 삼각형 약 510만(그림자 패스 포함)이 현재 수준이다. 크게 늘면 원인을 찾는다.
4. 미리보기에서 지상으로 내려가 출입구, 계단, 경사지의 기단을 걷어 보며 지형이 계단을 뚫거나 캐릭터가 뜨는 구간을 살핀다.
   Blender에서 볼 때는 게임이 그리는 지형(`campusHeight - 0.37`)을 1 m 간격으로 샘플링한 격자를 함께 띄운다. 5 m처럼 성긴 격자나 패드를 바꾸기 전 격자로 보면 옹벽 밑동이나 계단 옆이 떠 보이거나 묻혀 보여 잘못 판단하기 쉽다.
5. 참가자 화면에서 집→마트 진입이 작동하고 캠퍼스 에셋을 불러오지 않는지 확인한다.
6. [지도 자료 문서](jukjeon-map.md)에 출처, 실측 치수, 추정한 치수, 재생성 명령을 남긴다. 병합·배포가 작업 범위에 있으면 CI 통과와 운영 서버의 새 모델 제공까지 확인한다.
