// 실험 일정: 운영자가 실제 시작·종료 시각을 정하면, 그 사이를 가상일(2기간 × 기간 일수)로 똑같이 나눠
// 시각이 되면 자동으로 시작하고 하루씩 넘기고 기간을 바꾸고 끝냅니다. 수동 진행과 같은 함수를 써서 기록·폐기 처리가 같습니다.
import { appendEvent } from './events.ts';
import { advanceDay, endExperiment, startExperiment, startNextPeriod } from './experiment.ts';
import { HttpError, configOf, loadExperiment, periodsOf } from './model.ts';
import type { Store } from './store.ts';
import type { ExperimentConfig } from '../shared/exampleData.ts';

export type ScheduleRow = { experiment_id: number; start_at: string; end_at: string; created_at: string; last_error: string | null };


export function scheduleOf(store: Store, experimentId: number) {
  return store.get<ScheduleRow>('SELECT * FROM schedules WHERE experiment_id = ?', experimentId);
}

/** 일정의 가상일 하나 길이(ms)와 지금 맞아야 할 위치(0부터, 전체 가상일 수 이상이면 종료) */
export function scheduleTimeline(schedule: ScheduleRow, daysPerPeriod: number, now = Date.now(), periods = 2) {
  const start = Date.parse(schedule.start_at);
  const end = Date.parse(schedule.end_at);
  const total = periods * daysPerPeriod;
  const slot = (end - start) / total;
  const step = now < start ? -1 : now >= end ? total : Math.min(total - 1, Math.floor((now - start) / slot));
  const nextAt = step < 0 ? start : step >= total ? null : start + (step + 1) * slot;
  return { start, end, slot, total, step, nextAt: nextAt === null ? null : new Date(nextAt).toISOString() };
}

export function setSchedule(store: Store, experimentId: number, startAt: string, endAt: string, actor: string) {
  return store.transaction(() => {
    const experiment = loadExperiment(store, experimentId);
    const solo = configOf(experiment).mode === 'solo';
    const existing = scheduleOf(store, experimentId);
    // 개인 진행은 진행 중에도 종료 시각을 늘리거나 줄일 수 있어요(시작 시각은 그대로).
    if (experiment.status !== 'setup' && !(solo && experiment.status === 'running')) throw new HttpError(409, '준비 중인 실험만 일정을 정할 수 있어요.');
    if (experiment.status === 'running') startAt = existing?.start_at ?? experiment.started_at ?? new Date().toISOString();
    const start = Date.parse(startAt);
    const end = Date.parse(endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new HttpError(400, '시작·종료 시각을 입력해 주세요.');
    const days = periodsOf(configOf(experiment)) * configOf(experiment).daysPerPeriod;
    if (solo ? end <= start : end - start < days * 60_000) throw new HttpError(400, solo ? '종료는 시작보다 뒤여야 해요.' : `종료는 시작보다 ${days}분 이상 뒤여야 해요(가상일 하나에 최소 1분).`);
    if (end <= Date.now()) throw new HttpError(400, '종료 시각이 이미 지났어요.');
    for (const other of store.all<ScheduleRow & { name: string }>(
      `SELECT s.*, e.name FROM schedules s JOIN experiments e ON e.id = s.experiment_id WHERE s.experiment_id != ? AND e.status != 'completed'`, experimentId,
    )) {
      if (start < Date.parse(other.end_at) && Date.parse(other.start_at) < end) throw new HttpError(409, `'${other.name}' 일정과 겹쳐요.`);
    }
    const row = { start_at: new Date(start).toISOString(), end_at: new Date(end).toISOString() };
    store.run('DELETE FROM schedules WHERE experiment_id = ?', experimentId);
    store.run('INSERT INTO schedules (experiment_id, start_at, end_at, created_at, last_error) VALUES (?, ?, ?, ?, NULL)',
      experimentId, row.start_at, row.end_at, new Date().toISOString());
    // 지금 진행 중인 실험이 없으면 이 실험으로 참가자 모집을 엽니다.
    const active = Number(store.meta('active_experiment') ?? 0);
    const activeStatus = active ? store.get<{ status: string }>('SELECT status FROM experiments WHERE id = ?', active)?.status : undefined;
    if (activeStatus !== 'running' && activeStatus !== 'intermission') store.setMeta('active_experiment', String(experimentId));
    appendEvent(store, { experimentId, actor, type: existing ? 'schedule_changed' : 'schedule_set', payload: { ...row, before: existing ? { start_at: existing.start_at, end_at: existing.end_at } : null, mode: solo ? 'solo' : 'shared', ...(solo ? {} : { virtualDays: days, minutesPerDay: Math.round((end - start) / days / 6000) / 10 }) } });
    return scheduleOf(store, experimentId)!;
  });
}

export function clearSchedule(store: Store, experimentId: number, actor: string) {
  return store.transaction(() => {
    const removed = store.run('DELETE FROM schedules WHERE experiment_id = ?', experimentId).changes;
    if (removed) appendEvent(store, { experimentId, actor, type: 'schedule_cleared', payload: {} });
  });
}

/** 시각이 지난 일정을 따라잡습니다. 바뀐 실험 id 목록을 돌려줍니다. */
export function syncSchedules(store: Store, now = Date.now()) {
  const changed: number[] = [];
  const rows = store.all<ScheduleRow & { status: string }>(
    `SELECT s.*, e.status FROM schedules s JOIN experiments e ON e.id = s.experiment_id WHERE e.status != 'completed' ORDER BY s.start_at`,
  );
  for (const schedule of rows) {
    if (now < Date.parse(schedule.start_at)) continue;
    try {
      const target = loadExperiment(store, schedule.experiment_id);
      if (configOf(target).mode === 'solo') {
        // 개인 진행: 시작 시각에 기간을 열고, 종료 시각에 닫습니다. 날짜는 참가자가 각자 넘깁니다.
        if (target.status === 'setup') {
          store.setMeta('active_experiment', String(target.id));
          startExperiment(store, target.id, 'schedule');
          changed.push(target.id);
        }
        if (now >= Date.parse(schedule.end_at) && loadExperiment(store, target.id).status === 'running') {
          endExperiment(store, target.id, '예약한 종료 시각', 'schedule');
          changed.push(target.id);
        }
        if (schedule.last_error) store.run('UPDATE schedules SET last_error = NULL WHERE experiment_id = ?', schedule.experiment_id);
        continue;
      }
      let moved = false;
      for (let guard = 0; guard < 200; guard++) {
        const experiment = loadExperiment(store, schedule.experiment_id);
        const config = configOf(experiment);
        const { step, total } = scheduleTimeline(schedule, config.daysPerPeriod, now, periodsOf(config));
        if (experiment.status === 'completed') break;
        if (experiment.status === 'setup') {
          store.setMeta('active_experiment', String(experiment.id));
          startExperiment(store, experiment.id, 'schedule');
          moved = true;
          continue;
        }
        if (experiment.status === 'intermission') {
          if (step < config.daysPerPeriod) break;
          startNextPeriod(store, experiment.id, 'schedule');
          moved = true;
          continue;
        }
        const position = (experiment.period - 1) * config.daysPerPeriod + experiment.day - 1;
        if (position >= Math.min(step, total)) break;
        advanceDay(store, experiment.id, 'schedule');
        moved = true;
      }
      if (moved) changed.push(schedule.experiment_id);
      if (schedule.last_error) store.run('UPDATE schedules SET last_error = NULL WHERE experiment_id = ?', schedule.experiment_id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== schedule.last_error) {
        store.run('UPDATE schedules SET last_error = ? WHERE experiment_id = ?', message, schedule.experiment_id);
        appendEvent(store, { experimentId: schedule.experiment_id, actor: 'schedule', type: 'schedule_failed', payload: { error: message } });
        changed.push(schedule.experiment_id);
      }
    }
  }
  return changed;
}

/** 다음에 일정이 움직일 시각(없으면 undefined). Cloudflare 알람에 씁니다. */
export function nextScheduleAt(store: Store, now = Date.now()) {
  let next: number | undefined;
  for (const schedule of store.all<ScheduleRow & { config: string; status: string }>(
    `SELECT s.*, e.config, e.status FROM schedules s JOIN experiments e ON e.id = s.experiment_id WHERE e.status != 'completed'`,
  )) {
    const config = JSON.parse(schedule.config) as ExperimentConfig;
    const at = config.mode === 'solo'
      ? (Date.parse(schedule.start_at) > now ? schedule.start_at : schedule.end_at)
      : scheduleTimeline(schedule, config.daysPerPeriod, now, periodsOf(config)).nextAt;
    const time = at ? Date.parse(at) : Date.parse(schedule.end_at);
    if (time > now && (next === undefined || time < next)) next = time;
  }
  return next;
}
