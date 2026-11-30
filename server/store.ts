// 저장소 인터페이스. Node(node:sqlite)와 Cloudflare Durable Object(SQLite)가 같은 도메인 코드를 씁니다.
export type Row = Record<string, unknown>;
export type SqlValue = string | number | bigint | null | Uint8Array;

export interface Store {
  all<T = Row>(sql: string, ...params: SqlValue[]): T[];
  get<T = Row>(sql: string, ...params: SqlValue[]): T | undefined;
  run(sql: string, ...params: SqlValue[]): { changes: number; id: number };
  /** 하나의 쓰기 트랜잭션. 안의 재고 확인과 차감 사이에 다른 요청이 끼어들 수 없습니다. */
  transaction<T>(work: () => T): T;
  meta(key: string): string | undefined;
  setMeta(key: string, value: string): void;
  close(): void;
}
