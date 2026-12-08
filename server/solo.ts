// 개인 진행 모드: 참가자마다 개인 마트와 개인 가상 시계를 둡니다.
// - 운영자는 실험 기간(실제 시각)만 열고 닫거나 늘리고 줄입니다.
// - 참가자는 그 기간 안에서 자기 속도로 1기간 7일, 2기간 7일을 진행합니다. 시간은 기본 속도로 흐르고, 배속하거나 바로 넘길 수 있습니다.
// - 같은 마트의 다른 손님은 가상 구매자(기준 인원 - 1명)가 대신합니다. 매일 마감 때 미션 평균 수요만큼, 혜택에 반응해 삽니다.
// 장보기·결제·폐기·포인트 계산은 공유 모드와 같은 함수를 씁니다.
import { discountFactor, pointFactor } from '../shared/pointsModel.ts';
import { appendEvent } from './events.ts';
import { averageMissionUnits, closeMartDay, openMartDay, personalOf, priorMissionDemand, stockMart } from './experiment.ts';
import {
  HttpError, configOf, isSolo, loadExperiment, martById, martsOf, periodsOf, productsOf, responseOf,
  type ExperimentRow, type LotRow, type MartRow, type ParticipantRow,
} from './model.ts';
import type { Store } from './store.ts';

export type ClockRow = {
  participant_id: number; status: 'running' | 'intermission' | 'completed'; period: number; day: number; day_open: number;
  elapsed_ms: number; speed: number; last_tick_at: number; started_at: string; finished_at: string | null;
};

export const SPEEDS = [1, 2, 4, 8];
/** 브라우저가 닫혀 있던 시간은 세지 않습니다. 요청 사이 간격이 이보다 길면 이만큼만 흐른 것으로 봅니다. */
const MAX_GAP_MS = 30_000;
export const INACTIVITY_MS = 30 * 60_000;
type StopReason = 'inactivity' | 'experiment_ended';
const SIMULATION_ACTOR = 'system:simulation';

export const clockOf = (store: Store, participantId: number) =>
  store.get<ClockRow>('SELECT * FROM participant_clocks WHERE participant_id = ?', participantId);

export function dayMs(experiment: ExperimentRow) {
  return Math.max(0.1, configOf(experiment).dayMinutes ?? 5) * 60_000;
}

/** 공유 모드 코드가 그대로 쓰도록, 개인 시계를 실험 행의 상태·기간·일차처럼 보이게 합니다. */
export function overlayClock(store: Store, experiment: ExperimentRow, participantId: number): ExperimentRow {
  if (!isSolo(configOf(experiment))) return experiment;
  const clock = clockOf(store, participantId);
  if (!clock) return { ...experiment, status: experiment.status === 'completed' ? 'completed' : 'setup', period: 0, day: 0, day_open: 0 };
  return { ...experiment, status: clock.status, period: clock.period, day: clock.day, day_open: clock.status === 'running' ? clock.day_open : 0 };
}

/** 개인 진행 시작: 그룹을 정하고(인원이 적은 쪽, 같으면 그룹 코드 순서), 개인 마트에 1기간 재고를 넣고 1일차를 엽니다. */
export function joinSolo(store: Store, participantId: number) {
  return store.transaction(() => {
    const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId)!;
    const experiment = loadExperiment(store, participant.experiment_id);
    const config = configOf(experiment);
    if (!isSolo(config)) throw new HttpError(409, '개인 진행 실험이 아니에요.');
    if (clockOf(store, participantId)) return;
    if (experiment.status !== 'running') throw new HttpError(409, experiment.status === 'completed' ? '실험 기간이 끝났어요.' : '아직 실험 기간이 아니에요.');
    // 한 방식만 하는 실험은 그룹을 나누지 않고 모두 첫 그룹(A)에 넣습니다.
    const single = config.design === 'discount' || config.design === 'points';
    const groups = martsOf(store, experiment.id).slice(0, single ? 1 : undefined).map(mart => ({
      mart, members: store.get<{ n: number }>('SELECT COUNT(*) AS n FROM personal_marts WHERE group_mart_id = ? AND participant_id NOT IN (SELECT participant_id FROM test_participants)', mart.id)!.n,
    }));
    const fewest = Math.min(...groups.map(group => group.members));
    const { mart: group, members } = groups.find(group => group.members === fewest)!;
    const template = config.templates[members % config.templates.length].id;
    const martId = store.run('INSERT INTO marts (experiment_id, code, name, group_code, sequence) VALUES (?, ?, ?, ?, ?)',
      experiment.id, `${group.code}-${participant.code}`, group.name, group.group_code, group.base_sequence ?? group.sequence).id;
    store.run('INSERT INTO personal_marts (mart_id, participant_id, group_mart_id) VALUES (?, ?, ?)', martId, participantId, group.id);
    store.run('UPDATE participants SET mart_id = ?, template = ? WHERE id = ?', martId, template, participantId);
    store.run(`INSERT INTO participant_clocks (participant_id, status, period, day, day_open, elapsed_ms, speed, last_tick_at, started_at)
      VALUES (?, 'running', 1, 1, 1, 0, 1, ?, ?)`, participantId, Date.now(), new Date().toISOString());
    const mart = martById(store, martId)!;
    appendEvent(store, {
      experimentId: experiment.id, martId, period: 1, day: 1, actor: `participant:${participant.code}`, type: 'solo_joined',
      payload: { group: group.code, sequence: group.sequence, template, method: single ? '한 방식 실험: 그룹 하나' : '인원이 적은 그룹, 같으면 그룹 코드 순서', virtualShoppers: personalOf(store, config, martId)!.bots },
    });
    stockMart(store, experiment, mart, 1, 1);
    openMartDay(store, experiment, mart, 1, 1, 'system');
  });
}

/** 가상 구매자 판매: 상품별 평균 미션 수요 × 가상 구매자 수. 오래된 로트는 기본 점유율에 혜택 반응을 곱한 만큼 가져갑니다. */
function runVirtualShoppers(store: Store, experiment: ExperimentRow, mart: MartRow, period: number, day: number, assumedDemand?: ReadonlyMap<number, number>) {
  const config = configOf(experiment);
  const personal = personalOf(store, config, mart.id);
  if (!personal || (personal.bots <= 0 && !assumedDemand)) return;
  const { params } = responseOf(store, config);
  const products = productsOf(store, experiment.id);
  const perDay = priorMissionDemand(products, averageMissionUnits(store, experiment.id, config), config.daysPerPeriod, params.extraDemand, config.spreadExtraDemand === true);
  let seed = (mart.id * 7919 + period * 104729 + day * 1299709) >>> 0;
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const sold: { sku: string; lotId: number; quantity: number }[] = [];
  for (const product of products) {
    const demand = (perDay.get(product.id) ?? 0) * personal.bots + (assumedDemand?.get(product.id) ?? 0);
    if (demand <= 0) continue;
    const lots = store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND product_id = ? AND status = 'active' AND on_hand > 0 ORDER BY expiry_day, id", mart.id, period, product.id);
    if (!lots.length) continue;
    const newest = lots[lots.length - 1];
    let left = demand;
    for (const lot of lots) {
      const factor = lot.discount_rate > 0 ? discountFactor(lot.discount_rate, params) : lot.point_rate > 0 ? pointFactor(lot.point_rate, params) : 1;
      const want = lot === newest ? left : Math.min(left, demand * Math.min(1, params.olderLotShare * factor));
      const quantity = Math.min(lot.on_hand, Math.floor(want + random()));
      left = Math.max(0, left - quantity);
      if (quantity <= 0) continue;
      const price = product.price * (1 - lot.discount_rate);
      store.run('UPDATE lots SET on_hand = on_hand - ? WHERE id = ?', quantity, lot.id);
      store.run('INSERT INTO bot_sales (lot_id, mart_id, period, day, product_id, quantity, unit_price, discount_rate, point_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        lot.id, mart.id, period, day, product.id, quantity, price, lot.discount_rate, lot.point_rate);
      sold.push({ sku: product.sku, lotId: lot.id, quantity });
    }
  }
  if (sold.length) appendEvent(store, {
    experimentId: experiment.id, martId: mart.id, period, day, actor: assumedDemand ? SIMULATION_ACTOR : 'system',
    type: 'virtual_shoppers', payload: { shoppers: personal.bots + Number(!!assumedDemand), sold },
  });
}

function closePersonalDay(store: Store, experiment: ExperimentRow, mart: MartRow, period: number, day: number, actor: string, assumedDemand?: ReadonlyMap<number, number>) {
  runVirtualShoppers(store, experiment, mart, period, day, assumedDemand);
  closeMartDay(store, experiment, mart.id, period, day, assumedDemand ? SIMULATION_ACTOR : 'system');
  appendEvent(store, { experimentId: experiment.id, martId: mart.id, period, day, actor, type: 'day_closed', payload: { personal: true } });
}

function closePersonalPeriod(store: Store, martId: number, period: number) {
  store.run("UPDATE lots SET status = 'closed' WHERE mart_id = ? AND period = ? AND status IN ('active', 'scheduled')", martId, period);
}

/** 개인 하루 마감: 장바구니 비우기 → 가상 구매자 → 폐기 → 다음 날 또는 기간 끝 */
function advance(store: Store, participantId: number, actor: string) {
  const clock = clockOf(store, participantId)!;
  if (clock.status !== 'running') return;
  const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId)!;
  const experiment = loadExperiment(store, participant.experiment_id);
  const config = configOf(experiment);
  const mart = martById(store, participant.mart_id!)!;
  const { period, day } = clock;
  store.run('DELETE FROM cart_items WHERE participant_id = ?', participantId);
  closePersonalDay(store, experiment, mart, period, day, actor);
  if (day < config.daysPerPeriod) {
    store.run('UPDATE participant_clocks SET day = ?, day_open = 1 WHERE participant_id = ?', day + 1, participantId);
    openMartDay(store, experiment, mart, period, day + 1, 'system');
    return;
  }
  closePersonalPeriod(store, mart.id, period);
  const done = period >= periodsOf(config);
  store.run('UPDATE participant_clocks SET status = ?, day_open = 0, elapsed_ms = 0, finished_at = ? WHERE participant_id = ?',
    done ? 'completed' : 'intermission', done ? new Date().toISOString() : null, participantId);
  appendEvent(store, { experimentId: experiment.id, martId: mart.id, period, actor, type: done ? 'solo_completed' : 'period_ended', payload: { personal: true } });
}

/** 흐른 시간만큼 개인 시계를 진행합니다. 참가자 요청마다 부릅니다. */
export function tickClock(store: Store, participantId: number, now = Date.now()) {
  const clock = clockOf(store, participantId);
  if (!clock) return;
  if (clock.status === 'completed') return;
  const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId)!;
  const experiment = loadExperiment(store, participant.experiment_id);
  if (experiment.status === 'running' && now - clock.last_tick_at >= INACTIVITY_MS) {
    stopPersonalShop(store, experiment, { ...clock, mart_id: participant.mart_id! }, 'inactivity', now);
    return;
  }
  if (clock.status !== 'running' || experiment.status !== 'running') {
    store.run('UPDATE participant_clocks SET last_tick_at = ? WHERE participant_id = ?', now, participantId);
    return;
  }
  const length = dayMs(experiment);
  let elapsed = clock.elapsed_ms + Math.min(MAX_GAP_MS, Math.max(0, now - clock.last_tick_at)) * clock.speed;
  for (let guard = 0; guard < 20 && elapsed >= length; guard++) {
    elapsed -= length;
    advance(store, participantId, 'clock');
    if (clockOf(store, participantId)!.status !== 'running') { elapsed = 0; break; }
  }
  store.run('UPDATE participant_clocks SET elapsed_ms = ?, last_tick_at = ? WHERE participant_id = ?', elapsed, now, participantId);
}

export function clockAction(store: Store, participantId: number, action: string, speed?: number) {
  return store.transaction(() => {
    const participant = store.get<ParticipantRow>('SELECT experiment_id FROM participants WHERE id = ?', participantId)!;
    const experiment = loadExperiment(store, participant.experiment_id);
    if (action === 'start') return joinSolo(store, participantId);
    tickClock(store, participantId);
    const clock = clockOf(store, participantId);
    if (!clock) throw new HttpError(409, '먼저 시작해 주세요.');
    if (clock.status === 'completed') return;
    if (experiment.status !== 'running') throw new HttpError(409, '실험 기간이 끝났어요.');
    if (action === 'speed') {
      if (!SPEEDS.includes(Number(speed))) throw new HttpError(400, '속도가 올바르지 않아요.');
      store.run('UPDATE participant_clocks SET speed = ? WHERE participant_id = ?', Number(speed), participantId);
    } else if (action === 'skip') {
      if (clock.status !== 'running') throw new HttpError(409, '지금은 넘길 날이 없어요.');
      advance(store, participantId, 'participant');
      store.run('UPDATE participant_clocks SET elapsed_ms = 0 WHERE participant_id = ?', participantId);
    } else if (action === 'next-period') {
      if (clock.status !== 'intermission') throw new HttpError(409, '1기간을 마친 뒤에 2기간을 시작할 수 있어요.');
      const mart = martById(store, store.get<{ mart_id: number }>('SELECT mart_id FROM participants WHERE id = ?', participantId)!.mart_id)!;
      store.run("UPDATE participant_clocks SET status = 'running', period = 2, day = 1, day_open = 1, elapsed_ms = 0, last_tick_at = ? WHERE participant_id = ?", Date.now(), participantId);
      appendEvent(store, { experimentId: experiment.id, martId: mart.id, period: 2, actor: 'participant', type: 'period_started', payload: { personal: true, reset: '재고·예산·포인트를 기간 시작 조건으로 초기화' } });
      stockMart(store, experiment, mart, 2, 1);
      openMartDay(store, experiment, mart, 2, 1, 'system');
    } else if (action !== 'tick') {
      throw new HttpError(400, '알 수 없는 동작이에요.');
    }
  });
}

function stopPersonalShop(store: Store, experiment: ExperimentRow, clock: ClockRow & { mart_id: number }, reason: StopReason, now: number) {
  if (clock.status === 'running') {
    store.run('DELETE FROM cart_items WHERE participant_id = ?', clock.participant_id);
    closeMartDay(store, experiment, clock.mart_id, clock.period, clock.day);
  }
  store.run("UPDATE lots SET status = 'closed' WHERE mart_id = ? AND status IN ('active', 'scheduled')", clock.mart_id);
  const finishedAt = new Date(reason === 'inactivity' ? clock.last_tick_at + INACTIVITY_MS : now).toISOString();
  store.run("UPDATE participant_clocks SET status = 'completed', day_open = 0, finished_at = ? WHERE participant_id = ?", finishedAt, clock.participant_id);
  store.run('INSERT INTO participant_stops (participant_id, reason) VALUES (?, ?)', clock.participant_id, reason);
  appendEvent(store, {
    experimentId: experiment.id, martId: clock.mart_id, period: clock.period, day: clock.day,
    actor: 'system', type: reason === 'inactivity' ? 'solo_auto_completed' : 'solo_stopped',
    payload: { reason, stoppedAt: { period: clock.period, day: clock.day } },
  });
}

/** 실험 기간이 끝나면 진행 중인 개인 하루를 마감하고 남은 재고를 닫습니다. */
export function finalizeSolo(store: Store, experiment: ExperimentRow, endedAt: number) {
  for (const clock of store.all<ClockRow & { mart_id: number }>(
    `SELECT c.*, p.mart_id FROM participant_clocks c JOIN participants p ON p.id = c.participant_id WHERE p.experiment_id = ? AND c.status != 'completed'`, experiment.id,
  )) {
    const reason = clock.last_tick_at + INACTIVITY_MS <= endedAt ? 'inactivity' : 'experiment_ended';
    stopPersonalShop(store, experiment, clock, reason, endedAt);
  }
}

/** 참가자가 연결을 끊어도 서버 타이머와 Durable Object 알람이 개인 마트를 닫습니다. */
export function expireInactiveShops(store: Store, now = Date.now()) {
  return store.transaction(() => {
    const expired = store.all<ClockRow & { experiment_id: number; mart_id: number }>(
      `SELECT c.*, p.experiment_id, p.mart_id FROM participant_clocks c JOIN participants p ON p.id = c.participant_id
       JOIN experiments e ON e.id = p.experiment_id
       WHERE c.status IN ('running', 'intermission') AND e.status = 'running' AND c.last_tick_at <= ?`, now - INACTIVITY_MS,
    );
    for (const clock of expired) stopPersonalShop(store, loadExperiment(store, clock.experiment_id), clock, 'inactivity', now);
    return [...new Set(expired.map(clock => clock.experiment_id))];
  });
}

export function nextInactivityAt(store: Store) {
  const last = store.get<{ oldest: number | null }>(
    `SELECT MIN(c.last_tick_at) AS oldest FROM participant_clocks c JOIN participants p ON p.id = c.participant_id
     JOIN experiments e ON e.id = p.experiment_id WHERE c.status IN ('running', 'intermission') AND e.status = 'running'`,
  )?.oldest;
  return last == null ? undefined : last + INACTIVITY_MS;
}

const pendingCompletionSimulations = `
  SELECT p.id, p.experiment_id FROM participant_stops s JOIN participants p ON p.id = s.participant_id
  WHERE s.reason = 'inactivity'
    AND NOT EXISTS (SELECT 1 FROM participant_completion_simulations sim WHERE sim.participant_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM test_participants t WHERE t.participant_id = p.id)
  ORDER BY p.id LIMIT ?`;

export function hasPendingCompletionSimulations(store: Store) {
  return !!store.get(pendingCompletionSimulations, 1);
}

/** 기존 미접속 종료도 차례로 계산합니다. 참가자별로 한 트랜잭션을 사용합니다. */
export function simulatePendingCompletions(store: Store) {
  const rows = store.all<{ id: number; experiment_id: number }>(pendingCompletionSimulations, 3);
  for (const row of rows) store.transaction(() => simulateCompletion(store, row.id));
  return rows.map(row => row.experiment_id);
}

/** 실제 시계와 주문은 두고, 미접속 마감 시점부터 재고 시뮬레이션을 이어갑니다. */
function simulateCompletion(store: Store, participantId: number) {
  if (store.get('SELECT 1 FROM participant_completion_simulations WHERE participant_id = ?', participantId)) return;
  const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId)!;
  const clock = clockOf(store, participantId)!;
  const experiment = loadExperiment(store, participant.experiment_id);
  const config = configOf(experiment);
  const mart = martById(store, participant.mart_id!)!;
  const closed = !!store.get("SELECT 1 FROM events WHERE mart_id = ? AND period = ? AND day = ? AND type = 'day_closed' LIMIT 1", mart.id, clock.period, clock.day);
  const firstPeriod = closed && clock.day === config.daysPerPeriod ? clock.period + 1 : clock.period;
  const firstDay = firstPeriod > clock.period ? 1 : clock.day + Number(closed);
  const missionUnits = store.all<{ product_id: number; units: number }>(
    'SELECT product_id, SUM(quantity) AS units FROM missions WHERE experiment_id = ? AND template = ? GROUP BY product_id',
    experiment.id, participant.template,
  );
  const { params } = responseOf(store, config);
  const demand = priorMissionDemand(productsOf(store, experiment.id), new Map(missionUnits.map(row => [row.product_id, row.units])),
    config.daysPerPeriod, params.extraDemand, config.spreadExtraDemand === true);
  const replacedWaste = closed ? [] : store.all<{ lot_id: number; quantity: number }>(
    'SELECT lot_id, quantity FROM waste WHERE mart_id = ? AND period = ? AND day = ?', mart.id, clock.period, clock.day,
  );
  let days = 0;
  for (let period = firstPeriod; period <= periodsOf(config); period++) {
    if (period > clock.period) stockMart(store, experiment, mart, period, 1);
    for (let day = period === firstPeriod ? firstDay : 1; day <= config.daysPerPeriod; day++) {
      const stoppedDay = period === clock.period && day === clock.day;
      if (stoppedDay) {
        // 직전 조기 마감의 재고와 폐기만 복원합니다. 당일 구매·혜택과 앞선 날짜는 그대로 사용합니다.
        store.run(`UPDATE lots SET status = CASE WHEN arrival_day <= ? THEN 'active' ELSE 'scheduled' END
          WHERE mart_id = ? AND period = ? AND status = 'closed'`, day, mart.id, period);
        store.run("UPDATE lots SET status = 'active' WHERE mart_id = ? AND period = ? AND expiry_day = ? AND status = 'expired'", mart.id, period, day);
        for (const lot of replacedWaste) store.run('UPDATE lots SET on_hand = ? WHERE id = ?', lot.quantity, lot.lot_id);
        store.run('DELETE FROM waste WHERE mart_id = ? AND period = ? AND day = ?', mart.id, period, day);
      } else {
        openMartDay(store, experiment, mart, period, day, SIMULATION_ACTOR);
      }
      const assumed = new Map(demand);
      if (stoppedDay) {
        const bought = store.all<{ product_id: number; units: number }>(
          `SELECT l.product_id, SUM(l.quantity) AS units FROM order_lines l JOIN orders o ON o.id = l.order_id
           WHERE o.participant_id = ? AND o.period = ? AND o.day = ? GROUP BY l.product_id`, participantId, period, day,
        );
        for (const row of bought) assumed.set(row.product_id, Math.max(0, (demand.get(row.product_id) ?? 0) - row.units));
      }
      closePersonalDay(store, experiment, mart, period, day, SIMULATION_ACTOR, assumed);
      days++;
    }
    closePersonalPeriod(store, mart.id, period);
  }
  store.run('INSERT INTO participant_completion_simulations (participant_id, first_period, first_day, days, simulated_at) VALUES (?, ?, ?, ?, ?)',
    participantId, firstPeriod, firstDay, days, new Date().toISOString());
  appendEvent(store, {
    experimentId: experiment.id, martId: mart.id, period: firstPeriod, day: firstDay, actor: SIMULATION_ACTOR,
    type: 'solo_completion_simulated', payload: { days, replacedWaste, demand: 'assigned_mission' },
  });
}

/** 미접속으로 닫힌 개인 마트를 운영자가 완료 집계에 포함합니다. */
export function forceCompleteInactiveShop(store: Store, experimentId: number, participantId: number, actor: string) {
  return store.transaction(() => {
    const row = store.get<{
      mart_id: number | null; status: string | null; reason: StopReason | null;
      period: number | null; day: number | null; forced_at: string | null; test: number;
    }>(
      `SELECT p.mart_id, c.status, s.reason, c.period, c.day, f.completed_at AS forced_at,
              EXISTS (SELECT 1 FROM test_participants WHERE participant_id = p.id) AS test
       FROM participants p
       LEFT JOIN participant_clocks c ON c.participant_id = p.id
       LEFT JOIN participant_stops s ON s.participant_id = p.id
       LEFT JOIN participant_forced_completions f ON f.participant_id = p.id
       WHERE p.experiment_id = ? AND p.id = ?`, experimentId, participantId,
    );
    if (!row) throw new HttpError(404, '이 실험에서 참가자를 찾을 수 없어요.');
    if (row.test || row.status !== 'completed' || row.reason !== 'inactivity') {
      throw new HttpError(409, '미접속 종료된 일반 참가자만 강제 완료할 수 있어요.');
    }
    simulateCompletion(store, participantId);
    if (row.forced_at) return { changed: false, completedAt: row.forced_at };
    const completedAt = new Date().toISOString();
    store.run('INSERT INTO participant_forced_completions (participant_id, completed_at) VALUES (?, ?)', participantId, completedAt);
    appendEvent(store, {
      experimentId, martId: row.mart_id ?? undefined, period: row.period ?? undefined, day: row.day ?? undefined,
      actor, type: 'solo_force_completed', payload: { participantId, reason: row.reason, completedAt },
    });
    return { changed: true, completedAt };
  });
}

/** 참가자 화면에 보낼 시계 정보 */
export function clockView(store: Store, participantId: number) {
  const clock = clockOf(store, participantId);
  const participant = store.get<ParticipantRow>('SELECT experiment_id FROM participants WHERE id = ?', participantId)!;
  const experiment = loadExperiment(store, participant.experiment_id);
  if (!isSolo(configOf(experiment))) return undefined;
  const length = dayMs(experiment);
  return {
    started: !!clock,
    stopReason: clock?.status === 'completed' ? store.get<{ reason: StopReason }>('SELECT reason FROM participant_stops WHERE participant_id = ?', participantId)?.reason : undefined,
    canStart: !clock && experiment.status === 'running',
    speed: clock?.speed ?? 1,
    speeds: SPEEDS,
    dayMs: length,
    elapsedMs: clock?.elapsed_ms ?? 0,
    remainingMs: clock && clock.status === 'running' ? Math.max(0, (length - clock.elapsed_ms) / clock.speed) : null,
    endsAt: store.get<{ end_at: string }>('SELECT end_at FROM schedules WHERE experiment_id = ?', experiment.id)?.end_at ?? null,
  };
}

/** 운영자 화면: 참가자별 진행 상황 */
export function soloProgress(store: Store, experimentId: number) {
  return store.all<{ participant_id: number; code: string; email: string | null; test: number; group_code: string | null; sequence: string | null; status: string | null; stop_reason: StopReason | null; forced_at: string | null; simulated_days: number | null; period: number | null; day: number | null; speed: number | null; started_at: string | null; finished_at: string | null; orders: number; spent: number; waste: number }>(
    `SELECT p.id AS participant_id, p.code, g.email, EXISTS (SELECT 1 FROM test_participants t WHERE t.participant_id = p.id) AS test, m.group_code, m.sequence, c.status, s.reason AS stop_reason, f.completed_at AS forced_at, sim.days AS simulated_days, c.period, c.day, c.speed, c.started_at, c.finished_at,
            (SELECT COUNT(*) FROM orders o WHERE o.participant_id = p.id) AS orders,
            (SELECT COALESCE(SUM(cash_paid), 0) FROM orders o WHERE o.participant_id = p.id) AS spent,
            (SELECT COALESCE(SUM(quantity), 0) FROM waste w WHERE w.mart_id = p.mart_id) AS waste
     FROM participants p LEFT JOIN participant_clocks c ON c.participant_id = p.id LEFT JOIN marts m ON m.id = p.mart_id
     LEFT JOIN google_accounts g ON g.participant_id = p.id LEFT JOIN participant_stops s ON s.participant_id = p.id
     LEFT JOIN participant_forced_completions f ON f.participant_id = p.id
     LEFT JOIN participant_completion_simulations sim ON sim.participant_id = p.id WHERE p.experiment_id = ? ORDER BY p.code`, experimentId,
  );
}
