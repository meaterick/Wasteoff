import { createApp } from '../server/app.ts';
import { fakeGoogleOptions, fakeGoogleToken } from '../scripts/fakeGoogle.ts';

export async function startServer() {
  const app = createApp({ dbFile: ':memory:', ...fakeGoogleOptions(), seedExample: true });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const jars = new Map();

  async function request(who, method, path, body) {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) jars.set(who, setCookie.split(';')[0]);
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }

  async function ok(who, method, path, body) {
    const result = await request(who, method, path, body);
    if (result.status >= 400) throw new Error(`${method} ${path} -> ${result.status} ${JSON.stringify(result.data)}`);
    return result.data;
  }

  await ok('operator', 'POST', '/api/login/google', { credential: fakeGoogleToken('operator@test.local') });
  const [experiment] = await ok('operator', 'GET', '/api/operator/experiments');
  const id = experiment.id;
  // 이 도우미의 테스트는 같은 마트 참가자가 재고·날짜를 공유하는 방식을 검증합니다.
  await ok('operator', 'PUT', `/api/operator/experiments/${id}/config`, { mode: 'shared' });
  // 예시 실험에 참가자 16명이 구글 로그인으로 등록합니다(G01…G16).
  for (let index = 1; index <= 16; index++) await ok('signup', 'POST', '/api/login/google', { credential: fakeGoogleToken(`p${index}@test.local`) });
  jars.delete('signup');

  return {
    app, base, id, request, ok,
    detail: () => ok('operator', 'GET', `/api/operator/experiments/${id}`),
    results: () => ok('operator', 'GET', `/api/operator/experiments/${id}/results`),
    advance: () => ok('operator', 'POST', `/api/operator/experiments/${id}/advance`, {}),
    async begin() {
      await ok('operator', 'POST', `/api/operator/experiments/${id}/assign`, {});
      await ok('operator', 'POST', `/api/operator/experiments/${id}/start`, {});
      return (await ok('operator', 'GET', `/api/operator/experiments/${id}`)).participants;
    },
    async enter(participant) {
      await ok(participant.code, 'POST', '/api/login/google', { credential: fakeGoogleToken(participant.google_email) });
      await ok(participant.code, 'POST', '/api/visit', {});
      return participant.code;
    },
    async catalog(who) {
      return ok(who, 'GET', '/api/catalog');
    },
    /** 참가자 쿠키로 실시간 스트림(SSE)을 열고, 조건에 맞는 이벤트를 기다립니다. */
    async listen(who) {
      const controller = new AbortController();
      const response = await fetch(base + '/api/stream', { headers: { cookie: jars.get(who) ?? '' }, signal: controller.signal });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const events = [];
      let buffer = '';
      const pump = (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let index;
            while ((index = buffer.indexOf('\n\n')) >= 0) {
              const block = buffer.slice(0, index);
              buffer = buffer.slice(index + 2);
              const event = /^event: (.+)$/m.exec(block)?.[1];
              const data = /^data: (.+)$/m.exec(block)?.[1];
              if (event && data) events.push({ event, data: JSON.parse(data) });
            }
          }
        } catch { /* closed */ }
      })();
      return {
        async next(predicate, timeout = 3000) {
          const started = Date.now();
          while (Date.now() - started < timeout) {
            const index = events.findIndex(predicate);
            if (index >= 0) return events.splice(index, 1)[0];
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          throw new Error('stream event timeout');
        },
        close() { controller.abort(); return pump; },
      };
    },
    close: () => app.close(),
  };
}

export function lotOf(catalog, sku, index = 0) {
  return catalog.products.find(product => product.sku === sku).lots[index];
}

let keyCounter = 0;
export function key(prefix = 'key') {
  keyCounter++;
  return `${prefix}-${Date.now()}-${keyCounter}`.replace(/[^A-Za-z0-9_-]/g, '');
}
