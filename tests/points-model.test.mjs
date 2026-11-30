import assert from 'node:assert/strict';
import test from 'node:test';
import { candidateRates, evaluateCandidate, evaluateLot, planPoints, pointFactor } from '../shared/pointsModel.ts';

const params = {
  discountElasticity: 2.62, pointElasticity: 2.62, pointValue: 0.6, redemptionRate: 0.6,
  olderLotShare: 0.35, priorWeightDays: 2, extraDemand: 0.1,
};

function lot(overrides = {}) {
  return {
    lotId: 1, productId: 1, name: '흰우유 1L', price: 3150, cost: 2210, disposalCost: 150,
    quantity: 6, remainingDays: 2, productDemand: [2.5, 2.5], share: [0.35, 0.35], ...overrides,
  };
}

test('expected waste is max(0, Q - dT) with d from demand and lot share', () => {
  const plan = evaluateLot(lot(), params, { cap: 0.3, step: 0.05 });
  assert.equal(plan.baseDailySales, 2.5 * 0.35);
  assert.ok(Math.abs(plan.expectedWaste - (6 - 2.5 * 0.35 * 2)) < 1e-9);
  assert.equal(plan.atRisk, true);
  const safe = evaluateLot(lot({ quantity: 1 }), params, { cap: 0.3, step: 0.05 });
  assert.equal(safe.atRisk, false);
  assert.equal(safe.chosenRate, 0);
  assert.equal(safe.candidates.length, 0);
});

test('candidate profit follows price*S - cost*Q - disposal*(Q-S) - K', () => {
  const input = lot();
  const candidate = evaluateCandidate(input, 0.2, params);
  const factor = pointFactor(0.2, params);
  const sales = Math.min(6, 2.5 * 0.35 * factor * 2);
  const pointCost = 0.2 * 3150 * sales * params.redemptionRate;
  assert.ok(Math.abs(candidate.sales - sales) < 1e-9);
  assert.ok(Math.abs(candidate.pointCost - pointCost) < 1e-9);
  assert.ok(Math.abs(candidate.profit - (3150 * sales - 2210 * 6 - 150 * (6 - sales) - pointCost)) < 1e-6);
});

test('no points are issued when no candidate beats 0%', () => {
  const inelastic = { ...params, pointElasticity: 0 };
  const plan = evaluateLot(lot(), inelastic, { cap: 0.3, step: 0.05 });
  assert.equal(plan.atRisk, true);
  assert.equal(plan.chosenRate, 0);
  assert.match(plan.reason, /0%보다/);
});

test('the chosen rate never exceeds the cap and stops once the lot is expected to sell out', () => {
  assert.deepEqual(candidateRates(0.3, 0.05), [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]);
  const capped = evaluateLot(lot(), params, { cap: 0.15, step: 0.05 });
  assert.ok(capped.chosenRate <= 0.15);
  assert.ok(capped.candidates.every(candidate => candidate.rate <= 0.15));
  // Q가 기본 판매량보다 조금 많으면 다 팔리는 가장 낮은 적립률에서 멈춥니다(그 이상은 비용만 늘어남).
  const nearly = evaluateLot(lot({ quantity: 2, productDemand: [2.5, 2.5], share: [0.35, 0.35] }), params, { cap: 0.3, step: 0.05 });
  const chosen = nearly.candidates.find(candidate => candidate.rate === nearly.chosenRate);
  assert.ok(chosen.sales >= 2 - 1e-9);
  assert.ok(nearly.chosenRate < 0.3);
  const lower = nearly.candidates.find(candidate => Math.abs(candidate.rate - (nearly.chosenRate - 0.05)) < 1e-9);
  assert.ok(lower.sales < 2);
});

test('the total expected issuance respects the remaining point budget', () => {
  const lots = [lot({ lotId: 1 }), lot({ lotId: 2, price: 3560, cost: 2490, quantity: 4, remainingDays: 1, productDemand: [1.3], share: [0.35] })];
  const free = planPoints(lots, params, { cap: 0.3, step: 0.05, remainingBudget: 1_000_000 });
  assert.ok(free.plans.every(plan => plan.chosenRate === 0.3));
  const budget = free.expectedIssued / 2;
  const limited = planPoints(lots, params, { cap: 0.3, step: 0.05, remainingBudget: budget });
  assert.ok(limited.expectedIssued <= budget + 1e-6);
  assert.ok(limited.plans.some(plan => plan.budgetLimited));
  const none = planPoints(lots, params, { cap: 0.3, step: 0.05, remainingBudget: 0 });
  assert.ok(none.plans.every(plan => plan.chosenRate === 0));
  assert.equal(none.expectedIssued, 0);
});
