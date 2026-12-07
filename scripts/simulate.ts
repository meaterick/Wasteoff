// 시스템 검증용 봇 시뮬레이션: npm run simulate [-- --seed 7]
// 봇 16명이 HTTP API로 동시에 장을 보며 예비 실험 → 반응 보정 → 본 실험(두 기간)을 끝까지 진행하고,
// 재고 초과·중복 결제·회계 항등식·기록 해시 체인을 점검합니다.
// 봇 행동 규칙은 임의의 단순 규칙이므로, 출력되는 정책 비교 수치는 정책 효과의 근거가 아닙니다.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fakeGoogleOptions, fakeGoogleToken } from './fakeGoogle.ts';
import { createApp } from '../server/app.ts';

type Lot = { id: number; expiryDay: number; available: number; discountRate: number; pointRate: number; unitPrice: number };
type Product = { id: number; sku: string; price: number; perishable: boolean; lots: Lot[] };
type Task = { id: number; productId: number; quantity: number; useDay: number; fulfilled: number };
type State = {
  experiment: { period: number; day: number; status: string; dayOpen: boolean };
  points: { usable: number };
  budget: { left: number };
  mission?: { tasks: Task[] };
};

const seedArg = process.argv.indexOf('--seed');
let seed = seedArg > 0 ? Number(process.argv[seedArg + 1]) : 7;
function random() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let value = seed;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

const directory = mkdtempSync(join(tmpdir(), 'wasteoff-sim-'));
const app = createApp({ dbFile: join(directory, 'sim.sqlite'), ...fakeGoogleOptions(), seedExample: false });
await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
const jars = new Map<string, string>();
const stats = { requests: 0, conflicts: 0, duplicateReplays: 0, duplicateOrders: 0, checkouts: 0 };

async function call<T>(who: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  stats.requests++;
  const response = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', cookie: jars.get(who) ?? '' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookie = response.headers.get('set-cookie');
  if (cookie) jars.set(who, cookie.split(';')[0]);
  const text = await response.text();
  return { status: response.status, data: (text ? JSON.parse(text) : undefined) as T };
}

async function ok<T>(who: string, method: string, path: string, body?: unknown) {
  const result = await call<T>(who, method, path, body);
  if (result.status >= 400) throw new Error(`${method} ${path} ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}

/** 봇 한 명의 하루. 미션 사용일이 가까우면 방문하고, 유효한 로트 중 혜택이 크거나 더 신선한 것을 고릅니다. */
async function shop(code: string) {
  const state = await ok<State>(code, 'GET', '/api/me');
  const day = state.experiment.day;
  const open = (state.mission?.tasks ?? []).filter(task => task.fulfilled < task.quantity && task.useDay >= day);
  const urgent = open.some(task => task.useDay <= day + 1);
  if (!urgent && random() > 0.35) return;
  await ok(code, 'POST', '/api/visit', {});
  const catalog = await ok<{ products: Product[] }>(code, 'GET', '/api/catalog');
  const wanted = open.filter(task => task.useDay <= day + 2 || random() < 0.3);
  for (const task of wanted) {
    const product = catalog.products.find(item => item.id === task.productId);
    if (!product) continue;
    let need = task.quantity - task.fulfilled;
    const valid = product.lots.filter(lot => lot.expiryDay >= task.useDay && lot.available > 0)
      .map(lot => ({ lot, score: lot.discountRate + 0.6 * lot.pointRate + 0.02 * lot.expiryDay + random() * 0.05 }))
      .sort((a, b) => b.score - a.score);
    for (const { lot } of valid) {
      while (need > 0) {
        const result = await call(code, 'POST', '/api/cart', { lotId: lot.id, delta: 1 });
        if (result.status === 409) { stats.conflicts++; break; }
        if (result.status >= 400) throw new Error(JSON.stringify(result.data));
        need--;
      }
      if (need === 0) break;
    }
  }
  // 혜택이 붙은 임박 상품을 가끔 추가로 삽니다(미션 외 구매).
  const offers = catalog.products.flatMap(product => product.lots.filter(lot => (lot.discountRate > 0 || lot.pointRate > 0) && lot.available > 0));
  if (offers.length && random() < 0.25) {
    const pick = offers[Math.floor(random() * offers.length)];
    const result = await call(code, 'POST', '/api/cart', { lotId: pick.id, delta: 1 });
    if (result.status === 409) stats.conflicts++;
  }
  const me = await ok<State & { cart: { quantity: number; unitPrice: number }[] }>(code, 'GET', '/api/me');
  if (!me.cart.length) return;
  const net = me.cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const pointsToUse = Math.min(me.points.usable, net, Math.floor(me.points.usable * (0.5 + random() * 0.5)));
  if (net - pointsToUse > me.budget.left) {
    for (const line of me.cart as unknown as { lotId: number; quantity: number }[]) await call(code, 'POST', '/api/cart', { lotId: line.lotId, delta: -line.quantity });
    return;
  }
  const key = `sim-${code}-${me.experiment.period}-${day}-${Math.floor(random() * 1e9)}`;
  // 같은 결제를 두 번 동시에 보내 중복 결제 방지를 확인합니다.
  const [first, second] = await Promise.all([
    call<{ duplicate: boolean }>(code, 'POST', '/api/checkout', { pointsToUse, idempotencyKey: key }),
    call<{ duplicate: boolean }>(code, 'POST', '/api/checkout', { pointsToUse, idempotencyKey: key }),
  ]);
  if (first.status === 200 || second.status === 200) stats.checkouts++;
  if (first.status === 200 && second.status === 200) {
    if (first.data.duplicate || second.data.duplicate) stats.duplicateReplays++;
    if (!first.data.duplicate && !second.data.duplicate) stats.duplicateOrders++;
  }
}

async function runExperiment(kind: 'pilot' | 'main', responseSource?: string) {
  const { id } = await ok<{ id: number }>('operator', 'POST', '/api/operator/experiments', { name: kind === 'pilot' ? '봇 예비 실험' : '봇 본 실험', kind, participants: 0 });
  await ok('operator', 'PUT', `/api/operator/experiments/${id}/config`, { mode: 'shared', ...(responseSource ? { responseSource } : {}) });
  // 봇 16명이 구글 로그인으로 스스로 등록합니다.
  for (let index = 1; index <= 16; index++) {
    const email = `bot${index}-${kind}@sim.local`;
    const login = await ok<{ state: { participant: { code: string } } }>(email, 'POST', '/api/login/google', { credential: fakeGoogleToken(email) });
    jars.set(login.state.participant.code, jars.get(email)!);
  }
  await ok('operator', 'POST', `/api/operator/experiments/${id}/assign`, {});
  await ok('operator', 'POST', `/api/operator/experiments/${id}/start`, {});
  const detail = await ok<{ participants: { code: string }[] }>('operator', 'GET', `/api/operator/experiments/${id}`);
  for (let period = 1; period <= 2; period++) {
    for (let day = 1; day <= 7; day++) {
      await Promise.all(detail.participants.map(participant => shop(participant.code)));
      await ok('operator', 'POST', `/api/operator/experiments/${id}/advance`, {});
    }
    if (period === 1) await ok('operator', 'POST', `/api/operator/experiments/${id}/next-period`, {});
  }
  return id;
}

function check(label: string, pass: boolean, detail = '') {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
  if (!pass) process.exitCode = 1;
}

try {
  await ok('operator', 'POST', '/api/login/google', { credential: fakeGoogleToken('operator@test.local') });
  console.log('1) 봇 예비 실험 진행 중…');
  const pilot = await runExperiment('pilot');
  const calibration = await ok<{ id: number; params: Record<string, number>; diagnostics: { notes: string[] } }>('operator', 'POST', '/api/operator/calibrations', { sourceExperimentId: pilot });
  console.log('   예비 보정값(봇 행동에서 추정, 실제 반응 아님):', JSON.stringify(calibration.params));
  console.log('2) 보정값을 적용한 봇 본 실험 진행 중…');
  const main = await runExperiment('main', `calibration:${calibration.id}`);

  const store = app.store;
  console.log('\n[무결성 점검]');
  for (const experimentId of [pilot, main]) {
    const lots = store.all<{ id: number; received: number; on_hand: number; status: string; sold: number; wasted: number }>(
      `SELECT l.id, l.received, l.on_hand, l.status,
        (SELECT COALESCE(SUM(quantity), 0) FROM order_lines x WHERE x.lot_id = l.id) AS sold,
        (SELECT COALESCE(SUM(quantity), 0) FROM waste w WHERE w.lot_id = l.id) AS wasted
       FROM lots l JOIN marts m ON m.id = l.mart_id WHERE m.experiment_id = ?`, experimentId,
    );
    const broken = lots.filter(lot => lot.received !== lot.sold + lot.wasted + (lot.status === 'expired' ? 0 : lot.on_hand));
    check(`실험 #${experimentId} 로트 ${lots.length}개: 입고 = 판매 + 폐기 + 기말 재고(재고 초과 판매 없음)`, broken.length === 0, broken.length ? `${broken.length}개 불일치` : '');
    check(`실험 #${experimentId} 음수 재고 없음`, lots.every(lot => lot.on_hand >= 0));
    const results = await ok<{ cells: Record<string, number>[] }>('operator', 'GET', `/api/operator/experiments/${experimentId}/results`);
    const identities = results.cells.every(cell =>
      cell.listSales - cell.discountCost === cell.netSales
      && cell.netSales - cell.pointsUsed === cell.cashSales
      && cell.receivedCost === cell.cogsSold + cell.wasteCost + cell.endingCost
      && cell.profitExcludingRemaining === cell.cashSales - cell.cogsSold - cell.wasteCost - cell.disposalFees
      && cell.profitFullRedemption === cell.profitExcludingRemaining - cell.pointsRemaining);
    check(`실험 #${experimentId} 회계 항등식(할인·포인트 중복 차감 없음)`, identities);
    const budgetOk = store.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM (SELECT o.participant_id, o.period, SUM(o.cash_paid) AS spent FROM orders o JOIN participants p ON p.id = o.participant_id
       WHERE p.experiment_id = ? GROUP BY o.participant_id, o.period) WHERE spent > ?`, experimentId, 50_000)!.n === 0;
    check(`실험 #${experimentId} 참가자별 기간 지출 ≤ 예산`, budgetOk);
    const pointsOk = store.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM point_ledger u WHERE u.kind = 'use' AND u.participant_id IN (SELECT id FROM participants WHERE experiment_id = ?)
       AND u.amount > (SELECT COALESCE(SUM(amount), 0) FROM point_ledger e WHERE e.kind = 'earn' AND e.participant_id = u.participant_id AND e.period = u.period AND e.available_from_day <= u.day)
         - (SELECT COALESCE(SUM(amount), 0) FROM point_ledger x WHERE x.kind = 'use' AND x.participant_id = u.participant_id AND x.period = u.period AND x.id < u.id)`, experimentId)!.n === 0;
    check(`실험 #${experimentId} 포인트는 사용 가능 시점부터, 보유액 안에서만 사용`, pointsOk);
  }
  check('같은 결제 키 동시 2회 전송 → 주문 1건', stats.duplicateOrders === 0, `중복 응답 ${stats.duplicateReplays}회, 새 주문 중복 ${stats.duplicateOrders}회`);
  const chain = await ok<{ ok: boolean; count: number }>('operator', 'GET', '/api/operator/events/verify');
  check('기록 해시 체인', chain.ok, `${chain.count}건`);
  const snapshot = store.get<{ payload: string }>("SELECT payload FROM events WHERE experiment_id = ? AND type = 'experiment_started'", main)!;
  check('본 실험 시작 기록에 보정값 출처 고정', JSON.parse(snapshot.payload).settings.response.source === `calibration:${calibration.id}`);
  console.log(`요청 ${stats.requests}건, 결제 ${stats.checkouts}건, 재고 경합으로 거절된 담기 ${stats.conflicts}건`);

  const results = await ok<{ byPolicy: Record<string, number | string | null>[] }>('operator', 'GET', `/api/operator/experiments/${main}/results`);
  console.log('\n[봇 본 실험 정책별 합계 — 봇 규칙의 결과일 뿐 정책 효과의 근거가 아님]');
  const keys: [string, string][] = [['netSales', '매출'], ['discountCost', '할인 비용'], ['pointsIssued', '포인트 지급'], ['pointsUsed', '포인트 사용'],
    ['pointsRemaining', '포인트 잔액'], ['wasteUnits', '폐기량'], ['wasteRate', '폐기율'], ['profitExcludingRemaining', '손익(잔여 제외)'],
    ['profitFullRedemption', '손익(전액 사용)'], ['revisitRate', '재방문율'], ['missionAchievement', '미션 달성도']];
  for (const [key, label] of keys) {
    const row = results.byPolicy.map(policy => {
      const value = policy[key];
      const text = typeof value === 'number' ? (key.endsWith('Rate') || key === 'missionAchievement' ? (value * 100).toFixed(1) + '%' : Math.round(value).toLocaleString('ko-KR')) : '—';
      return `${policy.name}: ${text}`;
    }).join(' | ');
    console.log(`  ${label.padEnd(10)} ${row}`);
  }
} finally {
  app.close();
  rmSync(directory, { recursive: true, force: true });
}
