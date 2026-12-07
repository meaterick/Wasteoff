import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateLot, planPoints } from '../shared/pointsModel.ts';
import { initialResponse } from '../shared/exampleData.ts';

const lot = { lotId: 1, productId: 1, name: '우유', price: 3150, cost: 2210, disposalCost: 150, quantity: 12, remainingDays: 2, productDemand: [2, 2], share: [1, 1] };

test('waste objective picks the lowest-waste rate whose expected profit is not below no incentive', () => {
  for (const incentive of ['points', 'discount']) {
    const profit = evaluateLot(lot, initialResponse, { cap: .5, step: .05, objective: 'profit' }, incentive);
    const waste = evaluateLot(lot, initialResponse, { cap: .5, step: .05, objective: 'waste' }, incentive);
    const zero = waste.candidates[0];
    const chosen = waste.candidates.find(item => item.rate === waste.chosenRate);
    assert.ok(chosen.profit >= zero.profit - 0.5, 'never worse than no incentive');
    assert.ok(chosen.sales >= profit.candidates.find(item => item.rate === profit.chosenRate).sales, 'sells at least as much as the profit rule');
    for (const item of waste.candidates) if (item.profit >= zero.profit - 0.5) assert.ok(item.sales <= chosen.sales + 1e-6, 'no allowed rate wastes less');
  }
});

test('waste objective has no point budget cap, like discounts', () => {
  const result = planPoints([lot], initialResponse, { cap: .8, step: .05, remainingBudget: Infinity, objective: 'waste' });
  assert.ok(result.plans[0].chosenRate > 0);
  assert.equal(result.plans[0].budgetLimited, false);
});
