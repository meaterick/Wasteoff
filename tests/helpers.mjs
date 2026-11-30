import { createApp } from '../server/app.ts';

export async function startServer() {
  const app = createApp({ dbFile: ':memory:', operatorPassword: 'operator-test', seedExample: true });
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

  await ok('operator', 'POST', '/api/operator/login', { password: 'operator-test' });
  const [experiment] = await ok('operator', 'GET', '/api/operator/experiments');
  const id = experiment.id;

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
      await ok(participant.code, 'POST', '/api/login', { code: participant.code, pin: participant.pin });
      await ok(participant.code, 'POST', '/api/visit', {});
      return participant.code;
    },
    async catalog(who) {
      return ok(who, 'GET', '/api/catalog');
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
