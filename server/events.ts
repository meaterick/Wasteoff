import { createHash } from 'node:crypto';
import type { Store } from './store.ts';

export type EventInput = {
  experimentId?: number | null;
  martId?: number | null;
  period?: number | null;
  day?: number | null;
  actor: string;
  type: string;
  payload?: unknown;
};

export type EventRow = {
  seq: number;
  experiment_id: number | null;
  mart_id: number | null;
  period: number | null;
  day: number | null;
  at: string;
  actor: string;
  type: string;
  payload: string;
  prev_hash: string;
  hash: string;
};

const GENESIS = '0'.repeat(64);

function digest(previous: string, row: Omit<EventRow, 'seq' | 'prev_hash' | 'hash'>) {
  const body = JSON.stringify([row.experiment_id, row.mart_id, row.period, row.day, row.at, row.actor, row.type, row.payload]);
  return createHash('sha256').update(previous).update('|').update(body).digest('hex');
}

/** 변경·구매·적립·사용·폐기 기록. 앞 기록의 해시를 이어 붙여 사후 수정 여부를 확인할 수 있습니다. */
export function appendEvent(store: Store, input: EventInput) {
  const previous = store.get<{ hash: string }>('SELECT hash FROM events ORDER BY seq DESC LIMIT 1')?.hash ?? GENESIS;
  const row = {
    experiment_id: input.experimentId ?? null,
    mart_id: input.martId ?? null,
    period: input.period ?? null,
    day: input.day ?? null,
    at: new Date().toISOString(),
    actor: input.actor,
    type: input.type,
    payload: JSON.stringify(input.payload ?? {}),
  };
  const hash = digest(previous, row);
  store.run(
    'INSERT INTO events (experiment_id, mart_id, period, day, at, actor, type, payload, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    row.experiment_id, row.mart_id, row.period, row.day, row.at, row.actor, row.type, row.payload, previous, hash,
  );
  return hash;
}

export function verifyEvents(store: Store) {
  let previous = GENESIS;
  let count = 0;
  for (const row of store.all<EventRow>('SELECT * FROM events ORDER BY seq')) {
    if (row.prev_hash !== previous || digest(previous, row) !== row.hash) {
      return { ok: false, count, brokenAt: row.seq };
    }
    previous = row.hash;
    count++;
  }
  return { ok: true, count, brokenAt: null };
}
