import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.ts';
import { fakeGoogleOptions, fakeGoogleToken } from '../scripts/fakeGoogle.ts';

async function start() {
  const app = createApp({ dbFile: ':memory:', seedExample: true, ...fakeGoogleOptions() });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const jars = new Map();
  async function call(who, method, path, body) {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) jars.set(who, setCookie.split(';')[0]);
    return { status: response.status, data: await response.json() };
  }
  await call('op', 'POST', '/api/login/google', { credential: fakeGoogleToken('operator@test.local'), as: 'operator' });
  const [{ id }] = (await call('op', 'GET', '/api/operator/experiments')).data;
  return { app, call, id };
}

async function join(call, who) {
  await call(who, 'POST', '/api/login/google', { credential: fakeGoogleToken(`${who}@example.com`) });
  return (await call(who, 'POST', '/api/clock', { action: 'start' })).data;
}

test('parallel design: group A gets discounts and group B points in the same period, in a one-period experiment', async () => {
  const { app, call, id } = await start();
  try {
    assert.equal((await call('op', 'PUT', `/api/operator/experiments/${id}/config`, { design: 'parallel', periods: 1 })).status, 200);
    assert.equal((await call('op', 'PUT', `/api/operator/experiments/${id}/config`, { periods: 3 })).status, 400);
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
    const a = await join(call, 'a');
    const b = await join(call, 'b');
    assert.deepEqual([a.policy, b.policy].sort(), ['discount', 'points'], 'the two groups get different incentives at the same time');
    assert.equal(a.experiment.periods, 1);
    for (let day = 1; day <= 7; day++) await call('a', 'POST', '/api/clock', { action: 'skip' });
    assert.equal((await call('a', 'GET', '/api/me')).data.experiment.status, 'completed', 'one period and done');
    await call('op', 'POST', `/api/operator/experiments/${id}/end`, { reason: '테스트' });
    const results = (await call('op', 'GET', `/api/operator/experiments/${id}/results`)).data;
    assert.equal(results.design, 'parallel');
    assert.equal(results.cells.length, 2, 'two groups × one period');
    assert.ok(results.parallel.length > 0);
    assert.deepEqual(results.parallel[0].nDiscount + results.parallel[0].nPoints, 2);
    assert.ok(results.limitations.some(note => note.includes('동시 비교')));
  } finally {
    app.close();
  }
});

test('single-policy designs give everyone the same incentive and run one week only', async () => {
  for (const design of ['points', 'discount']) {
    const { app, call, id } = await start();
    try {
      // 예전처럼 2기간을 요청해도 한 사람은 한 혜택으로 일주일만 합니다.
      await call('op', 'PUT', `/api/operator/experiments/${id}/config`, { design, periods: 2 });
      await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
      const a = await join(call, 'a');
      const b = await join(call, 'b');
      assert.equal(a.policy, design);
      assert.equal(b.policy, design);
      assert.equal(a.experiment.periods, 1);
      let last;
      for (let day = 1; day <= 7; day++) last = (await call('a', 'POST', '/api/clock', { action: 'skip' })).data;
      assert.equal(last.experiment.status, 'completed', 'done after one week');
      const results = (await call('op', 'GET', `/api/operator/experiments/${id}/results`)).data;
      assert.equal(results.parallel, null);
      assert.ok(results.byPolicy.find(row => row.policy !== design).cells === 0);
    } finally {
      app.close();
    }
  }
});

test('crossover stays two periods even if one period is requested', async () => {
  const { app, call, id } = await start();
  try {
    await call('op', 'PUT', `/api/operator/experiments/${id}/config`, { design: 'crossover', periods: 1 });
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
    const a = await join(call, 'a');
    assert.equal(a.experiment.periods, 2);
  } finally {
    app.close();
  }
});

test('a discount experiment and a points experiment can be open at the same time with their own periods, and one person can join both', async () => {
  const { app, call, id: seeded } = await start();
  try {
    await call('op', 'POST', `/api/operator/experiments/${seeded}/activate`, { listed: false });
    const discount = (await call('op', 'POST', '/api/operator/experiments', { name: '할인 실험', kind: 'main', design: 'discount' })).data.id;
    const points = (await call('op', 'POST', '/api/operator/experiments', { name: '포인트 실험', kind: 'main', design: 'points' })).data.id;
    const now = Date.now();
    await call('op', 'PUT', `/api/operator/experiments/${discount}/schedule`, { startAt: new Date(now - 1000).toISOString(), endAt: new Date(now + 3 * 86_400_000).toISOString() });
    await call('op', 'PUT', `/api/operator/experiments/${points}/schedule`, { startAt: new Date(now + 86_400_000).toISOString(), endAt: new Date(now + 9 * 86_400_000).toISOString() });
    await call('op', 'GET', '/api/health');

    const login = (await call('u', 'POST', '/api/login/google', { credential: fakeGoogleToken('u@example.com') })).data;
    assert.equal(login.state, null, 'two experiments are offered, so the participant chooses');
    const offered = Object.fromEntries(login.experiments.map(item => [item.name, item]));
    assert.equal(offered['할인 실험'].status, 'running');
    assert.equal(offered['포인트 실험'].status, 'setup');
    assert.equal(offered['할인 실험'].periods, 1, 'single-policy experiments default to one period');

    const inDiscount = (await call('u', 'POST', '/api/enter', { experimentId: discount })).data;
    const started = (await call('u', 'POST', '/api/clock', { action: 'start' })).data;
    assert.equal(started.policy, 'discount');
    assert.equal(app.store.get('SELECT COUNT(*) AS n FROM personal_marts p JOIN marts m ON m.id = p.group_mart_id WHERE m.experiment_id = ? AND m.code = ?', discount, 'A').n, 1, 'no split into groups');

    const inPoints = (await call('u', 'POST', '/api/enter', { experimentId: points })).data;
    assert.notEqual(inPoints.participant.id, inDiscount.participant.id, 'separate participant record per experiment');
    assert.equal(inPoints.solo.canStart, false, 'points experiment opens tomorrow');
    assert.equal((await call('u', 'POST', '/api/enter', { experimentId: discount })).data.policy, 'discount', 'can switch back');
  } finally {
    app.close();
  }
});
