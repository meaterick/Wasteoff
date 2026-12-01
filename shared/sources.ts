// 자료 출처 확인 기록(2026-11-30 확인). 운영자 화면 '데이터 출처' 탭과 README가 같은 내용을 씁니다.
// '확인한 사실'은 원문 또는 원자료에서 직접 확인한 값이고, '이 프로젝트에서의 사용'은 그 값을 어디까지 쓰는지 적습니다.

export type SourceRecord = {
  id: string;
  name: string;
  publisher: string;
  url: string;
  access: string;
  license: string;
  verified: string[];
  usage: string[];
  limits: string[];
  status: 'used' | 'reference' | 'not-used';
};

export const checkedOn = '2026-11-30';

export const sources: SourceRecord[] = [
  {
    id: 'kca',
    name: '한국소비자원_생필품 가격 정보(파일데이터, 2026년 10월)',
    publisher: '한국소비자원 시장조사국 가격조사팀 / 공공데이터포털',
    url: 'https://www.data.go.kr/data/15083256/fileData.do',
    access: '파일데이터는 로그인 없이 CSV로 내려받음(월간 갱신, 2026-11-03 등록). Open API(한국소비자원_생필품 가격 정보_GW, 15158701)는 활용신청과 인증키가 필요합니다.',
    license: '파일데이터 "이용허락범위 제한 없음", 무료. Open API는 공공누리 제1유형(출처표시).',
    verified: [
      '열: 상품명, 조사일, 판매가격(원), 판매업소, 제조사, 세일여부, 원플러스원. 정상가·할인가 열은 따로 없습니다.',
      '238,801행, 조사일 2026-10-09·2026-10-23, 판매업소 443곳, 상품 592종(CP949 CSV).',
      '"제조사" 열에는 실제로 업태 값(슈퍼마켓 138,969 / 대형마트 86,918 / 백화점 11,779 / 편의점 1,135행)이 들어 있습니다.',
      '세일여부 Y 14,913 · N 770 · 공란 223,118행. 포털 안내: "데이터 미집계로 인한 일부 데이터값(세일여부, 원플러스원) 공란".',
      '같은 점포·상품의 세일 가격을 다른 조사일의 비세일 가격과 짝지은 2,072쌍: 할인 깊이 중앙값 17.2%, 평균 18.3%, 하위 25% 9.5%, 상위 25% 27.5%, 상위 10% 28.7%. 구간 비중 5–10% 36.2%, 25–30% 18.1%. 2,431쌍 중 14.8%는 가격이 낮아지지 않았습니다.',
    ],
    usage: [
      '상품 47종의 판매가: 대형마트·슈퍼마켓 판매가격 중앙값(상품별 관측 수 표시, 모두 250건 이상).',
      '고정 할인표의 할인 깊이(10%·20%)의 근거.',
    ],
    limits: [
      '일반 세일 자료이며 유통기한 임박 상품의 마감 할인 자료가 아닙니다.',
      '공란이 비세일을 뜻한다는 보장이 없어 할인 깊이는 근사치입니다.',
      '실험 매장에서는 상표 대신 일반 상품명을 쓰고, 근거 상품명은 운영자 화면에 표시합니다.',
    ],
    status: 'used',
  },
  {
    id: 'cma',
    name: 'CMA, Loyalty pricing in the groceries sector — Findings report (2024-11-27)',
    publisher: '영국 경쟁시장청(Competition and Markets Authority)',
    url: 'https://www.gov.uk/government/publications/review-of-loyalty-pricing-in-the-groceries-sector',
    access: '보고서 PDF·부록·설문 데이터표(XLSX)를 자유롭게 내려받을 수 있습니다.',
    license: 'Open Government Licence v3.0(로고 제외 재사용 가능, © Crown copyright 2024).',
    verified: [
      '7.9항: 2023-02-01–2024-01-31, 5개 슈퍼마켓의 회원가 프로모션 약 88,000건.',
      '7.11항: 회원에게 제공된 평균 할인은 비회원가의 17–25%(브랜드 상품 18–25%, 비브랜드 15–23%), 평균 기간 17–26일, 신선·냉동식품 포함.',
      '7.14항: 2023년 8월 약 27,000개, 11월 약 24,000개 상품을 검증.',
      '8.31항: 회원가의 52%가 가장 싼 비프로모션 가격보다 낮았고 대부분 11–26% 낮았습니다.',
      '요약: 약 50,000개 회원가 상품의 92%는 프로모션 중 비회원가가 직전 28일 가격과 같거나 낮았습니다.',
      '첨부 데이터표(XLSX)는 NatCen 소비자 설문 표이며 할인 깊이 분포는 없습니다.',
    ],
    usage: ['고정 할인표 20% 단계와 포인트 적립률 상한 30%가 실제 회원가 할인 범위를 크게 벗어나지 않는지 확인하는 근거.'],
    limits: ['회원가(멤버십) 할인 자료이며 유통기한 임박 상품이나 포인트 적립 자료가 아닙니다. 소매업체별 할인 분포는 공개되지 않았습니다.'],
    status: 'used',
  },
  {
    id: 'completejourney',
    name: 'dunnhumby The Complete Journey / 84.51° Complete Journey 2.0(completejourney R 패키지)',
    publisher: 'dunnhumby, 84.51°; R 패키지 bradleyboehmke/completejourney',
    url: 'https://www.dunnhumby.com/source-files/',
    access: 'dunnhumby 페이지는 다운로드 양식을 제출하면 링크를 이메일로 보냅니다(개인정보를 제출하지 않아 원본은 받지 않음). 대신 CRAN completejourney 패키지가 가리키는 공개 GitHub 원자료(거래 1,469,307행)를 사용했습니다.',
    license: 'dunnhumby 사이트 약관: "solely for research, personal or non-commercial purposes". completejourney 패키지는 CC0. 84.51° 원자료의 별도 약관은 확인하지 못했습니다. 원자료는 저장소에 포함하지 않고 집계값만 씁니다.',
    verified: [
      'dunnhumby 설명: 소매업체 단골 2,500가구의 2년 가구 단위 거래, 가구 속성·DM 접촉 이력.',
      '패키지 원자료: 2,469가구, 장바구니 155,848개, 2017-01-01–2018-01-01, 할인 열 retail_disc(로열티 카드), coupon_disc, coupon_match_disc.',
      '집계: 가구당 주간 구매일 평균 0.98일(중앙값 0.75일), 다음 구매일까지 중앙값 3일, 다음 구매가 바로 다음 날인 비율 23.8%.',
      '집계: 로열티 카드 할인이 붙은 구매 행 50.1%, 그 할인 깊이 중앙값 24.2%(평균 26.3%, 사분위 15.2–37.1%), 금액 가중 25.4%.',
      '집계: 가구당 주간 구매일 우유 0.296, 빵 0.259, 계란 0.120, 요거트 0.077.',
    ],
    usage: ['포인트 상한 30%의 타당성 확인(로열티 할인 깊이 중앙값 24.2%).', '재방문율 해석 기준(실제 다음 날 재구매 23.8%).'],
    limits: ['미국 소매 자료이고 가상 7일 압축 실험과 시간 척도가 달라 수요·재방문 값을 그대로 쓰지 않습니다.'],
    status: 'reference',
  },
  {
    id: 'batf',
    name: 'dunnhumby Breakfast at the Frat',
    publisher: 'dunnhumby',
    url: 'https://www.dunnhumby.com/source-files/',
    access: '다운로드 양식 제출 후 링크를 이메일로 받는 방식입니다. 개인정보를 대신 제출하지 않아 원자료를 내려받지 않았습니다.',
    license: 'dunnhumby 사이트 약관: 연구·개인·비상업 목적 사용, 내용 수정 금지. 데이터셋 전용 라이선스는 페이지에 없습니다.',
    verified: [
      '페이지 설명: 4개 카테고리(구강청결제, 프레첼, 냉동피자, 박스 시리얼)의 상품 판매·판촉 정보, 156주.',
      '제공 항목: 상품·점포·주별 판매수량, 가구 수, 방문 수, 매출; 기본가(Base Price)와 판매가(Shelf Price); 세일 태그·매장 진열 등 판촉 지원.',
      '점포 수·파일 형식·크기는 페이지에 적혀 있지 않습니다.',
    ],
    usage: ['사용하지 않음. 연구자가 내려받으면 기본가 대비 판매가와 판매량으로 할인 반응(탄력성)을 예비 보정하는 데 쓸 수 있습니다.'],
    limits: ['상온·냉동 장기 보관 상품이라 유통기한 임박 상품의 반응을 직접 대체하지 못합니다.'],
    status: 'not-used',
  },
  {
    id: 'kaggle',
    name: 'Kaggle Store Sales — Time Series Forecasting(Corporación Favorita)',
    publisher: 'Kaggle',
    url: 'https://www.kaggle.com/competitions/store-sales-time-series-forecasting',
    access: '로그인하고 대회 규칙에 동의해야 내려받을 수 있습니다. 비로그인 API 요청은 401(Unauthenticated)을 반환했고, 대회 본문은 JavaScript로만 표시되어 자동으로 읽을 수 없었습니다.',
    license: '규칙·데이터 라이선스 원문을 확인하지 못했습니다. 사용 전 Rules 탭 확인이 필요합니다.',
    verified: ['대회 설명(메타데이터): "Use machine learning to predict grocery sales".'],
    usage: ['사용하지 않음. 2차 자료상 프로모션 품목 수(onpromotion)만 있고 가격·할인율이 없어 할인 깊이 설정에는 맞지 않습니다(원문 미확인).'],
    limits: ['원문 미확인 항목은 실험 설정에 쓰지 않았습니다.'],
    status: 'not-used',
  },
  {
    id: 'mt2021',
    name: '머니투데이, 「대형마트 마감할인 ‘그때 그때 달라요’…가장 싸게 살 수 있는 요일은?」(2021-08-16, 이재은 기자)',
    publisher: '머니투데이',
    url: 'https://www.mt.co.kr/living/2021/08/16/2021081317245565053',
    access: '공개 기사.',
    license: '보도 기사(인용 범위에서만 사용).',
    verified: [
      '대형마트 관계자: 임박 상품의 할인율과 할인 시작 시간은 각 점포 점장의 재량.',
      '사례: 생물 고등어 평일 저녁 8시 30%, 토요일 저녁 8시 50%; 같은 유부초밥이 날에 따라 40%·50%.',
    ],
    usage: ['판매 마지막 날 30% 할인(사례의 하단값)과 "공개된 표준 할인표가 없어 적용 시점은 가정값"이라는 판단의 근거.'],
    limits: ['체인·점포가 특정되지 않은 사례 보도입니다.'],
    status: 'used',
  },
  {
    id: 'bijmolt2005',
    name: 'Bijmolt, van Heerde & Pieters (2005), New Empirical Generalizations on the Determinants of Price Elasticity, Journal of Marketing Research 42(2)',
    publisher: 'Journal of Marketing Research',
    url: 'https://repository.tilburguniversity.edu/items/813834f9-4626-45f8-ad0a-2920a545e089',
    access: '초록 공개.',
    license: '학술 논문(수치 인용).',
    verified: ['81개 연구의 가격탄력성 1,851개 평균 −2.62.'],
    usage: ['할인 반응 초기 가정 탄력성 2.62. 포인트 반응도 같은 값으로 두어 포인트 우위를 미리 가정하지 않습니다.'],
    limits: ['정상 상품의 평균값이며 임박 상품 반응은 예비 실험으로 보정해야 합니다.'],
    status: 'used',
  },
];

export type Assumption = { key: string; value: string; reason: string };

export const assumptions: Assumption[] = [
  { key: '매입원가', value: '판매가의 70%(10원 단위 반올림)', reason: '공개 자료에서 상품별 매입원가를 확보하지 못했습니다. 상품별로 수정할 수 있습니다.' },
  { key: '폐기비', value: '개당 150원', reason: '처리 비용 자료를 확보하지 못했습니다. 상품별로 수정할 수 있습니다.' },
  { key: '재고·입고·유통기한', value: '마트당 참가자 8명 기준 설계값', reason: '실제 점포 재고 자료가 아닙니다. 참가자 수에 맞춰 배율로 조정할 수 있습니다.' },
  { key: '할인 적용 시점', value: '남은 판매일 3일 10%, 2일 20%, 1일 30%', reason: '할인 깊이는 실제 사례 범위에서 정했고, 어느 날 적용할지는 공개된 표준이 없어(점장 재량) 설계 가정입니다.' },
  { key: '포인트 상한·후보', value: '최대 30%, 5%p 간격', reason: '할인표 최대값과 같게 두어 정책 간 최대 혜택을 맞췄습니다(CMA 17–25%, Complete Journey 중앙값 24.2%와 같은 범위).' },
  { key: '포인트 지급 예산', value: '마트·기간당 30,000P', reason: '기간 중 입고되는 신선 상품 정가 합계(약 29만 원)의 약 10%로 둔 설계값입니다.' },
  { key: '1P의 비용', value: '1원', reason: '사용된 포인트만큼 받을 결제액이 줄어든다고 봅니다.' },
  { key: '반응 모수(초기 가정)', value: '할인·포인트 탄력성 2.62, 1P 체감가치 0.6원, 예상 사용률 60%, 임박 로트 기본 점유율 35%, 사전 가중 2일, 미션 외 구매 10%', reason: '탄력성만 문헌값이고 나머지는 가정입니다. 예비 실험을 마치면 보정값으로 바꿀 수 있습니다.' },
  { key: '예산·미션', value: '기간당 50,000원, 1인·2인 가구 미션 2종', reason: '두 기간에 같은 예산과 미션을 줍니다.' },
];
