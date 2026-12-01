import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.ts';
import { syncSchedules } from '../server/schedule.ts';
import { fakeGoogleOptions, fakeGoogleToken } from '../scripts/fakeGoogle.ts';

test('a scheduled experiment starts, advances day by day, switches period and ends on its own', async () => {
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
  try {
    await call('op', 'POST', '/api/login/google', { credential: fakeGoogleToken('operator@test.local'), as: 'operator' });
    const { id } = (await call('op', 'POST', '/api/operator/experiments', { name: '예약 실험', kind: 'main' })).data;
    await call('op', 'PUT', `/api/operator/experiments/${id}/config`, { mode: 'shared' });
    for (let index = 1; index <= 6; index++) await call(`p${index}`, 'POST', '/api/login/google', { credential: fakeGoogleToken(`s${index}@example.com`), experimentId: id });

    const start = Date.now() + 60 * 60_000;
    const end = start + 14 * 60 * 60_000; // 가상일 하나 = 1시간
    assert.equal((await call('op', 'PUT', `/api/operator/experiments/${id}/schedule`, { startAt: new Date(start).toISOString(), endAt: new Date(start - 1).toISOString() })).status, 400);
    const set = await call('op', 'PUT', `/api/operator/experiments/${id}/schedule`, { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() });
    assert.equal(set.status, 200, JSON.stringify(set.data));
    const detail = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data;
    assert.equal(detail.schedule.minutesPerDay, 60);
    assert.equal(detail.experiment.status, 'setup');
    assert.equal((await call('p1', 'GET', '/api/me')).data.experiment.nextChangeAt, new Date(start).toISOString());

    const status = () => app.store.get('SELECT status, period, day FROM experiments WHERE id = ?', id);
    syncSchedules(app.store, start + 1000);
    assert.deepEqual({ ...status() }, { status: 'running', period: 1, day: 1 }, 'started at the start time, assigning everyone');
    assert.equal(app.store.get('SELECT COUNT(*) AS n FROM participants WHERE experiment_id = ? AND mart_id IS NULL', id).n, 0);
    syncSchedules(app.store, start + 3.5 * 3600_000);
    assert.deepEqual({ ...status() }, { status: 'running', period: 1, day: 4 });
    syncSchedules(app.store, start + 7 * 3600_000 + 1000);
    assert.deepEqual({ ...status() }, { status: 'running', period: 2, day: 1 }, 'period 2 starts right after period 1');
    syncSchedules(app.store, end + 1000);
    assert.equal(status().status, 'completed');
    const days = app.store.get("SELECT COUNT(DISTINCT period * 100 + day) AS n FROM events WHERE experiment_id = ? AND type = 'day_opened'", id);
    assert.equal(days.n, 14, 'every virtual day was opened once, with the same closing and waste steps as manual advance');
  } finally {
    app.close();
  }
});

test('a schedule that cannot start (nobody joined) records the reason instead of crashing', async () => {
  const app = createApp({ dbFile: ':memory:', seedExample: true, ...fakeGoogleOptions() });
  try {
    const [{ id }] = app.store.all('SELECT id FROM experiments');
    const row = app.store.get('SELECT config FROM experiments WHERE id = ?', id);
    app.store.run('UPDATE experiments SET config = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(row.config), mode: 'shared' }), id);
    app.store.run('INSERT INTO schedules (experiment_id, start_at, end_at, created_at) VALUES (?, ?, ?, ?)', id, new Date(Date.now() - 1000).toISOString(), new Date(Date.now() + 3600_000).toISOString(), new Date().toISOString());
    syncSchedules(app.store);
    assert.match(app.store.get('SELECT last_error FROM schedules WHERE experiment_id = ?', id).last_error, /참가자/);
    assert.equal(app.store.get('SELECT status FROM experiments WHERE id = ?', id).status, 'setup');
  } finally {
    app.close();
  }
});
