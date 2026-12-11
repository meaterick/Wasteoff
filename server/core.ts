// HTTP API와 실시간 재고 스트림(SSE). 표준 Request/Response만 써서 Node 서버와 Cloudflare Durable Object가 함께 씁니다.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { assumptions, checkedOn, sources } from '../shared/sources.ts';
import { analyze, exportCsv, exportNames, latestPointForecast, type ExportName } from './analysis.ts';
import { calibrate, listCalibrations } from './calibration.ts';
import type { Store } from './store.ts';
import { appendEvent, verifyEvents } from './events.ts';
import {
  addParticipants, advanceDay, assignParticipants, createExampleExperiment, endExperiment, experimentDetail, removeParticipant, replaceDiscountRules,
  replaceLotPlans, replaceMissions, scaleStock, startExperiment, startNextPeriod, updateConfig, updateProduct, updateSurveyInfo,
} from './experiment.ts';
import {
  expireInactiveShops, forceCompleteInactiveShop, nextInactivityAt, clockAction,
  hasPendingCompletionSimulations, simulatePendingCompletions, soloProgress, tickClock,
} from './solo.ts';
import { funnel, saveSurvey, surveyInfo } from './survey.ts';
import { cleanAnswers } from '../shared/survey.ts';
import { clearSchedule, nextScheduleAt, setSchedule, syncSchedules } from './schedule.ts';
import { createGoogleVerifier, type JwksFetcher } from './google.ts';
import { Router, cookie, json, numberParam, parseCookies, readJson, type ApiRequest } from './http.ts';
import {
  HttpError, activeExperimentId, configOf, listedExperimentIds, loadExperiment, martsOf, periodsOf, productsOf, setListed, virtualDate,
  type LotRow,
} from './model.ts';
import { availability, catalogFor, checkout, enterStore, orderHistory, participantState, sweepCarts, updateCart } from './shop.ts';

export type CoreOptions = {
  store: Store;
  /** 운영자로 들어올 구글 계정 이메일(쉼표 구분 또는 배열). 그 밖의 구글 계정은 참가자입니다. */
  operatorEmails?: string | string[];
  seedExample?: boolean;
  log?: (message: string) => void;
  /** Cloudflare Tunnel 등 프록시 뒤에서 실행할 때 true: 접속자 IP와 HTTPS 여부를 프록시 헤더에서 읽습니다. */
  trustProxy?: boolean;
  /** 구글 OAuth 클라이언트 ID. 있으면 참가자가 구글 계정으로 로그인·자동 등록할 수 있습니다. */
  googleClientId?: string;
  /** 참가자도 구글 로그인으로 들어오게 할지(기본 꺼짐: 참가자는 로그인 없이 링크로 참여). 기존 테스트·시뮬레이션용. */
  participantGoogleLogin?: boolean;
  /** 테스트용: 구글 공개키 가져오기 대체 */
  googleKeys?: JwksFetcher;
};

type Session = { role: 'participant' | 'operator'; participantId: number | null };
type Client = { write: (text: string) => void; role: 'participant' | 'operator'; experimentId: number | null; martId: number | null; participantId: number | null };
type Avatar = { participantId: number; code: string; martId: number; x: number; z: number; yaw: number; at: number };

const SESSION_HOURS = 12;
const PARTICIPANT_COOKIE = 'wo_participant';
/** 같은 기기 확인용(1년). 로그인 없이 참여한 사람이 다시 들어오면 이어서 하고, 같은 실험 중복 참여를 막습니다. */
const DEVICE_COOKIE = 'wo_device';
const DEVICE_DAYS = 365;
const OPERATOR_COOKIE = 'wo_operator';


function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}


export function createCore(options: CoreOptions) {
  const log = options.log ?? (() => {});
  const store = options.store;
  const router = new Router();
  const clients = new Set<Client>();
  const avatars = new Map<number, Avatar>();
  const pendingStock = new Map<number, ReturnType<typeof setTimeout>>();
  const loginAttempts = new Map<string, { count: number; since: number }>();
  const googleClientId = options.googleClientId?.trim() || undefined;
  const verifyGoogle = googleClientId ? createGoogleVerifier(googleClientId, options.googleKeys) : undefined;

  const operatorEmails = new Set((Array.isArray(options.operatorEmails) ? options.operatorEmails : (options.operatorEmails ?? '').split(','))
    .map(email => email.trim().toLowerCase()).filter(Boolean));

  if (options.seedExample && !store.get('SELECT id FROM experiments LIMIT 1')) {
    const id = createExampleExperiment(store, { name: '예시 실험(본 실험)', kind: 'main', participants: 0, actor: 'system' });
    setListed(store, id, true);
  }

  // ---------- 실시간 알림 ----------
  function send(client: Client, event: string, data: unknown) {
    client.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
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

  /** 일정에 따라 실험을 자동으로 진행합니다. 요청마다, 그리고 30초마다 확인합니다. */
  // 요청마다 일정을 확인하되, 데이터베이스 읽기를 줄이려고 5초에 한 번만 합니다(30초 타이머·알람은 그대로).
  let tickedAt = 0;
  function tickSoon() {
    if (Date.now() - tickedAt < 5000) return;
    tick();
  }
  function tick() {
    tickedAt = Date.now();
    try {
      const changed = new Set([...syncSchedules(store), ...expireInactiveShops(store), ...simulatePendingCompletions(store)]);
      for (const id of changed) broadcastAll(id);
    } catch (error) {
      log('일정 진행 실패: ' + String(error));
    }
  }

  const timers = [
    setInterval(tick, 30_000),
    setInterval(() => {
      for (const client of clients) client.write(': ping\n\n');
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
  for (const timer of timers) (timer as { unref?: () => void }).unref?.();

  // ---------- 세션 ----------
  function sessionFrom(request: ApiRequest, name: string): Session | undefined {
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

  function operator(request: ApiRequest) {
    const session = sessionFrom(request, OPERATOR_COOKIE);
    if (session?.role !== 'operator') throw new HttpError(401, '운영자 로그인이 필요해요.');
    return 'operator';
  }

  function participant(request: ApiRequest) {
    const session = sessionFrom(request, PARTICIPANT_COOKIE);
    if (session?.role !== 'participant') throw new HttpError(401, '참가자 로그인이 필요해요.');
    if (!session.participantId) throw new HttpError(409, '참여할 실험을 골라 주세요.');
    // 개인 진행이면 흐른 시간만큼 개인 시계를 먼저 진행합니다.
    const participantId = session.participantId;
    store.transaction(() => tickClock(store, participantId));
    return participantId;
  }

  // 실패한 로그인만 셉니다. 실험실처럼 여러 참가자가 한 공용 IP를 쓰는 경우에도 정상 로그인은 막지 않고,
  // 한 IP의 반복 실패(5분에 60회)만 막습니다.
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
  function clientIp(request: ApiRequest) {
    if (options.trustProxy) {
      const value = request.request.headers.get('cf-connecting-ip') ?? request.request.headers.get('x-forwarded-for');
      if (value) return value.split(',')[0].trim();
    }
    return request.ip;
  }
  function secure(request: ApiRequest) {
    return !!options.trustProxy && (request.url.protocol === 'https:' || (request.request.headers.get('x-forwarded-proto') ?? '').includes('https'));
  }
  function throttleKeys(request: ApiRequest, subject: string) {
    const ip = clientIp(request);
    return [`${ip}|${subject}`, `${ip}|*`];
  }

  // ---------- 공개 ----------
  router.add('GET', '/api/health', () => ({ ok: true }));
  router.add('GET', '/api/config', () => ({ googleClientId: googleClientId ?? null, operatorsConfigured: operatorEmails.size > 0 }));
  router.add('GET', '/api/sources', () => ({ checkedOn, sources, assumptions }));

  // ---------- 참가자 ----------
  // 구글 로그인 하나로 역할을 나눕니다. 운영자 이메일이면 운영자, 아니면 참가자(처음이면 실험 준비 단계에서만 자동 등록).
  router.add('POST', '/api/login/google', async request => {
    if (!verifyGoogle) throw new HttpError(503, '구글 로그인이 설정되지 않았어요. 운영자에게 문의해 주세요.');
    const keys = throttleKeys(request, 'google');
    if (blocked(keys)) throw new HttpError(429, '로그인 시도가 너무 많아요. 5분 뒤에 다시 시도해 주세요.');
    let identity;
    try { identity = await verifyGoogle(String(request.body.credential ?? '')); } catch (error) {
      if (error instanceof HttpError && error.status === 401) recordFailure(keys);
      throw error;
    }
    if (operatorEmails.has(identity.email.toLowerCase())) {
      const token = createSession('operator', null);
      appendEvent(store, { experimentId: activeExperimentId(store) ?? null, actor: 'operator', type: 'operator_login', payload: { method: 'google' } });
      request.setCookies.push(cookie(OPERATOR_COOKIE, token, SESSION_HOURS * 3600, secure(request)));
      return { role: 'operator' };
    }
    if (request.body.as === 'operator' || !options.participantGoogleLogin) {
      recordFailure(keys);
      throw new HttpError(403, request.body.as === 'operator'
        ? `${identity.email}은(는) 운영자로 등록되지 않은 계정이에요.`
        : '참가자는 로그인 없이 공유 링크로 참여해요.');
    }
    // 참가자: 세션은 구글 계정에 묶고, 열린 실험을 골라 그 실험의 참가자로 들어갑니다.
    const token = createSession('participant', null);
    store.run('INSERT INTO session_identities (token_hash, sub, email) VALUES (?, ?, ?)', hashToken(token), identity.sub, identity.email);
    request.setCookies.push(cookie(PARTICIPANT_COOKIE, token, SESSION_HOURS * 3600, secure(request)));
    const choices = experimentsFor(identity.sub);
    const wanted = Number(request.body.experimentId) || (choices.length === 1 ? choices[0].id : 0);
    if (!wanted) return { role: 'participant', state: null, experiments: choices };
    const participantId = enterExperiment(hashToken(token), identity, wanted);
    return { role: 'participant', state: participantState(store, participantId), experiments: choices };
  });

  /** 이 계정에게 보여 줄 실험: 공개 중이거나 진행 중인 실험, 그리고 이미 참여한 실험 */
  function experimentsFor(sub: string) {
    const listed = new Set(listedExperimentIds(store));
    const joined = new Map(store.all<{ experiment_id: number; code: string }>(
      'SELECT g.experiment_id, p.code FROM google_accounts g JOIN participants p ON p.id = g.participant_id WHERE g.sub = ?', sub,
    ).map(row => [row.experiment_id, row.code]));
    return store.all<{ id: number; name: string; status: string; config: string; start_at: string | null; end_at: string | null }>(
      'SELECT e.id, e.name, e.status, e.config, s.start_at, s.end_at FROM experiments e LEFT JOIN schedules s ON s.experiment_id = e.id ORDER BY e.id DESC',
    ).filter(row => joined.has(row.id) || (row.status !== 'completed' && (listed.has(row.id) || row.status === 'running')))
      .map(row => {
        const config = JSON.parse(row.config) as ReturnType<typeof configOf>;
        return {
          id: row.id, name: row.name, status: row.status, design: config.design ?? 'crossover', mode: config.mode ?? 'shared',
          periods: periodsOf(config), daysPerPeriod: config.daysPerPeriod, startAt: row.start_at, endAt: row.end_at,
          joinedAs: joined.get(row.id) ?? null,
        };
      });
  }

  /** 고른 실험의 참가자로 들어갑니다. 처음이면 등록(준비 중이거나 개인 진행 기간 중일 때만). */
  function enterExperiment(tokenHash: string, identity: { sub: string; email: string }, experimentId: number) {
    const { participantId, created, code } = store.transaction(() => {
      if (!experimentsFor(identity.sub).some(item => item.id === experimentId)) throw new HttpError(404, '참여할 수 있는 실험이 아니에요.');
      const linked = store.get<{ participant_id: number }>('SELECT participant_id FROM google_accounts WHERE experiment_id = ? AND sub = ?', experimentId, identity.sub);
      if (linked) {
        const row = store.get<{ code: string }>('SELECT code FROM participants WHERE id = ?', linked.participant_id)!;
        return { participantId: linked.participant_id, created: false, code: row.code };
      }
      const target = loadExperiment(store, experimentId);
      // 개인 진행 실험은 기간 중에도 새로 참여할 수 있어요.
      const open = target.status === 'setup' || (target.status === 'running' && configOf(target).mode === 'solo');
      if (!open) throw new HttpError(403, target.status === 'completed' ? '실험이 끝났어요.' : '실험이 이미 시작되어 새로 참여할 수 없어요. 운영자에게 문의해 주세요.');
      const [made] = addParticipants(store, experimentId, 1, 'G', 'google');
      const row = store.get<{ id: number }>('SELECT id FROM participants WHERE experiment_id = ? AND code = ?', experimentId, made.code)!;
      store.run('INSERT INTO google_accounts (experiment_id, sub, email, participant_id, created_at) VALUES (?, ?, ?, ?, ?)',
        experimentId, identity.sub, identity.email, row.id, new Date().toISOString());
      return { participantId: row.id, created: true, code: made.code };
    });
    store.run('UPDATE sessions SET participant_id = ? WHERE token_hash = ?', participantId, tokenHash);
    appendEvent(store, { experimentId, actor: `participant:${code}`, type: 'login', payload: { method: 'google', registered: created } });
    if (created) broadcastExperiment(experimentId, 'activity');
    return participantId;
  }

  function identityOf(request: ApiRequest) {
    const token = request.cookies[PARTICIPANT_COOKIE];
    const session = sessionFrom(request, PARTICIPANT_COOKIE);
    let identity = token && session?.role === 'participant'
      ? store.get<{ sub: string; email: string }>('SELECT sub, email FROM session_identities WHERE token_hash = ?', hashToken(token)) : undefined;
    // 이전 버전에서 만든 세션: 참가자 기록에서 구글 계정을 찾아 이어 붙입니다.
    if (token && !identity && session?.role === 'participant' && session.participantId) {
      identity = store.get<{ sub: string; email: string }>('SELECT sub, email FROM google_accounts WHERE participant_id = ?', session.participantId);
      if (identity) store.run('INSERT OR IGNORE INTO session_identities (token_hash, sub, email) VALUES (?, ?, ?)', hashToken(token), identity.sub, identity.email);
    }
    if (!token || !identity) throw new HttpError(401, '참가자 로그인이 필요해요.');
    return { tokenHash: hashToken(token), identity };
  }

  // ---------- 로그인 없는 참여(공유 링크) ----------
  function deviceOf(request: ApiRequest, create: boolean) {
    let token = request.cookies[DEVICE_COOKIE];
    if (!token || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
      if (!create) return undefined;
      token = randomBytes(24).toString('base64url');
    }
    // 쿠키 기한을 매번 늘립니다.
    request.setCookies.push(cookie(DEVICE_COOKIE, token, DEVICE_DAYS * 86400, secure(request)));
    return { sub: 'device:' + hashToken(token).slice(0, 40), email: '익명 참가자' };
  }

  function publicInfo(row: { id: number; name: string; status: string; config: string; start_at: string | null; end_at: string | null }, joinedAs: string | null) {
    const config = JSON.parse(row.config) as ReturnType<typeof configOf>;
    return {
      id: row.id, name: row.name, status: row.status, design: config.design ?? 'crossover', mode: config.mode ?? 'shared',
      periods: periodsOf(config), daysPerPeriod: config.daysPerPeriod, dayMinutes: config.dayMinutes ?? 5,
      startAt: row.start_at, endAt: row.end_at, joinedAs, survey: surveyInfo(config),
    };
  }

  /** 참가자 화면 첫 화면: 공개 중인 실험(또는 이 기기가 이미 참여한 실험) */
  router.add('GET', '/api/public/experiments', request => {
    const device = deviceOf(request, true)!;
    const listed = new Set(listedExperimentIds(store));
    const joined = new Map(store.all<{ experiment_id: number; code: string }>(
      'SELECT g.experiment_id, p.code FROM google_accounts g JOIN participants p ON p.id = g.participant_id WHERE g.sub = ?', device.sub,
    ).map(row => [row.experiment_id, row.code]));
    return store.all<{ id: number; name: string; status: string; config: string; start_at: string | null; end_at: string | null }>(
      'SELECT e.id, e.name, e.status, e.config, s.start_at, s.end_at FROM experiments e LEFT JOIN schedules s ON s.experiment_id = e.id ORDER BY e.id DESC',
    ).filter(row => joined.has(row.id) || (row.status !== 'completed' && (listed.has(row.id) || row.status === 'running')))
      .map(row => publicInfo(row, joined.get(row.id) ?? null));
  });
  /** 공유 링크(?e=번호)로 들어온 실험 안내. 기기별로 한 번 방문을 셉니다. */
  router.add('GET', '/api/public/experiments/:id', request => {
    const id = numberParam(request.params.id);
    const device = deviceOf(request, true)!;
    const row = store.get<{ id: number; name: string; status: string; config: string; start_at: string | null; end_at: string | null }>(
      'SELECT e.id, e.name, e.status, e.config, s.start_at, s.end_at FROM experiments e LEFT JOIN schedules s ON s.experiment_id = e.id WHERE e.id = ?', id,
    );
    if (!row) throw new HttpError(404, '실험을 찾을 수 없어요. 링크를 확인해 주세요.');
    store.run('INSERT OR IGNORE INTO landing_visits (experiment_id, device, at) VALUES (?, ?, ?)', id, device.sub, new Date().toISOString());
    const joined = store.get<{ code: string }>('SELECT p.code FROM google_accounts g JOIN participants p ON p.id = g.participant_id WHERE g.experiment_id = ? AND g.sub = ?', id, device.sub);
    return publicInfo(row, joined?.code ?? null);
  });
  /**
   * 참여하기: 같은 기기가 이미 참여했으면 이어서 들어가고, 처음이면 묻는 것 없이 바로 등록합니다.
   * 같은 기기로 같은 실험에 두 번 등록할 수 없습니다.
   */
  router.add('POST', '/api/join', request => {
    const experimentId = numberParam(String(request.body.experimentId ?? ''), '실험');
    const device = deviceOf(request, true)!;
    const existing = store.get<{ participant_id: number }>('SELECT participant_id FROM google_accounts WHERE experiment_id = ? AND sub = ?', experimentId, device.sub);
    // 한 사람(기기)은 실험 하나만: 이미 다른 실험에 참여했으면 새로 등록하지 않습니다.
    if (!existing) {
      const other = store.get<{ name: string }>(
        `SELECT e.name FROM google_accounts g JOIN experiments e ON e.id = g.experiment_id
         WHERE g.sub = ? AND g.experiment_id != ? AND g.participant_id NOT IN (SELECT participant_id FROM test_participants)`, device.sub, experimentId);
      if (other) throw new HttpError(409, '이미 다른 실험에 참여했어요. 한 사람은 실험 하나만 참여할 수 있어요.');
    }
    const token = createSession('participant', null);
    store.run('INSERT INTO session_identities (token_hash, sub, email) VALUES (?, ?, ?)', hashToken(token), device.sub, device.email);
    request.setCookies.push(cookie(PARTICIPANT_COOKIE, token, SESSION_HOURS * 3600, secure(request)));
    const participantId = enterExperiment(hashToken(token), device, experimentId);
    // 시작 전에는 아무것도 묻지 않습니다. 예전 화면이 사전 설문을 보내면 맞을 때만 저장합니다.
    const pre = request.body.pre as Record<string, unknown> | undefined;
    if (!existing && pre && !cleanAnswers('pre', pre).error) saveSurvey(store, participantId, 'pre', pre);
    return participantState(store, participantId);
  });
  router.add('POST', '/api/survey', request => {
    const id = participant(request);
    const stage = request.body.stage === 'pre' ? 'pre' : 'post';
    // 사후 설문은 장보기를 마친 뒤(개인 기간 완료 또는 실험 종료)에만 받습니다.
    if (stage === 'post' && participantState(store, id).experiment.status !== 'completed') throw new HttpError(409, '장보기를 마친 뒤에 답할 수 있어요.');
    const code = saveSurvey(store, id, stage, (request.body.answers ?? {}) as Record<string, unknown>);
    return { code, state: participantState(store, id) };
  });

  router.add('GET', '/api/experiments', request => experimentsFor(identityOf(request).identity.sub));
  router.add('POST', '/api/enter', request => {
    const { tokenHash, identity } = identityOf(request);
    const participantId = enterExperiment(tokenHash, identity, numberParam(String(request.body.experimentId ?? ''), '실험'));
    return participantState(store, participantId);
  });
  router.add('POST', '/api/logout', request => {
    const token = request.cookies[PARTICIPANT_COOKIE];
    if (token) store.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    request.setCookies.push(cookie(PARTICIPANT_COOKIE, '', 0, secure(request)));
    return { ok: true };
  });
  router.add('GET', '/api/session', request => {
    const session = sessionFrom(request, PARTICIPANT_COOKIE);
    return { loggedIn: session?.role === 'participant', chosen: !!session?.participantId };
  });
  router.add('GET', '/api/me', request => participantState(store, participant(request)));
  // 개인 진행: start(시작), tick(시간 반영), speed(배속), skip(다음 날로), next-period(2기간 시작)
  router.add('POST', '/api/clock', request => {
    const id = participant(request);
    clockAction(store, id, String(request.body.action ?? 'tick'), Number(request.body.speed));
    const martId = store.get<{ mart_id: number | null }>('SELECT mart_id FROM participants WHERE id = ?', id)?.mart_id;
    if (martId) broadcastStock(martId);
    return participantState(store, id);
  });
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
  router.add('POST', '/api/operator/logout', request => {
    const token = request.cookies[OPERATOR_COOKIE];
    if (token) store.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    request.setCookies.push(cookie(OPERATOR_COOKIE, '', 0, secure(request)));
    return { ok: true };
  });
  router.add('GET', '/api/operator/session', request => {
    try { operator(request); return { loggedIn: true }; } catch { return { loggedIn: false }; }
  });
  router.add('GET', '/api/operator/experiments', request => {
    operator(request);
    const listed = new Set(listedExperimentIds(store));
    return store.all<{ id: number; name: string; kind: string; status: string; period: number; day: number; created_at: string; config: string }>(
      'SELECT id, name, kind, status, period, day, created_at, config FROM experiments ORDER BY id DESC',
    ).map(({ config, ...row }) => ({ ...row, design: (JSON.parse(config) as { design?: string }).design ?? 'crossover', active: listed.has(row.id), participants: store.get<{ n: number }>('SELECT COUNT(*) AS n FROM participants WHERE experiment_id = ? AND id NOT IN (SELECT participant_id FROM test_participants)', row.id)!.n }));
  });
  router.add('POST', '/api/operator/experiments', request => {
    operator(request);
    const kind = request.body.kind === 'pilot' ? 'pilot' : 'main';
    const name = String(request.body.name ?? '').trim().slice(0, 60) || (kind === 'pilot' ? '예비 실험' : '본 실험');
    const participants = Number(request.body.participants ?? 0);
    if (!Number.isInteger(participants) || participants < 0 || participants > 500) throw new HttpError(400, '참가자 수가 올바르지 않아요.');
    const design = ['crossover', 'parallel', 'discount', 'points'].includes(String(request.body.design)) ? String(request.body.design) as 'crossover' : undefined;
    const periods = request.body.periods === 1 || request.body.periods === 2 ? request.body.periods : undefined;
    const id = createExampleExperiment(store, { name, kind, participants, actor: 'operator', design, periods, survey: request.body.preset === 'survey' });
    if (request.body.activate !== false) setListed(store, id, true);
    return { id };
  });
  // 운영자가 운영자 계정으로 참가자 화면을 시험해 봅니다. 실험마다 테스트 참가자 하나를 만들고 결과에서는 뺍니다.
  router.add('POST', '/api/operator/experiments/:id/preview', request => {
    operator(request);
    const id = numberParam(request.params.id);
    const experiment = loadExperiment(store, id);
    if (configOf(experiment).mode !== 'solo') throw new HttpError(409, '참가자 화면 테스트는 개인 진행 실험에서만 할 수 있어요(공유 진행은 실제 참가자와 재고를 함께 써서).');
    // 누를 때마다 새 기기처럼 새 테스트 참가자를 만듭니다(기기별 제한·이어하기 없음, 결과에서는 빠짐).
    const identity = { sub: `operator-preview:${randomUUID()}`, email: '운영자 테스트' };
    const participantId = store.transaction(() => {
      if (experiment.status === 'completed') throw new HttpError(409, '끝난 실험이에요.');
      const [made] = addParticipants(store, id, 1, 'T', 'operator');
      const row = store.get<{ id: number }>('SELECT id FROM participants WHERE experiment_id = ? AND code = ?', id, made.code)!;
      store.run('INSERT INTO google_accounts (experiment_id, sub, email, participant_id, created_at) VALUES (?, ?, ?, ?, ?)', id, identity.sub, identity.email, row.id, new Date().toISOString());
      store.run('INSERT INTO test_participants (participant_id) VALUES (?)', row.id);
      appendEvent(store, { experimentId: id, actor: 'operator', type: 'preview_participant_created', payload: { code: made.code } });
      return row.id;
    });
    const token = createSession('participant', participantId);
    store.run('INSERT INTO session_identities (token_hash, sub, email) VALUES (?, ?, ?)', hashToken(token), identity.sub, identity.email);
    request.setCookies.push(cookie(PARTICIPANT_COOKIE, token, SESSION_HOURS * 3600, secure(request)));
    return { ok: true };
  });
  router.add('POST', '/api/operator/experiments/:id/activate', request => {
    operator(request);
    const id = numberParam(request.params.id);
    loadExperiment(store, id);
    // 여러 실험을 동시에 공개할 수 있어요. listed=false면 공개를 끕니다(이미 참여한 사람은 계속 볼 수 있음).
    const listed = request.body.listed !== false;
    setListed(store, id, listed);
    appendEvent(store, { experimentId: id, actor: 'operator', type: listed ? 'experiment_listed' : 'experiment_unlisted', payload: {} });
    broadcastAll(id);
    return { ok: true };
  });
  router.add('GET', '/api/operator/experiments/:id', request => {
    operator(request);
    const id = numberParam(request.params.id);
    return { ...experimentDetail(store, id), active: listedExperimentIds(store).includes(id), calibrations: listCalibrations(store) };
  });
  const mutate = (path: string, work: (id: number, request: ApiRequest) => unknown) => {
    router.add(path.startsWith('PUT ') ? 'PUT' : path.startsWith('DELETE ') ? 'DELETE' : 'POST', path.replace(/^(PUT|DELETE|POST) /, ''), request => {
      operator(request);
      const id = numberParam(request.params.id);
      const result = work(id, request);
      broadcastAll(id);
      return result ?? { ok: true };
    });
  };
  mutate('PUT /api/operator/experiments/:id/schedule', (id, request) => {
    const schedule = setSchedule(store, id, String(request.body.startAt ?? ''), String(request.body.endAt ?? ''), 'operator');
    tick();
    return schedule;
  });
  mutate('DELETE /api/operator/experiments/:id/schedule', id => clearSchedule(store, id, 'operator'));
  mutate('PUT /api/operator/experiments/:id/config', (id, request) => updateConfig(store, id, request.body, 'operator'));
  mutate('PUT /api/operator/experiments/:id/survey-info', (id, request) => updateSurveyInfo(store, id, request.body, 'operator'));
  mutate('PUT /api/operator/experiments/:id/products/:productId', (id, request) =>
    updateProduct(store, id, numberParam(request.params.productId), request.body as never, 'operator'));
  mutate('PUT /api/operator/experiments/:id/products/:productId/lots', (id, request) =>
    replaceLotPlans(store, id, numberParam(request.params.productId), request.body.lots as never, 'operator'));
  mutate('POST /api/operator/experiments/:id/scale-stock', (id, request) => scaleStock(store, id, Number(request.body.factor), 'operator'));
  mutate('PUT /api/operator/experiments/:id/discount-rules', (id, request) => replaceDiscountRules(store, id, request.body.rules as never, 'operator'));
  mutate('PUT /api/operator/experiments/:id/missions', (id, request) => replaceMissions(store, id, request.body.missions as never, 'operator'));
  mutate('DELETE /api/operator/experiments/:id/participants/:participantId', (id, request) =>
    removeParticipant(store, id, numberParam(request.params.participantId), 'operator'));
  mutate('POST /api/operator/experiments/:id/participants/:participantId/force-complete', (id, request) =>
    forceCompleteInactiveShop(store, id, numberParam(request.params.participantId), 'operator'));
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
      progress: config.mode === 'solo' ? soloProgress(store, id) : null,
      funnel: funnel(store, id),
    };
  });
  router.add('GET', '/api/operator/experiments/:id/point-plans', request => {
    operator(request);
    const id = numberParam(request.params.id);
    // 개인 진행이면 개인 마트의 계산도 함께 보여 줍니다.
    const marts = store.all<{ id: number }>('SELECT id FROM marts WHERE experiment_id = ?', id).map(mart => mart.id);
    if (!marts.length) return [];
    return store.all<{ id: number; mart_id: number; period: number; day: number; created_at: string; remaining_budget: number; expected_issued: number; detail: string }>(
      `SELECT * FROM point_plans WHERE mart_id IN (${marts.map(() => '?').join(',')}) ORDER BY period DESC, day DESC, mart_id`, ...marts,
    ).map(plan => ({ ...plan, detail: JSON.parse(plan.detail) }));
  });
  router.add('GET', '/api/operator/experiments/:id/results', request => {
    operator(request);
    const id = numberParam(request.params.id);
    return { ...analyze(store, id), pointForecast: latestPointForecast(store, id) };
  });
  router.add('GET', '/api/operator/experiments/:id/export/:name', request => {
    operator(request);
    const id = numberParam(request.params.id);
    const name = request.params.name.replace(/\.csv$/, '') as ExportName;
    if (!exportNames.includes(name)) throw new HttpError(404, '내보낼 수 없는 표예요.');
    const csv = exportCsv(store, id, name);
    return new Response(csv, { headers: {
      'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
      'content-disposition': `attachment; filename="wasteoff-experiment${id}-${name}.csv"`,
    } });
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
  function stream(request: ApiRequest) {
    let client: Client | undefined;
    const operatorSession = sessionFrom(request, OPERATOR_COOKIE);
    let base: Omit<Client, 'write'>;
    if (request.query.get('role') === 'operator' && operatorSession?.role === 'operator') {
      base = { role: 'operator', experimentId: Number(request.query.get('experiment')) || null, martId: null, participantId: null };
    } else {
      const id = participant(request);
      const row = store.get<{ experiment_id: number; mart_id: number | null }>('SELECT experiment_id, mart_id FROM participants WHERE id = ?', id)!;
      base = { role: 'participant', experimentId: row.experiment_id, martId: row.mart_id, participantId: id };
    }
    const encoder = new TextEncoder();
    const detach = () => {
      if (!client) return;
      clients.delete(client);
      if (client.participantId) avatars.delete(client.participantId);
      client = undefined;
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        client = {
          ...base,
          write(text) {
            try { controller.enqueue(encoder.encode(text)); } catch { detach(); }
          },
        };
        clients.add(client);
        client.write('retry: 2000\n\n');
        if (client.martId) {
          const experiment = store.get<{ period: number }>('SELECT period FROM experiments WHERE id = ?', client.experimentId);
          send(client, 'stock', { martId: client.martId, lots: availability(store, client.martId, experiment?.period ?? 0) });
        }
        request.request.signal?.addEventListener('abort', () => { detach(); try { controller.close(); } catch { /* 이미 닫힘 */ } });
      },
      cancel() { detach(); },
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
  }

  /** /api/ 요청 하나를 처리합니다. ip는 소켓 주소(Node) 또는 Cloudflare가 넘긴 접속자 주소입니다. */
  async function handle(raw: Request, ip = 'unknown'): Promise<Response> {
    const url = new URL(raw.url);
    const method = raw.method;
    const request: ApiRequest = { request: raw, url, params: {}, query: url.searchParams, body: {}, cookies: parseCookies(raw.headers.get('cookie')), ip, setCookies: [] };
    tickSoon();
    try {
      if (url.pathname === '/api/stream' && method === 'GET') return stream(request);
      const matched = router.match(method, url.pathname);
      if (matched === 'method') throw new HttpError(405, '허용되지 않는 요청이에요.');
      if (!matched) throw new HttpError(404, 'API를 찾을 수 없어요.');
      request.params = matched.params;
      request.body = await readJson(raw);
      const result = await matched.route.handler(request);
      if (result instanceof Response) return result;
      return json(200, result ?? { ok: true }, request.setCookies);
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.message });
      log(`요청 처리 오류 ${method} ${url.pathname}: ` + (error instanceof Error ? error.stack : String(error)));
      return json(500, { error: '서버에서 요청을 처리하지 못했어요.' });
    }
  }

  return {
    handle,
    store,
    tick,
    /** 다음 일정 시각(ms). Cloudflare Durable Object 알람에 씁니다. */
    nextWakeup: () => {
      const next = Math.min(nextScheduleAt(store) ?? Infinity, nextInactivityAt(store) ?? Infinity,
        hasPendingCompletionSimulations(store) ? Date.now() + 1000 : Infinity);
      return Number.isFinite(next) ? next : undefined;
    },
    close() {
      for (const timer of timers) clearInterval(timer);
      for (const pending of pendingStock.values()) clearTimeout(pending);
      clients.clear();
    },
  };
}
