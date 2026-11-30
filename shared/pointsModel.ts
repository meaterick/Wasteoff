// 폐기 임박 로트의 포인트 적립률 선택 모델.
// 서버(매 가상일 시작 재계산), 점주 화면(후보별 계산 공개), 테스트가 같은 순수 함수를 사용합니다.

export type ResponseParams = {
  /** 할인 반응: 판매량 배수 = (1 - 할인율)^(-discountElasticity) */
  discountElasticity: number;
  /** 포인트 반응: 판매량 배수 = (1 - pointValue × 적립률)^(-pointElasticity) */
  pointElasticity: number;
  /** 소비자가 느끼는 1P의 가치(원). 기본값은 예상 사용률과 같게 두어 포인트에 유리한 가정을 피합니다. */
  pointValue: number;
  /** 지급한 포인트 중 실제로 사용될 비율. 예상 포인트 사용비용 K 계산에 씁니다. */
  redemptionRate: number;
  /** 유통기한이 더 긴 로트가 함께 진열될 때 혜택 없이 임박 로트를 고르는 비율 */
  olderLotShare: number;
  /** 예상 일판매량을 관측 판매와 섞을 때 초기 가정에 주는 가중치(일) */
  priorWeightDays: number;
  /** 장보기 미션 외 추가 구매 비율 */
  extraDemand: number;
};

export type LotInput = {
  lotId: number;
  productId: number;
  name: string;
  price: number;
  cost: number;
  disposalCost: number;
  /** 로트의 현재 재고 Q */
  quantity: number;
  /** 오늘을 포함한 남은 판매일 T */
  remainingDays: number;
  /** 남은 판매일 각각의 상품 전체 예상 일판매량 */
  productDemand: number[];
  /** 남은 판매일 각각에 이 로트가 차지할 기본 점유율(더 신선한 로트가 있으면 olderLotShare, 없으면 1) */
  share: number[];
};

export type Candidate = {
  rate: number;
  /** 반응 배수 */
  factor: number;
  /** 후보 적립률에서 이 로트의 예상 일판매량 */
  dailySales: number;
  /** 예상 판매량 S = min(Q, 일판매량 × T) */
  sales: number;
  /** 예상 지급 포인트 = 적립률 × 판매가 × S */
  issued: number;
  /** 예상 포인트 사용비용 K = 예상 지급 포인트 × 예상 사용률 */
  pointCost: number;
  revenue: number;
  purchaseCost: number;
  disposal: number;
  /** 예상이익 = 판매가×S - 매입원가×Q - 폐기비×(Q-S) - K */
  profit: number;
};

export type LotPlan = Omit<LotInput, 'productDemand' | 'share'> & {
  /** 혜택이 없을 때 예상 일판매량 d */
  baseDailySales: number;
  /** 예상 폐기량 max(0, Q - dT) */
  expectedWaste: number;
  atRisk: boolean;
  candidates: Candidate[];
  bestRate: number;
  chosenRate: number;
  budgetLimited: boolean;
  reason: string;
};

export type PlanOptions = { cap: number; step: number; remainingBudget: number };

const EPSILON = 0.5;

export function discountFactor(rate: number, params: Pick<ResponseParams, 'discountElasticity'>) {
  return Math.pow(1 - clampRate(rate), -params.discountElasticity);
}

export function pointFactor(rate: number, params: Pick<ResponseParams, 'pointElasticity' | 'pointValue'>) {
  return Math.pow(1 - clampRate(params.pointValue * rate), -params.pointElasticity);
}

function clampRate(rate: number) {
  return Math.min(Math.max(rate, 0), 0.95);
}

export function candidateRates(cap: number, step: number) {
  const rates: number[] = [];
  const steps = Math.floor(cap / step + 1e-9);
  for (let i = 0; i <= steps; i++) rates.push(round(i * step, 4));
  return rates;
}

export function baseDailySales(lot: Pick<LotInput, 'remainingDays' | 'productDemand' | 'share'>) {
  if (lot.remainingDays <= 0) return 0;
  let total = 0;
  for (let day = 0; day < lot.remainingDays; day++) total += (lot.productDemand[day] ?? 0) * (lot.share[day] ?? 1);
  return total / lot.remainingDays;
}

export function evaluateCandidate(lot: LotInput, rate: number, params: ResponseParams): Candidate {
  const factor = pointFactor(rate, params);
  const dailySales = baseDailySales(lot) * factor;
  const sales = Math.min(lot.quantity, dailySales * lot.remainingDays);
  const issued = rate * lot.price * sales;
  const pointCost = issued * params.redemptionRate;
  const revenue = lot.price * sales;
  const purchaseCost = lot.cost * lot.quantity;
  const disposal = lot.disposalCost * (lot.quantity - sales);
  return {
    rate, factor, dailySales, sales, issued, pointCost, revenue, purchaseCost, disposal,
    profit: revenue - purchaseCost - disposal - pointCost,
  };
}

/** 한 로트에 대해 후보 적립률별 계산과 예산 제약 전 최적 적립률을 구합니다. */
export function evaluateLot(lot: LotInput, params: ResponseParams, options: Pick<PlanOptions, 'cap' | 'step'>): LotPlan {
  const { productDemand: _demand, share: _share, ...summary } = lot;
  const base = baseDailySales(lot);
  const expectedWaste = Math.max(0, lot.quantity - base * lot.remainingDays);
  const atRisk = lot.quantity > 0 && lot.remainingDays > 0 && expectedWaste > 1e-9;
  const candidates = atRisk ? candidateRates(options.cap, options.step).map(rate => evaluateCandidate(lot, rate, params)) : [];
  let best = 0;
  let reason: string;
  if (!atRisk) {
    reason = lot.quantity <= 0 ? '재고 없음' : '예상 판매량이 재고 이상이라 폐기 위험 없음';
  } else {
    const zero = candidates[0];
    let top = zero;
    for (const candidate of candidates) {
      if (candidate.profit > top.profit + EPSILON) top = candidate;
    }
    if (top.rate === 0 || top.profit - zero.profit <= EPSILON) {
      reason = '어떤 후보도 0%보다 예상이익을 높이지 못해 지급하지 않음';
    } else {
      best = top.rate;
      reason = `${percent(top.rate)}에서 예상이익 최대(0% 대비 +${Math.round(top.profit - zero.profit).toLocaleString('ko-KR')}원)`;
    }
  }
  return {
    ...summary, baseDailySales: base, expectedWaste, atRisk, candidates,
    bestRate: best, chosenRate: best, budgetLimited: false, reason,
  };
}

function candidateAt(plan: LotPlan, rate: number) {
  return plan.candidates.find(candidate => Math.abs(candidate.rate - rate) < 1e-9);
}

/**
 * 모든 폐기 위험 로트의 적립률을 정합니다.
 * 상한 이하 후보만 평가하고, 예상 지급 포인트 합계가 남은 지급 예산을 넘으면
 * 지급 포인트 1P당 예상이익 손실이 가장 작은 로트부터 한 단계씩 낮춥니다.
 */
export function planPoints(lots: LotInput[], params: ResponseParams, options: PlanOptions) {
  const plans = lots.map(lot => evaluateLot(lot, params, options));
  const issuedOf = (plan: LotPlan) => candidateAt(plan, plan.chosenRate)?.issued ?? 0;
  let total = plans.reduce((sum, plan) => sum + issuedOf(plan), 0);
  const budget = Math.max(0, options.remainingBudget);

  while (total > budget + 1e-6) {
    let pick: { plan: LotPlan; lower: Candidate; ratio: number } | undefined;
    for (const plan of plans) {
      if (plan.chosenRate <= 0) continue;
      const current = candidateAt(plan, plan.chosenRate)!;
      const index = plan.candidates.indexOf(current);
      const lower = plan.candidates[index - 1];
      const saved = current.issued - lower.issued;
      if (saved <= 1e-9) continue;
      const ratio = (current.profit - lower.profit) / saved;
      if (!pick || ratio < pick.ratio) pick = { plan, lower, ratio };
    }
    if (!pick) break;
    total -= issuedOf(pick.plan) - pick.lower.issued;
    pick.plan.chosenRate = pick.lower.rate;
    pick.plan.budgetLimited = true;
  }

  for (const plan of plans) {
    if (!plan.budgetLimited) continue;
    const chosen = candidateAt(plan, plan.chosenRate);
    const zero = plan.candidates[0];
    if (!chosen || plan.chosenRate === 0 || chosen.profit - zero.profit <= EPSILON) {
      total -= chosen?.issued ?? 0;
      plan.chosenRate = 0;
      plan.reason = `남은 지급 예산(${Math.floor(budget).toLocaleString('ko-KR')}P) 때문에 ${percent(plan.bestRate)} 대신 지급하지 않음`;
    } else {
      plan.reason = `남은 지급 예산 때문에 ${percent(plan.bestRate)}에서 ${percent(plan.chosenRate)}로 낮춤`;
    }
  }
  return { plans, expectedIssued: Math.max(0, total), remainingBudget: budget };
}

export function percent(rate: number) {
  return round(rate * 100, 1) + '%';
}

function round(value: number, digits: number) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
