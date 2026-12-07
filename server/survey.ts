// 설문형 공개 실험: 사전·사후 설문 저장, 완료 코드, 참여 단계별 인원(퍼널)
import { createHash } from 'node:crypto';
import { cleanAnswers, defaultSurveyInfo, type Stage } from '../shared/survey.ts';
import { appendEvent } from './events.ts';
import { HttpError, configOf, loadExperiment, type ParticipantRow } from './model.ts';
import type { Store } from './store.ts';

export function surveyInfo(config: ReturnType<typeof configOf>) {
  return { ...defaultSurveyInfo, ...(config.survey ?? {}) };
}

export function saveSurvey(store: Store, participantId: number, stage: Stage, raw: Record<string, unknown>) {
  const { answers, error } = cleanAnswers(stage, raw ?? {});
  if (error) throw new HttpError(400, error);
  return store.transaction(() => {
    const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId)!;
    if (store.get('SELECT 1 FROM survey_responses WHERE participant_id = ? AND stage = ?', participantId, stage)) return completionCode(participant);
    store.run('INSERT INTO survey_responses (participant_id, stage, answers, created_at) VALUES (?, ?, ?, ?)',
      participantId, stage, JSON.stringify(answers), new Date().toISOString());
    appendEvent(store, { experimentId: participant.experiment_id, actor: `participant:${participant.code}`, type: `survey_${stage}`, payload: { questions: Object.keys(answers).length } });
    return completionCode(participant);
  });
}

/** 참가자마다 정해지는 완료 코드(보상 지급 확인용). 같은 참가자는 항상 같은 코드입니다. */
export function completionCode(participant: Pick<ParticipantRow, 'id' | 'experiment_id' | 'created_at'>) {
  const hash = createHash('sha256').update(`${participant.experiment_id}:${participant.id}:${participant.created_at}`).digest('hex');
  return `WO${participant.experiment_id}-${parseInt(hash.slice(0, 10), 16).toString(36).toUpperCase().slice(0, 6).padStart(6, '0')}`;
}

export function surveyState(store: Store, participantId: number) {
  const participant = store.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', participantId)!;
  const config = configOf(loadExperiment(store, participant.experiment_id));
  const done = new Set(store.all<{ stage: string }>('SELECT stage FROM survey_responses WHERE participant_id = ?', participantId).map(row => row.stage));
  const enabled = true;
  return {
    enabled,
    pre: done.has('pre'),
    post: done.has('post'),
    code: done.has('post') ? completionCode(participant) : null,
    info: surveyInfo(config),
  };
}

/** 링크 방문 → 등록 → 장보기 시작 → 기간 완료 → 사후 설문 인원(테스트 참가자 제외) */
export function funnel(store: Store, experimentId: number) {
  const real = 'experiment_id = ? AND id NOT IN (SELECT participant_id FROM test_participants)';
  const count = (sql: string) => store.get<{ n: number }>(sql, experimentId)!.n;
  return {
    visited: count('SELECT COUNT(*) AS n FROM landing_visits WHERE experiment_id = ?'),
    joined: count(`SELECT COUNT(*) AS n FROM participants WHERE ${real}`),
    started: count(`SELECT COUNT(*) AS n FROM participant_clocks c JOIN participants p ON p.id = c.participant_id WHERE p.experiment_id = ? AND p.id NOT IN (SELECT participant_id FROM test_participants)`),
    finished: count(`SELECT COUNT(*) AS n FROM participant_clocks c JOIN participants p ON p.id = c.participant_id WHERE p.experiment_id = ? AND p.id NOT IN (SELECT participant_id FROM test_participants) AND c.status = 'completed' AND c.finished_at IS NOT NULL AND (c.participant_id NOT IN (SELECT participant_id FROM participant_stops)
      OR c.participant_id IN (SELECT participant_id FROM participant_forced_completions))`),
    stopped: count(`SELECT COUNT(*) AS n FROM participant_stops s JOIN participants p ON p.id = s.participant_id WHERE p.experiment_id = ? AND p.id NOT IN (SELECT participant_id FROM test_participants)
      AND p.id NOT IN (SELECT participant_id FROM participant_forced_completions)`),
    post: count(`SELECT COUNT(*) AS n FROM survey_responses s JOIN participants p ON p.id = s.participant_id WHERE p.experiment_id = ? AND p.id NOT IN (SELECT participant_id FROM test_participants) AND s.stage = 'post'`),
  };
}
