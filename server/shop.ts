// 참가자 화면: 입장(방문), 진열 재고, 장바구니 확보, 가상 결제, 포인트, 구매 내역
import { scheduleOf, scheduleTimeline } from './schedule.ts';
import { clockView, overlayClock } from './solo.ts';
import { surveyState } from './survey.ts';
import { evaluateMissions } from '../shared/missions.ts';
import { checkoutTotals, policyFor, remainingDays, salePrice, type PricedLine } from '../shared/pricing.ts';
import type { Store } from './store.ts';
import { appendEvent } from './events.ts';
import {
  HttpError, configOf, loadExperiment, martById, periodsOf, productsOf, virtualDate,
  type LotRow, type MartRow, type MissionRow, type OrderLineRow, type OrderRow, type ParticipantRow,
} from './model.ts';

const now = () => new Date().toISOString();

export function participantContext(store: Store, participantId: number) {
  const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId);
  if (!participant) throw new HttpError(401, '참가자 정보를 찾을 수 없어요. 다시 로그인해 주세요.');
  // 개인 진행 실험이면 개인 시계(기간·일차)를 실험 상태처럼 씁니다.
  const experiment = overlayClock(store, loadExperiment(store, participant.experiment_id), participant.id);
  const config = configOf(experiment);
  const mart = participant.mart_id ? martById(store, participant.mart_id) : undefined;
  return { participant, experiment, config, mart };
}

type Context = ReturnType<typeof participantContext>;

function requireOpen(context: Context): asserts context is Context & { mart: MartRow } {
  const { experiment, mart } = context;
  if (!mart) throw new HttpError(409, '아직 마트가 배정되지 않았어요.');
  if (experiment.status !== 'running' || !experiment.day_open) throw new HttpError(409, '지금은 영업 시간이 아니에요.');
}

function visited(store: Store, context: Context) {
  return !!store.get('SELECT 1 FROM visits WHERE participant_id = ? AND period = ? AND day = ?', context.participant.id, context.experiment.period, context.experiment.day);
}

export function pointBalance(store: Store, participantId: number, period: number, day: number) {
  const row = store.get<{ usable: number; pending: number; used: number; earned: number }>(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'earn' AND available_from_day <= ? THEN amount END), 0) AS usable,
            COALESCE(SUM(CASE WHEN kind = 'earn' AND available_from_day > ? THEN amount END), 0) AS pending,
            COALESCE(SUM(CASE WHEN kind = 'use' THEN amount END), 0) AS used,
            COALESCE(SUM(CASE WHEN kind = 'earn' THEN amount END), 0) AS earned
     FROM point_ledger WHERE participant_id = ? AND period = ?`, day, day, participantId, period,
  )!;
  return { usable: row.usable - row.used, pending: row.pending, used: row.used, earned: row.earned };
}

export function budgetLeft(store: Store, context: Context) {
  const spent = store.get<{ spent: number | null }>('SELECT SUM(cash_paid) AS spent FROM orders WHERE participant_id = ? AND period = ?',
    context.participant.id, context.experiment.period)!.spent ?? 0;
  return context.config.budget - spent;
}

export function availability(store: Store, martId: number, period: number) {
  const rows = store.all<{ id: number; on_hand: number; reserved: number }>(
    `SELECT l.id, l.on_hand, COALESCE(SUM(c.quantity), 0) AS reserved FROM lots l LEFT JOIN cart_items c ON c.lot_id = l.id
     WHERE l.mart_id = ? AND l.period = ? AND l.status = 'active' GROUP BY l.id`, martId, period,
  );
  return Object.fromEntries(rows.map(row => [row.id, { onHand: row.on_hand, available: Math.max(0, row.on_hand - row.reserved) }]));
}

function missionsFor(store: Store, context: Context) {
  const { participant, experiment } = context;
  if (!participant.template) return undefined;
  const tasks = store.all<MissionRow>('SELECT * FROM missions WHERE experiment_id = ? AND template = ? ORDER BY use_day, id', experiment.id, participant.template)
    .map(row => ({ id: row.id, productId: row.product_id, quantity: row.quantity, useDay: row.use_day }));
  const purchases = store.all<{ product_id: number; day: number; expiry_day: number; quantity: number }>(
    `SELECT l.product_id, o.day, l.expiry_day, SUM(l.quantity) AS quantity FROM order_lines l JOIN orders o ON o.id = l.order_id
     WHERE o.participant_id = ? AND o.period = ? GROUP BY l.product_id, o.day, l.expiry_day`, participant.id, experiment.period,
  ).map(row => ({ productId: row.product_id, day: row.day, expiryDay: row.expiry_day, quantity: row.quantity }));
  const template = context.config.templates.find(item => item.id === participant.template);
  return { template, ...evaluateMissions(tasks, purchases) };
}

function cartLines(store: Store, context: Context) {
  return store.all<{ lot_id: number; quantity: number; product_id: number; expiry_day: number; discount_rate: number; point_rate: number; price: number; status: string }>(
    `SELECT c.lot_id, c.quantity, l.product_id, l.expiry_day, l.discount_rate, l.point_rate, p.price, l.status
     FROM cart_items c JOIN lots l ON l.id = c.lot_id JOIN products p ON p.id = l.product_id WHERE c.participant_id = ? ORDER BY c.rowid`,
    context.participant.id,
  ).map(row => ({
    lotId: row.lot_id, productId: row.product_id, quantity: row.quantity, expiryDay: row.expiry_day,
    listPrice: row.price, unitPrice: salePrice(row.price, row.discount_rate), discountRate: row.discount_rate, pointRate: row.point_rate,
  }));
}

/** 참가자 화면의 상단 상태(실험 단계, 가상 날짜, 예산, 포인트, 미션, 장바구니) */
/** 일정이 있으면 다음에 하루가 넘어가거나 실험이 시작·종료되는 실제 시각 */
function nextChangeAt(store: Store, experimentId: number, daysPerPeriod: number, solo: boolean, periods: number) {
  const schedule = scheduleOf(store, experimentId);
  if (!schedule) return null;
  // 개인 진행에서는 실험 기간이 열리는 시각만 알려 줍니다(하루는 개인 시계가 넘깁니다).
  if (solo) return Date.parse(schedule.start_at) > Date.now() ? schedule.start_at : null;
  return scheduleTimeline(schedule, daysPerPeriod, Date.now(), periods).nextAt;
}

export function participantState(store: Store, participantId: number) {
  const context = participantContext(store, participantId);
  const { participant, experiment, config, mart } = context;
  const period = Math.max(1, experiment.period);
  const day = Math.max(1, experiment.day);
  const policy = mart && experiment.period > 0 ? policyFor(mart.sequence, experiment.period) : null;
  const balance = experiment.period > 0 ? pointBalance(store, participant.id, experiment.period, experiment.day) : { usable: 0, pending: 0, used: 0, earned: 0 };
  return {
    participant: { id: participant.id, code: participant.code },
    experiment: {
      id: experiment.id, name: experiment.name, status: experiment.status, period: experiment.period, day: experiment.day,
      dayOpen: !!experiment.day_open, daysPerPeriod: config.daysPerPeriod, pointsUsableNow: !!config.pointsUsableNow,
      date: virtualDate(experiment.start_date, period, day, config.daysPerPeriod), startDate: experiment.start_date,
      nextChangeAt: nextChangeAt(store, experiment.id, config.daysPerPeriod, config.mode === 'solo', periodsOf(config)),
      periods: periodsOf(config),
      design: config.design ?? 'crossover',
    },
    solo: clockView(store, participant.id),
    preview: !!store.get('SELECT 1 FROM test_participants WHERE participant_id = ?', participant.id),
    survey: surveyState(store, participant.id),
    mart: mart ? { id: mart.id, code: mart.code, name: mart.name } : null,
    policy,
    budget: { total: config.budget, left: experiment.period > 0 ? budgetLeft(store, context) : config.budget },
    points: balance,
    visitedToday: experiment.period > 0 && visited(store, context),
    mission: experiment.period > 0 ? missionsFor(store, context) : undefined,
    cart: cartLines(store, context),
    cartHoldMinutes: config.cartHoldMinutes,
  };
}

/** 참가자가 속한 마트의 진열 상품과 로트별 공유 재고 */
export function catalogFor(store: Store, participantId: number) {
  const context = participantContext(store, participantId);
  const { experiment, config, mart, participant } = context;
  const products = productsOf(store, experiment.id);
  const lots = mart && experiment.period > 0
    ? store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status = 'active' ORDER BY expiry_day", mart.id, experiment.period)
    : [];
  const stock = mart && experiment.period > 0 ? availability(store, mart.id, experiment.period) : {};
  const mine = new Map(store.all<{ lot_id: number; quantity: number }>('SELECT lot_id, quantity FROM cart_items WHERE participant_id = ?', participant.id)
    .map(row => [row.lot_id, row.quantity]));
  return {
    period: experiment.period, day: experiment.day, dayOpen: !!experiment.day_open,
    products: products.map(product => ({
      id: product.id, sku: product.sku, name: product.name, label: product.label, department: product.department, form: product.form,
      color: product.color, art: product.art, size: product.size, price: product.price, perishable: !!product.perishable,
      lots: lots.filter(lot => lot.product_id === product.id && (lot.on_hand > 0 || mine.has(lot.id))).map(lot => ({
        id: lot.id,
        expiryDay: lot.expiry_day,
        expiryDate: virtualDate(experiment.start_date, experiment.period, lot.expiry_day, config.daysPerPeriod),
        remainingDays: remainingDays(lot.expiry_day, experiment.day),
        onHand: stock[lot.id]?.onHand ?? lot.on_hand,
        available: stock[lot.id]?.available ?? 0,
        inMyCart: mine.get(lot.id) ?? 0,
        discountRate: lot.discount_rate,
        pointRate: lot.point_rate,
        unitPrice: salePrice(product.price, lot.discount_rate),
      })),
    })),
  };
}

export function enterStore(store: Store, participantId: number) {
  return store.transaction(() => {
    const context = participantContext(store, participantId);
    requireOpen(context);
    const { experiment, participant, mart } = context;
    const inserted = store.run('INSERT OR IGNORE INTO visits (participant_id, mart_id, period, day, entered_at) VALUES (?, ?, ?, ?, ?)',
      participant.id, mart.id, experiment.period, experiment.day, now()).changes;
    if (inserted) {
      appendEvent(store, { experimentId: experiment.id, martId: mart.id, period: experiment.period, day: experiment.day, actor: `participant:${participant.code}`, type: 'visit', payload: {} });
    }
    return { firstVisit: inserted > 0 };
  });
}

/** 상품을 장바구니에 담으면 그 수량을 다른 참가자가 가져갈 수 없도록 확보합니다. */
export function updateCart(store: Store, participantId: number, lotId: number, delta: number) {
  if (!Number.isInteger(lotId) || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 50) throw new HttpError(400, '담을 수량이 올바르지 않아요.');
  return store.transaction(() => {
    const context = participantContext(store, participantId);
    requireOpen(context);
    const { experiment, participant, mart } = context;
    if (!visited(store, context)) throw new HttpError(409, '먼저 마트에 입장해 주세요.');
    const lot = store.get<LotRow>("SELECT * FROM lots WHERE id = ? AND mart_id = ? AND period = ? AND status = 'active'", lotId, mart.id, experiment.period);
    if (!lot) throw new HttpError(404, '지금 판매하지 않는 상품이에요.');
    const current = store.get<{ quantity: number }>('SELECT quantity FROM cart_items WHERE participant_id = ? AND lot_id = ?', participant.id, lotId)?.quantity ?? 0;
    const next = Math.max(0, current + delta);
    if (next > current) {
      const reserved = store.get<{ total: number }>('SELECT COALESCE(SUM(quantity), 0) AS total FROM cart_items WHERE lot_id = ?', lotId)!.total;
      const available = lot.on_hand - reserved;
      if (next - current > available) {
        throw new HttpError(409, available > 0 ? `남은 재고가 ${available}개예요.` : '다른 참가자가 먼저 담아 재고가 없어요.');
      }
    }
    if (next === current) return { martId: mart.id, quantity: current };
    if (next === 0) store.run('DELETE FROM cart_items WHERE participant_id = ? AND lot_id = ?', participant.id, lotId);
    else {
      store.run(`INSERT INTO cart_items (participant_id, lot_id, quantity, updated_at) VALUES (?, ?, ?, ?)
                 ON CONFLICT (participant_id, lot_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`,
      participant.id, lotId, next, now());
    }
    store.run('UPDATE cart_items SET updated_at = ? WHERE participant_id = ?', now(), participant.id);
    appendEvent(store, {
      experimentId: experiment.id, martId: mart.id, period: experiment.period, day: experiment.day, actor: `participant:${participant.code}`,
      type: next > current ? 'cart_add' : 'cart_remove', payload: { lotId, productId: lot.product_id, from: current, to: next },
    });
    return { martId: mart.id, quantity: next };
  });
}

/** 적립 포인트를 쓸 수 있게 되기까지의 날 수: 바로 다음 결제부터면 0, 아니면 다음 날(1) */
function usableDelay(config: { pointsUsableNow?: boolean }) {
  return config.pointsUsableNow ? 0 : 1;
}

function receiptOf(store: Store, order: OrderRow) {
  const usableFrom = store.get<{ day: number }>("SELECT available_from_day AS day FROM point_ledger WHERE order_id = ? AND kind = 'earn'", order.id)?.day ?? order.day + 1;
  const lines = store.all<OrderLineRow & { name: string; sku: string }>(
    'SELECT l.*, p.name, p.sku FROM order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = ? ORDER BY l.id', order.id,
  );
  return {
    id: order.id, receiptNo: order.receipt_no, period: order.period, day: order.day, policy: order.policy,
    listTotal: order.list_total, discountTotal: order.discount_total, netTotal: order.net_total, pointsUsed: order.points_used,
    cashPaid: order.cash_paid, pointsEarned: order.points_earned, pointsCapped: order.points_capped, usableFromDay: usableFrom, createdAt: order.created_at,
    lines: lines.map(line => ({
      sku: line.sku, name: line.name, quantity: line.quantity, listPrice: line.list_price, unitPrice: line.unit_price,
      discountRate: line.discount_rate, pointRate: line.point_rate, expiryDay: line.expiry_day, remainingDays: line.remaining_days,
      pointsEarned: Math.round(line.points_earned * 10) / 10,
    })),
  };
}

export type Receipt = ReturnType<typeof receiptOf>;

/**
 * 가상 결제. 한 트랜잭션 안에서 재고·예산·포인트를 다시 확인하고 차감합니다.
 * 같은 결제 키로 다시 요청하면 새 주문을 만들지 않고 처음 영수증을 돌려줍니다(중복 결제 방지).
 */
export function checkout(store: Store, participantId: number, request: { pointsToUse?: unknown; idempotencyKey?: unknown }) {
  const key = typeof request.idempotencyKey === 'string' ? request.idempotencyKey : '';
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new HttpError(400, '결제 요청 키가 올바르지 않아요.');
  const pointsToUse = request.pointsToUse === undefined ? 0 : request.pointsToUse;
  if (typeof pointsToUse !== 'number' || !Number.isInteger(pointsToUse) || pointsToUse < 0) throw new HttpError(400, '사용할 포인트는 0 이상의 정수로 입력해 주세요.');
  return store.transaction(() => {
    const context = participantContext(store, participantId);
    const duplicate = store.get<OrderRow>('SELECT * FROM orders WHERE participant_id = ? AND idempotency_key = ?', participantId, key);
    if (duplicate) return { receipt: receiptOf(store, duplicate), duplicate: true, martId: duplicate.mart_id };
    requireOpen(context);
    const { experiment, participant, mart, config } = context;
    if (!visited(store, context)) throw new HttpError(409, '먼저 마트에 입장해 주세요.');
    const items = store.all<LotRow & { cart_quantity: number; lot_id: number; price: number; cost: number }>(
      `SELECT c.quantity AS cart_quantity, c.lot_id, l.*, p.price, p.cost FROM cart_items c
       JOIN lots l ON l.id = c.lot_id JOIN products p ON p.id = l.product_id WHERE c.participant_id = ? ORDER BY c.rowid`, participant.id,
    );
    if (!items.length) throw new HttpError(409, '장바구니가 비어 있어요.');
    for (const item of items) {
      if (item.status !== 'active' || item.mart_id !== mart.id || item.period !== experiment.period || item.on_hand < item.cart_quantity) {
        throw new HttpError(409, '장바구니의 일부 상품을 더 이상 살 수 없어요. 장바구니를 확인해 주세요.');
      }
    }
    const policy = policyFor(mart.sequence, experiment.period);
    const lines: PricedLine[] = items.map(item => ({
      quantity: item.cart_quantity, listPrice: item.price, unitPrice: salePrice(item.price, item.discount_rate), pointRate: item.point_rate,
    }));
    const balance = pointBalance(store, participant.id, experiment.period, experiment.day);
    if (pointsToUse > balance.usable) throw new HttpError(409, `오늘 사용할 수 있는 포인트는 ${balance.usable}P예요.`);
    const totals = checkoutTotals(lines, pointsToUse);
    if (totals.pointsUsed !== pointsToUse) throw new HttpError(409, '결제 금액보다 많은 포인트는 사용할 수 없어요.');
    const left = budgetLeft(store, context);
    if (totals.cashPaid > left) throw new HttpError(409, `남은 예산(${left.toLocaleString('ko-KR')}원)보다 결제 금액이 커요.`);
    const issued = store.get<{ total: number | null }>('SELECT SUM(points_earned) AS total FROM orders WHERE mart_id = ? AND period = ?', mart.id, experiment.period)!.total ?? 0;
    // 지급 예산: 폐기 최소 기준에서는 할인처럼 상한이 없고(이익 유지 조건이 대신 제한), 이익 최대 기준에서는
    // 적립률을 정할 때와 똑같이 개인 마트는 기준 인원으로 나눈 1인분을 씁니다.
    const personalMart = !!store.get('SELECT 1 FROM personal_marts WHERE mart_id = ?', mart.id);
    const pointBudget = personalMart ? config.pointBudget / Math.max(1, config.stockBasisPerMart || 1) : config.pointBudget;
    const room = (config.objective ?? 'profit') === 'waste' ? Infinity : Math.max(0, Math.floor(pointBudget - issued));
    const earned = Math.min(totals.pointsEarnedRaw, room);
    const capped = totals.pointsEarnedRaw - earned;
    const sequence = store.get<{ n: number }>('SELECT COUNT(*) AS n FROM orders WHERE mart_id = ? AND period = ?', mart.id, experiment.period)!.n + 1;
    const receiptNo = `${mart.code}${experiment.period}-${experiment.day}-${String(sequence).padStart(4, '0')}`;
    const orderId = store.run(
      `INSERT INTO orders (receipt_no, mart_id, period, day, participant_id, idempotency_key, policy, list_total, discount_total, net_total,
        points_used, cash_paid, points_earned, points_capped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      receiptNo, mart.id, experiment.period, experiment.day, participant.id, key, policy, totals.listTotal, totals.discountTotal, totals.netTotal,
      totals.pointsUsed, totals.cashPaid, earned, capped, now(),
    ).id;
    const scale = totals.pointsEarnedRaw > 0 ? earned / totals.pointsEarnedRaw : 0;
    items.forEach((item, index) => {
      store.run(
        `INSERT INTO order_lines (order_id, lot_id, product_id, quantity, list_price, unit_price, discount_rate, point_rate, expiry_day, remaining_days, unit_cost, points_earned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        orderId, item.lot_id, item.product_id, item.cart_quantity, item.price, lines[index].unitPrice, item.discount_rate, item.point_rate,
        item.expiry_day, remainingDays(item.expiry_day, experiment.day), item.cost, totals.linePoints[index] * scale,
      );
      const updated = store.run('UPDATE lots SET on_hand = on_hand - ? WHERE id = ? AND on_hand >= ?', item.cart_quantity, item.lot_id, item.cart_quantity).changes;
      if (updated !== 1) throw new HttpError(409, '재고가 부족해 결제하지 못했어요.');
    });
    store.run('DELETE FROM cart_items WHERE participant_id = ?', participant.id);
    const scope = { experimentId: experiment.id, martId: mart.id, period: experiment.period, day: experiment.day, actor: `participant:${participant.code}` };
    if (totals.pointsUsed > 0) {
      store.run('INSERT INTO point_ledger (participant_id, mart_id, period, day, kind, amount, available_from_day, order_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        participant.id, mart.id, experiment.period, experiment.day, 'use', totals.pointsUsed, experiment.day, orderId);
      appendEvent(store, { ...scope, type: 'points_used', payload: { orderId, receiptNo, amount: totals.pointsUsed } });
    }
    if (earned > 0) {
      store.run('INSERT INTO point_ledger (participant_id, mart_id, period, day, kind, amount, available_from_day, order_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        participant.id, mart.id, experiment.period, experiment.day, 'earn', earned, experiment.day + usableDelay(config), orderId);
      appendEvent(store, { ...scope, type: 'points_earned', payload: { orderId, receiptNo, amount: earned, usableFromDay: experiment.day + usableDelay(config), cappedByBudget: capped } });
    } else if (capped > 0) {
      appendEvent(store, { ...scope, type: 'points_budget_exhausted', payload: { orderId, receiptNo, notIssued: capped } });
    }
    appendEvent(store, {
      ...scope, type: 'purchase',
      payload: {
        orderId, receiptNo, policy, listTotal: totals.listTotal, discountTotal: totals.discountTotal, netTotal: totals.netTotal,
        pointsUsed: totals.pointsUsed, cashPaid: totals.cashPaid, pointsEarned: earned,
        lines: items.map((item, index) => ({ lotId: item.lot_id, productId: item.product_id, quantity: item.cart_quantity, unitPrice: lines[index].unitPrice, discountRate: item.discount_rate, pointRate: item.point_rate })),
      },
    });
    const order = store.get<OrderRow>('SELECT * FROM orders WHERE id = ?', orderId)!;
    return { receipt: receiptOf(store, order), duplicate: false, martId: mart.id };
  });
}

export function orderHistory(store: Store, participantId: number) {
  const orders = store.all<OrderRow>('SELECT * FROM orders WHERE participant_id = ? ORDER BY id DESC', participantId);
  return orders.map(order => receiptOf(store, order));
}

/** 장바구니 확보 시간이 지난 항목을 풀어 다른 참가자가 살 수 있게 합니다. */
export function sweepCarts(store: Store) {
  const marts = new Set<number>();
  store.transaction(() => {
    const experiments = store.all<{ id: number; config: string }>("SELECT id, config FROM experiments WHERE status = 'running'");
    for (const experiment of experiments) {
      const minutes = (JSON.parse(experiment.config) as { cartHoldMinutes: number }).cartHoldMinutes;
      const cutoff = new Date(Date.now() - minutes * 60_000).toISOString();
      const stale = store.all<{ participant_id: number; lot_id: number; quantity: number; mart_id: number; code: string }>(
        `SELECT c.participant_id, c.lot_id, c.quantity, p.mart_id, p.code FROM cart_items c JOIN participants p ON p.id = c.participant_id
         WHERE p.experiment_id = ? AND c.updated_at < ?`, experiment.id, cutoff,
      );
      if (!stale.length) continue;
      for (const item of stale) {
        store.run('DELETE FROM cart_items WHERE participant_id = ? AND lot_id = ?', item.participant_id, item.lot_id);
        marts.add(item.mart_id);
      }
      appendEvent(store, { experimentId: experiment.id, actor: 'system', type: 'cart_hold_expired', payload: { minutes, items: stale.map(item => ({ participant: item.code, lotId: item.lot_id, quantity: item.quantity })) } });
    }
  });
  return [...marts];
}
