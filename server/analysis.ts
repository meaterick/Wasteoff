// 정책 비교 분석과 CSV 내보내기
import { evaluateMissions } from '../shared/missions.ts';
import type { LotPlan } from '../shared/pointsModel.ts';
import { postQuestions, preQuestions } from '../shared/survey.ts';
import { completionCode } from './survey.ts';
import { designSequence, policyFor, policyName, type Policy } from '../shared/pricing.ts';
import type { Store } from './store.ts';
import {
  MART_SCOPE, allMartsOf, configOf, periodsOf, loadExperiment, martsOf, productsOf, virtualDate,
  type ExperimentRow, type MartRow, type MissionRow, type ParticipantRow,
} from './model.ts';

export type CellMetrics = {
  martId: number;
  mart: string;
  group: string;
  sequence: string;
  period: number;
  policy: Policy;
  complete: boolean;
  participants: number;
  visits: number;
  purchaseDays: number;
  orders: number;
  listSales: number;
  discountCost: number;
  netSales: number;
  pointsUsed: number;
  cashSales: number;
  pointsIssued: number;
  pointsNotIssued: number;
  pointsRemaining: number;
  regularSales: number;
  incentiveSales: number;
  incentiveUnits: number;
  perishableReceived: number;
  perishableSold: number;
  wasteUnits: number;
  wasteRate: number;
  wasteCost: number;
  disposalFees: number;
  cogsSold: number;
  receivedCost: number;
  endingUnits: number;
  endingCost: number;
  endingSoonUnits: number;
  profitExcludingRemaining: number;
  profitFullRedemption: number;
  virtualUnits: number;
  virtualSales: number;
  virtualCogs: number;
  virtualPointValue: number;
  profitWithVirtualSales: number;
  projectedDays: number;
  projectedWasteUnits: number;
  revisitBase: number;
  revisitReturned: number;
  revisitRate: number | null;
  purchaseRevisitRate: number | null;
  missionAchievement: number | null;
};

export type ParticipantMetrics = {
  participantId: number;
  code: string;
  mart: string;
  group: string;
  sequence: string;
  template: string;
  period: number;
  policy: Policy;
  visitDays: number;
  purchaseDays: number;
  cashSpend: number;
  netSpend: number;
  pointsEarned: number;
  pointsUsed: number;
  pointsRemaining: number;
  incentiveUnits: number;
  regularSpend: number;
  revisitBase: number;
  revisitReturned: number;
  revisitRate: number | null;
  missionAchievement: number;
};

const sumKeys = [
  'participants', 'visits', 'purchaseDays', 'orders', 'listSales', 'discountCost', 'netSales', 'pointsUsed', 'cashSales', 'pointsIssued',
  'pointsNotIssued', 'pointsRemaining', 'regularSales', 'incentiveSales', 'incentiveUnits', 'perishableReceived', 'perishableSold', 'wasteUnits',
  'wasteCost', 'disposalFees', 'cogsSold', 'receivedCost', 'endingUnits', 'endingCost', 'endingSoonUnits', 'profitExcludingRemaining',
  'profitFullRedemption', 'revisitBase', 'revisitReturned',
  'virtualUnits', 'virtualSales', 'virtualCogs', 'virtualPointValue', 'profitWithVirtualSales', 'projectedDays', 'projectedWasteUnits',
] as const;

type SumKey = (typeof sumKeys)[number];
type Totals = Record<SumKey, number> & { revisitRate: number | null; wasteRate: number; missionAchievement: number | null; purchaseRevisitRate: number | null };

function revisits(days: Map<number, Set<number>>, lastDay: number) {
  let base = 0;
  let returned = 0;
  for (let day = 1; day < lastDay; day++) {
    const today = days.get(day);
    if (!today) continue;
    const tomorrow = days.get(day + 1) ?? new Set<number>();
    base += today.size;
    for (const id of today) if (tomorrow.has(id)) returned++;
  }
  return { base, returned };
}

/** 기간마다 실제로 관측한 마지막 가상일. 진행 중인 기간은 오늘, 조기 종료한 기간은 종료한 날까지입니다. */
function lastObservedDay(experiment: ExperimentRow, period: number, daysPerPeriod: number) {
  // 개인 진행은 참가자마다 진행 정도가 달라, 기간 전체를 관측 구간으로 보고 각자 기록된 날만 셉니다.
  if (configOf(experiment).mode === 'solo') return daysPerPeriod;
  if (period < experiment.period) return daysPerPeriod;
  return period === experiment.period ? experiment.day : 0;
}

function periodComplete(experiment: ExperimentRow, period: number, daysPerPeriod: number) {
  if (configOf(experiment).mode === 'solo') return experiment.status === 'completed';
  const lastDay = lastObservedDay(experiment, period, daysPerPeriod);
  return lastDay === daysPerPeriod && !(experiment.status === 'running' && period === experiment.period);
}

function participantMetrics(store: Store, mart: MartRow, period: number, lastDay: number, missions: MissionRow[]) {
  const participants = store.all<ParticipantRow>(`SELECT * FROM participants WHERE ${MART_SCOPE} ORDER BY code`, mart.id, mart.id);
  const policy = policyFor(mart.sequence, period);
  return participants.map((participant): ParticipantMetrics => {
    const visitDays = new Set(store.all<{ day: number }>('SELECT day FROM visits WHERE participant_id = ? AND period = ?', participant.id, period).map(row => row.day));
    const orders = store.all<{ day: number; cash_paid: number; net_total: number; points_earned: number; points_used: number }>(
      'SELECT day, cash_paid, net_total, points_earned, points_used FROM orders WHERE participant_id = ? AND period = ?', participant.id, period,
    );
    const lines = store.all<{ product_id: number; day: number; expiry_day: number; quantity: number; unit_price: number; discount_rate: number; point_rate: number }>(
      `SELECT l.product_id, o.day, l.expiry_day, l.quantity, l.unit_price, l.discount_rate, l.point_rate FROM order_lines l
       JOIN orders o ON o.id = l.order_id WHERE o.participant_id = ? AND o.period = ?`, participant.id, period,
    );
    const purchaseDays = new Set(orders.map(order => order.day));
    let base = 0;
    let returned = 0;
    for (let day = 1; day < lastDay; day++) {
      if (!visitDays.has(day)) continue;
      base++;
      if (visitDays.has(day + 1)) returned++;
    }
    const tasks = missions.filter(mission => mission.template === participant.template)
      .map(mission => ({ id: mission.id, productId: mission.product_id, quantity: mission.quantity, useDay: mission.use_day }));
    const mission = evaluateMissions(tasks, lines.map(line => ({ productId: line.product_id, day: line.day, expiryDay: line.expiry_day, quantity: line.quantity })));
    const earned = orders.reduce((sum, order) => sum + order.points_earned, 0);
    const used = orders.reduce((sum, order) => sum + order.points_used, 0);
    return {
      participantId: participant.id, code: participant.code, mart: mart.code, group: mart.group_code, sequence: mart.sequence,
      template: participant.template ?? '', period, policy,
      visitDays: visitDays.size, purchaseDays: purchaseDays.size,
      cashSpend: orders.reduce((sum, order) => sum + order.cash_paid, 0),
      netSpend: orders.reduce((sum, order) => sum + order.net_total, 0),
      pointsEarned: earned, pointsUsed: used, pointsRemaining: earned - used,
      incentiveUnits: lines.reduce((sum, line) => sum + (line.discount_rate > 0 || line.point_rate > 0 ? line.quantity : 0), 0),
      regularSpend: lines.reduce((sum, line) => sum + (line.discount_rate > 0 || line.point_rate > 0 ? 0 : line.unit_price * line.quantity), 0),
      revisitBase: base, revisitReturned: returned, revisitRate: base ? returned / base : null,
      missionAchievement: mission.ratio,
    };
  });
}

function cellMetrics(store: Store, experiment: ExperimentRow, mart: MartRow, period: number, daysPerPeriod: number, missions: MissionRow[]) {
  const lastDay = lastObservedDay(experiment, period, daysPerPeriod);
  const people = participantMetrics(store, mart, period, lastDay, missions);
  const orders = store.get<Record<string, number>>(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(list_total), 0) AS list, COALESCE(SUM(discount_total), 0) AS discount, COALESCE(SUM(net_total), 0) AS net,
            COALESCE(SUM(points_used), 0) AS used, COALESCE(SUM(cash_paid), 0) AS cash, COALESCE(SUM(points_earned), 0) AS issued,
            COALESCE(SUM(points_capped), 0) AS capped
     FROM orders WHERE ${MART_SCOPE} AND period = ?`, mart.id, mart.id, period,
  )!;
  const lines = store.get<Record<string, number>>(
    `SELECT COALESCE(SUM(CASE WHEN l.discount_rate > 0 OR l.point_rate > 0 THEN 0 ELSE l.unit_price * l.quantity END), 0) AS regular,
            COALESCE(SUM(CASE WHEN l.discount_rate > 0 OR l.point_rate > 0 THEN l.unit_price * l.quantity ELSE 0 END), 0) AS incentive,
            COALESCE(SUM(CASE WHEN l.discount_rate > 0 OR l.point_rate > 0 THEN l.quantity ELSE 0 END), 0) AS incentive_units,
            COALESCE(SUM(l.unit_cost * l.quantity), 0) AS cogs,
            COALESCE(SUM(CASE WHEN p.perishable = 1 THEN l.quantity ELSE 0 END), 0) AS perishable_sold
     FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN products p ON p.id = l.product_id WHERE ${MART_SCOPE} AND o.period = ?`, mart.id, mart.id, period,
  )!;
  const waste = store.get<Record<string, number>>(
    `SELECT COALESCE(SUM(quantity), 0) AS units, COALESCE(SUM(quantity * unit_cost), 0) AS cost, COALESCE(SUM(quantity * disposal_cost), 0) AS fees,
            COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM events e WHERE e.mart_id = w.mart_id AND e.period = w.period AND e.day = w.day
              AND e.type = 'day_closed' AND e.actor = 'system:simulation') THEN quantity ELSE 0 END), 0) AS projected
     FROM waste w WHERE ${MART_SCOPE} AND period = ?`, mart.id, mart.id, period,
  )!;
  const virtual = store.get<Record<string, number>>(
    `SELECT COALESCE(SUM(b.quantity), 0) AS units, COALESCE(SUM(b.quantity * b.unit_price), 0) AS sales,
            COALESCE(SUM(b.quantity * p.cost), 0) AS cogs, COALESCE(SUM(b.quantity * b.unit_price * b.point_rate), 0) AS points
     FROM bot_sales b JOIN products p ON p.id = b.product_id WHERE ${MART_SCOPE} AND b.period = ?`, mart.id, mart.id, period,
  )!;
  const projectedDays = store.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM events WHERE ${MART_SCOPE} AND period = ? AND type = 'day_closed' AND actor = 'system:simulation'`, mart.id, mart.id, period,
  )!.n;
  const received = store.get<Record<string, number>>(
    `SELECT COALESCE(SUM(CASE WHEN p.perishable = 1 THEN l.received ELSE 0 END), 0) AS perishable, COALESCE(SUM(l.received * p.cost), 0) AS cost
     FROM lots l JOIN products p ON p.id = l.product_id WHERE ${MART_SCOPE} AND l.period = ? AND l.status != 'scheduled'`, mart.id, mart.id, period,
  )!;
  const ending = store.get<Record<string, number>>(
    `SELECT COALESCE(SUM(l.on_hand), 0) AS units, COALESCE(SUM(l.on_hand * p.cost), 0) AS cost,
            COALESCE(SUM(CASE WHEN p.perishable = 1 AND l.expiry_day <= ? THEN l.on_hand ELSE 0 END), 0) AS soon
     FROM lots l JOIN products p ON p.id = l.product_id WHERE ${MART_SCOPE} AND l.period = ? AND l.status IN ('active', 'closed')`,
    daysPerPeriod + 2, mart.id, mart.id, period,
  )!;
  const visitRows = store.all<{ participant_id: number; day: number }>(`SELECT participant_id, day FROM visits WHERE ${MART_SCOPE} AND period = ?`, mart.id, mart.id, period);
  const visitDays = new Map<number, Set<number>>();
  for (const row of visitRows) {
    if (!visitDays.has(row.day)) visitDays.set(row.day, new Set());
    visitDays.get(row.day)!.add(row.participant_id);
  }
  const purchaseRows = store.all<{ participant_id: number; day: number }>(`SELECT DISTINCT participant_id, day FROM orders WHERE ${MART_SCOPE} AND period = ?`, mart.id, mart.id, period);
  const purchaseDays = new Map<number, Set<number>>();
  for (const row of purchaseRows) {
    if (!purchaseDays.has(row.day)) purchaseDays.set(row.day, new Set());
    purchaseDays.get(row.day)!.add(row.participant_id);
  }
  const visitRevisit = revisits(visitDays, lastDay);
  const purchaseRevisit = revisits(purchaseDays, lastDay);
  const profitExcludingRemaining = orders.cash - lines.cogs - waste.cost - waste.fees;
  const remaining = orders.issued - orders.used;
  const cell: CellMetrics = {
    martId: mart.id, mart: mart.code, group: mart.group_code, sequence: mart.sequence, period, policy: policyFor(mart.sequence, period),
    complete: periodComplete(experiment, period, daysPerPeriod),
    participants: people.length, visits: visitRows.length, purchaseDays: purchaseRows.length, orders: orders.orders,
    listSales: orders.list, discountCost: orders.discount, netSales: orders.net, pointsUsed: orders.used, cashSales: orders.cash,
    pointsIssued: orders.issued, pointsNotIssued: orders.capped, pointsRemaining: remaining,
    regularSales: lines.regular, incentiveSales: lines.incentive, incentiveUnits: lines.incentive_units,
    perishableReceived: received.perishable, perishableSold: lines.perishable_sold,
    wasteUnits: waste.units, wasteRate: received.perishable ? waste.units / received.perishable : 0, wasteCost: waste.cost, disposalFees: waste.fees,
    cogsSold: lines.cogs, receivedCost: received.cost, endingUnits: ending.units, endingCost: ending.cost, endingSoonUnits: ending.soon,
    profitExcludingRemaining, profitFullRedemption: profitExcludingRemaining - remaining,
    virtualUnits: virtual.units, virtualSales: virtual.sales, virtualCogs: virtual.cogs, virtualPointValue: virtual.points,
    profitWithVirtualSales: profitExcludingRemaining + virtual.sales - virtual.cogs,
    projectedDays, projectedWasteUnits: waste.projected,
    revisitBase: visitRevisit.base, revisitReturned: visitRevisit.returned,
    revisitRate: visitRevisit.base ? visitRevisit.returned / visitRevisit.base : null,
    purchaseRevisitRate: purchaseRevisit.base ? purchaseRevisit.returned / purchaseRevisit.base : null,
    missionAchievement: people.length ? people.reduce((sum, person) => sum + person.missionAchievement, 0) / people.length : null,
  };
  return { cell, people };
}

function combine(cells: CellMetrics[]): Totals {
  const totals = Object.fromEntries(sumKeys.map(key => [key, cells.reduce((sum, cell) => sum + cell[key], 0)])) as Record<SumKey, number>;
  const people = totals.participants;
  const mission = people ? cells.reduce((sum, cell) => sum + (cell.missionAchievement ?? 0) * cell.participants, 0) / people : null;
  const purchaseBase = cells.reduce((sum, cell) => sum + (cell.purchaseRevisitRate === null ? 0 : 1), 0);
  return {
    ...totals,
    revisitRate: totals.revisitBase ? totals.revisitReturned / totals.revisitBase : null,
    wasteRate: totals.perishableReceived ? totals.wasteUnits / totals.perishableReceived : 0,
    missionAchievement: mission,
    purchaseRevisitRate: purchaseBase ? cells.reduce((sum, cell) => sum + (cell.purchaseRevisitRate ?? 0), 0) / purchaseBase : null,
  };
}

export const metricLabels: { key: keyof Totals; label: string; unit: 'won' | 'points' | 'units' | 'rate' | 'count' }[] = [
  { key: 'netSales', label: '매출(할인 반영, 포인트 결제 포함)', unit: 'won' },
  { key: 'listSales', label: '정가 기준 매출', unit: 'won' },
  { key: 'cashSales', label: '현금(예산) 결제액', unit: 'won' },
  { key: 'profitExcludingRemaining', label: '최종 손익(잔여 포인트 제외)', unit: 'won' },
  { key: 'profitFullRedemption', label: '최종 손익(잔여 포인트 전액 사용 가정)', unit: 'won' },
  { key: 'wasteUnits', label: '폐기량', unit: 'units' },
  { key: 'wasteRate', label: '폐기율(신선 입고 수량 대비)', unit: 'rate' },
  { key: 'wasteCost', label: '폐기 원가', unit: 'won' },
  { key: 'disposalFees', label: '폐기비', unit: 'won' },
  { key: 'discountCost', label: '할인 비용', unit: 'won' },
  { key: 'pointsIssued', label: '포인트 지급', unit: 'points' },
  { key: 'pointsUsed', label: '포인트 사용', unit: 'points' },
  { key: 'pointsRemaining', label: '포인트 잔액(기간 종료 시 소멸)', unit: 'points' },
  { key: 'regularSales', label: '일반 상품 매출(혜택 없는 판매)', unit: 'won' },
  { key: 'incentiveUnits', label: '혜택 적용 판매 수량', unit: 'units' },
  { key: 'revisitRate', label: '재방문율(다음 가상일 방문)', unit: 'rate' },
  { key: 'purchaseRevisitRate', label: '구매 기준 재방문율', unit: 'rate' },
  { key: 'missionAchievement', label: '미션 달성도', unit: 'rate' },
  { key: 'visits', label: '방문 수(참가자·일)', unit: 'count' },
  { key: 'endingUnits', label: '기말 재고 수량', unit: 'units' },
  { key: 'endingSoonUnits', label: '기말 재고 중 종료 후 2일 내 만료', unit: 'units' },
];

const participantMetricKeys = [
  { key: 'cashSpend', label: '1인 현금 결제액', unit: 'won' },
  { key: 'missionAchievement', label: '1인 미션 달성도', unit: 'rate' },
  { key: 'visitDays', label: '1인 방문 일수', unit: 'count' },
  { key: 'revisitRate', label: '1인 재방문율', unit: 'rate' },
  { key: 'incentiveUnits', label: '1인 혜택 상품 구매 수량', unit: 'units' },
  { key: 'regularSpend', label: '1인 일반 상품 구매액', unit: 'won' },
] as const;

/**
 * 2×2 교차설계 추정. A(할인→포인트), B(포인트→할인) 그룹에서
 * 포인트−할인 효과 = ½[(A 2기간−1기간) − (B 2기간−1기간)], 기간 효과 = ½[(A 차이) + (B 차이)].
 */
function crossover(people: ParticipantMetrics[]) {
  const byParticipant = new Map<number, { sequence: string; values: Map<number, ParticipantMetrics> }>();
  for (const row of people) {
    if (!byParticipant.has(row.participantId)) byParticipant.set(row.participantId, { sequence: row.sequence, values: new Map() });
    byParticipant.get(row.participantId)!.values.set(row.period, row);
  }
  return participantMetricKeys.map(({ key, label, unit }) => {
    const differences: Record<'DP' | 'PD', number[]> = { DP: [], PD: [] };
    for (const { sequence, values } of byParticipant.values()) {
      const first = values.get(1)?.[key];
      const second = values.get(2)?.[key];
      if (first === null || second === null || first === undefined || second === undefined) continue;
      if (sequence !== 'DP' && sequence !== 'PD') continue;
      differences[sequence].push(second - first);
    }
    const stats = (list: number[]) => {
      const n = list.length;
      const mean = n ? list.reduce((sum, value) => sum + value, 0) / n : NaN;
      const variance = n > 1 ? list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1) : NaN;
      return { n, mean, variance };
    };
    const a = stats(differences.DP);
    const b = stats(differences.PD);
    const effect = (a.mean - b.mean) / 2;
    const se = Math.sqrt(a.variance / a.n + b.variance / b.n) / 2;
    return {
      key, label, unit, nA: a.n, nB: b.n,
      effect: Number.isFinite(effect) ? effect : null,
      periodEffect: Number.isFinite((a.mean + b.mean) / 2) ? (a.mean + b.mean) / 2 : null,
      se: Number.isFinite(se) ? se : null,
      ci: Number.isFinite(se) && Number.isFinite(effect) ? [effect - 1.96 * se, effect + 1.96 * se] as [number, number] : null,
    };
  });
}

/**
 * 동시 비교(그룹 A 할인 · 그룹 B 포인트를 같은 기간에): 참가자마다 기간 평균을 내고 포인트 그룹 평균 − 할인 그룹 평균.
 * 신뢰구간은 두 그룹 분산을 따로 쓰는 Welch 근사(정규 1.96)입니다.
 */
function parallelComparison(people: ParticipantMetrics[]) {
  const byParticipant = new Map<number, { policy: string; rows: ParticipantMetrics[] }>();
  for (const row of people) {
    if (!byParticipant.has(row.participantId)) byParticipant.set(row.participantId, { policy: row.policy, rows: [] });
    byParticipant.get(row.participantId)!.rows.push(row);
  }
  return participantMetricKeys.map(({ key, label, unit }) => {
    const groups: Record<string, number[]> = { discount: [], points: [] };
    for (const { policy, rows } of byParticipant.values()) {
      const values = rows.map(row => row[key]).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
      if (values.length && groups[policy]) groups[policy].push(values.reduce((sum, value) => sum + value, 0) / values.length);
    }
    const stats = (list: number[]) => {
      const n = list.length;
      const mean = n ? list.reduce((sum, value) => sum + value, 0) / n : NaN;
      const variance = n > 1 ? list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1) : NaN;
      return { n, mean, variance };
    };
    const d = stats(groups.discount);
    const p = stats(groups.points);
    const effect = p.mean - d.mean;
    const se = Math.sqrt(p.variance / p.n + d.variance / d.n);
    return {
      key, label, unit, nDiscount: d.n, nPoints: p.n,
      discount: Number.isFinite(d.mean) ? d.mean : null, points: Number.isFinite(p.mean) ? p.mean : null,
      effect: Number.isFinite(effect) ? effect : null, se: Number.isFinite(se) ? se : null,
      ci: Number.isFinite(se) && Number.isFinite(effect) ? [effect - 1.96 * se, effect + 1.96 * se] as [number, number] : null,
    };
  });
}

function martCrossover(cells: CellMetrics[]) {
  const get = (sequence: string, period: number) => combine(cells.filter(cell => cell.sequence === sequence && cell.period === period));
  const complete = ['DP', 'PD'].every(sequence => [1, 2].every(period => cells.some(cell => cell.sequence === sequence && cell.period === period && cell.complete)));
  return metricLabels.map(({ key, label, unit }) => {
    const a1 = get('DP', 1)[key];
    const a2 = get('DP', 2)[key];
    const b1 = get('PD', 1)[key];
    const b2 = get('PD', 2)[key];
    const valid = complete && [a1, a2, b1, b2].every(value => typeof value === 'number' && Number.isFinite(value));
    return {
      key, label, unit, complete,
      effect: valid ? ((a2! - a1!) - (b2! - b1!)) / 2 : null,
      periodEffect: valid ? ((a2! - a1!) + (b2! - b1!)) / 2 : null,
    };
  });
}

function limitations(experiment: ExperimentRow, marts: MartRow[], cells: CellMetrics[], people: ParticipantMetrics[]) {
  const notes: string[] = [];
  const perGroup = new Map<string, number>();
  for (const mart of marts) perGroup.set(mart.group_code, (perGroup.get(mart.group_code) ?? 0) + 1);
  const participantsPerGroup = new Map<string, Set<number>>();
  for (const row of people) {
    if (!participantsPerGroup.has(row.group)) participantsPerGroup.set(row.group, new Set());
    participantsPerGroup.get(row.group)!.add(row.participantId);
  }
  if ([...perGroup.values()].some(count => count < 2)) {
    notes.push('그룹마다 마트가 1개라 재고·폐기·손익은 마트 단위 관측 1개입니다. 이 값들의 차이는 통계적 검정 없이 기술적으로만 해석해야 합니다.');
  }
  const config = configOf(experiment);
  const design = config.design ?? 'crossover';
  notes.push(config.mode === 'solo'
    ? '개인 진행이라 참가자끼리 재고를 공유하지 않습니다. 대신 가상 구매자(가정한 반응 모수로 움직임)가 같은 재고를 사 가므로, 재고·폐기 값에는 그 가정이 섞여 있습니다.'
    : '같은 마트의 참가자는 재고를 공유해 서로의 구매에 영향을 줍니다. 참가자 단위 신뢰구간은 독립성을 가정하므로 실제보다 좁게 나올 수 있습니다.');
  const sizes = [...participantsPerGroup.entries()].map(([group, set]) => `${group} ${set.size}명`).join(', ');
  if ([...participantsPerGroup.values()].some(set => set.size < 12)) notes.push(`그룹 인원(${sizes || '없음'})이 적어 효과 추정의 불확실성이 큽니다.`);
  if (design === 'crossover') notes.push('할인→포인트, 포인트→할인 순서를 모두 두어 기간 효과를 분리하지만, 첫 기간 경험이 두 번째 기간 행동에 남는 이월 효과는 이 설계로 완전히 분리되지 않습니다.');
  if (design === 'parallel') notes.push('동시 비교는 서로 다른 사람끼리 비교하므로, 사람 간 차이가 효과에 섞입니다. 같은 효과를 잡으려면 교차 비교보다 많은 인원이 필요합니다.');
  if (design === 'discount' || design === 'points') notes.push(`${design === 'discount' ? '할인' : '포인트'} 방식만 진행했습니다. 비교 대상이 없어 효과 크기가 아니라 이 방식의 수준만 보여 줍니다. 다른 방식의 실험 결과와 비교할 때는 시기·참가자 차이를 함께 고려하세요.`);
  notes.push('가상 예산과 압축된 가상 7일이라 실제 지출·소비 속도와 다를 수 있습니다. 남은 예산이나 포인트가 실제 보상으로 이어지지 않습니다.');
  notes.push('포인트 기간은 로트별로 계산한 적립률을, 할인 기간은 고정 할인표를 씁니다. 차이에는 "포인트냐 할인이냐"와 "선택적 적용이냐 일괄 적용이냐"가 함께 들어 있습니다.');
  if (cells.some(cell => !cell.complete)) notes.push('아직 끝나지 않은 기간이 있어 일부 값은 진행 중 집계입니다.');
  if (cells.some(cell => cell.projectedDays > 0)) {
    notes.push('자동·강제 완료로 이어서 계산한 날짜의 입고·폐기·기말 재고와 폐기비가 합계에 포함돼요. 미접속 이후의 미션 수요는 가상 판매로 계산하고, 참가자 주문·방문·포인트 지급에는 실제 기록만 집계해요.');
  }
  if (experiment.kind === 'pilot') notes.push('예비 실험 결과입니다. 본 실험 결과와 섞어 해석하지 마세요.');
  return notes;
}

export function latestPointForecast(store: Store, experimentId: number) {
  const snapshot = store.get<{ mart: string; period: number; day: number; detail: string }>(
    `SELECT m.code AS mart, p.period, p.day, p.detail
     FROM point_plans p JOIN marts m ON m.id = p.mart_id
     WHERE m.experiment_id = ? AND m.id NOT IN (
       SELECT mart_id FROM personal_marts WHERE participant_id IN (SELECT participant_id FROM test_participants)
     )
     ORDER BY p.created_at DESC, p.id DESC LIMIT 1`, experimentId,
  );
  if (!snapshot) return null;
  const { plans } = JSON.parse(snapshot.detail) as { plans: LotPlan[] };
  const forecast = { lots: 0, profitChange: 0, disposalSavings: 0, wasteUnitsAvoided: 0, pointCost: 0 };
  for (const lot of plans) {
    const baseline = lot.candidates.find(candidate => candidate.rate === 0);
    const selected = lot.candidates.find(candidate => candidate.rate === lot.chosenRate);
    if (!baseline || !selected) continue;
    forecast.lots++;
    forecast.profitChange += selected.profit - baseline.profit;
    forecast.disposalSavings += baseline.disposal - selected.disposal;
    forecast.wasteUnitsAvoided += selected.sales - baseline.sales;
    forecast.pointCost += selected.pointCost;
  }
  return { mart: snapshot.mart, period: snapshot.period, day: snapshot.day, ...forecast };
}

export function analyze(store: Store, experimentId: number) {
  const experiment = loadExperiment(store, experimentId);
  const config = configOf(experiment);
  const single = config.design === 'discount' || config.design === 'points';
  const marts = martsOf(store, experimentId).slice(0, single ? 1 : undefined);
  const missions = store.all<MissionRow>('SELECT * FROM missions WHERE experiment_id = ?', experimentId);
  const cells: CellMetrics[] = [];
  const people: ParticipantMetrics[] = [];
  const all = [1, 2].slice(0, periodsOf(config));
  const periods = experiment.status === 'setup' ? [] : config.mode === 'solo' ? all : all.filter(period => period <= Math.max(1, experiment.period));
  for (const mart of marts) {
    for (const period of periods) {
      const result = cellMetrics(store, experiment, mart, period, config.daysPerPeriod, missions);
      cells.push(result.cell);
      people.push(...result.people);
    }
  }
  const byPolicy = (['discount', 'points'] as Policy[]).map(policy => {
    const subset = cells.filter(cell => cell.policy === policy);
    return { policy, name: policyName[policy], cells: subset.length, ...combine(subset) };
  });
  const groups = [...new Set(marts.map(mart => mart.group_code))].flatMap(group => periods.map(period => {
    const subset = cells.filter(cell => cell.group === group && cell.period === period);
    return { group, period, sequence: subset[0]?.sequence ?? '', policy: subset[0]?.policy ?? 'discount', ...combine(subset) };
  }));
  return {
    experiment: { id: experiment.id, name: experiment.name, kind: experiment.kind, status: experiment.status, period: experiment.period, day: experiment.day, settingsHash: experiment.config_hash },
    definitions: {
      revenue: '매출 = 정가 매출 − 할인 비용(할인 판매가 반영). 포인트로 낸 금액도 매출에 포함하고 현금 결제액과 사용 포인트로 나눠 표시합니다.',
      profit: '최종 손익(잔여 포인트 제외) = 현금 결제액 − 판매 원가 − 폐기 원가 − 폐기비. 할인은 판매가에, 사용 포인트는 현금 결제액에 이미 반영되어 다시 빼지 않습니다. 기말 재고는 원가로 남겨 손익에서 제외합니다.',
      fullRedemption: '최종 손익(전액 사용 가정) = 위 손익 − 기간 종료 시 남은 포인트(1P = 1원).',
      waste: '폐기율 = 유통기한이 지나 폐기한 수량 ÷ 기간 중 입고된 신선 상품 수량.',
      revisit: '재방문율 = 가상일 t에 입장한 참가자 중 t+1일에도 입장한 비율(1~6일 → 2~7일). 구매 기준은 입장 대신 결제 1회 이상.',
      regular: '일반 상품 매출 = 할인·적립이 붙지 않은 판매 줄의 매출.',
      mission: '미션 달성도 = 사용일 이전에, 사용일까지 유통기한이 남은 상품으로 채운 미션 수량 ÷ 전체 미션 수량.',
      virtualSales: '가상 판매 포함 손익 = 최종 손익(잔여 포인트 제외) + 가상 판매액 − 가상 판매 원가. 가상 적립액은 판매가에 적립률을 곱한 명목 금액입니다.',
    },
    cells,
    byPolicy,
    groups,
    design: config.design ?? 'crossover',
    periods: periodsOf(config),
    crossover: { participant: crossover(people), mart: martCrossover(cells) },
    parallel: (config.design ?? 'crossover') === 'parallel' ? parallelComparison(people) : null,
    participants: people,
    limitations: limitations(experiment, marts, cells, people),
  };
}

function csvCell(value: unknown) {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'number' ? (Number.isInteger(value) ? String(value) : value.toFixed(4)) : String(value);
  // 스프레드시트가 문자열을 수식으로 실행하지 않도록 막습니다.
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]) {
  const header = columns ?? [...new Set(rows.flatMap(row => Object.keys(row).filter(key => row[key] !== undefined)))];
  const lines = [header.join(','), ...rows.map(row => header.map(column => csvCell(row[column])).join(','))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export const exportNames = ['summary', 'participants', 'survey', 'daily', 'lots', 'orders', 'point_plans', 'events'] as const;
export type ExportName = (typeof exportNames)[number];

export function exportCsv(store: Store, experimentId: number, name: ExportName) {
  const experiment = loadExperiment(store, experimentId);
  const config = configOf(experiment);
  // 내보내기는 개인 마트(A-G01 등)까지 모두 씁니다.
  const marts = allMartsOf(store, experimentId);
  const martCode = new Map(marts.map(mart => [mart.id, mart.code]));
  const products = new Map(productsOf(store, experimentId).map(product => [product.id, product]));
  switch (name) {
    case 'summary': {
      const result = analyze(store, experimentId);
      const rows: Record<string, unknown>[] = [];
      for (const cell of result.cells) rows.push({ level: '마트·기간', ...cell });
      for (const group of result.groups) rows.push({ level: '그룹·기간', ...group });
      for (const policy of result.byPolicy) rows.push({ level: '정책 합계', ...policy });
      for (const row of result.crossover.mart) rows.push({ level: '교차설계(마트 단위) 포인트−할인', metric: row.key, label: row.label, effect: row.effect, periodEffect: row.periodEffect });
      for (const row of result.crossover.participant) rows.push({ level: '교차설계(참가자 단위) 포인트−할인', metric: row.key, label: row.label, effect: row.effect, periodEffect: row.periodEffect, se: row.se, ciLow: row.ci?.[0], ciHigh: row.ci?.[1], nA: row.nA, nB: row.nB });
      for (const row of result.parallel ?? []) rows.push({ level: '동시 비교(참가자 단위) 포인트−할인', metric: row.key, label: row.label, effect: row.effect, se: row.se, ciLow: row.ci?.[0], ciHigh: row.ci?.[1], nDiscount: row.nDiscount, nPoints: row.nPoints, discount: row.discount, points: row.points });
      result.limitations.forEach(note => rows.push({ level: '표본 한계', label: note }));
      return toCsv(rows.map(row => ({ experiment: experiment.name, settingsHash: experiment.config_hash, ...row })));
    }
    case 'survey': {
      // 참가자 한 명당 한 줄: 그룹·혜택, 진행, 사전·사후 설문, 조작 확인·주의 문항 통과 여부, 완료 코드(테스트 참가자 제외)
      const people = store.all<{ id: number; experiment_id: number; code: string; created_at: string; group_code: string | null; sequence: string | null; status: string | null; stop_reason: string | null; forced_at: string | null; period: number | null; day: number | null; started_at: string | null; finished_at: string | null; orders: number; spent: number }>(
        `SELECT p.id, p.experiment_id, p.code, p.created_at, m.group_code, m.sequence, c.status, s.reason AS stop_reason, f.completed_at AS forced_at, c.period, c.day, c.started_at, c.finished_at,
                (SELECT COUNT(*) FROM orders o WHERE o.participant_id = p.id) AS orders,
                (SELECT COALESCE(SUM(cash_paid), 0) FROM orders o WHERE o.participant_id = p.id) AS spent
         FROM participants p LEFT JOIN marts m ON m.id = p.mart_id LEFT JOIN participant_clocks c ON c.participant_id = p.id
         LEFT JOIN participant_stops s ON s.participant_id = p.id LEFT JOIN participant_forced_completions f ON f.participant_id = p.id
         WHERE p.experiment_id = ? AND p.id NOT IN (SELECT participant_id FROM test_participants) ORDER BY p.code`, experimentId,
      );
      const responses = new Map<string, Record<string, string | number>>();
      for (const row of store.all<{ participant_id: number; stage: string; answers: string; created_at: string }>(
        'SELECT s.* FROM survey_responses s JOIN participants p ON p.id = s.participant_id WHERE p.experiment_id = ?', experimentId,
      )) responses.set(`${row.participant_id}:${row.stage}`, { ...JSON.parse(row.answers), at: row.created_at });
      // 사전 설문은 이제 묻지 않습니다. 예전에 받은 응답이 있을 때만 열을 붙입니다.
      const hasPre = [...responses.keys()].some(key => key.endsWith(':pre'));
      const simulations = new Map(store.all<{ participant_id: number; first_period: number; first_day: number; days: number }>(
        `SELECT sim.* FROM participant_completion_simulations sim JOIN participants p ON p.id = sim.participant_id WHERE p.experiment_id = ?`, experimentId,
      ).map(row => [row.participant_id, row]));
      return toCsv(people.map(person => {
        const sequence = person.sequence ? designSequence(config.design, person.sequence) : null;
        const policy = sequence ? policyFor(sequence, 1) : null;
        const pre = responses.get(`${person.id}:pre`) ?? {};
        const post = responses.get(`${person.id}:post`) ?? {};
        const expected = policy === 'discount' ? '임박 상품 할인' : policy === 'points' ? '임박 상품 포인트 적립' : '';
        const row: Record<string, unknown> = {
          participant: person.code, group: person.group_code, sequence, first_policy: policy, joined_at: person.created_at,
          started_at: person.started_at, finished_at: person.finished_at, progress: person.status ? `${person.status} ${person.period}-${person.day}` : 'not_started',
          stop_reason: person.stop_reason, forced_completed_at: person.forced_at, orders: person.orders, spent: person.spent,
          manipulation_ok: post.manipulation === undefined ? '' : post.manipulation === expected ? 1 : 0,
          attention_ok: post.attention === undefined ? '' : post.attention === 3 ? 1 : 0,
          completion_code: post.at ? completionCode(person) : '',
        };
        if (hasPre) for (const question of preQuestions) row['pre_' + question.id] = pre[question.id] ?? '';
        for (const question of postQuestions) row['post_' + question.id] = post[question.id] ?? '';
        if (hasPre) row.pre_at = pre.at ?? '';
        row.post_at = post.at ?? '';
        row.auto_completed_at = person.stop_reason === 'inactivity' && !person.forced_at ? person.finished_at : null;
        const simulation = simulations.get(person.id);
        row.simulated_from_period = simulation?.first_period ?? null;
        row.simulated_from_day = simulation?.first_day ?? null;
        row.simulated_days = simulation?.days ?? null;
        return row;
      }));
    }
    case 'participants':
      return toCsv(analyze(store, experimentId).participants);
    case 'daily': {
      const rows = store.all<Record<string, number>>(
        `WITH days AS (
          SELECT l.mart_id, l.period, l.day FROM lot_days l JOIN marts m ON m.id = l.mart_id WHERE m.experiment_id = ?
          UNION
          SELECT mart_id, period, day FROM events WHERE experiment_id = ? AND type = 'day_closed' AND actor = 'system:simulation'
         )
         SELECT d.mart_id, d.period, d.day,
          (SELECT COUNT(*) FROM visits v WHERE v.mart_id = d.mart_id AND v.period = d.period AND v.day = d.day) AS visits,
          (SELECT COUNT(*) FROM orders o WHERE o.mart_id = d.mart_id AND o.period = d.period AND o.day = d.day) AS orders,
          (SELECT COALESCE(SUM(net_total), 0) FROM orders o WHERE o.mart_id = d.mart_id AND o.period = d.period AND o.day = d.day) AS net_sales,
          (SELECT COALESCE(SUM(discount_total), 0) FROM orders o WHERE o.mart_id = d.mart_id AND o.period = d.period AND o.day = d.day) AS discount_cost,
          (SELECT COALESCE(SUM(points_earned), 0) FROM orders o WHERE o.mart_id = d.mart_id AND o.period = d.period AND o.day = d.day) AS points_issued,
          (SELECT COALESCE(SUM(points_used), 0) FROM orders o WHERE o.mart_id = d.mart_id AND o.period = d.period AND o.day = d.day) AS points_used,
          (SELECT COALESCE(SUM(quantity), 0) FROM waste w WHERE w.mart_id = d.mart_id AND w.period = d.period AND w.day = d.day) AS waste_units,
          (SELECT COUNT(*) FROM lot_days l WHERE l.mart_id = d.mart_id AND l.period = d.period AND l.day = d.day AND (l.discount_rate > 0 OR l.point_rate > 0)) AS incentive_lots,
          (SELECT COALESCE(SUM(quantity), 0) FROM bot_sales b WHERE b.mart_id = d.mart_id AND b.period = d.period AND b.day = d.day) AS virtual_units,
          (SELECT COALESCE(SUM(quantity * unit_price), 0) FROM bot_sales b WHERE b.mart_id = d.mart_id AND b.period = d.period AND b.day = d.day) AS virtual_sales,
          (SELECT COALESCE(SUM(quantity * unit_price * point_rate), 0) FROM bot_sales b WHERE b.mart_id = d.mart_id AND b.period = d.period AND b.day = d.day) AS virtual_point_value,
          EXISTS (SELECT 1 FROM events e WHERE e.mart_id = d.mart_id AND e.period = d.period AND e.day = d.day AND e.type = 'day_closed' AND e.actor = 'system:simulation') AS simulated
         FROM days d WHERE d.mart_id NOT IN (SELECT mart_id FROM personal_marts WHERE participant_id IN (SELECT participant_id FROM test_participants))
         ORDER BY d.mart_id, d.period, d.day`,
        experimentId, experimentId,
      );
      return toCsv(rows.map(row => ({
        mart: martCode.get(row.mart_id), period: row.period, day: row.day,
        date: virtualDate(experiment.start_date, row.period, row.day, config.daysPerPeriod),
        policy: policyFor(marts.find(mart => mart.id === row.mart_id)!.sequence, row.period),
        visits: row.visits, orders: row.orders, net_sales: row.net_sales, discount_cost: row.discount_cost,
        points_issued: row.points_issued, points_used: row.points_used, waste_units: row.waste_units, incentive_lots: row.incentive_lots,
        virtual_units: row.virtual_units, virtual_sales: row.virtual_sales, virtual_point_value: row.virtual_point_value, simulated: row.simulated,
      })));
    }
    case 'lots': {
      const rows = store.all<Record<string, number | string>>(
        `SELECT l.*, (SELECT COALESCE(SUM(quantity), 0) FROM order_lines x WHERE x.lot_id = l.id) AS sold,
          (SELECT COALESCE(SUM(quantity), 0) FROM order_lines x WHERE x.lot_id = l.id AND (x.discount_rate > 0 OR x.point_rate > 0)) AS sold_with_incentive,
          (SELECT COALESCE(SUM(quantity), 0) FROM waste w WHERE w.lot_id = l.id) AS wasted,
          (SELECT COALESCE(SUM(quantity), 0) FROM bot_sales b WHERE b.lot_id = l.id) AS virtual_sold,
          (SELECT COALESCE(SUM(w.quantity), 0) FROM waste w WHERE w.lot_id = l.id
            AND EXISTS (SELECT 1 FROM events e WHERE e.mart_id = w.mart_id AND e.period = w.period AND e.day = w.day
              AND e.type = 'day_closed' AND e.actor = 'system:simulation')) AS simulated_waste
         FROM lots l JOIN marts m ON m.id = l.mart_id WHERE m.experiment_id = ? AND m.id NOT IN (SELECT mart_id FROM personal_marts WHERE participant_id IN (SELECT participant_id FROM test_participants)) ORDER BY l.mart_id, l.period, l.product_id, l.expiry_day`, experimentId,
      );
      return toCsv(rows.map(row => {
        const product = products.get(Number(row.product_id))!;
        return {
          mart: martCode.get(Number(row.mart_id)), period: row.period, lot: row.id, sku: product.sku, name: product.name, perishable: product.perishable,
          arrival_day: row.arrival_day, expiry_day: row.expiry_day, status: row.status, received: row.received,
          sold: row.sold, sold_with_incentive: row.sold_with_incentive, wasted: row.wasted, ending_on_hand: row.status === 'expired' ? 0 : row.on_hand,
          virtual_sold: row.virtual_sold, simulated_waste: row.simulated_waste,
        };
      }));
    }
    case 'orders': {
      const rows = store.all<Record<string, number | string>>(
        `SELECT o.receipt_no, o.mart_id, o.period, o.day, p.code AS participant, o.policy, o.list_total, o.discount_total, o.net_total, o.points_used,
                o.cash_paid, o.points_earned, o.points_capped, o.created_at, l.lot_id, pr.sku, l.quantity, l.list_price, l.unit_price, l.discount_rate,
                l.point_rate, l.expiry_day, l.remaining_days, l.unit_cost, l.points_earned AS line_points
         FROM orders o JOIN order_lines l ON l.order_id = o.id JOIN participants p ON p.id = o.participant_id JOIN products pr ON pr.id = l.product_id
         JOIN marts m ON m.id = o.mart_id WHERE m.experiment_id = ? AND m.id NOT IN (SELECT mart_id FROM personal_marts WHERE participant_id IN (SELECT participant_id FROM test_participants)) ORDER BY o.id, l.id`, experimentId,
      );
      return toCsv(rows.map(row => ({ ...row, mart_id: undefined, mart: martCode.get(Number(row.mart_id)) })));
    }
    case 'point_plans': {
      const plans = store.all<{ mart_id: number; period: number; day: number; detail: string; remaining_budget: number; expected_issued: number; simulated: number }>(
        `SELECT p.*, EXISTS (SELECT 1 FROM events e WHERE e.mart_id = p.mart_id AND e.period = p.period AND e.day = p.day
          AND e.type = 'point_plan' AND e.actor = 'system:simulation') AS simulated
         FROM point_plans p JOIN marts m ON m.id = p.mart_id WHERE m.experiment_id = ? AND m.id NOT IN (SELECT mart_id FROM personal_marts WHERE participant_id IN (SELECT participant_id FROM test_participants))
         ORDER BY p.mart_id, p.period, p.day`, experimentId,
      );
      const rows: Record<string, unknown>[] = [];
      for (const plan of plans) {
        const detail = JSON.parse(plan.detail) as { source: string; plans: (Record<string, unknown> & { candidates: Record<string, number>[] })[] };
        for (const lot of detail.plans) {
          const base = {
            mart: martCode.get(plan.mart_id), period: plan.period, day: plan.day, source: detail.source, remaining_budget: plan.remaining_budget,
            lot: lot.lotId, sku: lot.sku, Q: lot.quantity, T: lot.remainingDays, d: lot.baseDailySales, expected_waste: lot.expectedWaste,
            at_risk: lot.atRisk, chosen_rate: lot.chosenRate, best_rate: lot.bestRate, budget_limited: lot.budgetLimited, reason: lot.reason,
            simulated: plan.simulated,
          };
          if (!lot.candidates.length) rows.push(base);
          for (const candidate of lot.candidates) {
            rows.push({ ...base, candidate_rate: candidate.rate, factor: candidate.factor, S: candidate.sales, K: candidate.pointCost, issued: candidate.issued, expected_profit: candidate.profit, selected: candidate.rate === lot.chosenRate });
          }
        }
      }
      return toCsv(rows);
    }
    case 'events': {
      const rows = store.all<Record<string, unknown>>('SELECT seq, at, actor, type, mart_id, period, day, payload, prev_hash, hash FROM events WHERE experiment_id = ? ORDER BY seq', experimentId);
      return toCsv(rows.map(row => ({ ...row, mart: row.mart_id ? martCode.get(Number(row.mart_id)) : '', mart_id: undefined })));
    }
  }
}
