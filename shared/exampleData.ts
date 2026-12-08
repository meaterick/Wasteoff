// 예시 실험 데이터. 판매가는 한국소비자원 생필품 가격 정보(2026년 10월 파일)의 실제 조사 가격에서 가져왔고,
// 원가·폐기비·재고·입고 일정·미션은 수정 가능한 가정값입니다. 근거는 shared/sources.ts에 있습니다.
import type { ResponseParams } from './pointsModel.ts';
import type { Design, DiscountRule, Sequence } from './pricing.ts';
import type { SurveyInfo } from './survey.ts';

export type Department = 'fresh' | 'drinks' | 'rescue' | 'snacks' | 'noodles' | 'freezer';
export type PackageForm = 'tray' | 'wedge' | 'roll' | 'cup' | 'bag' | 'bar' | 'bottle' | 'can' | 'carton';

export type PriceSource = { item: string; observations: number };
export type LotSeed = { arrivalDay: number; quantity: number; expiryDay: number };
export type ProductSeed = {
  sku: string;
  name: string;
  label: string;
  department: Department;
  form: PackageForm;
  color: string;
  art: number;
  size: string;
  price: number;
  perishable: boolean;
  source: PriceSource;
  lots: LotSeed[];
};

export type MissionSeed = { template: string; sku: string; quantity: number; useDay: number };

export type ExperimentConfig = {
  daysPerPeriod: number;
  budget: number;
  pointCap: number;
  pointStep: number;
  pointBudget: number;
  costRatio: number;
  disposalCost: number;
  cartHoldMinutes: number;
  /** 입고 계획 수량이 기준으로 삼는 마트당 인원. 실제 인원에 비례해 마트별 입고량을 늘리거나 줄입니다(0이면 조정 안 함). */
  stockBasisPerMart?: number;
  /** 'solo': 참가자마다 개인 마트와 개인 가상 시계(가상 구매자가 같은 마트 손님 역할). 'shared': 같은 마트 참가자가 재고와 날짜를 함께 씀. 없으면 'shared'. */
  mode?: 'solo' | 'shared';
  /** 실험 설계(없으면 교차). 교차는 항상 2기간입니다. */
  design?: Design;
  /** 기간 수(1 또는 2, 없으면 2). 교차 설계에서는 무시하고 2기간. */
  periods?: number;
  /** 참여 방식: 'anonymous'는 로그인 없이 공유 링크로 참여(동의·사전/사후 설문 포함), 'google'은 구글 로그인. 없으면 'google'. */
  access?: 'anonymous' | 'google';
  /** 공개 실험 안내문(제목·설명·문의처·예상 시간·보상) */
  survey?: SurveyInfo;
  /** 개인 진행에서 가상 하루가 기본 속도(1배)로 흐르는 실제 시간(분) */
  dayMinutes?: number;
  /** 혜택 결정 기준: 'waste'(이익을 지키며 폐기 최소, 할인·포인트 모두 같은 방식으로 계산) 또는 'profit'(예전: 할인표·포인트 이익 최대). 없으면 'profit'. */
  objective?: 'profit' | 'waste';
  /** 폐기 최소 기준에서 할인율 상한(후보 간격은 pointStep과 같음) */
  discountCap?: number;
  /** 코너별 추가 구매 수요를 신선식품에 나눠, 미션에 없는 상품도 수요를 추정합니다. */
  spreadExtraDemand?: boolean;
  /** 적립 포인트를 바로 다음 결제부터 쓸 수 있음(true) / 다음 날부터(false·없음). 결과 보고 때 함께 밝힐 조건입니다. */
  pointsUsableNow?: boolean;
  response: ResponseParams;
  /** 'initial' 또는 예비 실험 보정 id */
  responseSource: string;
  marts: { code: string; name: string; group: string; sequence: Sequence }[];
  templates: { id: string; name: string; description: string }[];
};

/** 기간 수: 교차 설계(예전 실험)는 2, 그 밖에는 항상 1 */
export function periodsOf(config: Pick<ExperimentConfig, 'design' | 'periods'>) {
  // 한 사람은 한 가지 혜택(할인 또는 포인트)만 일주일 겪습니다. 예전 교차 실험만 2기간으로 남습니다.
  return (config.design ?? 'crossover') === 'crossover' ? 2 : 1;
}

export const departmentNames: Record<Department, { name: string; label: string }> = {
  drinks: { name: '우유·음료', label: 'DAIRY & DRINKS' },
  fresh: { name: '두부·반찬 냉장', label: 'CHILLED FRESH' },
  rescue: { name: '베이커리·계란', label: 'BAKERY & EGGS' },
  snacks: { name: '과자', label: 'SNACKS' },
  noodles: { name: '라면·즉석·통조림', label: 'PANTRY' },
  freezer: { name: '냉동식품', label: 'FROZEN' },
};

export const priceDataset = {
  name: '한국소비자원 생필품 가격 정보(파일데이터) 2026년 10월',
  basis: '조사일 2026-10-09·10-23, 대형마트·슈퍼마켓 판매가격 중앙값',
};

const LONG = 400;

export const exampleProducts: ProductSeed[] = [
  { sku: 'milk', name: '흰우유 1L', label: 'FRESH MILK', department: 'drinks', form: 'carton', color: '#d9e6f2', art: -1, size: '1 L', price: 3150, perishable: true,
    source: { item: '서울우유 흰우유(1L)', observations: 834 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: 2 }, { arrivalDay: 1, quantity: 10, expiryDay: 6 }, { arrivalDay: 4, quantity: 8, expiryDay: 11 }] },
  { sku: 'yogurt', name: '떠먹는 요구르트 4입', label: 'PLAIN YOGURT', department: 'drinks', form: 'cup', color: '#f2d2dc', art: -1, size: '4개입', price: 3980, perishable: true,
    source: { item: '요플레 오리지널(4개)', observations: 515 },
    lots: [{ arrivalDay: 1, quantity: 4, expiryDay: 3 }, { arrivalDay: 1, quantity: 5, expiryDay: 9 }] },
  { sku: 'cola', name: '콜라 1.8L', label: 'COLA', department: 'drinks', form: 'bottle', color: '#b8372f', art: -1, size: '1.8 L', price: 3300, perishable: false,
    source: { item: '코카콜라(1.8L)', observations: 514 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'tofu', name: '찌개두부 300g', label: 'SOFT TOFU', department: 'fresh', form: 'tray', color: '#efeddf', art: -1, size: '300 g', price: 1580, perishable: true,
    source: { item: '행복한콩 찌개두부(300g)', observations: 410 },
    lots: [{ arrivalDay: 1, quantity: 5, expiryDay: 2 }, { arrivalDay: 1, quantity: 6, expiryDay: 5 }, { arrivalDay: 4, quantity: 6, expiryDay: 9 }] },
  { sku: 'sprouts', name: '콩나물 380g', label: 'BEAN SPROUTS', department: 'fresh', form: 'bag', color: '#e6e2a8', art: -1, size: '380 g', price: 1780, perishable: true,
    source: { item: 'CJ 행복한콩 안심아삭 콩나물(380g)', observations: 485 },
    lots: [{ arrivalDay: 1, quantity: 5, expiryDay: 2 }, { arrivalDay: 3, quantity: 6, expiryDay: 5 }, { arrivalDay: 5, quantity: 4, expiryDay: 8 }] },
  { sku: 'fishcake', name: '사각어묵 200g', label: 'FISH CAKE', department: 'fresh', form: 'roll', color: '#e3a05a', art: -1, size: '200 g', price: 2190, perishable: true,
    source: { item: '대림선어묵 부산어묵 마당놀이(200g)', observations: 568 },
    lots: [{ arrivalDay: 1, quantity: 4, expiryDay: 4 }, { arrivalDay: 5, quantity: 4, expiryDay: 12 }] },
  { sku: 'ham', name: '김밥용 햄 150g', label: 'KIMBAP HAM', department: 'fresh', form: 'bar', color: '#e48b8b', art: -1, size: '150 g', price: 3480, perishable: true,
    source: { item: '동원 그릴리 델리햄 김밥용(150g)', observations: 239 },
    lots: [{ arrivalDay: 1, quantity: 4, expiryDay: 3 }, { arrivalDay: 1, quantity: 4, expiryDay: 10 }] },
  { sku: 'bread', name: '우유식빵 330g', label: 'MILK BREAD', department: 'rescue', form: 'bag', color: '#f0d39b', art: -1, size: '330 g', price: 3560, perishable: true,
    source: { item: '촉촉한 우유식빵(330g)', observations: 333 },
    lots: [{ arrivalDay: 1, quantity: 4, expiryDay: 1 }, { arrivalDay: 1, quantity: 6, expiryDay: 3 }, { arrivalDay: 4, quantity: 4, expiryDay: 6 }] },
  { sku: 'redbean', name: '단팥빵 3입', label: 'RED BEAN BUN', department: 'rescue', form: 'bag', color: '#c9895a', art: -1, size: '3개입', price: 4980, perishable: true,
    source: { item: '단팥이 가득 단팥빵(3개입)', observations: 823 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 2 }, { arrivalDay: 4, quantity: 4, expiryDay: 6 }] },
  { sku: 'eggs', name: '계란 15구', label: 'FRESH EGGS', department: 'rescue', form: 'tray', color: '#f2e0c2', art: -1, size: '15구', price: 9990, perishable: false,
    source: { item: 'CJ 1등급 깨끗한 계란(15개)', observations: 547 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: 30 }] },
  { sku: 'chips', name: '감자칩 66g', label: 'POTATO CHIPS', department: 'snacks', form: 'bag', color: '#e7c35a', art: -1, size: '66 g', price: 1480, perishable: false,
    source: { item: '오리온 포카칩 오리지널(66g)', observations: 589 },
    lots: [{ arrivalDay: 1, quantity: 10, expiryDay: LONG }] },
  { sku: 'shrimp', name: '새우맛 스낵 90g', label: 'SHRIMP SNACK', department: 'snacks', form: 'bag', color: '#e39a4c', art: -1, size: '90 g', price: 1480, perishable: false,
    source: { item: '농심 새우깡(90g)', observations: 833 },
    lots: [{ arrivalDay: 1, quantity: 10, expiryDay: LONG }] },
  { sku: 'ramen', name: '라면 5입', label: 'RAMYEON 5PK', department: 'noodles', form: 'bag', color: '#d8573f', art: -1, size: '5개입', price: 3950, perishable: false,
    source: { item: '진라면 순한맛(5개입)', observations: 839 },
    lots: [{ arrivalDay: 1, quantity: 10, expiryDay: LONG }] },
  { sku: 'cupramen', name: '매운 컵라면 큰사발', label: 'CUP RAMYEON', department: 'noodles', form: 'cup', color: '#d34a40', art: 4, size: '114 g', price: 1330, perishable: false,
    source: { item: '농심 신라면 큰사발면(114g)', observations: 830 },
    lots: [{ arrivalDay: 1, quantity: 16, expiryDay: LONG }] },
  { sku: 'rice', name: '즉석밥 210g', label: 'COOKED RICE', department: 'noodles', form: 'cup', color: '#ece8dc', art: -1, size: '210 g', price: 2000, perishable: false,
    source: { item: '햇반(210g)', observations: 833 },
    lots: [{ arrivalDay: 1, quantity: 16, expiryDay: LONG }] },
  { sku: 'tuna', name: '참치캔 150g', label: 'TUNA CAN', department: 'noodles', form: 'can', color: '#3f6fa8', art: -1, size: '150 g', price: 2680, perishable: false,
    source: { item: '동원참치 라이트스탠다드(150g)', observations: 248 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'dumpling', name: '냉동 고기만두 900g', label: 'PORK DUMPLINGS', department: 'freezer', form: 'bag', color: '#d4be88', art: -1, size: '900 g', price: 8280, perishable: false,
    source: { item: '고향만두(900g)', observations: 231 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: LONG }] },
  { sku: 'cutlet', name: '냉동 등심돈가스 300g', label: 'PORK CUTLET', department: 'freezer', form: 'tray', color: '#c8874a', art: -1, size: '300 g', price: 9480, perishable: false,
    source: { item: '롯데 쉐푸드 등심 통돈까스(300g)', observations: 799 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: LONG }] },
  // 2026-12 추가: 같은 파일(대형마트·슈퍼마켓 판매가격 중앙값)에서 관측 250건 이상인 식품
  { sku: 'lowfatmilk', name: '저지방 우유 1L', label: 'LOW FAT MILK', department: 'drinks', form: 'carton', color: '#cfe0ef', art: -1, size: '1 L', price: 3390, perishable: true,
    source: { item: '서울우유 저지방 우유(1L)', observations: 560 },
    lots: [{ arrivalDay: 1, quantity: 4, expiryDay: 3 }, { arrivalDay: 1, quantity: 4, expiryDay: 8 }] },
  { sku: 'maeilmilk', name: '우유 900ml', label: 'ORIGINAL MILK', department: 'drinks', form: 'carton', color: '#e3eef8', art: -1, size: '900 ml', price: 3150, perishable: true,
    source: { item: '매일우유 오리지널(900ml)', observations: 788 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 2 }, { arrivalDay: 3, quantity: 4, expiryDay: 7 }] },
  { sku: 'drinkyogurt', name: '마시는 요구르트 4입', label: 'DRINK YOGURT', department: 'drinks', form: 'bottle', color: '#e6f0c8', art: -1, size: '4개입', price: 5980, perishable: true,
    source: { item: '불가리스 사과(4개)', observations: 486 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 4 }, { arrivalDay: 1, quantity: 3, expiryDay: 10 }] },
  { sku: 'strawyogurt', name: '딸기 요구르트 4입', label: 'STRAWBERRY YOGURT', department: 'drinks', form: 'cup', color: '#f6c6cf', art: -1, size: '4개입', price: 3980, perishable: true,
    source: { item: '떠먹는 불가리스 딸기(4개)', observations: 272 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 3 }, { arrivalDay: 4, quantity: 3, expiryDay: 9 }] },
  { sku: 'ojuice', name: '오렌지 주스 1.5L', label: 'ORANGE JUICE', department: 'drinks', form: 'bottle', color: '#f2a33a', art: -1, size: '1.5 L', price: 4400, perishable: false,
    source: { item: '델몬트 오렌지(1.5L)', observations: 568 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: 30 }] },
  { sku: 'water', name: '생수 2L', label: 'MINERAL WATER', department: 'drinks', form: 'bottle', color: '#cfe8f2', art: -1, size: '2 L', price: 1190, perishable: false,
    source: { item: '삼다수(2L)', observations: 276 },
    lots: [{ arrivalDay: 1, quantity: 12, expiryDay: LONG }] },
  { sku: 'firmtofu', name: '부침두부 300g', label: 'FIRM TOFU', department: 'fresh', form: 'tray', color: '#f1efe2', art: -1, size: '300 g', price: 1580, perishable: true,
    source: { item: '행복한콩 부침두부(300g)', observations: 277 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 2 }, { arrivalDay: 1, quantity: 4, expiryDay: 6 }] },
  { sku: 'inari', name: '유부초밥 재료 330g', label: 'INARI KIT', department: 'fresh', form: 'bag', color: '#e6b46a', art: -1, size: '330 g', price: 5990, perishable: true,
    source: { item: '풀무원 새콤달콤 유부초밥(330g)', observations: 823 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 4 }, { arrivalDay: 4, quantity: 3, expiryDay: 10 }] },
  { sku: 'crabstick', name: '맛살 500g', label: 'CRAB STICK', department: 'fresh', form: 'bar', color: '#e26a4f', art: -1, size: '500 g', price: 4490, perishable: true,
    source: { item: '동원 싱싱맛살 실속(500g)', observations: 407 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 5 }, { arrivalDay: 1, quantity: 3, expiryDay: 12 }] },
  { sku: 'tteok', name: '국물떡볶이 423g', label: 'RICE CAKE', department: 'fresh', form: 'bag', color: '#d9493b', art: -1, size: '423 g', price: 4490, perishable: true,
    source: { item: '풀무원 쌀 국물떡볶이(423g)', observations: 568 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 4 }, { arrivalDay: 4, quantity: 3, expiryDay: 11 }] },
  { sku: 'cheese', name: '슬라이스 치즈 360g', label: 'CHEDDAR SLICES', department: 'fresh', form: 'tray', color: '#f2c14e', art: -1, size: '360 g', price: 8980, perishable: true,
    source: { item: '서울우유 체다슬라이스치즈(360g)', observations: 801 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 6 }, { arrivalDay: 1, quantity: 3, expiryDay: 14 }] },
  { sku: 'creambun', name: '크림빵 3입', label: 'CREAM BUN', department: 'rescue', form: 'bag', color: '#efd9a7', art: -1, size: '3개입', price: 4980, perishable: true,
    source: { item: '정통 크림빵(3개입)', observations: 825 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 2 }, { arrivalDay: 4, quantity: 3, expiryDay: 5 }] },
  { sku: 'morningroll', name: '모닝롤 14입', label: 'MORNING ROLL', department: 'rescue', form: 'bag', color: '#f1cd7c', art: -1, size: '14개입', price: 4380, perishable: true,
    source: { item: '고소한옥수수 모닝롤(14개입)', observations: 730 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 3 }, { arrivalDay: 4, quantity: 3, expiryDay: 7 }] },
  { sku: 'custardcake', name: '카스텔라 빵 3입', label: 'CUSTARD CAKE', department: 'rescue', form: 'bag', color: '#f3d26b', art: -1, size: '3개입', price: 4980, perishable: true,
    source: { item: '정통 보름달(3개입)', observations: 499 },
    lots: [{ arrivalDay: 1, quantity: 3, expiryDay: 3 }, { arrivalDay: 4, quantity: 2, expiryDay: 7 }] },
  { sku: 'freeeggs', name: '동물복지 유정란 15구', label: 'FREE-RANGE EGGS', department: 'rescue', form: 'tray', color: '#efe2cc', art: -1, size: '15구', price: 10980, perishable: false,
    source: { item: 'CJ 동물복지 유정란(15개)', observations: 807 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: 30 }] },
  { sku: 'shinramen', name: '매운 라면 5입', label: 'SPICY RAMYEON', department: 'noodles', form: 'bag', color: '#c8362f', art: -1, size: '5개입', price: 4150, perishable: false,
    source: { item: '신라면(5개입)', observations: 591 },
    lots: [{ arrivalDay: 1, quantity: 10, expiryDay: LONG }] },
  { sku: 'yukgaejang', name: '육개장 500g', label: 'SPICY BEEF SOUP', department: 'noodles', form: 'bag', color: '#b5432c', art: -1, size: '500 g', price: 6480, perishable: false,
    source: { item: '비비고 육개장(500g)', observations: 837 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'spam', name: '햄 통조림 200g', label: 'LUNCHEON MEAT', department: 'noodles', form: 'can', color: '#2d5aa0', art: -1, size: '200 g', price: 4200, perishable: false,
    source: { item: '스팸 클래식(200g)', observations: 593 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'curry', name: '3분 카레 200g', label: 'BEEF CURRY', department: 'noodles', form: 'bag', color: '#e5b23a', art: -1, size: '200 g', price: 2180, perishable: false,
    source: { item: '3분 쇠고기카레(200g)', observations: 840 },
    lots: [{ arrivalDay: 1, quantity: 10, expiryDay: LONG }] },
  { sku: 'cupbap', name: '컵밥 제육덮밥', label: 'RICE BOWL', department: 'noodles', form: 'cup', color: '#c4572f', art: -1, size: '310 g', price: 4980, perishable: false,
    source: { item: '오뚜기 컵밥 제육덮밥(310g)', observations: 517 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'crackers', name: '크래커 280g', label: 'CRACKERS', department: 'snacks', form: 'bag', color: '#d8b06b', art: -1, size: '280 g', price: 3360, perishable: false,
    source: { item: '참크래커(280g)', observations: 839 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'chocopie', name: '초코파이 18입', label: 'CHOCO PIE', department: 'snacks', form: 'bag', color: '#b8312f', art: -1, size: '18개입', price: 6480, perishable: false,
    source: { item: '오리온 초코파이(18개입)', observations: 813 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: LONG }] },
  { sku: 'gummy', name: '곰 젤리 250g', label: 'GUMMY BEARS', department: 'snacks', form: 'bag', color: '#f1c232', art: -1, size: '250 g', price: 7490, perishable: false,
    source: { item: '하리보 골드베렌 젤리(250g)', observations: 584 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: LONG }] },
  { sku: 'chocolate', name: '초콜릿 187g', label: 'MILK CHOCOLATE', department: 'snacks', form: 'bag', color: '#7a4b2a', art: -1, size: '187 g', price: 6390, perishable: false,
    source: { item: '롯데 ABC 초코(187g)', observations: 593 },
    lots: [{ arrivalDay: 1, quantity: 6, expiryDay: LONG }] },
  { sku: 'almondcandy', name: '아몬드 캔디 90g', label: 'ALMOND CANDY', department: 'snacks', form: 'bag', color: '#c49a6c', art: -1, size: '90 g', price: 1600, perishable: false,
    source: { item: '오리온 통아몬드 캔디(90g)', observations: 805 },
    lots: [{ arrivalDay: 1, quantity: 8, expiryDay: LONG }] },
  { sku: 'gyoza', name: '냉동 왕교자 1.12kg', label: 'KING DUMPLINGS', department: 'freezer', form: 'bag', color: '#3f7a5a', art: -1, size: '1.12 kg', price: 11480, perishable: false,
    source: { item: '비비고 왕교자(1.12kg)', observations: 490 },
    lots: [{ arrivalDay: 1, quantity: 5, expiryDay: LONG }] },
  { sku: 'nuggets', name: '냉동 치킨너겟 450g', label: 'CHICKEN NUGGETS', department: 'freezer', form: 'bag', color: '#e0a33c', art: -1, size: '450 g', price: 5990, perishable: false,
    source: { item: '고메 크리스피 너겟(450g)', observations: 593 },
    lots: [{ arrivalDay: 1, quantity: 5, expiryDay: LONG }] },
  { sku: 'hotdog', name: '냉동 핫도그 375g', label: 'HOT DOGS', department: 'freezer', form: 'bag', color: '#d46a3a', art: -1, size: '375 g', price: 10980, perishable: false,
    source: { item: '오뚜기 후랑크핫도그 오리지널(375g)', observations: 490 },
    lots: [{ arrivalDay: 1, quantity: 5, expiryDay: LONG }] },
  { sku: 'melonbar', name: '멜론 아이스바', label: 'MELON BAR', department: 'freezer', form: 'bar', color: '#a8d08d', art: -1, size: '75 ml', price: 700, perishable: false,
    source: { item: '메로나(75ml)', observations: 714 },
    lots: [{ arrivalDay: 1, quantity: 12, expiryDay: LONG }] },
];

/** 고정 할인표. 할인 깊이는 확인된 실제 사례, 남은 판매일별 적용 시점은 연구 설계 가정입니다. */
export const exampleDiscountTable: DiscountRule[] = [
  { remainingDays: 1, rate: 0.3, basis: '판매 마지막 날 30%: 국내 대형마트 마감 할인 보도 사례(평일 저녁 30%, 주말 저녁 50%, 할인율은 점장 재량)의 하단값' },
  { remainingDays: 2, rate: 0.2, basis: '남은 판매일 2일 20%: 한국소비자원 2026년 10월 세일 할인 깊이 중앙값 17.2%, 영국 CMA 회원가 평균 할인 17–25% 범위' },
  { remainingDays: 3, rate: 0.1, basis: '남은 판매일 3일 10%: 한국소비자원 2026년 10월 세일 할인 깊이 하위 25% 9.5%(가장 흔한 구간 5–10%)' },
];

export const exampleMissions: MissionSeed[] = [
  { template: 'single', sku: 'bread', quantity: 1, useDay: 2 },
  { template: 'single', sku: 'milk', quantity: 1, useDay: 2 },
  { template: 'single', sku: 'tofu', quantity: 1, useDay: 3 },
  { template: 'single', sku: 'sprouts', quantity: 1, useDay: 4 },
  { template: 'single', sku: 'yogurt', quantity: 1, useDay: 4 },
  { template: 'single', sku: 'milk', quantity: 1, useDay: 5 },
  { template: 'single', sku: 'fishcake', quantity: 1, useDay: 6 },
  { template: 'single', sku: 'ramen', quantity: 1, useDay: 7 },
  { template: 'single', sku: 'rice', quantity: 2, useDay: 7 },
  { template: 'single', sku: 'drinkyogurt', quantity: 1, useDay: 3 },
  { template: 'single', sku: 'curry', quantity: 1, useDay: 4 },
  { template: 'single', sku: 'creambun', quantity: 1, useDay: 5 },
  { template: 'single', sku: 'tteok', quantity: 1, useDay: 6 },
  { template: 'couple', sku: 'milk', quantity: 1, useDay: 1 },
  { template: 'couple', sku: 'tofu', quantity: 1, useDay: 2 },
  { template: 'couple', sku: 'sprouts', quantity: 1, useDay: 3 },
  { template: 'couple', sku: 'bread', quantity: 1, useDay: 3 },
  { template: 'couple', sku: 'milk', quantity: 1, useDay: 4 },
  { template: 'couple', sku: 'redbean', quantity: 1, useDay: 5 },
  { template: 'couple', sku: 'ham', quantity: 1, useDay: 5 },
  { template: 'couple', sku: 'tofu', quantity: 1, useDay: 6 },
  { template: 'couple', sku: 'eggs', quantity: 1, useDay: 7 },
  { template: 'couple', sku: 'cupramen', quantity: 2, useDay: 7 },
  { template: 'couple', sku: 'firmtofu', quantity: 1, useDay: 2 },
  { template: 'couple', sku: 'crabstick', quantity: 1, useDay: 4 },
  { template: 'couple', sku: 'maeilmilk', quantity: 1, useDay: 6 },
  { template: 'couple', sku: 'morningroll', quantity: 1, useDay: 6 },
];

export const initialResponse: ResponseParams = {
  discountElasticity: 2.62,
  pointElasticity: 2.62,
  pointValue: 0.6,
  redemptionRate: 0.6,
  olderLotShare: 0.35,
  priorWeightDays: 2,
  extraDemand: 0.1,
};

export const exampleConfig: ExperimentConfig = {
  daysPerPeriod: 7,
  budget: 50_000,
  pointCap: 0.3,
  pointStep: 0.05,
  pointBudget: 30_000,
  costRatio: 0.7,
  disposalCost: 150,
  cartHoldMinutes: 20,
  stockBasisPerMart: 8,
  mode: 'solo',
  design: 'crossover',
  periods: 2,
  dayMinutes: 5,
  objective: 'waste',
  discountCap: 0.5,
  spreadExtraDemand: true,
  pointsUsableNow: true,
  response: initialResponse,
  responseSource: 'initial',
  marts: [
    { code: 'A', name: '마트 A', group: 'A', sequence: 'DP' },
    { code: 'B', name: '마트 B', group: 'B', sequence: 'PD' },
  ],
  templates: [
    { id: 'single', name: '1인 가구 장보기', description: '혼자 사는 대학생의 일주일 식단' },
    { id: 'couple', name: '2인 가구 장보기', description: '맞벌이 2인 가구의 일주일 식단' },
  ],
};

export function costFor(price: number, ratio: number) {
  return Math.round((price * ratio) / 10) * 10;
}

/** 다음 월요일을 가상 1일차로 씁니다. */
export function nextMonday(from = new Date()) {
  const date = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const offset = (8 - date.getUTCDay()) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
