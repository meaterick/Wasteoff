// HTTP API, 실시간 재고 스트림(SSE), 정적 파일 제공
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { assumptions, checkedOn, sources } from '../shared/sources.ts';
import { analyze, exportCsv, exportNames, type ExportName } from './analysis.ts';
import { calibrate, listCalibrations } from './calibration.ts';
import { Store } from './db.ts';
import { appendEvent, verifyEvents } from './events.ts';
import {
  addParticipants, advanceDay, assignParticipants, createExampleExperiment, endExperiment, experimentDetail, removeParticipant, replaceDiscountRules,
  replaceLotPlans, replaceMissions, scaleStock, startExperiment, startNextPeriod, updateConfig, updateProduct,
} from './experiment.ts';
import { Router, cookie, numberParam, parseCookies, readJson, sendJson, type Request } from './http.ts';
import {
  HttpError, activeExperimentId, configOf, loadExperiment, martsOf, productsOf, virtualDate,
  type LotRow, type ParticipantRow,
} from './model.ts';
import { availability, catalogFor, checkout, enterStore, orderHistory, participantState, sweepCarts, updateCart } from './shop.ts';

export type AppOptions = {
  dbFile: string;
  operatorPassword?: string;
  staticDir?: string;
  seedExample?: boolean;
  log?: (message: string) => void;
  /** Cloudflare Tunnel 등 프록시 뒤에서 실행할 때 true: 접속자 IP와 HTTPS 여부를 프록시 헤더에서 읽습니다. */
  trustProxy?: boolean;
};

type Session = { role: 'participant' | 'operator'; participantId: number | null };
type Client = { res: ServerResponse; role: 'participant' | 'operator'; experimentId: number | null; martId: number | null; participantId: number | null };
type Avatar = { participantId: number; code: string; martId: number; x: number; z: number; yaw: number; at: number };

const SESSION_HOURS = 12;
const PARTICIPANT_COOKIE = 'wo_participant';
const OPERATOR_COOKIE = 'wo_operator';

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
};

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function passwordHash(password: string, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

function passwordMatches(password: string, stored: string) {
  const [salt, expected] = stored.split(':');
  const actual = scryptSync(password, salt, 32);
  const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && timingSafeEqual(actual, target);
}

export function createApp(options: AppOptions) {
  const log = options.log ?? (() => {});
  const store = new Store(options.dbFile);
  const router = new Router();
  const clients = new Set<Client>();
  const avatars = new Map<number, Avatar>();
  const pendingStock = new Map<number, ReturnType<typeof setTimeout>>();
  const loginAttempts = new Map<string, { count: number; since: number }>();
  let generatedPassword: string | undefined;

  // 운영자 비밀번호: 환경변수 > 저장된 해시 > 새로 생성(콘솔에 한 번 표시)
  if (options.operatorPassword) store.setMeta('operator_hash', passwordHash(options.operatorPassword));
  else if (!store.meta('operator_hash')) {
    generatedPassword = randomBytes(9).toString('base64url');
    store.setMeta('operator_hash', passwordHash(generatedPassword));
  }

  if (options.seedExample && !store.get('SELECT id FROM experiments LIMIT 1')) {
    const id = createExampleExperiment(store, { name: '예시 실험(본 실험)', kind: 'main', participants: 16, actor: 'system' });
    store.setMeta('active_experiment', String(id));
  }

  // ---------- 실시간 알림 ----------
  function send(client: Client, event: string, data: unknown) {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  function broadcastStock(martId: number) {
    if (pendingStock.has(martId)) return;
    pendingStock.set(martId, setTimeout(() => {
      pendingStock.delete(martId);
      const mart = store.get<{ id: number; experiment_id: number }>('SELECT id, experiment_id FROM marts WHERE id = ?', martId);
      if (!mart) return;
      const experiment = store.get<{ period: number }>('SELECT period FROM experiments WHERE id = ?', mart.experiment_id);
      const lots = availability(store, martId, experiment?.period ?? 0);
      for (const client of clients) {
        if (client.role === 'operator' ? client.experimentId === mart.experiment_id : client.martId === martId) send(client, 'stock', { martId, lots });
      }
    }, 60));
  }

  function broadcastExperiment(experimentId: number, event = 'day') {
    for (const client of clients) {
      if (client.experimentId === experimentId || (client.role === 'operator' && client.experimentId === null)) send(client, event, { experimentId });
    }
  }

  function broadcastAll(experimentId: number) {
    for (const mart of martsOf(store, experimentId)) broadcastStock(mart.id);
    broadcastExperiment(experimentId);
  }

  const timers = [
    setInterval(() => {
      for (const client of clients) client.res.write(': ping\n\n');
    }, 25_000),
    setInterval(() => {
      try {
        for (const martId of sweepCarts(store)) broadcastStock(martId);
      } catch (error) {
        log('장바구니 정리 실패: ' + String(error));
      }
    }, 30_000),
    setInterval(() => {
      const now = Date.now();
      const byMart = new Map<number, Avatar[]>();
      for (const [id, avatar] of avatars) {
        if (now - avatar.at > 15_000) { avatars.delete(id); continue; }
        if (!byMart.has(avatar.martId)) byMart.set(avatar.martId, []);
        byMart.get(avatar.martId)!.push(avatar);
      }
      for (const client of clients) {
        if (client.role !== 'participant' || client.martId === null) continue;
        const list = (byMart.get(client.martId) ?? []).filter(avatar => avatar.participantId !== client.participantId)
          .map(({ participantId, x, z, yaw }) => ({ id: participantId, x, z, yaw }));
        send(client, 'presence', list);
      }
    }, 400),
  ];
  for (const timer of timers) timer.unref();

  // ---------- 세션 ----------
  function sessionFrom(request: Request, name: string): Session | undefined {
    const token = request.cookies[name];
    if (!token) return undefined;
    const row = store.get<{ role: Session['role']; participant_id: number | null; expires_at: string }>(
      'SELECT role, participant_id, expires_at FROM sessions WHERE token_hash = ?', hashToken(token),
    );
    if (!row || row.expires_at < new Date().toISOString()) return undefined;
    return { role: row.role, participantId: row.participant_id };
  }

  function createSession(role: Session['role'], participantId: number | null) {
    const token = randomBytes(32).toString('base64url');
    const created = new Date();
    const expires = new Date(created.getTime() + SESSION_HOURS * 3600_000);
    store.run('DELETE FROM sessions WHERE expires_at < ?', created.toISOString());
    store.run('INSERT INTO sessions (token_hash, role, participant_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      hashToken(token), role, participantId, created.toISOString(), expires.toISOString());
    return token;
  }

  function operator(request: Request) {
    const session = sessionFrom(request, OPERATOR_COOKIE);
    if (session?.role !== 'operator') throw new HttpError(401, '운영자 로그인이 필요해요.');
    return 'operator';
  }

  function participant(request: Request) {
    const session = sessionFrom(request, PARTICIPANT_COOKIE);
    if (session?.role !== 'participant' || !session.participantId) throw new HttpError(401, '참가자 로그인이 필요해요.');
    return session.participantId;
  }

  // 실패한 로그인만 셉니다. 실험실처럼 여러 참가자가 한 공용 IP를 쓰는 경우에도 정상 로그인은 막지 않고,
  // 같은 코드에 대한 PIN 대입(5분에 8회 실패)과 한 IP의 대량 실패(5분에 60회)만 막습니다.
  function blocked(keys: string[]) {
    const now = Date.now();
    return keys.some(key => {
      const entry = loginAttempts.get(key);
      if (!entry || now - entry.since > 5 * 60_000) return false;
      return entry.count >= (key.endsWith('|*') ? 60 : 8);
    });
  }
  function recordFailure(keys: string[]) {
    const now = Date.now();
    for (const key of keys) {
      const entry = loginAttempts.get(key);
      if (!entry || now - entry.since > 5 * 60_000) loginAttempts.set(key, { count: 1, since: now });
      else entry.count++;
    }
  }
  function clientIp(request: Request) {
    if (options.trustProxy) {
      const forwarded = request.req.headers['cf-connecting-ip'] ?? request.req.headers['x-forwarded-for'];
      const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
      if (value) return value.split(',')[0].trim();
    }
    return request.req.socket.remoteAddress ?? 'unknown';
  }
  function secure(request: Request) {
    return !!options.trustProxy && String(request.req.headers['x-forwarded-proto'] ?? '').includes('https');
  }
  function throttleKeys(request: Request, subject: string) {
    const ip = clientIp(request);
    return [`${ip}|${subject}`, `${ip}|*`];
  }

  // ---------- 공개 ----------
  router.add('GET', '/api/health', () => ({ ok: true }));
  router.add('GET', '/api/sources', () => ({ checkedOn, sources, assumptions }));

  // ---------- 참가자 ----------
  router.add('POST', '/api/login', request => {
    const code = String(request.body.code ?? '').trim().toUpperCase();
    const pin = String(request.body.pin ?? '').trim();
    const keys = throttleKeys(request, 'participant:' + code);
    if (blocked(keys)) throw new HttpError(429, '로그인 시도가 너무 많아요. 5분 뒤에 다시 시도해 주세요.');
    const experimentId = activeExperimentId(store);
    if (!experimentId) throw new HttpError(409, '진행할 실험이 아직 정해지지 않았어요.');
    const found = store.get<ParticipantRow>('SELECT * FROM participants WHERE experiment_id = ? AND code = ?', experimentId, code);
    const ok = !!found && found.pin.length === pin.length && timingSafeEqual(Buffer.from(found.pin), Buffer.from(pin));
    if (!found || !ok) {
      recordFailure(keys);
      throw new HttpError(401, '참가자 코드와 PIN을 확인해 주세요.');
    }
    const token = createSession('participant', found.id);
    appendEvent(store, { experimentId, actor: `participant:${found.code}`, type: 'login', payload: {} });
    sendJson(request.res, 200, participantState(store, found.id), { 'set-cookie': cookie(PARTICIPANT_COOKIE, token, SESSION_HOURS * 3600, secure(request)) });
    return undefined;
  });
  router.add('POST', '/api/logout', request => {
    const token = request.cookies[PARTICIPANT_COOKIE];
    if (token) store.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    sendJson(request.res, 200, { ok: true }, { 'set-cookie': cookie(PARTICIPANT_COOKIE, '', 0, secure(request)) });
    return undefined;
  });
  router.add('GET', '/api/session', request => {
    const session = sessionFrom(request, PARTICIPANT_COOKIE);
    return { loggedIn: session?.role === 'participant' && !!session.participantId };
  });
  router.add('GET', '/api/me', request => participantState(store, participant(request)));
  router.add('GET', '/api/catalog', request => catalogFor(store, participant(request)));
  router.add('GET', '/api/orders', request => orderHistory(store, participant(request)));
  router.add('POST', '/api/visit', request => {
    const id = participant(request);
    const result = enterStore(store, id);
    const martId = store.get<{ mart_id: number }>('SELECT mart_id FROM participants WHERE id = ?', id)!.mart_id;
    const experimentId = store.get<{ experiment_id: number }>('SELECT experiment_id FROM participants WHERE id = ?', id)!.experiment_id;
    if (result.firstVisit) broadcastExperiment(experimentId, 'activity');
    broadcastStock(martId);
    return { ...result, state: participantState(store, id) };
  });
  router.add('POST', '/api/cart', request => {
    const id = participant(request);
    const result = updateCart(store, id, Number(request.body.lotId), Number(request.body.delta));
    broadcastStock(result.martId);
    return { quantity: result.quantity, state: participantState(store, id) };
  });
  router.add('POST', '/api/checkout', request => {
    const id = participant(request);
    const result = checkout(store, id, request.body);
    broadcastStock(result.martId);
    const experimentId = store.get<{ experiment_id: number }>('SELECT experiment_id FROM participants WHERE id = ?', id)!.experiment_id;
    broadcastExperiment(experimentId, 'activity');
    return { receipt: result.receipt, duplicate: result.duplicate, state: participantState(store, id) };
  });
  router.add('POST', '/api/presence', request => {
    const id = participant(request);
    const row = store.get<{ mart_id: number | null; code: string }>('SELECT mart_id, code FROM participants WHERE id = ?', id);
    const x = Number(request.body.x);
    const z = Number(request.body.z);
    const yaw = Number(request.body.yaw);
    if (row?.mart_id && [x, z, yaw].every(Number.isFinite) && Math.abs(x) < 50 && Math.abs(z) < 50) {
      avatars.set(id, { participantId: id, code: row.code, martId: row.mart_id, x, z, yaw, at: Date.now() });
    }
    return { ok: true };
  });

  // ---------- 운영자 ----------
  router.add('POST', '/api/operator/login', request => {
    const keys = throttleKeys(request, 'operator');
    if (blocked(keys)) throw new HttpError(429, '로그인 시도가 너무 많아요. 5분 뒤에 다시 시도해 주세요.');
    const stored = store.meta('operator_hash');
    if (!stored || !passwordMatches(String(request.body.password ?? ''), stored)) {
      recordFailure(keys);
      throw new HttpError(401, '운영자 비밀번호가 맞지 않아요.');
    }
    const token = createSession('operator', null);
    appendEvent(store, { experimentId: activeExperimentId(store) ?? null, actor: 'operator', type: 'operator_login', payload: {} });
    sendJson(request.res, 200, { ok: true }, { 'set-cookie': cookie(OPERATOR_COOKIE, token, SESSION_HOURS * 3600, secure(request)) });
    return undefined;
  });
  router.add('POST', '/api/operator/logout', request => {
    const token = request.cookies[OPERATOR_COOKIE];
    if (token) store.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    sendJson(request.res, 200, { ok: true }, { 'set-cookie': cookie(OPERATOR_COOKIE, '', 0, secure(request)) });
    return undefined;
  });
  router.add('GET', '/api/operator/session', request => {
    try { operator(request); return { loggedIn: true }; } catch { return { loggedIn: false }; }
  });
  router.add('GET', '/api/operator/experiments', request => {
    operator(request);
    const active = activeExperimentId(store);
    return store.all<{ id: number; name: string; kind: string; status: string; period: number; day: number; created_at: string }>(
      'SELECT id, name, kind, status, period, day, created_at FROM experiments ORDER BY id DESC',
    ).map(row => ({ ...row, active: row.id === active, participants: store.get<{ n: number }>('SELECT COUNT(*) AS n FROM participants WHERE experiment_id = ?', row.id)!.n }));
  });
  router.add('POST', '/api/operator/experiments', request => {
    operator(request);
    const kind = request.body.kind === 'pilot' ? 'pilot' : 'main';
    const name = String(request.body.name ?? '').trim().slice(0, 60) || (kind === 'pilot' ? '예비 실험' : '본 실험');
    const participants = Number(request.body.participants ?? 16);
    if (!Number.isInteger(participants) || participants < 0 || participants > 500) throw new HttpError(400, '참가자 수가 올바르지 않아요.');
    const id = createExampleExperiment(store, { name, kind, participants, actor: 'operator' });
    if (request.body.activate !== false) store.setMeta('active_experiment', String(id));
    return { id };
  });
  router.add('POST', '/api/operator/experiments/:id/activate', request => {
    operator(request);
    const id = numberParam(request.params.id);
    loadExperiment(store, id);
    store.setMeta('active_experiment', String(id));
    appendEvent(store, { experimentId: id, actor: 'operator', type: 'experiment_activated', payload: {} });
    broadcastAll(id);
    return { ok: true };
  });
  router.add('GET', '/api/operator/experiments/:id', request => {
    operator(request);
    const id = numberParam(request.params.id);
    return { ...experimentDetail(store, id), active: activeExperimentId(store) === id, calibrations: listCalibrations(store) };
  });
  const mutate = (path: string, work: (id: number, request: Request) => unknown) => {
    router.add(path.startsWith('PUT ') ? 'PUT' : path.startsWith('DELETE ') ? 'DELETE' : 'POST', path.replace(/^(PUT|DELETE|POST) /, ''), request => {
      operator(request);
      const id = numberParam(request.params.id);
      const result = work(id, request);
      broadcastAll(id);
      return result ?? { ok: true };
    });
  };
  mutate('PUT /api/operator/experiments/:id/config', (id, request) => updateConfig(store, id, request.body, 'operator'));
  mutate('PUT /api/operator/experiments/:id/products/:productId', (id, request) =>
    updateProduct(store, id, numberParam(request.params.productId), request.body as never, 'operator'));
  mutate('PUT /api/operator/experiments/:id/products/:productId/lots', (id, request) =>
    replaceLotPlans(store, id, numberParam(request.params.productId), request.body.lots as never, 'operator'));
  mutate('POST /api/operator/experiments/:id/scale-stock', (id, request) => scaleStock(store, id, Number(request.body.factor), 'operator'));
  mutate('PUT /api/operator/experiments/:id/discount-rules', (id, request) => replaceDiscountRules(store, id, request.body.rules as never, 'operator'));
  mutate('PUT /api/operator/experiments/:id/missions', (id, request) => replaceMissions(store, id, request.body.missions as never, 'operator'));
  mutate('POST /api/operator/experiments/:id/participants', (id, request) =>
    ({ created: addParticipants(store, id, Number(request.body.count), String(request.body.prefix ?? 'P'), 'operator') }));
  mutate('DELETE /api/operator/experiments/:id/participants/:participantId', (id, request) =>
    removeParticipant(store, id, numberParam(request.params.participantId), 'operator'));
  mutate('POST /api/operator/experiments/:id/assign', id => ({ assignment: assignParticipants(store, id, 'operator') }));
  mutate('POST /api/operator/experiments/:id/start', id => ({ settingsHash: startExperiment(store, id, 'operator') }));
  mutate('POST /api/operator/experiments/:id/advance', id => advanceDay(store, id, 'operator'));
  mutate('POST /api/operator/experiments/:id/next-period', id => startNextPeriod(store, id, 'operator'));
  mutate('POST /api/operator/experiments/:id/end', (id, request) => endExperiment(store, id, String(request.body.reason ?? ''), 'operator'));

  router.add('GET', '/api/operator/experiments/:id/dashboard', request => {
    operator(request);
    const id = numberParam(request.params.id);
    const experiment = loadExperiment(store, id);
    const config = configOf(experiment);
    const products = productsOf(store, id);
    const marts = martsOf(store, id).map(mart => {
      const period = experiment.period;
      const stock = period > 0 ? availability(store, mart.id, period) : {};
      const lots = period > 0 ? store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status IN ('active', 'scheduled') ORDER BY product_id, expiry_day", mart.id, period) : [];
      const today = (sql: string) => store.get<{ n: number }>(sql, mart.id, period, experiment.day)!.n;
      const totals = store.get<Record<string, number>>(
        `SELECT COALESCE(SUM(net_total), 0) AS net, COALESCE(SUM(discount_total), 0) AS discount, COALESCE(SUM(points_earned), 0) AS issued,
                COALESCE(SUM(points_used), 0) AS used, COUNT(*) AS orders FROM orders WHERE mart_id = ? AND period = ?`, mart.id, period,
      )!;
      const waste = store.get<{ units: number }>('SELECT COALESCE(SUM(quantity), 0) AS units FROM waste WHERE mart_id = ? AND period = ?', mart.id, period)!.units;
      return {
        ...mart,
        participants: store.get<{ n: number }>('SELECT COUNT(*) AS n FROM participants WHERE mart_id = ?', mart.id)!.n,
        visitsToday: period > 0 ? today('SELECT COUNT(*) AS n FROM visits WHERE mart_id = ? AND period = ? AND day = ?') : 0,
        buyersToday: period > 0 ? today('SELECT COUNT(DISTINCT participant_id) AS n FROM orders WHERE mart_id = ? AND period = ? AND day = ?') : 0,
        cartsOpen: store.get<{ n: number }>('SELECT COUNT(DISTINCT c.participant_id) AS n FROM cart_items c JOIN participants p ON p.id = c.participant_id WHERE p.mart_id = ?', mart.id)!.n,
        totals, waste, pointBudget: config.pointBudget,
        lots: lots.map(lot => ({
          id: lot.id, productId: lot.product_id, sku: products.find(product => product.id === lot.product_id)?.sku, status: lot.status,
          arrivalDay: lot.arrival_day, expiryDay: lot.expiry_day, received: lot.received, onHand: lot.on_hand,
          available: stock[lot.id]?.available ?? (lot.status === 'active' ? lot.on_hand : 0), discountRate: lot.discount_rate, pointRate: lot.point_rate,
        })),
      };
    });
    return {
      experiment: { ...experiment, config: undefined }, config,
      date: experiment.period > 0 ? virtualDate(experiment.start_date, experiment.period, experiment.day, config.daysPerPeriod) : null,
      products: products.map(({ id: productId, sku, name, price, perishable }) => ({ id: productId, sku, name, price, perishable })),
      marts,
    };
  });
  router.add('GET', '/api/operator/experiments/:id/point-plans', request => {
    operator(request);
    const id = numberParam(request.params.id);
    const marts = martsOf(store, id).map(mart => mart.id);
    if (!marts.length) return [];
    return store.all<{ id: number; mart_id: number; period: number; day: number; created_at: string; remaining_budget: number; expected_issued: number; detail: string }>(
      `SELECT * FROM point_plans WHERE mart_id IN (${marts.map(() => '?').join(',')}) ORDER BY period DESC, day DESC, mart_id`, ...marts,
    ).map(plan => ({ ...plan, detail: JSON.parse(plan.detail) }));
  });
  router.add('GET', '/api/operator/experiments/:id/results', request => {
    operator(request);
    return analyze(store, numberParam(request.params.id));
  });
  router.add('GET', '/api/operator/experiments/:id/export/:name', request => {
    operator(request);
    const id = numberParam(request.params.id);
    const name = request.params.name.replace(/\.csv$/, '') as ExportName;
    if (!exportNames.includes(name)) throw new HttpError(404, '내보낼 수 없는 표예요.');
    const csv = exportCsv(store, id, name);
    request.res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
      'content-disposition': `attachment; filename="wasteoff-experiment${id}-${name}.csv"`,
    });
    request.res.end(csv);
    return undefined;
  });
  router.add('GET', '/api/operator/experiments/:id/events', request => {
    operator(request);
    const id = numberParam(request.params.id);
    const limit = Math.min(500, Math.max(1, Number(request.query.get('limit') ?? 200)));
    const type = request.query.get('type');
    const rows = type
      ? store.all('SELECT * FROM events WHERE experiment_id = ? AND type = ? ORDER BY seq DESC LIMIT ?', id, type, limit)
      : store.all('SELECT * FROM events WHERE experiment_id = ? ORDER BY seq DESC LIMIT ?', id, limit);
    return rows;
  });
  router.add('GET', '/api/operator/events/verify', request => {
    operator(request);
    return verifyEvents(store);
  });
  router.add('GET', '/api/operator/calibrations', request => {
    operator(request);
    return listCalibrations(store);
  });
  router.add('POST', '/api/operator/calibrations', request => {
    operator(request);
    return calibrate(store, numberParam(String(request.body.sourceExperimentId), '예비 실험 id'), 'operator');
  });

  // ---------- 요청 처리 ----------
  function stream(request: Request) {
    const { req, res } = request;
    let client: Client;
    const operatorSession = sessionFrom(request, OPERATOR_COOKIE);
    if (request.query.get('role') === 'operator' && operatorSession?.role === 'operator') {
      const experimentId = Number(request.query.get('experiment')) || null;
      client = { res, role: 'operator', experimentId, martId: null, participantId: null };
    } else {
      const id = participant(request);
      const row = store.get<{ experiment_id: number; mart_id: number | null }>('SELECT experiment_id, mart_id FROM participants WHERE id = ?', id)!;
      client = { res, role: 'participant', experimentId: row.experiment_id, martId: row.mart_id, participantId: id };
    }
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 2000\n\n');
    clients.add(client);
    if (client.martId) {
      const experiment = store.get<{ period: number }>('SELECT period FROM experiments WHERE id = ?', client.experimentId);
      send(client, 'stock', { martId: client.martId, lots: availability(store, client.martId, experiment?.period ?? 0) });
    }
    req.on('close', () => {
      clients.delete(client);
      if (client.participantId) avatars.delete(client.participantId);
    });
  }

  const staticRoot = options.staticDir ? resolve(options.staticDir) : undefined;
  function serveStatic(res: ServerResponse, pathname: string) {
    if (!staticRoot || !existsSync(staticRoot)) return false;
    let target = pathname === '/' ? '/index.html' : pathname === '/operator' || pathname === '/operator/' ? '/operator.html' : pathname;
    target = normalize(decodeURIComponent(target));
    const file = resolve(join(staticRoot, target));
    if (!file.startsWith(staticRoot + sep) || !existsSync(file) || !statSync(file).isFile()) return false;
    const immutable = target.startsWith(`${sep}assets${sep}`) || target.startsWith('/assets/');
    res.writeHead(200, {
      'content-type': mime[extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(readFileSync(file));
    return true;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    try {
      if (!url.pathname.startsWith('/api/')) {
        if ((method === 'GET' || method === 'HEAD') && serveStatic(res, url.pathname)) return;
        throw new HttpError(404, '페이지를 찾을 수 없어요.');
      }
      const request: Request = { req, res, params: {}, query: url.searchParams, body: {}, cookies: parseCookies(req.headers.cookie) };
      if (url.pathname === '/api/stream' && method === 'GET') {
        stream(request);
        return;
      }
      const matched = router.match(method, url.pathname);
      if (matched === 'method') throw new HttpError(405, '허용되지 않는 요청이에요.');
      if (!matched) throw new HttpError(404, 'API를 찾을 수 없어요.');
      request.params = matched.params;
      request.body = await readJson(req);
      const result = await matched.route.handler(request);
      if (result !== undefined && !res.headersSent) sendJson(res, 200, result);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
      } else {
        log('요청 처리 오류: ' + (error instanceof Error ? error.stack : String(error)));
        sendJson(res, 500, { error: '서버에서 요청을 처리하지 못했어요.' });
      }
    }
  }

  const server = createHttpServer((req, res) => { void handle(req, res); });
  return {
    server,
    store,
    generatedPassword,
    close() {
      for (const timer of timers) clearInterval(timer);
      for (const pending of pendingStock.values()) clearTimeout(pending);
      for (const client of clients) client.res.end();
      server.closeAllConnections?.();
      server.close();
      store.close();
    },
  };
}
