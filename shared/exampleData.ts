// 예시 실험 데이터. 판매가는 한국소비자원 생필품 가격 정보(2026년 10월 파일)의 실제 조사 가격에서 가져왔고,
// 원가·폐기비·재고·입고 일정·미션은 수정 가능한 가정값입니다. 근거는 shared/sources.ts에 있습니다.
import type { ResponseParams } from './pointsModel.ts';
import type { DiscountRule, Sequence } from './pricing.ts';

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
  /** 개인 진행에서 가상 하루가 기본 속도(1배)로 흐르는 실제 시간(분) */
  dayMinutes?: number;
  response: ResponseParams;
  /** 'initial' 또는 예비 실험 보정 id */
  responseSource: string;
  marts: { code: string; name: string; group: string; sequence: Sequence }[];
  templates: { id: string; name: string; description: string }[];
};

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
  dayMinutes: 3,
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
