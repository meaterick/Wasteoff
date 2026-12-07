import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.ts';
import { fakeGoogleToken, FAKE_GOOGLE_CLIENT_ID, fakeGoogleKeys } from '../scripts/fakeGoogle.ts';

const pre = { age: '20–24세', gender: '응답하지 않음', household: '1명', shopping: '주 1회', nearExpiryExperience: 3, pointsApp: '가끔 쓴다' };
const post = { manipulation: '임박 상품 할인', attractiveness: 5, influence: 4, attention: 3, intention: 6, wasteConcern: 5, preferred: '즉시 할인', comment: '재밌어요' };

async function start() {
  // 실제 배포처럼 참가자 구글 로그인은 꺼 둡니다(운영자만 로그인).
  const app = createApp({ dbFile: ':memory:', seedExample: true, googleClientId: FAKE_GOOGLE_CLIENT_ID, googleKeys: fakeGoogleKeys, operatorEmails: 'operator@test.local' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const jars = new Map();
  async function call(who, method, path, body) {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const name = pair.split('=')[0];
      jars.set(who, [...(jars.get(who) ?? '').split('; ').filter(item => item && !item.startsWith(name + '=')), pair].join('; '));
    }
    const text = await response.text();
    return { status: response.status, data: text ? JSON.parse(text) : undefined };
  }
  await call('op', 'POST', '/api/login/google', { credential: fakeGoogleToken('operator@test.local'), as: 'operator' });
  const [{ id }] = (await call('op', 'GET', '/api/operator/experiments')).data;
  return { app, call, id, jars };
}

test('participants join by link without logging in; only operators can log in', async () => {
  const { app, call, id, jars } = await start();
  try {
    assert.equal((await call('x', 'POST', '/api/login/google', { credential: fakeGoogleToken('someone@example.com') })).status, 403, 'no participant login');
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});

    const info = (await call('a', 'GET', `/api/public/experiments/${id}`)).data;
    assert.equal(info.id, id);
    assert.ok(info.survey.title);
    assert.equal(info.joinedAs, null);
    // 시작 전에는 아무것도 묻지 않고 바로 등록합니다.
    const joined = await call('a', 'POST', '/api/join', { experimentId: id });
    assert.equal(joined.status, 200, JSON.stringify(joined.data));
    assert.equal(joined.data.survey?.pre, false, JSON.stringify(joined.data.survey));
    const code = joined.data.participant.code;

    // 같은 기기(기기 쿠키 유지)로 다시 오면 같은 참가자로 이어서 들어가고, 동의·설문을 다시 묻지 않습니다.
    jars.set('a', jars.get('a').split('; ').filter(item => !item.startsWith('wo_participant=')).join('; '));
    assert.equal((await call('a', 'GET', `/api/public/experiments/${id}`)).data.joinedAs, code);
    const again = await call('a', 'POST', '/api/join', { experimentId: id });
    assert.equal(again.data.participant.code, code, 'same device resumes as the same participant');
    assert.equal(app.store.get('SELECT COUNT(*) AS n FROM participants WHERE experiment_id = ?', id).n, 1, 'no duplicate registration');

    // 다른 기기는 새 참가자입니다.
    assert.equal((await call('b', 'POST', '/api/join', { experimentId: id })).status, 200);

    // 장보기를 마치고 사후 설문 → 완료 코드
    await call('a', 'POST', '/api/clock', { action: 'start' });
    assert.equal((await call('a', 'POST', '/api/survey', { stage: 'post', answers: post })).status, 409, 'not before finishing');
    for (let day = 1; day <= 16; day++) {
      const state = (await call('a', 'GET', '/api/me')).data;
      if (state.experiment.status === 'intermission') await call('a', 'POST', '/api/clock', { action: 'next-period' });
      else if (state.experiment.status === 'running') await call('a', 'POST', '/api/clock', { action: 'skip' });
    }
    assert.equal((await call('a', 'POST', '/api/survey', { stage: 'post', answers: { ...post, attention: 9 } })).status, 400);
    const done = await call('a', 'POST', '/api/survey', { stage: 'post', answers: post });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.match(done.data.code, /^WO\d+-[0-9A-Z]{6}$/);
    assert.equal((await call('a', 'POST', '/api/survey', { stage: 'post', answers: post })).data.code, done.data.code, 'the code is stable');

    const detail = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data;
    assert.deepEqual({ ...detail.funnel }, { visited: 1, joined: 2, started: 1, finished: 1, stopped: 0, post: 1 });
    const csv = await fetch(`http://127.0.0.1:${app.server.address().port}/api/operator/experiments/${id}/export/survey`, { headers: { cookie: jars.get('op') } });
    const text = await csv.text();
    assert.equal(csv.status, 200);
    assert.match(text, /attention_ok/);
    assert.match(text, /manipulation_ok/);
  } finally {
    app.close();
  }
});

test('one device takes part in only one experiment', async () => {
  const { app, call, id } = await start();
  try {
    await call('op', 'POST', `/api/operator/experiments/${id}/start`, {});
    const other = (await call('op', 'POST', '/api/operator/experiments', { name: '포인트 실험', kind: 'main', design: 'points' })).data.id;
    await call('op', 'POST', `/api/operator/experiments/${other}/start`, {});
    assert.equal((await call('a', 'POST', '/api/join', { experimentId: id })).status, 200);
    const second = await call('a', 'POST', '/api/join', { experimentId: other });
    assert.equal(second.status, 409, 'cannot join a second experiment');
    assert.match(second.data.error, /다른 실험/);
    assert.equal((await call('a', 'POST', '/api/join', { experimentId: id })).status, 200, 'can still resume the first one');
  } finally {
    app.close();
  }
});
