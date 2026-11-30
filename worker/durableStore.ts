// Cloudflare Durable Object의 SQLite 저장소를 Node 서버와 같은 Store 인터페이스로 감쌉니다.
import { schema } from '../server/schema.ts';
import type { Row, SqlValue, Store } from '../server/store.ts';

export class DurableStore implements Store {
  private depth = 0;
  private readonly storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
    for (const statement of schema.split(';').map(part => part.trim()).filter(Boolean)) this.storage.sql.exec(statement);
  }

  all<T = Row>(sql: string, ...params: SqlValue[]): T[] {
    return this.storage.sql.exec(sql, ...(params as unknown[])).toArray() as T[];
  }

  get<T = Row>(sql: string, ...params: SqlValue[]): T | undefined {
    return this.all<T>(sql, ...params)[0];
  }

  run(sql: string, ...params: SqlValue[]) {
    const cursor = this.storage.sql.exec(sql, ...(params as unknown[]));
    cursor.toArray();
    const id = Number((this.storage.sql.exec('SELECT last_insert_rowid() AS id').one() as { id: number }).id);
    return { changes: cursor.rowsWritten, id };
  }

  /** Durable Object는 요청을 하나씩 처리하고, transactionSync가 전부 반영하거나 전부 되돌립니다. */
  transaction<T>(work: () => T): T {
    if (this.depth > 0) return work();
    this.depth++;
    try {
      return this.storage.transactionSync(work);
    } finally {
      this.depth--;
    }
  }

  meta(key: string) {
    return this.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value;
  }

  setMeta(key: string, value: string) {
    this.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  close() {}
}
