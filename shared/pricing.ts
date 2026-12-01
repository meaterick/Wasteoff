// 가격·할인·적립 계산 규칙. 서버 결제와 화면 미리보기가 같은 규칙을 씁니다.

export type Policy = 'discount' | 'points';
/** 기간별 혜택 순서. D=할인, P=포인트. 교차는 DP·PD, 동시 비교는 DD·PP, 한 방식만이면 모두 DD 또는 PP. */
export type Sequence = 'DP' | 'PD' | 'DD' | 'PP';
/** 운영자가 고르는 실험 설계 */
export type Design = 'crossover' | 'parallel' | 'discount' | 'points';

export const designName: Record<Design, string> = {
  crossover: '교차 비교(할인↔포인트)',
  parallel: '동시 비교(그룹 A 할인 · 그룹 B 포인트)',
  discount: '할인만',
  points: '포인트만',
};

/** 저장된 그룹 순서(A=DP, B=PD)를 설계에 맞는 실제 순서로 바꿉니다. */
export function designSequence(design: Design | undefined, stored: string): Sequence {
  const first = stored[0] === 'P' ? 'P' : 'D';
  switch (design ?? 'crossover') {
    case 'parallel': return first === 'D' ? 'DD' : 'PP';
    case 'discount': return 'DD';
    case 'points': return 'PP';
    default: return stored === 'PD' ? 'PD' : 'DP';
  }
}

export function sequenceLabel(sequence: string, periods = 2) {
  const name = (code: string) => (code === 'D' ? '할인' : '포인트');
  if (periods < 2 || sequence[0] === sequence[1]) return name(sequence[0]);
  return `${name(sequence[0])} → ${name(sequence[1])}`;
}

export type DiscountRule = { remainingDays: number; rate: number; basis: string };

export function policyFor(sequence: Sequence, period: number): Policy {
  const code = sequence[Math.max(0, Math.min(1, period - 1))];
  return code === 'D' ? 'discount' : 'points';
}

export const policyName: Record<Policy, string> = { discount: '임박 상품 할인', points: '임박 상품 포인트 적립' };

/** 오늘을 포함한 남은 판매일. 유통기한일(expiryDay)의 영업이 끝나면 폐기됩니다. */
export function remainingDays(expiryDay: number, day: number) {
  return expiryDay - day + 1;
}

/** 고정 할인표에서 남은 판매일에 해당하는 할인율을 찾습니다. 표에 없는 날은 할인하지 않습니다. */
export function discountRate(table: DiscountRule[], remaining: number) {
  return table.find(rule => rule.remainingDays === remaining)?.rate ?? 0;
}

/** 할인 판매가는 10원 단위로 내림합니다. */
export function salePrice(price: number, rate: number) {
  if (rate <= 0) return price;
  return Math.floor((price * (1 - rate)) / 10) * 10;
}

export type PricedLine = { quantity: number; unitPrice: number; listPrice: number; pointRate: number };

export type CheckoutTotals = {
  listTotal: number;
  discountTotal: number;
  netTotal: number;
  pointsUsed: number;
  cashPaid: number;
  /** 사용 포인트를 제외한 결제액 기준 적립 포인트(예산 상한 적용 전) */
  pointsEarnedRaw: number;
  /** 줄마다 배분한 적립 포인트(소수) */
  linePoints: number[];
};

/**
 * 결제 금액을 계산합니다.
 * - 할인은 판매가에 이미 반영되어 있으므로 할인 비용은 정가와 판매가의 차이로만 기록합니다.
 * - 사용 포인트는 모든 줄에 결제액 비율로 나눠 배분하고, 남은 결제액에만 적립률을 곱합니다.
 */
export function checkoutTotals(lines: PricedLine[], pointsUsed: number): CheckoutTotals {
  const listTotal = lines.reduce((sum, line) => sum + line.listPrice * line.quantity, 0);
  const netTotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const used = Math.max(0, Math.min(Math.floor(pointsUsed), netTotal));
  const paidShare = netTotal > 0 ? (netTotal - used) / netTotal : 0;
  const linePoints = lines.map(line => line.pointRate * line.unitPrice * line.quantity * paidShare);
  const pointsEarnedRaw = Math.floor(linePoints.reduce((sum, value) => sum + value, 0) + 1e-9);
  return {
    listTotal, discountTotal: listTotal - netTotal, netTotal, pointsUsed: used, cashPaid: netTotal - used,
    pointsEarnedRaw, linePoints,
  };
}

const numbers = new Intl.NumberFormat('ko-KR');
export const formatNumber = (value: number) => numbers.format(Math.round(value));
export const won = (value: number) => formatNumber(value) + '원';
export const pointsText = (value: number) => formatNumber(value) + 'P';
export const rateText = (rate: number) => (Math.round(rate * 1000) / 10) + '%';
