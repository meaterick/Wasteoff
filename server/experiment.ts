// 실험 설정·참가자 배정·시작·가상일 진행·기간 전환
import { createHash, randomInt } from 'node:crypto';
import {
  costFor, exampleConfig, exampleDiscountTable, exampleMissions, exampleProducts, nextMonday, priceDataset,
  type ExperimentConfig,
} from '../shared/exampleData.ts';
import { planDiscounts, planPoints, type LotInput } from '../shared/pointsModel.ts';
import { discountRate, policyFor, remainingDays, type DiscountRule } from '../shared/pricing.ts';
import type { Store } from './store.ts';
import { scheduleOf, scheduleTimeline } from './schedule.ts';
import { finalizeSolo } from './solo.ts';
import { funnel, surveyInfo } from './survey.ts';
import { appendEvent } from './events.ts';
import {
  HttpError, configOf, discountRulesOf, isSolo, loadExperiment, martsOf, periodsOf, productsOf, responseOf,
  type ExperimentRow, type LotPlanRow, type LotRow, type MartRow, type MissionRow, type ParticipantRow, type ProductRow,
} from './model.ts';

const now = () => new Date().toISOString();

/** 실제로 쓰는 그룹 마트: 한 방식만 하는 실험은 그룹 A 하나만 씁니다. */
export function groupMartsOf(store: Store, experiment: ExperimentRow) {
  const design = configOf(experiment).design;
  return martsOf(store, experiment.id).slice(0, design === 'discount' || design === 'points' ? 1 : undefined);
}

export function requireSetup(experiment: ExperimentRow) {
  if (experiment.status !== 'setup') {
    throw new HttpError(409, '실험이 시작되어 비교 조건에 영향을 주는 설정을 바꿀 수 없어요.');
  }
}

function makePin() {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

/** 예시 데이터로 새 실험을 만듭니다. 판매가는 소비자원 실제 가격, 나머지는 가정값입니다. */
export function createExampleExperiment(store: Store, options: { name: string; kind: 'pilot' | 'main'; participants: number; startDate?: string; actor: string; design?: ExperimentConfig['design']; periods?: number; survey?: boolean }) {
  return store.transaction(() => {
    const config: ExperimentConfig = structuredClone(exampleConfig);
    if (options.design) config.design = options.design;
    // 설문형 공개 실험: 할인 그룹·포인트 그룹을 같은 기간에 비교(동시 비교), 1기간 7일, 하루 3분(배속·넘기기 가능) + 설문
    if (options.survey) {
      config.design = 'parallel';
      config.mode = 'solo';
      config.dayMinutes = 3;
      options.periods = 1;
    }
    // 한 방식만 하는 실험은 기본 1기간(7일)
    config.periods = options.periods ?? (config.design === 'discount' || config.design === 'points' ? 1 : config.periods);
    const experimentId = store.run(
      'INSERT INTO experiments (name, kind, status, start_date, config, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      options.name, options.kind, 'setup', options.startDate ?? nextMonday(), JSON.stringify(config), now(),
    ).id;
    for (const mart of config.marts) {
      store.run('INSERT INTO marts (experiment_id, code, name, group_code, sequence) VALUES (?, ?, ?, ?, ?)',
        experimentId, mart.code, mart.name, mart.group, mart.sequence);
    }
    const ids = new Map<string, number>();
    exampleProducts.forEach((product, index) => {
      const source = `${priceDataset.name} · ${product.source.item} · ${priceDataset.basis}(n=${product.source.observations})`;
      const id = store.run(
        `INSERT INTO products (experiment_id, sku, name, label, department, form, color, art, size, price, cost, disposal_cost, perishable, price_source, cost_source, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        experimentId, product.sku, product.name, product.label, product.department, product.form, product.color, product.art, product.size,
        product.price, costFor(product.price, config.costRatio), config.disposalCost, product.perishable ? 1 : 0, source,
        `가정: 판매가의 ${Math.round(config.costRatio * 100)}%, 폐기비 개당 ${config.disposalCost}원`, index,
      ).id;
      ids.set(product.sku, id);
      for (const lot of product.lots) {
        store.run('INSERT INTO lot_plans (experiment_id, product_id, arrival_day, quantity, expiry_day) VALUES (?, ?, ?, ?, ?)',
          experimentId, id, lot.arrivalDay, lot.quantity, lot.expiryDay);
      }
    });
    for (const rule of exampleDiscountTable) {
      store.run('INSERT INTO discount_rules (experiment_id, remaining_days, rate, basis) VALUES (?, ?, ?, ?)',
        experimentId, rule.remainingDays, rule.rate, rule.basis);
    }
    for (const mission of exampleMissions) {
      store.run('INSERT INTO missions (experiment_id, template, product_id, quantity, use_day) VALUES (?, ?, ?, ?, ?)',
        experimentId, mission.template, ids.get(mission.sku)!, mission.quantity, mission.useDay);
    }
    appendEvent(store, { experimentId, actor: options.actor, type: 'experiment_created', payload: { name: options.name, kind: options.kind, source: 'example' } });
    if (options.participants > 0) addParticipants(store, experimentId, options.participants, 'P', options.actor);
    return experimentId;
  });
}

export function experimentDetail(store: Store, id: number) {
  const experiment = loadExperiment(store, id);
  const config = configOf(experiment);
  const participants = store.all<Omit<ParticipantRow, 'pin'> & { mart_code: string | null; group_mart_id: number | null; google_email: string | null; test: number }>(
    `SELECT p.id, p.experiment_id, p.code, p.mart_id, p.template, p.created_at, m.code AS mart_code, g.email AS google_email,
            COALESCE(pm.group_mart_id, p.mart_id) AS group_mart_id,
            EXISTS (SELECT 1 FROM test_participants t WHERE t.participant_id = p.id) AS test
     FROM participants p LEFT JOIN marts m ON m.id = p.mart_id LEFT JOIN google_accounts g ON g.participant_id = p.id
     LEFT JOIN personal_marts pm ON pm.participant_id = p.id WHERE p.experiment_id = ? ORDER BY p.code`, id,
  );
  return {
    experiment: { ...experiment, config: undefined },
    config,
    response: responseOf(store, config),
    marts: martsOf(store, id),
    products: productsOf(store, id),
    lotPlans: store.all<LotPlanRow>('SELECT * FROM lot_plans WHERE experiment_id = ? ORDER BY product_id, arrival_day, expiry_day', id),
    discountRules: discountRulesOf(store, id),
    missions: store.all<MissionRow>('SELECT * FROM missions WHERE experiment_id = ? ORDER BY template, use_day, id', id),
    participants,
    schedule: scheduleView(store, id, config.daysPerPeriod),
    funnel: funnel(store, id),
    surveyInfo: surveyInfo(config),
    soloCounts: isSolo(config) ? store.get<{ joined: number; running: number; intermission: number; completed: number; stopped: number }>(
      `SELECT COUNT(*) AS joined, COALESCE(SUM(c.status = 'running'), 0) AS running, COALESCE(SUM(c.status = 'intermission'), 0) AS intermission,
              COALESCE(SUM(c.status = 'completed' AND s.participant_id IS NULL), 0) AS completed,
              COALESCE(SUM(s.participant_id IS NOT NULL), 0) AS stopped
       FROM participant_clocks c JOIN participants p ON p.id = c.participant_id LEFT JOIN participant_stops s ON s.participant_id = p.id
       WHERE p.experiment_id = ? AND p.id NOT IN (SELECT participant_id FROM test_participants)`, id) : null,
    locked: experiment.status !== 'setup',
  };
}

export function scheduleView(store: Store, id: number, daysPerPeriod: number) {
  const schedule = scheduleOf(store, id);
  if (!schedule) return null;
  const config = configOf(loadExperiment(store, id));
  const timeline = scheduleTimeline(schedule, daysPerPeriod, Date.now(), periodsOf(config));
  const solo = config.mode === 'solo';
  return {
    startAt: schedule.start_at, endAt: schedule.end_at, error: schedule.last_error,
    nextAt: solo ? (Date.parse(schedule.start_at) > Date.now() ? schedule.start_at : schedule.end_at) : timeline.nextAt,
    minutesPerDay: solo ? null : timeline.slot / 60_000,
  };
}

type ConfigPatch = Partial<Pick<ExperimentConfig, 'budget' | 'pointCap' | 'pointStep' | 'pointBudget' | 'cartHoldMinutes' | 'stockBasisPerMart' | 'mode' | 'design' | 'periods' | 'dayMinutes' | 'objective' | 'discountCap' | 'spreadExtraDemand' | 'pointsUsableNow' | 'response' | 'responseSource' | 'survey'>> & {
  name?: string;
  startDate?: string;
};

function assertNumber(value: unknown, label: string, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new HttpError(400, `${label} 값은 ${min}~${max} 사이여야 해요.`);
  }
}

/** 공개 안내문(제목·설명·문의처·예상 시간·보상)은 비교 조건이 아니라서 실험 중에도 바꿀 수 있어요. */
export function updateSurveyInfo(store: Store, id: number, patch: Record<string, unknown>, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    const config = configOf(experiment);
    const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
    const minutes = Number(patch.minutes);
    const before = config.survey ?? null;
    config.survey = {
      title: text(patch.title, 80), description: text(patch.description, 600), contact: text(patch.contact, 200),
      reward: text(patch.reward, 200), minutes: Number.isFinite(minutes) && minutes > 0 && minutes <= 180 ? Math.round(minutes) : 12,
    };
    store.run('UPDATE experiments SET config = ? WHERE id = ?', JSON.stringify(config), id);
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'survey_info', before, after: config.survey } });
    return config.survey;
  });
}

export function updateConfig(store: Store, id: number, patch: ConfigPatch, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    requireSetup(experiment);
    const before = configOf(experiment);
    const config: ExperimentConfig = structuredClone(before);
    if (patch.budget !== undefined) { assertNumber(patch.budget, '예산', 1000, 10_000_000); config.budget = Math.round(patch.budget); }
    if (patch.pointCap !== undefined) { assertNumber(patch.pointCap, '적립률 상한', 0, 0.9); config.pointCap = patch.pointCap; }
    if (patch.pointStep !== undefined) { assertNumber(patch.pointStep, '후보 간격', 0.01, 0.5); config.pointStep = patch.pointStep; }
    if (patch.pointBudget !== undefined) { assertNumber(patch.pointBudget, '지급 예산', 0, 100_000_000); config.pointBudget = Math.round(patch.pointBudget); }
    if (patch.cartHoldMinutes !== undefined) { assertNumber(patch.cartHoldMinutes, '장바구니 보관 시간', 1, 240); config.cartHoldMinutes = patch.cartHoldMinutes; }
    if (patch.stockBasisPerMart !== undefined) { assertNumber(patch.stockBasisPerMart, '재고 기준 인원', 0, 10_000); config.stockBasisPerMart = Math.round(patch.stockBasisPerMart); }
    if (patch.mode !== undefined) {
      if (patch.mode !== 'solo' && patch.mode !== 'shared') throw new HttpError(400, '진행 방식이 올바르지 않아요.');
      config.mode = patch.mode;
    }
    if (patch.design !== undefined) {
      if (!['crossover', 'parallel', 'discount', 'points'].includes(patch.design)) throw new HttpError(400, '실험 설계가 올바르지 않아요.');
      config.design = patch.design;
    }
    if (patch.periods !== undefined) {
      if (patch.periods !== 1 && patch.periods !== 2) throw new HttpError(400, '기간 수는 1 또는 2예요.');
      config.periods = patch.periods;
    }
    if (patch.survey !== undefined) {
      const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
      const minutes = Number(patch.survey.minutes);
      config.survey = {
        title: text(patch.survey.title, 80), description: text(patch.survey.description, 600), contact: text(patch.survey.contact, 200),
        reward: text(patch.survey.reward, 200), minutes: Number.isFinite(minutes) && minutes > 0 && minutes <= 180 ? Math.round(minutes) : 12,
      };
    }
    if (patch.dayMinutes !== undefined) { assertNumber(patch.dayMinutes, '가상 하루 길이', 0.5, 1440); config.dayMinutes = patch.dayMinutes; }
    if (patch.spreadExtraDemand !== undefined) {
      if (typeof patch.spreadExtraDemand !== 'boolean') throw new HttpError(400, '추가 구매 수요 설정이 올바르지 않아요.');
      config.spreadExtraDemand = patch.spreadExtraDemand;
    }
    if (patch.objective !== undefined) {
      if (patch.objective !== 'profit' && patch.objective !== 'waste') throw new HttpError(400, '혜택 결정 기준이 올바르지 않아요.');
      config.objective = patch.objective;
    }
    if (patch.pointsUsableNow !== undefined) config.pointsUsableNow = patch.pointsUsableNow === true;
    if (patch.discountCap !== undefined) { assertNumber(patch.discountCap, '할인율 상한', 0, 0.9); config.discountCap = patch.discountCap; }
    if (patch.response) {
      const response = { ...config.response, ...patch.response };
      assertNumber(response.discountElasticity, '할인 탄력성', 0, 10);
      assertNumber(response.pointElasticity, '포인트 탄력성', 0, 10);
      assertNumber(response.pointValue, '1P 체감가치', 0, 1);
      assertNumber(response.redemptionRate, '예상 사용률', 0, 1);
      assertNumber(response.olderLotShare, '임박 로트 기본 점유율', 0, 1);
      assertNumber(response.priorWeightDays, '사전 가중', 0, 30);
      assertNumber(response.extraDemand, '미션 외 구매 비율', 0, 5);
      config.response = response;
    }
    if (patch.responseSource !== undefined) {
      if (patch.responseSource !== 'initial' && !/^calibration:\d+$/.test(patch.responseSource)) throw new HttpError(400, '반응 모수 출처가 올바르지 않아요.');
      if (patch.responseSource !== 'initial'
        && !store.get('SELECT id FROM calibrations WHERE id = ?', Number(patch.responseSource.split(':')[1]))) throw new HttpError(404, '보정값을 찾을 수 없어요.');
      config.responseSource = patch.responseSource;
    }
    if (config.pointStep > config.pointCap && config.pointCap > 0) throw new HttpError(400, '후보 간격은 상한보다 클 수 없어요.');
    let name = experiment.name;
    let startDate = experiment.start_date;
    if (patch.name !== undefined) {
      name = String(patch.name).trim().slice(0, 60);
      if (!name) throw new HttpError(400, '실험 이름을 입력해 주세요.');
    }
    if (patch.startDate !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(patch.startDate)) throw new HttpError(400, '가상 시작일 형식은 YYYY-MM-DD예요.');
      startDate = patch.startDate;
    }
    store.run('UPDATE experiments SET config = ?, name = ?, start_date = ? WHERE id = ?', JSON.stringify(config), name, startDate, id);
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'config', before: { ...before, name: experiment.name, startDate: experiment.start_date }, after: { ...config, name, startDate } } });
    return config;
  });
}

export function updateProduct(store: Store, id: number, productId: number, patch: { price?: number; cost?: number; disposalCost?: number; name?: string }, actor: string) {
  return store.transaction(() => {
    requireSetup(loadExperiment(store, id));
    const before = store.get<ProductRow>('SELECT * FROM products WHERE id = ? AND experiment_id = ?', productId, id);
    if (!before) throw new HttpError(404, '상품을 찾을 수 없어요.');
    const price = patch.price ?? before.price;
    const cost = patch.cost ?? before.cost;
    const disposal = patch.disposalCost ?? before.disposal_cost;
    assertNumber(price, '판매가', 10, 10_000_000);
    assertNumber(cost, '매입원가', 0, 10_000_000);
    assertNumber(disposal, '폐기비', 0, 10_000_000);
    const name = patch.name === undefined ? before.name : String(patch.name).trim().slice(0, 40) || before.name;
    const priceSource = price === before.price ? before.price_source : `운영자 수정값(원래 ${before.price}원: ${before.price_source})`;
    const costSource = cost === before.cost && disposal === before.disposal_cost ? before.cost_source : '운영자 수정값(가정)';
    store.run('UPDATE products SET price = ?, cost = ?, disposal_cost = ?, name = ?, price_source = ?, cost_source = ? WHERE id = ?',
      Math.round(price), Math.round(cost), Math.round(disposal), name, priceSource, costSource, productId);
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'product', productId, before, after: { price, cost, disposalCost: disposal, name } } });
  });
}

export function replaceLotPlans(store: Store, id: number, productId: number, plans: { arrivalDay: number; quantity: number; expiryDay: number }[], actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    requireSetup(experiment);
    const config = configOf(experiment);
    if (!store.get('SELECT id FROM products WHERE id = ? AND experiment_id = ?', productId, id)) throw new HttpError(404, '상품을 찾을 수 없어요.');
    if (!Array.isArray(plans) || plans.length > 30) throw new HttpError(400, '로트는 30개까지 입력할 수 있어요.');
    for (const plan of plans) {
      assertNumber(plan.arrivalDay, '입고일', 1, config.daysPerPeriod);
      assertNumber(plan.quantity, '수량', 0, 100_000);
      assertNumber(plan.expiryDay, '유통기한일', plan.arrivalDay, 10_000);
      if (!Number.isInteger(plan.arrivalDay) || !Number.isInteger(plan.quantity) || !Number.isInteger(plan.expiryDay)) {
        throw new HttpError(400, '입고일·수량·유통기한일은 정수로 입력해 주세요.');
      }
    }
    const before = store.all<LotPlanRow>('SELECT * FROM lot_plans WHERE product_id = ?', productId);
    store.run('DELETE FROM lot_plans WHERE product_id = ?', productId);
    for (const plan of plans) {
      store.run('INSERT INTO lot_plans (experiment_id, product_id, arrival_day, quantity, expiry_day) VALUES (?, ?, ?, ?, ?)',
        id, productId, plan.arrivalDay, plan.quantity, plan.expiryDay);
    }
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'lot_plans', productId, before, after: plans } });
  });
}

export function scaleStock(store: Store, id: number, factor: number, actor: string) {
  return store.transaction(() => {
    requireSetup(loadExperiment(store, id));
    assertNumber(factor, '배율', 0.1, 20);
    const plans = store.all<LotPlanRow>('SELECT * FROM lot_plans WHERE experiment_id = ?', id);
    for (const plan of plans) store.run('UPDATE lot_plans SET quantity = ? WHERE id = ?', Math.max(0, Math.round(plan.quantity * factor)), plan.id);
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'stock_scale', factor, lots: plans.length } });
  });
}

export function replaceDiscountRules(store: Store, id: number, rules: DiscountRule[], actor: string) {
  return store.transaction(() => {
    requireSetup(loadExperiment(store, id));
    if (!Array.isArray(rules) || rules.length > 30) throw new HttpError(400, '할인표는 30줄까지 입력할 수 있어요.');
    const seen = new Set<number>();
    for (const rule of rules) {
      assertNumber(rule.remainingDays, '남은 판매일', 1, 365);
      assertNumber(rule.rate, '할인율', 0, 0.9);
      if (!Number.isInteger(rule.remainingDays) || seen.has(rule.remainingDays)) throw new HttpError(400, '남은 판매일은 서로 다른 정수여야 해요.');
      if (!String(rule.basis ?? '').trim()) throw new HttpError(400, '할인율마다 적용 근거를 적어 주세요.');
      seen.add(rule.remainingDays);
    }
    const before = discountRulesOf(store, id);
    store.run('DELETE FROM discount_rules WHERE experiment_id = ?', id);
    for (const rule of rules) {
      store.run('INSERT INTO discount_rules (experiment_id, remaining_days, rate, basis) VALUES (?, ?, ?, ?)',
        id, rule.remainingDays, rule.rate, String(rule.basis).trim().slice(0, 400));
    }
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'discount_rules', before, after: rules } });
  });
}

export function replaceMissions(store: Store, id: number, missions: { template: string; productId: number; quantity: number; useDay: number }[], actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    requireSetup(experiment);
    const config = configOf(experiment);
    const templates = new Set(config.templates.map(template => template.id));
    if (!Array.isArray(missions) || missions.length > 200) throw new HttpError(400, '미션은 200줄까지 입력할 수 있어요.');
    for (const mission of missions) {
      if (!templates.has(mission.template)) throw new HttpError(400, '알 수 없는 미션 유형이에요.');
      if (!store.get('SELECT id FROM products WHERE id = ? AND experiment_id = ?', mission.productId, id)) throw new HttpError(400, '미션 상품을 찾을 수 없어요.');
      assertNumber(mission.quantity, '미션 수량', 1, 100);
      assertNumber(mission.useDay, '사용일', 1, config.daysPerPeriod);
    }
    const before = store.all<MissionRow>('SELECT * FROM missions WHERE experiment_id = ?', id);
    store.run('DELETE FROM missions WHERE experiment_id = ?', id);
    for (const mission of missions) {
      store.run('INSERT INTO missions (experiment_id, template, product_id, quantity, use_day) VALUES (?, ?, ?, ?, ?)',
        id, mission.template, mission.productId, Math.round(mission.quantity), Math.round(mission.useDay));
    }
    appendEvent(store, { experimentId: id, actor, type: 'settings_changed', payload: { target: 'missions', before, after: missions } });
  });
}

export function addParticipants(store: Store, id: number, count: number, prefix: string, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    // 개인 진행 실험은 기간 중에도 새 참가자를 받습니다.
    if (!(isSolo(configOf(experiment)) && experiment.status === 'running')) requireSetup(experiment);
    assertNumber(count, '참가자 수', 1, 500);
    const cleanPrefix = (String(prefix || 'P').replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || 'P').toUpperCase();
    const existing = new Set(store.all<{ code: string }>('SELECT code FROM participants WHERE experiment_id = ?', id).map(row => row.code));
    const created: { code: string; pin: string }[] = [];
    let index = 1;
    while (created.length < count) {
      const code = cleanPrefix + String(index).padStart(2, '0');
      index++;
      if (existing.has(code)) continue;
      const pin = makePin();
      store.run('INSERT INTO participants (experiment_id, code, pin, created_at) VALUES (?, ?, ?, ?)', id, code, pin, now());
      created.push({ code, pin });
    }
    appendEvent(store, { experimentId: id, actor, type: 'participants_added', payload: { codes: created.map(row => row.code) } });
    return created;
  });
}

export function removeParticipant(store: Store, id: number, participantId: number, actor: string) {
  return store.transaction(() => {
    requireSetup(loadExperiment(store, id));
    const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ? AND experiment_id = ?', participantId, id);
    if (!participant) throw new HttpError(404, '참가자를 찾을 수 없어요.');
    store.run('DELETE FROM google_accounts WHERE participant_id = ?', participantId);
    store.run('DELETE FROM participants WHERE id = ?', participantId);
    appendEvent(store, { experimentId: id, actor, type: 'participant_removed', payload: { code: participant.code } });
  });
}

/** 등록 순서대로 마트에 번갈아 배정하고, 마트 안에서 미션 유형도 번갈아 배정합니다. */
export function assignParticipants(store: Store, id: number, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    requireSetup(experiment);
    const config = configOf(experiment);
    if (isSolo(config)) throw new HttpError(409, '개인 진행 실험은 참가자가 시작할 때 그룹이 정해져요.');
    const marts = groupMartsOf(store, experiment);
    const participants = store.all<ParticipantRow>('SELECT * FROM participants WHERE experiment_id = ? ORDER BY id', id);
    if (participants.length < marts.length) throw new HttpError(409, `참가자가 마트 수(${marts.length})보다 적어요.`);
    let changed = false;
    const assignment = participants.map((participant, index) => {
      const mart = marts[index % marts.length];
      const slot = Math.floor(index / marts.length);
      const template = config.templates[slot % config.templates.length].id;
      if (participant.mart_id !== mart.id || participant.template !== template) {
        store.run('UPDATE participants SET mart_id = ?, template = ? WHERE id = ?', mart.id, template, participant.id);
        changed = true;
      }
      return { code: participant.code, mart: mart.code, template };
    });
    if (experiment.random_seed !== null) store.run('UPDATE experiments SET random_seed = NULL WHERE id = ?', id);
    if (changed || experiment.random_seed !== null) {
      appendEvent(store, { experimentId: id, actor, type: 'participants_assigned', payload: { method: '등록 순서대로 마트 교대 배정, 마트별 미션 교대 배정', assignment } });
    }
    return assignment;
  });
}

function snapshot(store: Store, experiment: ExperimentRow) {
  const id = experiment.id;
  return {
    config: configOf(experiment),
    startDate: experiment.start_date,
    marts: martsOf(store, id).map(({ code, name, group_code, sequence }) => ({ code, name, group_code, sequence })),
    products: productsOf(store, id).map(({ sku, name, price, cost, disposal_cost, perishable, price_source, cost_source }) =>
      ({ sku, name, price, cost, disposal_cost, perishable, price_source, cost_source })),
    lotPlans: store.all('SELECT p.sku, l.arrival_day, l.quantity, l.expiry_day FROM lot_plans l JOIN products p ON p.id = l.product_id WHERE l.experiment_id = ? ORDER BY p.sort, l.arrival_day, l.expiry_day', id),
    discountRules: discountRulesOf(store, id),
    missions: store.all('SELECT m.template, p.sku, m.quantity, m.use_day FROM missions m JOIN products p ON p.id = m.product_id WHERE m.experiment_id = ? ORDER BY m.template, m.use_day, p.sku', id),
    participants: store.all('SELECT p.code, m.code AS mart, p.template FROM participants p LEFT JOIN marts m ON m.id = p.mart_id WHERE p.experiment_id = ? ORDER BY p.code', id),
    response: responseOf(store, configOf(experiment)),
  };
}

export function startExperiment(store: Store, id: number, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    requireSetup(experiment);
    if (isSolo(configOf(experiment))) return startSolo(store, experiment, actor);
    const marts = groupMartsOf(store, experiment);
    assignParticipants(store, id, actor);
    for (const mart of marts) {
      const count = store.get<{ n: number }>('SELECT COUNT(*) AS n FROM participants WHERE mart_id = ?', mart.id)!.n;
      if (count === 0) throw new HttpError(409, `${mart.name}에 배정된 참가자가 없어요.`);
    }
    if (!store.get('SELECT id FROM lot_plans WHERE experiment_id = ? AND quantity > 0', id)) throw new HttpError(409, '재고가 없어요.');
    const state = snapshot(store, experiment);
    const serialized = JSON.stringify(state);
    const hash = createHash('sha256').update(serialized).digest('hex');
    store.run("UPDATE experiments SET status = 'running', config_hash = ?, started_at = ? WHERE id = ?", hash, now(), id);
    appendEvent(store, { experimentId: id, actor, type: 'experiment_started', payload: { settingsHash: hash, settings: state } });
    openPeriod(store, loadExperiment(store, id), 1, actor);
    return hash;
  });
}

/** 한 마트에 기간 입고 계획대로 로트를 만듭니다. factor는 인원 비례 배율입니다. */
export function stockMart(store: Store, experiment: ExperimentRow, mart: MartRow, period: number, factor: number) {
  const plans = store.all<LotPlanRow>('SELECT * FROM lot_plans WHERE experiment_id = ? AND quantity > 0 ORDER BY id', experiment.id);
  for (const plan of plans) {
    const quantity = Math.max(1, Math.round(plan.quantity * factor));
    store.run(
      `INSERT INTO lots (mart_id, period, product_id, plan_id, arrival_day, expiry_day, received, on_hand, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
      mart.id, period, plan.product_id, plan.id, plan.arrival_day, plan.expiry_day, quantity, quantity,
    );
  }
}

/** 개인 진행: 실험 기간을 엽니다. 설정을 고정·기록하고, 참가자는 각자 시작합니다. */
function startSolo(store: Store, experiment: ExperimentRow, actor: string) {
  if (!store.get('SELECT id FROM lot_plans WHERE experiment_id = ? AND quantity > 0', experiment.id)) throw new HttpError(409, '재고가 없어요.');
  const state = snapshot(store, experiment);
  const hash = createHash('sha256').update(JSON.stringify(state)).digest('hex');
  store.run("UPDATE experiments SET status = 'running', config_hash = ?, started_at = ?, period = 0, day = 0, day_open = 0 WHERE id = ?", hash, now(), experiment.id);
  appendEvent(store, { experimentId: experiment.id, actor, type: 'experiment_started', payload: { mode: 'solo', settingsHash: hash, settings: state } });
  return hash;
}

function openPeriod(store: Store, experiment: ExperimentRow, period: number, actor: string) {
  const basis = configOf(experiment).stockBasisPerMart ?? 0;
  const scaling: { mart: string; participants: number; factor: number }[] = [];
  for (const mart of groupMartsOf(store, experiment)) {
    // 입고량을 마트 인원에 비례시킵니다. 기준 인원 8명에 실제 20명이면 2.5배.
    const participants = store.get<{ n: number }>('SELECT COUNT(*) AS n FROM participants WHERE mart_id = ?', mart.id)!.n;
    const factor = basis > 0 ? participants / basis : 1;
    scaling.push({ mart: mart.code, participants, factor: Math.round(factor * 1000) / 1000 });
    stockMart(store, experiment, mart, period, factor);
  }
  store.run("UPDATE experiments SET status = 'running', period = ?, day = 0, day_open = 0 WHERE id = ?", period, experiment.id);
  appendEvent(store, {
    experimentId: experiment.id, period, actor, type: 'period_started',
    payload: { period, reset: '재고·예산·포인트를 기간 시작 조건으로 초기화', stockScaling: { basisPerMart: basis, marts: scaling }, policies: martsOf(store, experiment.id).map(mart => ({ mart: mart.code, policy: policyFor(mart.sequence, period) })) },
  });
  openDay(store, loadExperiment(store, experiment.id), period, 1, actor);
}

function openDay(store: Store, experiment: ExperimentRow, period: number, day: number, actor: string) {
  store.run('UPDATE experiments SET period = ?, day = ?, day_open = 1 WHERE id = ?', period, day, experiment.id);
  for (const mart of martsOf(store, experiment.id)) openMartDay(store, experiment, mart, period, day, actor);
}

/** 한 마트의 가상일을 엽니다: 입고, 할인표 또는 포인트 적립률 계산, 개점 재고 기록. */
export function openMartDay(store: Store, experiment: ExperimentRow, mart: MartRow, period: number, day: number, actor: string) {
  const config = configOf(experiment);
  const rules = discountRulesOf(store, experiment.id);
  const products = new Map(productsOf(store, experiment.id).map(product => [product.id, product]));
  {
    const arrived = store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status = 'scheduled' AND arrival_day <= ?", mart.id, period, day);
    store.run("UPDATE lots SET status = 'active' WHERE mart_id = ? AND period = ? AND status = 'scheduled' AND arrival_day <= ?", mart.id, period, day);
    for (const lot of arrived) {
      appendEvent(store, { experimentId: experiment.id, martId: mart.id, period, day, actor: 'system', type: 'lot_received', payload: { lotId: lot.id, sku: products.get(lot.product_id)?.sku, quantity: lot.received, expiryDay: lot.expiry_day } });
    }
    store.run('UPDATE lots SET discount_rate = 0, point_rate = 0 WHERE mart_id = ? AND period = ?', mart.id, period);
    const policy = policyFor(mart.sequence, period);
    const lots = store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status = 'active' AND on_hand > 0", mart.id, period);
    const incentives: { lotId: number; sku: string; expiryDay: number; remainingDays: number; rate: number }[] = [];
    if (policy === 'discount' && (config.objective ?? 'profit') === 'waste') {
      // 폐기 최소 기준: 포인트와 같은 수요 예측으로 로트마다 이익이 줄지 않는 할인율 중 폐기가 가장 적은 것
      const { params, inputs } = planInputs(store, experiment, config, mart, period, day, products, lots);
      const plans = planDiscounts(inputs, params, { cap: config.discountCap ?? .5, step: config.pointStep, objective: 'waste' });
      for (const lotPlan of plans) {
        if (lotPlan.chosenRate <= 0) continue;
        store.run('UPDATE lots SET discount_rate = ? WHERE id = ?', lotPlan.chosenRate, lotPlan.lotId);
        incentives.push({ lotId: lotPlan.lotId, sku: products.get(lotPlan.productId)!.sku, expiryDay: lots.find(lot => lot.id === lotPlan.lotId)!.expiry_day, remainingDays: lotPlan.remainingDays, rate: lotPlan.chosenRate });
      }
      appendEvent(store, { experimentId: experiment.id, martId: mart.id, period, day, actor: 'system', type: 'discount_plan',
        payload: { objective: 'waste', chosen: plans.filter(plan => plan.atRisk).map(plan => ({ lotId: plan.lotId, rate: plan.chosenRate, reason: plan.reason })) } });
    } else if (policy === 'discount') {
      for (const lot of lots) {
        const product = products.get(lot.product_id)!;
        if (!product.perishable) continue;
        const remaining = remainingDays(lot.expiry_day, day);
        const rate = discountRate(rules, remaining);
        if (rate > 0) {
          store.run('UPDATE lots SET discount_rate = ? WHERE id = ?', rate, lot.id);
          incentives.push({ lotId: lot.id, sku: product.sku, expiryDay: lot.expiry_day, remainingDays: remaining, rate });
        }
      }
    } else {
      const plan = computePointPlan(store, experiment, config, mart, period, day, products, lots);
      for (const lotPlan of plan.plans) {
        if (lotPlan.chosenRate > 0) {
          store.run('UPDATE lots SET point_rate = ? WHERE id = ?', lotPlan.chosenRate, lotPlan.lotId);
          incentives.push({ lotId: lotPlan.lotId, sku: products.get(lotPlan.productId)!.sku, expiryDay: lots.find(lot => lot.id === lotPlan.lotId)!.expiry_day, remainingDays: lotPlan.remainingDays, rate: lotPlan.chosenRate });
        }
      }
    }
    const refreshed = store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status = 'active' AND on_hand > 0", mart.id, period);
    for (const lot of refreshed) {
      const fresher = refreshed.some(other => other.product_id === lot.product_id && other.id !== lot.id && other.expiry_day > lot.expiry_day);
      store.run(
        `INSERT INTO lot_days (lot_id, mart_id, period, day, product_id, on_hand_open, remaining_days, discount_rate, point_rate, fresher_available)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        lot.id, mart.id, period, day, lot.product_id, lot.on_hand, remainingDays(lot.expiry_day, day), lot.discount_rate, lot.point_rate, fresher ? 1 : 0,
      );
    }
    appendEvent(store, { experimentId: experiment.id, martId: mart.id, period, day, actor, type: 'day_opened', payload: { policy, incentives } });
  }
}

/** 개인 마트면 그룹 마트 id와 가상 구매자 수(기준 인원 - 1)를 돌려줍니다. */
export function personalOf(store: Store, config: ExperimentConfig, martId: number) {
  const row = store.get<{ group_mart_id: number; participant_id: number }>('SELECT group_mart_id, participant_id FROM personal_marts WHERE mart_id = ?', martId);
  if (!row) return undefined;
  const basis = Math.max(1, config.stockBasisPerMart || 1);
  return { groupMartId: row.group_mart_id, participantId: row.participant_id, basis, bots: basis - 1 };
}

/** 미션 유형 평균 1인 수요(기간 전체, 상품별) */
export function averageMissionUnits(store: Store, experimentId: number, config: ExperimentConfig) {
  const rows = store.all<{ product_id: number; units: number }>('SELECT product_id, SUM(quantity) AS units FROM missions WHERE experiment_id = ? GROUP BY product_id', experimentId);
  const templates = Math.max(1, config.templates.length);
  return new Map(rows.map(row => [row.product_id, row.units / templates]));
}

/** 미션 외 구매 수요는 같은 코너 신선상품에 나눠요. 코너의 예상 추가 수요 총량은 유지합니다. */
export function priorMissionDemand(products: Iterable<ProductRow>, units: Map<number, number>, days: number, extraDemand: number, spread: boolean) {
  const list = [...products];
  const departments = new Map<string, { units: number; count: number }>();
  if (spread) {
    for (const product of list) {
      if (!product.perishable) continue;
      const total = departments.get(product.department) ?? { units: 0, count: 0 };
      total.units += units.get(product.id) ?? 0;
      total.count++;
      departments.set(product.department, total);
    }
  }
  return new Map(list.map(product => {
    const base = units.get(product.id) ?? 0;
    const department = product.perishable ? departments.get(product.department) : undefined;
    const extraBasis = department ? department.units / department.count : base;
    return [product.id, (base + extraBasis * extraDemand) / days];
  }));
}

/** 혜택 계산의 입력: 상품별 수요 예측과 로트별 남은 판매일·재고·점유율(할인·포인트 공통) */
function planInputs(
  store: Store, experiment: ExperimentRow, config: ExperimentConfig, mart: MartRow, period: number, day: number,
  products: Map<number, ProductRow>, activeLots: LotRow[],
) {
  const { params, source, label } = responseOf(store, config);
  const allLots = store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status IN ('active', 'scheduled')", mart.id, period);
  const missionUnits = new Map(store.all<{ product_id: number; units: number }>(
    `SELECT m.product_id, SUM(m.quantity) AS units FROM participants p
     JOIN missions m ON m.experiment_id = p.experiment_id AND m.template = p.template
     WHERE p.mart_id = ? GROUP BY m.product_id`, mart.id,
  ).map(row => [row.product_id, row.units]));
  // 개인 마트: 가상 구매자도 평균적인 미션 수요를 가진 손님으로 보고 수요에 더합니다.
  const personal = personalOf(store, config, mart.id);
  if (personal) {
    for (const [productId, units] of averageMissionUnits(store, experiment.id, config)) {
      missionUnits.set(productId, (missionUnits.get(productId) ?? 0) + units * personal.bots);
    }
  }
  const sold = new Map(store.all<{ product_id: number; units: number }>(
    `SELECT product_id, SUM(units) AS units FROM (
       SELECT l.product_id, l.quantity AS units FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE o.mart_id = ? AND o.period = ? AND o.day < ?
       UNION ALL SELECT product_id, quantity FROM bot_sales WHERE mart_id = ? AND period = ? AND day < ?
     ) GROUP BY product_id`, mart.id, period, day, mart.id, period, day,
  ).map(row => [row.product_id, row.units]));
  const priorDemand = priorMissionDemand(products.values(), missionUnits, config.daysPerPeriod, params.extraDemand, config.spreadExtraDemand === true);
  const elapsed = day - 1;
  const demand = new Map<number, { prior: number; observed: number; forecast: number }>();
  for (const product of products.values()) {
    if (!product.perishable) continue;
    const prior = priorDemand.get(product.id) ?? 0;
    const observed = sold.get(product.id) ?? 0;
    const weight = params.priorWeightDays;
    const forecast = weight + elapsed > 0 ? (weight * prior + observed) / (weight + elapsed) : prior;
    demand.set(product.id, { prior, observed, forecast });
  }
  const inputs: LotInput[] = [];
  for (const lot of activeLots) {
    const product = products.get(lot.product_id)!;
    if (!product.perishable) continue;
    const remaining = remainingDays(lot.expiry_day, day);
    if (remaining < 1) continue;
    const forecast = demand.get(product.id)?.forecast ?? 0;
    const share: number[] = [];
    for (let offset = 0; offset < remaining; offset++) {
      const target = day + offset;
      const fresher = allLots.some(other => other.product_id === lot.product_id && other.id !== lot.id && other.expiry_day > lot.expiry_day
        && ((other.status === 'active' && other.on_hand > 0) || (other.status === 'scheduled' && other.arrival_day <= target)));
      share.push(fresher ? params.olderLotShare : 1);
    }
    inputs.push({
      lotId: lot.id, productId: product.id, name: product.name, price: product.price, cost: product.cost, disposalCost: product.disposal_cost,
      quantity: lot.on_hand, remainingDays: remaining, productDemand: Array(remaining).fill(forecast), share,
    });
  }
  return { params, source, label, personal, demand, inputs };
}

export function computePointPlan(
  store: Store, experiment: ExperimentRow, config: ExperimentConfig, mart: MartRow, period: number, day: number,
  products: Map<number, ProductRow>, activeLots: LotRow[],
) {
  const { params, source, label, personal, demand, inputs } = planInputs(store, experiment, config, mart, period, day, products, activeLots);
  const issued = store.get<{ total: number | null }>('SELECT SUM(points_earned) AS total FROM orders WHERE mart_id = ? AND period = ?', mart.id, period)!.total ?? 0;
  // 개인 마트의 지급 예산은 기준 인원으로 나눈 1인분입니다.
  const budget = personal ? config.pointBudget / personal.basis : config.pointBudget;
  const waste = (config.objective ?? 'profit') === 'waste';
  // 폐기 최소 기준: 할인과 같은 조건으로 비교하도록 지급 예산 상한을 두지 않고, 적립률 상한은 할인율 상한과
  // 같은 체감 크기(적립률 × 1P 체감가치 v = 할인율)까지 열어 둡니다.
  const remainingBudget = waste ? Infinity : Math.max(0, budget - issued);
  const cap = waste ? Math.min(.9, Math.max(config.pointCap, (config.discountCap ?? .5) / Math.max(.05, params.pointValue))) : config.pointCap;
  const result = planPoints(inputs, params, { cap, step: config.pointStep, remainingBudget, objective: config.objective ?? 'profit' });
  const detail = {
    source, label, params, spreadExtraDemand: config.spreadExtraDemand === true, cap, step: config.pointStep, pointBudget: config.pointBudget, issuedSoFar: issued,
    demand: [...demand.entries()].map(([productId, value]) => ({ productId, sku: products.get(productId)!.sku, name: products.get(productId)!.name, ...value })),
    plans: result.plans.map(plan => ({ ...plan, sku: products.get(plan.productId)!.sku, expiryDay: activeLots.find(lot => lot.id === plan.lotId)!.expiry_day })),
  };
  store.run(
    `INSERT INTO point_plans (mart_id, period, day, created_at, remaining_budget, expected_issued, detail) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (mart_id, period, day) DO UPDATE SET created_at = excluded.created_at, remaining_budget = excluded.remaining_budget,
     expected_issued = excluded.expected_issued, detail = excluded.detail`,
    mart.id, period, day, now(), Number.isFinite(remainingBudget) ? remainingBudget : -1, result.expectedIssued, JSON.stringify(detail),
  );
  appendEvent(store, {
    experimentId: experiment.id, martId: mart.id, period, day, actor: 'system', type: 'point_plan',
    payload: { source, remainingBudget: Number.isFinite(remainingBudget) ? remainingBudget : -1, expectedIssued: result.expectedIssued, chosen: result.plans.filter(plan => plan.atRisk).map(plan => ({ lotId: plan.lotId, rate: plan.chosenRate, reason: plan.reason })) },
  });
  return result;
}

function closeDay(store: Store, experiment: ExperimentRow, actor: string) {
  const { period, day } = experiment;
  const cleared = store.run('DELETE FROM cart_items WHERE participant_id IN (SELECT id FROM participants WHERE experiment_id = ?)', experiment.id).changes;
  if (cleared) appendEvent(store, { experimentId: experiment.id, period, day, actor: 'system', type: 'carts_cleared', payload: { reason: '영업 종료', items: cleared } });
  for (const mart of martsOf(store, experiment.id)) closeMartDay(store, experiment, mart.id, period, day);
  store.run('UPDATE experiments SET day_open = 0 WHERE id = ?', experiment.id);
  appendEvent(store, { experimentId: experiment.id, period, day, actor, type: 'day_closed', payload: {} });
}

/** 한 마트의 영업 마감: 오늘까지인 로트의 남은 수량을 폐기로 기록합니다. */
export function closeMartDay(store: Store, experiment: ExperimentRow, martId: number, period: number, day: number) {
  const products = new Map(productsOf(store, experiment.id).map(product => [product.id, product]));
  const expiring = store.all<LotRow>("SELECT * FROM lots WHERE mart_id = ? AND period = ? AND status = 'active' AND expiry_day <= ?", martId, period, day);
  for (const lot of expiring) {
    const product = products.get(lot.product_id)!;
    if (lot.on_hand > 0) {
      store.run('INSERT INTO waste (lot_id, mart_id, period, day, product_id, quantity, unit_cost, disposal_cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        lot.id, martId, period, day, lot.product_id, lot.on_hand, product.cost, product.disposal_cost);
      appendEvent(store, { experimentId: experiment.id, martId, period, day, actor: 'system', type: 'waste', payload: { lotId: lot.id, sku: product.sku, quantity: lot.on_hand, unitCost: product.cost, disposalCost: product.disposal_cost } });
    }
    store.run("UPDATE lots SET status = 'expired', on_hand = 0 WHERE id = ?", lot.id);
  }
}

/** 오늘 영업을 마감(장바구니 비우기, 유통기한 지난 로트 폐기)하고 다음 가상일을 엽니다. 7일차 마감 뒤에는 기간을 끝냅니다. */
export function advanceDay(store: Store, id: number, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    if (experiment.status !== 'running') throw new HttpError(409, '진행 중인 실험이 아니에요.');
    const config = configOf(experiment);
    if (isSolo(config)) throw new HttpError(409, '개인 진행 실험은 참가자가 각자 날짜를 넘겨요.');
    if (experiment.day_open) closeDay(store, experiment, actor);
    if (experiment.day < config.daysPerPeriod) {
      openDay(store, loadExperiment(store, id), experiment.period, experiment.day + 1, actor);
      return { ended: false };
    }
    const closed = store.all<LotRow>("SELECT * FROM lots WHERE period = ? AND status IN ('active', 'scheduled') AND mart_id IN (SELECT id FROM marts WHERE experiment_id = ?)", experiment.period, id);
    store.run("UPDATE lots SET status = 'closed' WHERE period = ? AND status IN ('active', 'scheduled') AND mart_id IN (SELECT id FROM marts WHERE experiment_id = ?)", experiment.period, id);
    const finalPeriod = experiment.period >= periodsOf(config);
    store.run('UPDATE experiments SET status = ?, completed_at = ? WHERE id = ?', finalPeriod ? 'completed' : 'intermission', finalPeriod ? now() : null, id);
    appendEvent(store, {
      experimentId: id, period: experiment.period, actor, type: finalPeriod ? 'experiment_completed' : 'period_ended',
      payload: { endingLots: closed.map(lot => ({ lotId: lot.id, martId: lot.mart_id, onHand: lot.on_hand, expiryDay: lot.expiry_day })) },
    });
    return { ended: true };
  });
}

export function startNextPeriod(store: Store, id: number, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    if (experiment.status !== 'intermission') throw new HttpError(409, '1기간이 끝난 뒤에 2기간을 시작할 수 있어요.');
    store.run('DELETE FROM cart_items WHERE participant_id IN (SELECT id FROM participants WHERE experiment_id = ?)', id);
    openPeriod(store, experiment, experiment.period + 1, actor);
  });
}

/** 운영자가 실험을 끝냅니다. 영업 중이면 평소처럼 마감(장바구니 비우기, 만료 로트 폐기)한 뒤 남은 재고를 기말 재고로 닫습니다. */
export function endExperiment(store: Store, id: number, reason: string, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, id);
    if (experiment.status !== 'running' && experiment.status !== 'intermission') throw new HttpError(409, '진행 중인 실험만 종료할 수 있어요.');
    if (isSolo(configOf(experiment))) {
      finalizeSolo(store, experiment);
      store.run("UPDATE experiments SET status = 'completed', completed_at = ? WHERE id = ?", now(), id);
      appendEvent(store, { experimentId: id, actor, type: 'experiment_completed', payload: { mode: 'solo', reason: String(reason ?? '').slice(0, 300) } });
      return;
    }
    if (experiment.day_open) closeDay(store, experiment, actor);
    store.run("UPDATE lots SET status = 'closed' WHERE status IN ('active', 'scheduled') AND mart_id IN (SELECT id FROM marts WHERE experiment_id = ?)", id);
    store.run("UPDATE experiments SET status = 'completed', completed_at = ? WHERE id = ?", now(), id);
    const config = configOf(experiment);
    const early = experiment.status === 'running' && (experiment.period < 2 || experiment.day < config.daysPerPeriod);
    appendEvent(store, {
      experimentId: id, period: experiment.period, day: experiment.day, actor, type: early ? 'experiment_ended_early' : 'experiment_completed',
      payload: { reason: String(reason ?? '').slice(0, 300), stoppedAt: { period: experiment.period, day: experiment.day } },
    });
  });
}
