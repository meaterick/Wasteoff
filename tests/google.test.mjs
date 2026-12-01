import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { createApp } from '../server/app.ts';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function token(claims, kid = 'k1') {
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const body = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600, email_verified: true, ...claims });
  return `${head}.${body}.${sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url')}`;
}

async function start() {
  const app = createApp({ dbFile: ':memory:', operatorPassword: 'op', seedExample: true, googleClientId: CLIENT_ID, googleKeys: async () => ({ keys: [jwk], maxAgeSeconds: 60 }) });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const jars = new Map();
  async function call(who, method, path, body) {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) jars.set(who, setCookie.split(';')[0]);
    return { status: response.status, data: await response.json() };
  }
  await call('op', 'POST', '/api/operator/login', { password: 'op' });
  const [experiment] = (await call('op', 'GET', '/api/operator/experiments')).data;
  return { app, call, id: experiment.id };
}

test('google login registers a participant once, then only lets known accounts in after start', async () => {
  const { app, call, id } = await start();
  try {
    assert.equal((await call('x', 'GET', '/api/config')).data.googleClientId, CLIENT_ID);

    const first = await call('a', 'POST', '/api/login/google', { credential: token({ sub: 'alice', email: 'alice@example.com' }) });
    assert.equal(first.status, 200);
    assert.equal(first.data.participant.code, 'G01');
    const again = await call('a2', 'POST', '/api/login/google', { credential: token({ sub: 'alice', email: 'alice@example.com' }) });
    assert.equal(again.data.participant.code, 'G01');
    assert.equal((await call('a2', 'GET', '/api/me')).status, 200);

    const detail = (await call('op', 'GET', `/api/operator/experiments/${id}`)).data;
    assert.equal(detail.participants.length, 17);
    assert.equal(detail.participants.find(p => p.code === 'G01').google_email, 'alice@example.com');

    // 위조·다른 앱용·만료 토큰은 거부
    const forged = token({ sub: 'eve', email: 'e@example.com' }).replace(/\.[^.]+$/, '.AAAA');
    assert.equal((await call('e', 'POST', '/api/login/google', { credential: forged })).status, 401);
    assert.equal((await call('e', 'POST', '/api/login/google', { credential: token({ sub: 'eve', email: 'e@example.com', aud: 'other' }) })).status, 401);
    assert.equal((await call('e', 'POST', '/api/login/google', { credential: token({ sub: 'eve', email: 'e@example.com', exp: 1 }) })).status, 401);
    assert.equal((await call('e', 'POST', '/api/login/google', { credential: token({ sub: 'eve', email: 'e@example.com', email_verified: false }) })).status, 401);

    await call('op', 'POST', `/api/operator/experiments/${id}/assign`, {});
    assert.equal((await call('op', 'POST', `/api/operator/experiments/${id}/start`, {})).status, 200);
    const late = await call('b', 'POST', '/api/login/google', { credential: token({ sub: 'bob', email: 'bob@example.com' }) });
    assert.equal(late.status, 403);
    assert.equal((await call('a3', 'POST', '/api/login/google', { credential: token({ sub: 'alice', email: 'alice@example.com' }) })).status, 200);

  } finally {
    app.close();
  }
});

test('google login is off without a client id', async () => {
  const app = createApp({ dbFile: ':memory:', operatorPassword: 'op', seedExample: true });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${app.server.address().port}`;
    assert.equal((await (await fetch(base + '/api/config')).json()).googleClientId, null);
    const response = await fetch(base + '/api/login/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"credential":"x"}' });
    assert.equal(response.status, 404);
  } finally {
    app.close();
  }
});
