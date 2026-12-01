import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.ts';
import { fakeGoogleOptions, fakeGoogleToken } from '../scripts/fakeGoogle.ts';

async function start(options = fakeGoogleOptions('Boss@Test.local, second@test.local')) {
  const app = createApp({ dbFile: ':memory:', seedExample: true, ...options });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const jars = new Map();
  async function call(who, method, path, body) {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) jars.set(who, setCookie.split(';')[0]);
    return { status: response.status, data: await response.json() };
  }
  return { app, call };
}

test('one google sign-in separates operators from participants', async () => {
  const { app, call } = await start();
  try {
    const config = (await call('x', 'GET', '/api/config')).data;
    assert.equal(config.operatorsConfigured, true);

    const boss = await call('op', 'POST', '/api/login/google', { credential: fakeGoogleToken('boss@test.local'), as: 'operator' });
    assert.deepEqual(boss.data, { role: 'operator' });
    const [experiment] = (await call('op', 'GET', '/api/operator/experiments')).data;
    const id = experiment.id;
    assert.equal(experiment.participants, 0, 'the example starts empty; people join by signing in');
    await call('op', 'PUT', `/api/operator/experiments/${id}/config`, { mode: 'shared' });
    // 운영자 이메일은 참가자 화면에서 로그인해도 참가자로 등록되지 않습니다.
    assert.equal((await call('op2', 'POST', '/api/login/google', { credential: fakeGoogleToken('second@test.local') })).data.role, 'operator');

    const first = await call('a', 'POST', '/api/login/google', { credential: fakeGoogleToken('alice@example.com') });
    assert.equal(first.data.role, 'participant');
    assert.equal(first.data.state.participant.code, 'G01');
    assert.equal((await call('a', 'GET', `/api/operator/experiments/${id}`)).status, 401, 'participants get no operator access');
    assert.equal((await call('a', 'POST', '/api/login/google', { credential: fakeGoogleToken('alice@example.com'), as: 'operator' })).status, 403);
    assert.equal((await call('a2', 'POST', '/api/login/google', { credential: fakeGoogleToken('alice@example.com') })).data.state.participant.code, 'G01');
    await call('b', 'POST', '/api/login/google', { credential: fakeGoogleToken('bob@example.com') });

    const detail = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data;
    assert.deepEqual(detail.participants.map(p => [p.code, p.google_email]), [['G01', 'alice@example.com'], ['G02', 'bob@example.com']]);

    for (const bad of [
      fakeGoogleToken('eve@example.com').replace(/\.[^.]+$/, '.AAAA'),
      fakeGoogleToken('eve@example.com', { aud: 'other-app' }),
      fakeGoogleToken('eve@example.com', { exp: 1 }),
      fakeGoogleToken('eve@example.com', { email_verified: false }),
      fakeGoogleToken('boss@test.local', { iss: 'https://evil.example' }),
    ]) assert.equal((await call('e', 'POST', '/api/login/google', { credential: bad })).status, 401);

    await call('op', 'POST', `/api/operator/experiments/${id}/assign`, {});
    assert.equal((await call('op', 'POST', `/api/operator/experiments/${id}/start`, {})).status, 200);
    assert.equal((await call('c', 'POST', '/api/login/google', { credential: fakeGoogleToken('carol@example.com') })).status, 403, 'no new sign-ups after start');
    assert.equal((await call('a3', 'POST', '/api/login/google', { credential: fakeGoogleToken('alice@example.com') })).status, 200);
  } finally {
    app.close();
  }
});

test('sign-in is unavailable until google is configured', async () => {
  const { app, call } = await start({});
  try {
    const config = (await call('x', 'GET', '/api/config')).data;
    assert.deepEqual(config, { googleClientId: null, operatorsConfigured: false });
    assert.equal((await call('x', 'POST', '/api/login/google', { credential: 'x' })).status, 503);
  } finally {
    app.close();
  }
});

test('open recruitment: start assigns late sign-ups and scales stock to each mart', async () => {
  const { app, call } = await start();
  try {
    await call('op', 'POST', '/api/login/google', { credential: fakeGoogleToken('boss@test.local'), as: 'operator' });
    const [experiment] = (await call('op', 'GET', '/api/operator/experiments')).data;
    await call('op', 'PUT', `/api/operator/experiments/${experiment.id}/config`, { mode: 'shared' });
    for (let index = 1; index <= 41; index++) {
      assert.equal((await call('s', 'POST', '/api/login/google', { credential: fakeGoogleToken(`user${index}@example.com`) })).status, 200);
    }
    const started = await call('op', 'POST', `/api/operator/experiments/${experiment.id}/start`, {});
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const marts = app.store.all('SELECT m.id, COUNT(p.id) AS n FROM marts m LEFT JOIN participants p ON p.mart_id = m.id WHERE m.experiment_id = ? GROUP BY m.id', experiment.id);
    assert.deepEqual(marts.map(m => m.n).sort(), [20, 21], 'all 41 were assigned without a separate assign step');
    for (const mart of marts) {
      const rows = app.store.all('SELECT l.received, p.quantity FROM lots l JOIN lot_plans p ON p.id = l.plan_id WHERE l.mart_id = ? AND l.period = 1', mart.id);
      for (const row of rows) assert.equal(row.received, Math.max(1, Math.round(row.quantity * mart.n / 8)));
    }
  } finally {
    app.close();
  }
});
