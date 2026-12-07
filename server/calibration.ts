// 예비 실험 보정: 예비 실험의 실제 구매 기록으로 할인·포인트 반응을 따로 추정합니다.
// 초기 가정값과 나란히 저장하고, 본 실험 설정에서 어느 쪽을 쓸지 고릅니다(시작 후 고정).
import type { ResponseParams } from '../shared/pointsModel.ts';
import { policyFor } from '../shared/pricing.ts';
import type { Store } from './store.ts';
import { appendEvent } from './events.ts';
import { HttpError, allMartsOf, configOf, loadExperiment, type CalibrationRow } from './model.ts';

type Observation = { units: number; base: number; rate: number; censored: boolean };

/** units ~ Poisson(base × (1 - value × rate)^(-e)) 의 최대우도 e를 0~8 격자에서 찾습니다. */
export function fitElasticity(observations: Observation[], value = 1) {
  const usable = observations.filter(row => row.base > 0);
  if (usable.length < 3 || !usable.some(row => row.rate > 0) || !usable.some(row => row.units > 0)) return null;
  const loglik = (e: number) => usable.reduce((sum, row) => {
    const mean = row.base * Math.pow(1 - Math.min(0.95, value * row.rate), -e);
    return sum + row.units * Math.log(mean) - mean;
  }, 0);
  let best = 0;
  let bestValue = -Infinity;
  for (let step = 0; step <= 800; step++) {
    const e = step / 100;
    const current = loglik(e);
    if (current > bestValue) { bestValue = current; best = e; }
  }
  const h = 0.01;
  const curvature = (loglik(best + h) - 2 * bestValue + loglik(Math.max(0, best - h))) / (h * h);
  const se = curvature < 0 ? 1 / Math.sqrt(-curvature) : null;
  return { estimate: best, se, n: usable.length, censored: usable.filter(row => row.censored).length, atBoundary: best === 0 || best === 8 };
}

export function calibrate(store: Store, sourceExperimentId: number, actor: string) {
  const experiment = loadExperiment(store, sourceExperimentId);
  if (experiment.status === 'setup') throw new HttpError(409, '시작한 예비 실험의 기록이 있어야 보정할 수 있어요.');
  const config = configOf(experiment);
  const initial: ResponseParams = config.response;
  // 개인 진행 실험은 개인 마트마다 따로 셉니다(그룹 마트에는 재고가 없어 건너뜁니다).
  const marts = allMartsOf(store, sourceExperimentId);
  const perishable = new Set(store.all<{ id: number }>('SELECT id FROM products WHERE experiment_id = ? AND perishable = 1', sourceExperimentId).map(row => row.id));

  type LotDay = { lot_id: number; day: number; product_id: number; on_hand_open: number; discount_rate: number; point_rate: number; fresher_available: number; expiry_day: number };
  type Cell = { policy: 'discount' | 'points'; days: number; lotDays: LotDay[]; sold: Map<string, number>; productTotals: Map<number, number> };
  const cells: Cell[] = [];
  let issuedBeforeLastDay = 0;
  let used = 0;
  let perishableSold = 0;
  let missionUnits = 0;

  const stops = new Map(store.all<{ mart_id: number; day: number; period: number }>(
    `SELECT p.mart_id, c.day, c.period FROM participants p JOIN participant_stops s ON s.participant_id = p.id
     JOIN participant_clocks c ON c.participant_id = p.id WHERE p.experiment_id = ? AND s.reason = 'inactivity'`, sourceExperimentId,
  ).map(row => [row.mart_id, row]));
  for (const mart of marts) {
    for (const period of [1, 2]) {
      const stopped = stops.get(mart.id);
      if (stopped && period > stopped.period) continue;
      const dayLimit = stopped?.period === period ? stopped.day : config.daysPerPeriod;
      const observed = store.all<LotDay>(
        `SELECT d.lot_id, d.day, d.product_id, d.on_hand_open, d.discount_rate, d.point_rate, d.fresher_available, l.expiry_day
         FROM lot_days d JOIN lots l ON l.id = d.lot_id WHERE d.mart_id = ? AND d.period = ? AND d.day <= ?`, mart.id, period, dayLimit,
      );
      const days = [...new Set(observed.map(row => row.day))];
      if (!days.length) continue;
      const policy = policyFor(mart.sequence, period);
      const lotDays = observed.filter(row => perishable.has(row.product_id));
      const sold = new Map(store.all<{ lot_id: number; day: number; units: number }>(
        `SELECT l.lot_id, o.day, SUM(l.quantity) AS units FROM order_lines l JOIN orders o ON o.id = l.order_id
         WHERE o.mart_id = ? AND o.period = ? GROUP BY l.lot_id, o.day`, mart.id, period,
      ).map(row => [`${row.lot_id}:${row.day}`, row.units]));
      const productTotals = new Map<number, number>();
      for (const row of lotDays) {
        productTotals.set(row.product_id, (productTotals.get(row.product_id) ?? 0) + (sold.get(`${row.lot_id}:${row.day}`) ?? 0));
      }
      cells.push({ policy, days: days.length, lotDays, sold, productTotals });
      if (policy === 'points') {
        const lastDay = Math.max(...days);
        issuedBeforeLastDay += store.get<{ total: number }>('SELECT COALESCE(SUM(points_earned), 0) AS total FROM orders WHERE mart_id = ? AND period = ? AND day < ?', mart.id, period, lastDay)!.total;
        used += store.get<{ total: number }>('SELECT COALESCE(SUM(points_used), 0) AS total FROM orders WHERE mart_id = ? AND period = ?', mart.id, period)!.total;
      }
      perishableSold += [...productTotals.values()].reduce((sum, value) => sum + value, 0);
      missionUnits += store.get<{ total: number }>(
        `SELECT COALESCE(SUM(m.quantity), 0) AS total FROM participants p JOIN missions m ON m.experiment_id = p.experiment_id AND m.template = p.template
         JOIN products pr ON pr.id = m.product_id WHERE p.mart_id = ? AND pr.perishable = 1`, mart.id,
      )!.total;
    }
  }

  // 1) 혜택이 없는 날 같은 상품 로트가 여럿일 때, 가장 신선한 로트가 아닌 로트를 고른 비율
  let olderUnits = 0;
  let productUnits = 0;
  for (const cell of cells) {
    const byProductDay = new Map<string, LotDay[]>();
    for (const row of cell.lotDays) {
      const key = `${row.product_id}:${row.day}`;
      if (!byProductDay.has(key)) byProductDay.set(key, []);
      byProductDay.get(key)!.push(row);
    }
    for (const rows of byProductDay.values()) {
      if (rows.length < 2 || rows.some(row => row.discount_rate > 0 || row.point_rate > 0)) continue;
      const freshest = Math.max(...rows.map(row => row.expiry_day));
      for (const row of rows) {
        const units = cell.sold.get(`${row.lot_id}:${row.day}`) ?? 0;
        productUnits += units;
        if (row.expiry_day < freshest) olderUnits += units;
      }
    }
  }
  const share = productUnits >= 5 ? olderUnits / productUnits : initial.olderLotShare;

  // 2) 반응 관측: 로트·일 판매량과, 같은 마트·기간 상품 평균 일판매량 × 기본 점유율
  const discountObs: Observation[] = [];
  const pointObs: Observation[] = [];
  for (const cell of cells) {
    for (const row of cell.lotDays) {
      const daily = (cell.productTotals.get(row.product_id) ?? 0) / cell.days;
      const units = cell.sold.get(`${row.lot_id}:${row.day}`) ?? 0;
      (cell.policy === 'discount' ? discountObs : pointObs).push({
        units, base: daily * (row.fresher_available ? share : 1),
        rate: cell.policy === 'discount' ? row.discount_rate : row.point_rate, censored: units >= row.on_hand_open,
      });
    }
  }

  const params: Partial<ResponseParams> = {};
  const notes: string[] = [];
  const olderLotShare = productUnits >= 5 ? olderUnits / productUnits : null;
  if (olderLotShare !== null) params.olderLotShare = Math.round(olderLotShare * 1000) / 1000;
  else notes.push('혜택 없는 날 여러 로트가 함께 팔린 관측이 5개 미만이라 임박 로트 기본 점유율은 초기 가정을 유지합니다.');
  const redemption = issuedBeforeLastDay > 0 ? Math.min(1, used / issuedBeforeLastDay) : null;
  if (redemption !== null) {
    params.redemptionRate = Math.round(redemption * 1000) / 1000;
    params.pointValue = params.redemptionRate;
  } else notes.push('마지막 날 이전에 지급된 포인트가 없어 예상 사용률은 초기 가정을 유지합니다.');
  const discountFit = fitElasticity(discountObs);
  if (discountFit) params.discountElasticity = discountFit.estimate;
  else notes.push('할인이 붙은 판매 관측이 부족해 할인 반응은 초기 가정을 유지합니다.');
  const pointFit = fitElasticity(pointObs, params.pointValue ?? initial.pointValue);
  if (pointFit) params.pointElasticity = pointFit.estimate;
  else notes.push('적립이 붙은 판매 관측이 부족해 포인트 반응은 초기 가정을 유지합니다.');
  if (missionUnits > 0) params.extraDemand = Math.round(Math.max(0, perishableSold / missionUnits - 1) * 1000) / 1000;
  notes.push('판매량은 진열 재고를 넘을 수 없어(품절) 반응이 낮게 추정될 수 있습니다. 품절 관측 수를 함께 확인하세요.');
  notes.push('포인트의 체감가치와 탄력성은 한 번에 구분되지 않아, 체감가치를 실제 사용률로 두고 탄력성만 추정합니다.');

  const diagnostics = {
    sourceExperiment: { id: experiment.id, name: experiment.name, kind: experiment.kind, status: experiment.status },
    initial,
    olderLotShare: { olderUnits, productUnits },
    redemption: { issuedBeforeLastDay, used },
    discount: discountFit,
    points: pointFit,
    extraDemand: { perishableSold, missionUnits },
    notes,
  };
  const id = store.run('INSERT INTO calibrations (source_experiment_id, created_at, params, diagnostics) VALUES (?, ?, ?, ?)',
    sourceExperimentId, new Date().toISOString(), JSON.stringify(params), JSON.stringify(diagnostics)).id;
  appendEvent(store, { experimentId: sourceExperimentId, actor, type: 'calibration_created', payload: { calibrationId: id, params, diagnostics } });
  return { id, params, diagnostics };
}

export function listCalibrations(store: Store) {
  return store.all<CalibrationRow>('SELECT * FROM calibrations ORDER BY id DESC').map(row => ({
    id: row.id, sourceExperimentId: row.source_experiment_id, createdAt: row.created_at,
    params: JSON.parse(row.params) as Partial<ResponseParams>, diagnostics: JSON.parse(row.diagnostics) as Record<string, unknown>,
  }));
}
