import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateMissions } from '../shared/missions.ts';
import { checkoutTotals, discountRate, policyFor, remainingDays, salePrice } from '../shared/pricing.ts';
import { exampleDiscountTable } from '../shared/exampleData.ts';

test('the crossover sequence decides the policy of each period', () => {
  assert.equal(policyFor('DP', 1), 'discount');
  assert.equal(policyFor('DP', 2), 'points');
  assert.equal(policyFor('PD', 1), 'points');
  assert.equal(policyFor('PD', 2), 'discount');
});

test('the fixed discount table applies by remaining selling days and rounds down to 10 won', () => {
  assert.equal(remainingDays(2, 2), 1);
  assert.equal(discountRate(exampleDiscountTable, 1), 0.3);
  assert.equal(discountRate(exampleDiscountTable, 2), 0.2);
  assert.equal(discountRate(exampleDiscountTable, 3), 0.1);
  assert.equal(discountRate(exampleDiscountTable, 4), 0);
  assert.equal(salePrice(3150, 0.3), 2200);
  assert.equal(salePrice(1580, 0.2), 1260);
  assert.equal(salePrice(1580, 0), 1580);
});

test('points are earned only on the amount not paid with points', () => {
  const lines = [
    { quantity: 1, listPrice: 3150, unitPrice: 3150, pointRate: 0.3 },
    { quantity: 2, listPrice: 2000, unitPrice: 2000, pointRate: 0 },
  ];
  const plain = checkoutTotals(lines, 0);
  assert.equal(plain.netTotal, 7150);
  assert.equal(plain.pointsEarnedRaw, 945);
  const partial = checkoutTotals(lines, 1430);
  assert.equal(partial.pointsUsed, 1430);
  assert.equal(partial.cashPaid, 5720);
  // 사용 포인트 1,430P는 결제액의 20%이므로 적립 대상 결제액도 20% 줄어듭니다.
  assert.equal(partial.pointsEarnedRaw, Math.floor(945 * 0.8));
  const all = checkoutTotals(lines, 99_999);
  assert.equal(all.pointsUsed, 7150);
  assert.equal(all.cashPaid, 0);
  assert.equal(all.pointsEarnedRaw, 0);
});

test('a discount is recorded once as the gap between list and sale price', () => {
  const totals = checkoutTotals([{ quantity: 2, listPrice: 3150, unitPrice: 2200, pointRate: 0 }], 0);
  assert.equal(totals.listTotal, 6300);
  assert.equal(totals.netTotal, 4400);
  assert.equal(totals.discountTotal, 1900);
  assert.equal(totals.cashPaid, 4400);
});

test('missions count only units bought by the use day that stay fresh until then', () => {
  const tasks = [
    { id: 1, productId: 1, quantity: 1, useDay: 2 },
    { id: 2, productId: 1, quantity: 1, useDay: 5 },
  ];
  const nearExpiry = evaluateMissions(tasks, [{ productId: 1, day: 1, expiryDay: 2, quantity: 2 }]);
  assert.deepEqual(nearExpiry.tasks.map(task => task.fulfilled), [1, 0]);
  const fresh = evaluateMissions(tasks, [{ productId: 1, day: 1, expiryDay: 2, quantity: 1 }, { productId: 1, day: 1, expiryDay: 6, quantity: 1 }]);
  assert.equal(fresh.ratio, 1);
  const late = evaluateMissions(tasks, [{ productId: 1, day: 3, expiryDay: 9, quantity: 1 }]);
  assert.deepEqual(late.tasks.map(task => task.fulfilled), [0, 1]);
});
