import assert from 'node:assert/strict';
import test from 'node:test';
import { key, lotOf, startServer } from './helpers.mjs';
import { fakeGoogleToken } from '../scripts/fakeGoogle.ts';

test('settings that affect the comparison are locked once the experiment starts', async () => {
  const server = await startServer();
  try {
    const detail = await server.detail();
    const product = detail.products[0];
    const before = await server.request('operator', 'PUT', `/api/operator/experiments/${server.id}/products/${product.id}`, { price: product.price + 10 });
    assert.equal(before.status, 200);
    await server.begin();
    for (const [method, path, body] of [
      ['PUT', `/api/operator/experiments/${server.id}/products/${product.id}`, { price: 999 }],
      ['PUT', `/api/operator/experiments/${server.id}/config`, { pointCap: 0.5 }],
      ['PUT', `/api/operator/experiments/${server.id}/discount-rules`, { rules: [] }],
      ['POST', `/api/operator/experiments/${server.id}/assign`, {}],
    ]) {
      const response = await server.request('operator', method, path, body);
      assert.equal(response.status, 409, `${method} ${path}`);
    }
    const locked = await server.detail();
    assert.equal(locked.locked, true);
    assert.match(locked.experiment.config_hash, /^[0-9a-f]{64}$/);
  } finally {
    server.close();
  }
});

test('registration order alternates marts and balances mission types', async () => {
  const server = await startServer();
  try {
    const participants = await server.begin();
    const byMart = Object.groupBy(participants, participant => participant.mart_code);
    assert.equal(byMart.A.length, 8);
    assert.equal(byMart.B.length, 8);
    const ordered = [...participants].sort((a, b) => a.id - b.id);
    assert.deepEqual(ordered.map(p => p.mart_code), Array.from({ length: 16 }, (_, i) => i % 2 ? 'B' : 'A'));
    for (const group of Object.values(byMart)) {
      const templates = Object.groupBy(group, participant => participant.template);
      assert.equal(templates.single.length, 4);
      assert.equal(templates.couple.length, 4);
    }
  } finally {
    server.close();
  }
});

test('concurrent shoppers in one mart cannot reserve or buy more than the shared stock', async () => {
  const server = await startServer();
  try {
    const participants = (await server.begin()).filter(participant => participant.mart_code === 'A');
    const shoppers = await Promise.all(participants.map(participant => server.enter(participant)));
    const lot = lotOf(await server.catalog(shoppers[0]), 'milk', 0);
    assert.equal(lot.available, 6);
    const attempts = await Promise.all(shoppers.flatMap(who => [1, 2].map(() => server.request(who, 'POST', '/api/cart', { lotId: lot.id, delta: 1 }))));
    assert.equal(attempts.filter(attempt => attempt.status === 200).length, 6);
    assert.ok(attempts.filter(attempt => attempt.status !== 200).every(attempt => attempt.status === 409));
    const afterReserve = lotOf(await server.catalog(shoppers[0]), 'milk', 0);
    assert.equal(afterReserve.available, 0);
    assert.equal(afterReserve.onHand, 6);

    const payments = await Promise.all(shoppers.map(who => server.request(who, 'POST', '/api/checkout', { idempotencyKey: key(who) })));
    const paid = payments.filter(payment => payment.status === 200);
    const units = paid.reduce((sum, payment) => sum + payment.data.receipt.lines.reduce((total, line) => total + line.quantity, 0), 0);
    assert.equal(units, 6);
    const left = (await server.catalog(shoppers[0])).products.find(product => product.sku === 'milk').lots.find(item => item.id === lot.id);
    assert.equal(left, undefined);
  } finally {
    server.close();
  }
});

test('repeated or simultaneous submissions of one payment create a single order', async () => {
  const server = await startServer();
  try {
    const participant = (await server.begin()).find(item => item.mart_code === 'A');
    const who = await server.enter(participant);
    const lot = lotOf(await server.catalog(who), 'ramen');
    await server.ok(who, 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
    const idempotencyKey = key('same');
    const responses = await Promise.all([1, 2, 3, 4, 5].map(() => server.request(who, 'POST', '/api/checkout', { idempotencyKey })));
    assert.ok(responses.every(response => response.status === 200));
    assert.equal(new Set(responses.map(response => response.data.receipt.receiptNo)).size, 1);
    assert.equal(responses.filter(response => !response.data.duplicate).length, 1);
    const orders = await server.ok(who, 'GET', '/api/orders');
    assert.equal(orders.length, 1);
    assert.equal(lotOf(await server.catalog(who), 'ramen').onHand, 9);
  } finally {
    server.close();
  }
});

test('budget, next-visit point use, partial use and earning on the cash part', async () => {
  const server = await startServer();
  try {
    // 이 테스트는 예전 규칙(적립 포인트는 다음 날부터)을 확인합니다.
    const setUsable = now => {
      const row = server.app.store.get('SELECT config FROM experiments WHERE id = ?', server.id);
      server.app.store.run('UPDATE experiments SET config = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(row.config), pointsUsableNow: now }), server.id);
    };
    setUsable(false);
    const participant = (await server.begin()).find(item => item.mart_code === 'B');
    const who = await server.enter(participant);
    let catalog = await server.catalog(who);
    const pointLot = catalog.products.flatMap(product => product.lots.map(lot => ({ ...lot, price: product.price }))).find(lot => lot.pointRate > 0);
    assert.ok(pointLot, 'the points mart offers points on an at-risk lot on day 1');
    await server.ok(who, 'POST', '/api/cart', { lotId: pointLot.id, delta: 1 });
    const first = await server.ok(who, 'POST', '/api/checkout', { idempotencyKey: key('earn') });
    const earned = Math.floor(pointLot.pointRate * pointLot.price);
    assert.equal(first.receipt.pointsEarned, earned);
    assert.equal(first.state.points.usable, 0);
    assert.equal(first.state.points.pending, earned);

    const cutlet = lotOf(catalog, 'cutlet');
    await server.ok(who, 'POST', '/api/cart', { lotId: cutlet.id, delta: 1 });
    const early = await server.request(who, 'POST', '/api/checkout', { pointsToUse: 1, idempotencyKey: key('early') });
    assert.equal(early.status, 409, 'points earned today cannot be used until the next virtual day');
    await server.ok(who, 'POST', '/api/cart', { lotId: cutlet.id, delta: -1 });

    await server.advance();
    await server.ok(who, 'POST', '/api/visit', {});
    catalog = await server.catalog(who);
    const me = await server.ok(who, 'GET', '/api/me');
    assert.equal(me.points.usable, earned);
    const ramen = lotOf(catalog, 'ramen');
    await server.ok(who, 'POST', '/api/cart', { lotId: ramen.id, delta: 1 });
    const use = Math.min(100, earned);
    const second = await server.ok(who, 'POST', '/api/checkout', { pointsToUse: use, idempotencyKey: key('use') });
    assert.equal(second.receipt.pointsUsed, use);
    assert.equal(second.receipt.cashPaid, 3950 - use);
    assert.equal(second.state.points.usable, earned - use);
    assert.equal(second.state.budget.left, 50_000 - first.receipt.cashPaid - second.receipt.cashPaid);

    const tooMuch = lotOf(catalog, 'cutlet');
    await server.ok(who, 'POST', '/api/cart', { lotId: tooMuch.id, delta: 6 });
    const over = await server.request(who, 'POST', '/api/checkout', { idempotencyKey: key('over') });
    assert.equal(over.status, 409);
    assert.match(over.data.error, /예산/);
  } finally {
    server.close();
  }
});

test('expired lots are wasted at close and every period restarts from the same stock, budget and points', async () => {
  const server = await startServer();
  try {
    const participants = await server.begin();
    const shopper = participants.find(item => item.mart_code === 'B');
    const who = await server.enter(shopper);
    const bread = lotOf(await server.catalog(who), 'bread', 0);
    assert.equal(bread.expiryDay, 1);
    await server.ok(who, 'POST', '/api/cart', { lotId: bread.id, delta: 1 });
    await server.ok(who, 'POST', '/api/checkout', { idempotencyKey: key('bread') });
    await server.advance();
    const results = await server.results();
    const day1Waste = results.cells.find(cell => cell.mart === 'B' && cell.period === 1);
    assert.ok(day1Waste.wasteUnits >= 3, 'the unsold units of the day-1 bread lot are wasted');
    await server.ok(who, 'POST', '/api/visit', {});
    const catalog = await server.catalog(who);
    assert.ok(!catalog.products.find(product => product.sku === 'bread').lots.some(lot => lot.id === bread.id));

    for (let day = 2; day <= 7; day++) await server.advance();
    const intermission = await server.detail();
    assert.equal(intermission.experiment.status, 'intermission');
    await server.ok('operator', 'POST', `/api/operator/experiments/${server.id}/next-period`, {});
    await server.ok(who, 'POST', '/api/visit', {});
    const me = await server.ok(who, 'GET', '/api/me');
    assert.equal(me.experiment.period, 2);
    assert.equal(me.experiment.day, 1);
    assert.equal(me.policy, 'discount');
    assert.equal(me.budget.left, 50_000);
    assert.equal(me.points.usable + me.points.pending, 0);
    const fresh = lotOf(await server.catalog(who), 'bread', 0);
    assert.equal(fresh.onHand, 4);
    assert.equal(fresh.expiryDay, 1);
  } finally {
    server.close();
  }
});

test('profit adds up without counting discounts or points twice', async () => {
  const server = await startServer();
  try {
    const participants = await server.begin();
    for (const participant of participants.slice(0, 6)) {
      const who = await server.enter(participant);
      const catalog = await server.catalog(who);
      for (const sku of ['milk', 'tofu', 'bread', 'ramen']) {
        const lot = lotOf(catalog, sku);
        if (lot?.available > 0) await server.request(who, 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
      }
      await server.ok(who, 'POST', '/api/checkout', { idempotencyKey: key(who) });
    }
    for (let day = 1; day <= 7; day++) await server.advance();
    const results = await server.results();
    for (const cell of results.cells) {
      assert.equal(cell.listSales - cell.discountCost, cell.netSales);
      assert.equal(cell.netSales - cell.pointsUsed, cell.cashSales);
      assert.equal(cell.receivedCost, cell.cogsSold + cell.wasteCost + cell.endingCost, `inventory balance ${cell.mart}`);
      assert.equal(cell.profitExcludingRemaining, cell.cashSales - cell.cogsSold - cell.wasteCost - cell.disposalFees);
      assert.equal(cell.profitFullRedemption, cell.profitExcludingRemaining - cell.pointsRemaining);
      assert.equal(cell.pointsRemaining, cell.pointsIssued - cell.pointsUsed);
    }
    const discount = results.byPolicy.find(row => row.policy === 'discount');
    assert.ok(discount.discountCost > 0);
    assert.ok(results.limitations.length >= 4);
    assert.ok(results.crossover.mart.length > 0);
  } finally {
    server.close();
  }
});

test('the results forecast compares selected rates against zero within one saved plan', async () => {
  const server = await startServer();
  try {
    assert.equal((await server.results()).pointForecast, null);
    await server.begin();
    await server.advance();
    const { pointForecast } = await server.results();
    assert.equal(pointForecast.day, 2);
    const [plan] = await server.ok('operator', 'GET', `/api/operator/experiments/${server.id}/point-plans`);
    const candidates = plan.detail.plans.filter(lot => lot.atRisk).map(lot => ({
      zero: lot.candidates[0], chosen: lot.candidates.find(candidate => candidate.rate === lot.chosenRate),
    }));
    assert.ok(candidates.length > 0);
    assert.equal(pointForecast.lots, candidates.length);
    assert.equal(pointForecast.profitChange, candidates.reduce((sum, { chosen, zero }) => sum + (chosen.profit - zero.profit), 0));
    assert.equal(pointForecast.disposalSavings, candidates.reduce((sum, { chosen, zero }) => sum + (zero.disposal - chosen.disposal), 0));
    assert.equal(pointForecast.pointCost, candidates.reduce((sum, { chosen }) => sum + chosen.pointCost, 0));
  } finally {
    server.close();
  }
});

test('the event log is hash-chained and detects edits', async () => {
  const server = await startServer();
  try {
    const participant = (await server.begin())[0];
    const who = await server.enter(participant);
    const lot = lotOf(await server.catalog(who), 'ramen');
    await server.ok(who, 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
    await server.ok(who, 'POST', '/api/checkout', { idempotencyKey: key('log') });
    const verified = await server.ok('operator', 'GET', '/api/operator/events/verify');
    assert.equal(verified.ok, true);
    const events = await server.ok('operator', 'GET', `/api/operator/experiments/${server.id}/events?limit=500`);
    for (const type of ['experiment_started', 'participants_assigned', 'day_opened', 'visit', 'purchase']) {
      assert.ok(events.some(event => event.type === type), type);
    }
    server.app.store.run("UPDATE events SET payload = '{}' WHERE type = 'purchase'");
    const tampered = await server.ok('operator', 'GET', '/api/operator/events/verify');
    assert.equal(tampered.ok, false);
  } finally {
    server.close();
  }
});

test('participants and outsiders cannot use operator endpoints', async () => {
  const server = await startServer();
  try {
    const participant = (await server.begin())[0];
    const who = await server.enter(participant);
    const denied = await server.request(who, 'POST', `/api/operator/experiments/${server.id}/advance`, {});
    assert.equal(denied.status, 401);
    const anonymous = await server.request('nobody', 'GET', '/api/me');
    assert.equal(anonymous.status, 401);
    const notOperator = await server.request(who, 'POST', '/api/login/google', { credential: fakeGoogleToken(participant.google_email), as: 'operator' });
    assert.equal(notOperator.status, 403, 'a participant account cannot sign in as operator');
    assert.equal((await server.request(who, 'POST', `/api/operator/experiments/${server.id}/advance`, {})).status, 401);
    const others = await Promise.all((await server.detail()).participants.slice(1, 13).map(item => server.request(item.code, 'POST', '/api/login/google', { credential: fakeGoogleToken(item.google_email) })));
    assert.ok(others.every(response => response.status === 200), 'many correct logins from one shared address still work');
    assert.ok((await server.detail()).participants.every(item => item.pin === undefined), 'no PIN is exposed');
    const form = await fetch(`${server.base}/api/login/google`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'credential=x' });
    assert.equal(form.status, 415);
    assert.equal((await fetch(`${server.base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"code":"G01","pin":"1234"}' })).status, 404, 'code and PIN login is gone');
    assert.equal((await fetch(`${server.base}/api/operator/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"x"}' })).status, 404, 'password login is gone');
  } finally {
    server.close();
  }
});

test('shoppers in the same mart see each other\'s cart reservations and positions in real time', async () => {
  const server = await startServer();
  try {
    const participants = await server.begin();
    const sameMart = participants.filter(item => item.mart_code === 'A');
    const first = await server.enter(sameMart[0]);
    const second = await server.enter(sameMart[1]);
    const outsider = await server.enter(participants.find(item => item.mart_code === 'B'));
    const watch = await server.listen(second);
    const watchOther = await server.listen(outsider);
    await watch.next(event => event.event === 'stock');
    await watchOther.next(event => event.event === 'stock');
    const lot = lotOf(await server.catalog(first), 'tofu');
    await server.ok(first, 'POST', '/api/cart', { lotId: lot.id, delta: 2 });
    const update = await watch.next(event => event.event === 'stock' && event.data.lots[lot.id]?.available === lot.available - 2);
    assert.equal(update.data.lots[lot.id].onHand, lot.onHand);
    await assert.rejects(watchOther.next(event => event.event === 'stock' && event.data.lots[lot.id] !== undefined, 600));

    await server.ok(first, 'POST', '/api/presence', { x: 1.5, z: 2, yaw: 0.4 });
    const presence = await watch.next(event => event.event === 'presence' && event.data.some(avatar => avatar.x === 1.5));
    assert.equal(presence.data.find(avatar => avatar.x === 1.5).z, 2);
    await watch.close();
    await watchOther.close();
  } finally {
    server.close();
  }
});

test('the operator can end an experiment early and results mark the unfinished period', async () => {
  const server = await startServer();
  try {
    const participant = (await server.begin())[0];
    const who = await server.enter(participant);
    const lot = lotOf(await server.catalog(who), 'ramen');
    await server.ok(who, 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
    await server.advance();
    const noReason = await server.request('operator', 'POST', `/api/operator/experiments/${server.id}/end`, { reason: '기술 점검' });
    assert.equal(noReason.status, 200);
    const detail = await server.detail();
    assert.equal(detail.experiment.status, 'completed');
    const results = await server.results();
    assert.ok(results.cells.every(cell => cell.complete === false));
    assert.ok(results.crossover.mart.every(row => row.effect === null));
    const again = await server.request('operator', 'POST', `/api/operator/experiments/${server.id}/end`, { reason: 'x' });
    assert.equal(again.status, 409);
    const events = await server.ok('operator', 'GET', `/api/operator/experiments/${server.id}/events?type=experiment_ended_early`);
    assert.equal(JSON.parse(events[0].payload).reason, '기술 점검');
    const closed = await server.request(who, 'POST', '/api/visit', {});
    assert.equal(closed.status, 409);
  } finally {
    server.close();
  }
});

test('with points usable now, points earned at checkout can be spent on the very next payment', async () => {
  const server = await startServer();
  try {
    const participant = (await server.begin()).find(item => item.mart_code === 'B');
    const who = await server.enter(participant);
    const catalog = await server.catalog(who);
    const pointLot = catalog.products.flatMap(product => product.lots.map(lot => ({ ...lot, price: product.price }))).find(lot => lot.pointRate > 0);
    assert.ok(pointLot);
    await server.ok(who, 'POST', '/api/cart', { lotId: pointLot.id, delta: 1 });
    const first = await server.ok(who, 'POST', '/api/checkout', { idempotencyKey: key('now-earn') });
    assert.ok(first.receipt.pointsEarned > 0);
    assert.equal(first.receipt.usableFromDay, first.receipt.day, 'usable the same day');
    assert.equal(first.state.points.usable, first.receipt.pointsEarned);
    const cutlet = lotOf(catalog, 'cutlet');
    await server.ok(who, 'POST', '/api/cart', { lotId: cutlet.id, delta: 1 });
    const second = await server.ok(who, 'POST', '/api/checkout', { pointsToUse: 1, idempotencyKey: key('now-use') });
    assert.equal(second.receipt.pointsUsed, 1);
  } finally {
    server.close();
  }
});
