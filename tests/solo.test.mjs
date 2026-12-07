import assert from 'node:assert/strict';
import test from 'node:test';
import { exportCsv } from '../server/analysis.ts';
import { createApp } from '../server/app.ts';
import { syncSchedules } from '../server/schedule.ts';
import { expireInactiveShops, INACTIVITY_MS, nextInactivityAt, simulatePendingCompletions, tickClock } from '../server/solo.ts';
import { fakeGoogleOptions, fakeGoogleToken } from '../scripts/fakeGoogle.ts';

async function start() {
  const app = createApp({ dbFile: ':memory:', seedExample: true, ...fakeGoogleOptions() });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const jars = new Map();
  async function call(who, method, path, body) {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    // 브라우저처럼 이름별로 쿠키를 모읍니다(운영자·참가자 쿠키를 함께 가질 수 있음).
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(';');
      const name = pair.split('=')[0];
      const kept = (jars.get(who) ?? '').split('; ').filter(item => item && !item.startsWith(name + '='));
      jars.set(who, [...kept, pair].join('; '));
    }
    return { status: response.status, data: await response.json() };
  }
  await call('op', 'POST', '/api/login/google', { credential: fakeGoogleToken('operator@test.local'), as: 'operator' });
  const [{ id }] = (await call('op', 'GET', '/api/operator/experiments')).data;
  return { app, call, id };
}

test('personal mode: each participant gets an own mart, clock, virtual shoppers and can speed up or skip days', async () => {
  const { app, call, id } = await start();
  try {
    const detail = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data;
    assert.equal(detail.config.mode, 'solo', 'new experiments run in personal mode');
    await call('a', 'POST', '/api/login/google', { credential: fakeGoogleToken('a@example.com') });
    assert.equal((await call('a', 'POST', '/api/clock', { action: 'start' })).status, 409, 'cannot start before the window opens');

    // 운영자가 기간을 엽니다(참가자 0명이어도 됨).
    assert.equal((await call('op', 'POST', `/api/operator/experiments/${id}/start`, {})).status, 200);
    const me = (await call('a', 'POST', '/api/clock', { action: 'start' })).data;
    assert.equal(me.experiment.period, 1);
    assert.equal(me.experiment.day, 1);
    assert.equal(me.experiment.status, 'running');
    assert.ok(me.mart, 'has a personal mart');
    // 기간 중에도 새로 참여할 수 있어요.
    const late = await call('b', 'POST', '/api/login/google', { credential: fakeGoogleToken('b@example.com') });
    assert.equal(late.status, 200);
    const b = (await call('b', 'POST', '/api/clock', { action: 'start' })).data;
    assert.notEqual(b.mart.id, me.mart.id, 'stock is not shared');
    const groups = app.store.all('SELECT m.group_code FROM personal_marts p JOIN marts m ON m.id = p.mart_id ORDER BY m.group_code').map(row => row.group_code);
    assert.deepEqual(groups, ['A', 'B'], 'the second person goes to the emptier group');
    await call('c', 'POST', '/api/login/google', { credential: fakeGoogleToken('c@example.com') });
    const c = (await call('c', 'POST', '/api/clock', { action: 'start' })).data;
    const assignments = [me, b, c].map(state => app.store.get('SELECT group_code FROM marts WHERE id = ?', state.mart.id).group_code);
    assert.deepEqual(assignments, ['A', 'B', 'A'], 'ties start with A, then the smaller group receives the next participant');

    // 쇼핑: 개인 재고에서 산다.
    await call('a', 'POST', '/api/visit', {});
    const catalog = (await call('a', 'GET', '/api/catalog')).data;
    const product = catalog.products.find(item => item.lots.some(lot => lot.available > 0));
    const lot = product.lots.find(item => item.available > 0);
    assert.equal((await call('a', 'POST', '/api/cart', { lotId: lot.id, delta: 1 })).status, 200);
    const paid = await call('a', 'POST', '/api/checkout', { idempotencyKey: 'solo-checkout-0001' });
    assert.equal(paid.status, 200, JSON.stringify(paid.data));

    // 속도 바꾸기, 넘기기
    assert.equal((await call('a', 'POST', '/api/clock', { action: 'speed', speed: 3 })).status, 400);
    assert.equal((await call('a', 'POST', '/api/clock', { action: 'speed', speed: 4 })).data.solo.speed, 4);
    const skipped = (await call('a', 'POST', '/api/clock', { action: 'skip' })).data;
    assert.equal(skipped.experiment.day, 2);
    assert.ok(app.store.get('SELECT COUNT(*) AS n FROM bot_sales WHERE mart_id = ?', me.mart.id).n > 0, 'virtual shoppers bought something at close');

    // 시간이 흐르면 하루가 저절로 넘어간다(브라우저가 닫혀 있던 시간은 30초까지만 셈).
    const pid = app.store.get("SELECT participant_id FROM google_accounts WHERE email = 'a@example.com'").participant_id;
    const clock = app.store.get('SELECT * FROM participant_clocks WHERE participant_id = ?', pid);
    const dayMs = 5 * 60_000; // 기본 하루 5분
    app.store.run('UPDATE participant_clocks SET elapsed_ms = ? WHERE participant_id = ?', dayMs - 1000, pid);
    tickClock(app.store, pid, clock.last_tick_at + 10 * 60_000); // 10분 비움 → 30초×4배 = 2분 흐름
    assert.equal(app.store.get('SELECT day FROM participant_clocks WHERE participant_id = ?', pid).day, 3);

    // 기간 끝까지 넘기고 2기간 시작
    for (let day = 3; day <= 7; day++) await call('a', 'POST', '/api/clock', { action: 'skip' });
    const between = (await call('a', 'GET', '/api/me')).data;
    assert.equal(between.experiment.status, 'intermission');
    const second = (await call('a', 'POST', '/api/clock', { action: 'next-period' })).data;
    assert.equal(second.experiment.period, 2);
    assert.equal(second.budget.left, second.budget.total, 'budget resets in period 2');
    assert.notEqual(second.policy, me.policy, 'the incentive switches (crossover)');

    // 운영자: 진행 현황, 기간 연장·단축
    const dash = (await call('op', 'GET', `/api/operator/experiments/${id}/dashboard`)).data;
    assert.equal(dash.progress.length, 3);
    const end = new Date(Date.now() + 3600_000).toISOString();
    assert.equal((await call('op', 'PUT', `/api/operator/experiments/${id}/schedule`, { startAt: new Date().toISOString(), endAt: end })).status, 200);
    const shorter = new Date(Date.now() + 1000).toISOString();
    assert.equal((await call('op', 'PUT', `/api/operator/experiments/${id}/schedule`, { startAt: end, endAt: shorter })).status, 200, 'end can be moved while running');
    const endAt = Date.parse(shorter);
    app.store.run('UPDATE participant_clocks SET last_tick_at = ? WHERE participant_id = ?', endAt - INACTIVITY_MS, b.participant.id);
    app.store.run('UPDATE participant_clocks SET last_tick_at = ? WHERE participant_id = ?', endAt - INACTIVITY_MS + 1, c.participant.id);
    syncSchedules(app.store, endAt + 5000);
    assert.equal(app.store.get('SELECT status FROM experiments WHERE id = ?', id).status, 'completed');
    assert.ok(app.store.all('SELECT status FROM participant_clocks').every(row => row.status === 'completed'), 'everyone is stopped at the end');
    const reasons = app.store.all('SELECT participant_id, reason FROM participant_stops');
    assert.equal(reasons.find(row => row.participant_id === b.participant.id).reason, 'inactivity');
    assert.equal(reasons.find(row => row.participant_id === c.participant.id).reason, 'experiment_ended');
    const completed = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data.funnel;
    assert.equal(completed.finished, 1);
    assert.equal(completed.stopped, 2);
    const lateLogin = await call('d', 'POST', '/api/login/google', { credential: fakeGoogleToken('d@example.com') });
    assert.equal(lateLogin.data.state, null, 'a newcomer after the end gets no experiment');
    assert.deepEqual(lateLogin.data.experiments, []);
    assert.equal((await call('d', 'POST', '/api/enter', { experimentId: id })).status, 404);

    const results = (await call('op', 'GET', `/api/operator/experiments/${id}/results`)).data;
    const groupOfA = app.store.get('SELECT m.group_code FROM marts m WHERE m.id = ?', me.mart.id).group_code;
    const cell = results.cells.find(item => item.group === groupOfA && item.period === 1);
    assert.equal(cell.orders, 1, 'personal-mart orders roll up to their group');
    assert.equal(results.cells.length, 4, 'two groups × two periods, not one cell per person');
    const csv = await fetch(`http://127.0.0.1:${app.server.address().port}/api/operator/experiments/${id}/export/orders`, { headers: { cookie: '' } });
    assert.ok(csv.status === 401);
  } finally {
    app.close();
  }
});

test('the operator can try the participant screen with a test participant that is left out of results', async () => {
  const { app, call, id } = await start();
  try {
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
    // 운영자 쿠키로 미리보기를 열면 같은 브라우저에 참가자 쿠키가 생깁니다.
    const preview = await call('op', 'POST', `/api/operator/experiments/${id}/preview`, {});
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    const me = (await call('op', 'POST', '/api/clock', { action: 'start' })).data;
    assert.equal(me.preview, true);
    assert.match(me.participant.code, /^T/);
    const visit = await call('op', 'POST', '/api/visit', {});
    assert.equal(visit.status, 200, JSON.stringify(visit.data));
    const catalogResponse = await call('op', 'GET', '/api/catalog');
    assert.equal(catalogResponse.status, 200, JSON.stringify(catalogResponse.data));
    const catalog = catalogResponse.data;
    const lot = catalog.products.flatMap(item => item.lots).find(item => item.available > 0);
    await call('op', 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
    assert.equal((await call('op', 'POST', '/api/checkout', { idempotencyKey: 'preview-checkout-01' })).status, 200);
    // 다시 누르면 새 기기처럼 새 테스트 참가자가 됩니다.
    await call('op', 'POST', `/api/operator/experiments/${id}/preview`, {});
    const fresh = (await call('op', 'GET', '/api/me')).data;
    assert.notEqual(fresh.participant.code, me.participant.code, 'a new test participant each time');
    assert.match(fresh.participant.code, /^T/);

    // 실제 참가자는 테스트 참가자와 상관없이 그룹이 정해지고, 결과에는 실제 참가자만 남습니다.
    await call('real', 'POST', '/api/login/google', { credential: fakeGoogleToken('real@example.com') });
    await call('real', 'POST', '/api/clock', { action: 'start' });
    const results = (await call('op', 'GET', `/api/operator/experiments/${id}/results`)).data;
    assert.equal(results.cells.reduce((sum, cell) => sum + cell.orders, 0), 0, 'test orders are excluded');
    assert.equal(results.participants.length, 2, 'one real participant × two periods');
    const list = (await call('op', 'GET', '/api/operator/experiments')).data;
    assert.equal(list.find(item => item.id === id).participants, 1);
  } finally {
    app.close();
  }
});


test('an inactive private shop counts as completed without a participant request and keeps its records', async () => {
  const { app, call, id } = await start();
  try {
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
    const login = await call('a', 'POST', '/api/login/google', { credential: fakeGoogleToken('idle@example.com') });
    const pid = login.data.state.participant.id;
    const started = await call('a', 'POST', '/api/clock', { action: 'start' });
    const martId = started.data.mart.id;
    await call('a', 'POST', '/api/visit', {});
    const catalog = (await call('a', 'GET', '/api/catalog')).data;
    const lot = catalog.products.flatMap(p => p.lots).find(lot => lot.available > 1);
    await call('a', 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
    const payment = await call('a', 'POST', '/api/checkout', { idempotencyKey: 'inactive-purchase-0001' });
    assert.equal(payment.status, 200);
    await call('a', 'POST', '/api/cart', { lotId: lot.id, delta: 1 });

    const force = `/api/operator/experiments/${id}/participants/${pid}/force-complete`;
    assert.equal((await call('op', 'POST', force, {})).status, 409);

    const last = app.store.get('SELECT last_tick_at FROM participant_clocks WHERE participant_id = ?', pid).last_tick_at;
    assert.equal(nextInactivityAt(app.store), last + INACTIVITY_MS);
    assert.deepEqual(expireInactiveShops(app.store, last + INACTIVITY_MS - 1), []);
    assert.deepEqual(expireInactiveShops(app.store, last + INACTIVITY_MS + 1), [id]);
    assert.deepEqual(expireInactiveShops(app.store, last + INACTIVITY_MS + 2), []);
    assert.equal(nextInactivityAt(app.store), undefined);
    assert.equal(app.store.get('SELECT finished_at FROM participant_clocks WHERE participant_id = ?', pid).finished_at, new Date(last + INACTIVITY_MS).toISOString());
    assert.equal(app.store.get('SELECT COUNT(*) AS n FROM cart_items WHERE participant_id = ?', pid).n, 0);
    assert.equal(app.store.get("SELECT COUNT(*) AS n FROM lots WHERE mart_id = ? AND status IN ('active', 'scheduled')", martId).n, 0);
    assert.equal((await call('a', 'GET', '/api/orders')).data.length, 1);
    const returned = (await call('a', 'GET', '/api/me')).data;
    assert.equal(returned.experiment.status, 'completed');
    assert.equal(returned.experiment.day, 1);
    assert.equal(returned.solo.stopReason, 'inactivity');
    const detail = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data;
    assert.equal(detail.funnel.stopped, 0);
    assert.equal(detail.funnel.finished, 1);
    const automatic = (await call('op', 'GET', `/api/operator/experiments/${id}/dashboard`)).data;
    assert.equal(automatic.progress[0].forced_at, null);
    assert.equal(app.store.get("SELECT COUNT(*) AS n FROM events WHERE experiment_id = ? AND type = 'solo_auto_completed'", id).n, 1);

    assert.equal((await call('a', 'POST', force, {})).status, 401);
    assert.equal((await call('op', 'POST', force.replace(`experiments/${id}/`, `experiments/${id + 1}/`), {})).status, 404);
    const completed = await call('op', 'POST', force, {});
    assert.equal(completed.status, 200);
    assert.equal(completed.data.changed, true);
    assert.deepEqual((await call('op', 'POST', force, {})).data, { ...completed.data, changed: false });
    const dashboard = (await call('op', 'GET', `/api/operator/experiments/${id}/dashboard`)).data;
    assert.equal(dashboard.funnel.finished, 1);
    assert.equal(dashboard.funnel.stopped, 0);
    const [progress] = dashboard.progress;
    assert.equal(progress.forced_at, completed.data.completedAt);
    assert.equal(progress.stop_reason, 'inactivity');
    assert.equal(progress.day, 1);
    assert.equal(progress.orders, 1);
    assert.equal(progress.simulated_days, 14);
    assert.equal(app.store.get('SELECT COUNT(*) AS n FROM visits WHERE participant_id = ?', pid).n, 1);
    assert.equal(app.store.get("SELECT COUNT(*) AS n FROM events WHERE experiment_id = ? AND type = 'solo_force_completed'", id).n, 1);
    assert.deepEqual(simulatePendingCompletions(app.store), []);

    const periods = app.store.all('SELECT DISTINCT period FROM lots WHERE mart_id = ? ORDER BY period', martId);
    assert.deepEqual(periods.map(row => row.period), [1, 2]);
    const unreconciled = app.store.get(`SELECT COUNT(*) AS n FROM lots l WHERE l.mart_id = ?
      AND l.received <> l.on_hand + COALESCE((SELECT SUM(o.quantity) FROM order_lines o WHERE o.lot_id = l.id), 0)
        + COALESCE((SELECT SUM(b.quantity) FROM bot_sales b WHERE b.lot_id = l.id), 0)
        + COALESCE((SELECT SUM(w.quantity) FROM waste w WHERE w.lot_id = l.id), 0)`, martId);
    assert.equal(unreconciled.n, 0, 'each lot reconciles after restoring the interrupted day');
    assert.ok(app.store.get('SELECT COUNT(*) AS n FROM point_plans WHERE mart_id = ? AND period = 2', martId).n > 0);
    const report = (await call('op', 'GET', `/api/operator/experiments/${id}/results`)).data;
    assert.equal(report.cells.reduce((sum, cell) => sum + cell.projectedDays, 0), 14);
    assert.equal(report.cells.reduce((sum, cell) => sum + cell.orders, 0), 1);
    assert.equal(report.cells.reduce((sum, cell) => sum + cell.wasteUnits, 0), progress.waste);
    assert.ok(report.cells.some(cell => cell.virtualUnits > 0));
    assert.ok(report.cells.some(cell => cell.profitWithVirtualSales !== cell.profitExcludingRemaining));
    const daily = exportCsv(app.store, id, 'daily').trim().split('\r\n');
    assert.equal(daily.length, 15);
    assert.match(daily[0], /virtual_units,virtual_sales,virtual_point_value,simulated$/);
    assert.ok(daily.slice(1).every(line => line.endsWith(',1')));
    assert.match(exportCsv(app.store, id, 'lots'), /virtual_sold,simulated_waste/);
    assert.match(exportCsv(app.store, id, 'survey'), /simulated_from_period,simulated_from_day,simulated_days/);
  } finally {
    app.close();
  }
});

test('automatic completion between periods simulates only the next period', async () => {
  const { app, call, id } = await start();
  try {
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
    await call('a', 'POST', '/api/login/google', { credential: fakeGoogleToken('between@example.com') });
    const state = (await call('a', 'POST', '/api/clock', { action: 'start' })).data;
    for (let day = 1; day <= state.experiment.daysPerPeriod; day++) await call('a', 'POST', '/api/clock', { action: 'skip' });
    const clock = app.store.get('SELECT * FROM participant_clocks WHERE participant_id = ?', state.participant.id);
    assert.equal(clock.status, 'intermission');
    const lotsBefore = app.store.all('SELECT * FROM lots WHERE mart_id = ? AND period = 1 ORDER BY id', state.mart.id);
    const wasteBefore = app.store.all('SELECT * FROM waste WHERE mart_id = ? AND period = 1 ORDER BY id', state.mart.id);
    expireInactiveShops(app.store, clock.last_tick_at + INACTIVITY_MS);
    assert.deepEqual(simulatePendingCompletions(app.store), [id]);
    assert.deepEqual(simulatePendingCompletions(app.store), []);
    const sim = app.store.get('SELECT first_period, first_day, days FROM participant_completion_simulations WHERE participant_id = ?', state.participant.id);
    assert.deepEqual({ ...sim }, { first_period: 2, first_day: 1, days: state.experiment.daysPerPeriod });
    assert.deepEqual(app.store.all('SELECT * FROM lots WHERE mart_id = ? AND period = 1 ORDER BY id', state.mart.id), lotsBefore);
    assert.deepEqual(app.store.all('SELECT * FROM waste WHERE mart_id = ? AND period = 1 ORDER BY id', state.mart.id), wasteBefore);
    assert.equal((await call('op', 'GET', '/api/operator/events/verify')).data.ok, true);
  } finally {
    app.close();
  }
});
