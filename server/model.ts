// 서버 공통 타입과 조회 도우미
import type { ExperimentConfig } from '../shared/exampleData.ts';
import type { ResponseParams } from '../shared/pointsModel.ts';
import { designSequence, type DiscountRule, type Sequence } from '../shared/pricing.ts';
import type { Store } from './store.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type ExperimentStatus = 'setup' | 'running' | 'intermission' | 'completed';

export type ExperimentRow = {
  id: number;
  name: string;
  kind: 'pilot' | 'main';
  status: ExperimentStatus;
  period: number;
  day: number;
  day_open: number;
  start_date: string;
  config: string;
  config_hash: string | null;
  random_seed: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
};

export type MartRow = { id: number; experiment_id: number; code: string; name: string; group_code: string; sequence: Sequence; base_sequence?: string };

export type ProductRow = {
  id: number;
  experiment_id: number;
  sku: string;
  name: string;
  label: string;
  department: string;
  form: string;
  color: string;
  art: number;
  size: string;
  price: number;
  cost: number;
  disposal_cost: number;
  perishable: number;
  price_source: string;
  cost_source: string;
  sort: number;
};

export type LotPlanRow = { id: number; experiment_id: number; product_id: number; arrival_day: number; quantity: number; expiry_day: number };

export type LotRow = {
  id: number;
  mart_id: number;
  period: number;
  product_id: number;
  plan_id: number;
  arrival_day: number;
  expiry_day: number;
  received: number;
  on_hand: number;
  status: 'scheduled' | 'active' | 'expired' | 'closed';
  discount_rate: number;
  point_rate: number;
};

export type MissionRow = { id: number; experiment_id: number; template: string; product_id: number; quantity: number; use_day: number };

export type ParticipantRow = {
  id: number;
  experiment_id: number;
  code: string;
  pin: string;
  mart_id: number | null;
  template: string | null;
  created_at: string;
};

export type OrderRow = {
  id: number;
  receipt_no: string;
  mart_id: number;
  period: number;
  day: number;
  participant_id: number;
  idempotency_key: string;
  policy: string;
  list_total: number;
  discount_total: number;
  net_total: number;
  points_used: number;
  cash_paid: number;
  points_earned: number;
  points_capped: number;
  created_at: string;
};

export type OrderLineRow = {
  id: number;
  order_id: number;
  lot_id: number;
  product_id: number;
  quantity: number;
  list_price: number;
  unit_price: number;
  discount_rate: number;
  point_rate: number;
  expiry_day: number;
  remaining_days: number;
  unit_cost: number;
  points_earned: number;
};

export type CalibrationRow = { id: number; source_experiment_id: number; created_at: string; params: string; diagnostics: string };

export function loadExperiment(store: Store, id: number) {
  const experiment = store.get<ExperimentRow>('SELECT * FROM experiments WHERE id = ?', id);
  if (!experiment) throw new HttpError(404, '실험을 찾을 수 없어요.');
  return experiment;
}

export function configOf(experiment: ExperimentRow): ExperimentConfig {
  return JSON.parse(experiment.config) as ExperimentConfig;
}

export { periodsOf } from '../shared/exampleData.ts';

/** 마트 행에 설계에 맞는 실제 혜택 순서를 씌웁니다(저장값은 base_sequence로 남김). */
function applyDesign(store: Store, rows: MartRow[]) {
  const designs = new Map<number, ExperimentConfig['design']>();
  return rows.map(row => {
    if (!designs.has(row.experiment_id)) {
      const experiment = store.get<{ config: string }>('SELECT config FROM experiments WHERE id = ?', row.experiment_id);
      designs.set(row.experiment_id, experiment ? (JSON.parse(experiment.config) as ExperimentConfig).design : undefined);
    }
    return { ...row, base_sequence: row.sequence, sequence: designSequence(designs.get(row.experiment_id), row.sequence) };
  });
}

/** 그룹 마트(개인 마트 제외) */
export function martsOf(store: Store, experimentId: number) {
  return applyDesign(store, store.all<MartRow>('SELECT * FROM marts WHERE experiment_id = ? AND id NOT IN (SELECT mart_id FROM personal_marts) ORDER BY code', experimentId));
}

/** 개인 마트까지 모든 마트(운영자 테스트 참가자의 개인 마트는 뺌) */
export function allMartsOf(store: Store, experimentId: number) {
  return applyDesign(store, store.all<MartRow>('SELECT * FROM marts WHERE experiment_id = ? AND id NOT IN (SELECT mart_id FROM personal_marts WHERE participant_id IN (SELECT participant_id FROM test_participants)) ORDER BY code', experimentId));
}

export function martById(store: Store, id: number) {
  const row = store.get<MartRow>('SELECT * FROM marts WHERE id = ?', id);
  return row ? applyDesign(store, [row])[0] : undefined;
}

/** 그룹 마트와 그 그룹에 속한 개인 마트를 함께 고르는 SQL 조건. 매개변수로 그룹 마트 id를 두 번 넘깁니다. */
export const MART_SCOPE = '(mart_id = ? OR mart_id IN (SELECT mart_id FROM personal_marts WHERE group_mart_id = ? AND participant_id NOT IN (SELECT participant_id FROM test_participants)))';

export function isSolo(config: ExperimentConfig) {
  return config.mode === 'solo';
}

export function productsOf(store: Store, experimentId: number) {
  return store.all<ProductRow>('SELECT * FROM products WHERE experiment_id = ? ORDER BY sort, id', experimentId);
}

export function discountRulesOf(store: Store, experimentId: number): DiscountRule[] {
  return store.all<{ remaining_days: number; rate: number; basis: string }>(
    'SELECT remaining_days, rate, basis FROM discount_rules WHERE experiment_id = ? ORDER BY remaining_days', experimentId,
  ).map(rule => ({ remainingDays: rule.remaining_days, rate: rule.rate, basis: rule.basis }));
}

/** 참가자에게 공개한 실험 목록(운영자가 켜고 끔). 예전 '참가자 접속 실험' 하나도 포함합니다. */
export function listedExperimentIds(store: Store) {
  let ids: number[] = [];
  try { ids = JSON.parse(store.meta('listed_experiments') ?? '[]') as number[]; } catch { ids = []; }
  const legacy = activeExperimentId(store);
  if (legacy && !store.meta('listed_experiments')) ids.push(legacy);
  return [...new Set(ids.filter(id => Number.isInteger(id)))];
}

export function setListed(store: Store, id: number, listed: boolean) {
  const ids = listedExperimentIds(store).filter(item => item !== id);
  if (listed) ids.push(id);
  store.setMeta('listed_experiments', JSON.stringify(ids));
}

export function activeExperimentId(store: Store) {
  const value = store.meta('active_experiment');
  return value ? Number(value) : undefined;
}

/** 실험에 적용할 반응 모수와 그 출처(초기 가정 또는 예비 실험 보정)를 돌려줍니다. */
export function responseOf(store: Store, config: ExperimentConfig): { params: ResponseParams; source: string; label: string } {
  const match = /^calibration:(\d+)$/.exec(config.responseSource);
  if (match) {
    const calibration = store.get<CalibrationRow>('SELECT * FROM calibrations WHERE id = ?', Number(match[1]));
    if (calibration) {
      return {
        params: { ...config.response, ...(JSON.parse(calibration.params) as Partial<ResponseParams>) },
        source: config.responseSource,
        label: `예비 실험 보정값 #${calibration.id}(실험 #${calibration.source_experiment_id})`,
      };
    }
  }
  return { params: config.response, source: 'initial', label: '초기 가정' };
}

export function virtualDate(startDate: string, period: number, day: number, daysPerPeriod: number) {
  const date = new Date(startDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + (Math.max(1, period) - 1) * daysPerPeriod + Math.max(1, day) - 1);
  return date.toISOString().slice(0, 10);
}
