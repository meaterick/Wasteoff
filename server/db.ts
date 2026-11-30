import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export type Row = Record<string, unknown>;

const schema = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS experiments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pilot', 'main')),
  status TEXT NOT NULL CHECK (status IN ('setup', 'running', 'intermission', 'completed')),
  period INTEGER NOT NULL DEFAULT 0,
  day INTEGER NOT NULL DEFAULT 0,
  day_open INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL,
  config TEXT NOT NULL,
  config_hash TEXT,
  random_seed TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS marts (
  id INTEGER PRIMARY KEY,
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  group_code TEXT NOT NULL,
  sequence TEXT NOT NULL CHECK (sequence IN ('DP', 'PD')),
  UNIQUE (experiment_id, code)
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  department TEXT NOT NULL,
  form TEXT NOT NULL,
  color TEXT NOT NULL,
  art INTEGER NOT NULL DEFAULT -1,
  size TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  cost INTEGER NOT NULL CHECK (cost >= 0),
  disposal_cost INTEGER NOT NULL CHECK (disposal_cost >= 0),
  perishable INTEGER NOT NULL,
  price_source TEXT NOT NULL,
  cost_source TEXT NOT NULL,
  sort INTEGER NOT NULL,
  UNIQUE (experiment_id, sku)
);

CREATE TABLE IF NOT EXISTS lot_plans (
  id INTEGER PRIMARY KEY,
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  arrival_day INTEGER NOT NULL CHECK (arrival_day >= 1),
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  expiry_day INTEGER NOT NULL CHECK (expiry_day >= arrival_day)
);

CREATE TABLE IF NOT EXISTS discount_rules (
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  remaining_days INTEGER NOT NULL CHECK (remaining_days >= 1),
  rate REAL NOT NULL CHECK (rate >= 0 AND rate < 1),
  basis TEXT NOT NULL,
  PRIMARY KEY (experiment_id, remaining_days)
);

CREATE TABLE IF NOT EXISTS missions (
  id INTEGER PRIMARY KEY,
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  template TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  use_day INTEGER NOT NULL CHECK (use_day >= 1)
);

CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY,
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  pin TEXT NOT NULL,
  mart_id INTEGER REFERENCES marts(id),
  template TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (experiment_id, code)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('participant', 'operator')),
  participant_id INTEGER REFERENCES participants(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lots (
  id INTEGER PRIMARY KEY,
  mart_id INTEGER NOT NULL REFERENCES marts(id) ON DELETE CASCADE,
  period INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  plan_id INTEGER NOT NULL,
  arrival_day INTEGER NOT NULL,
  expiry_day INTEGER NOT NULL,
  received INTEGER NOT NULL,
  on_hand INTEGER NOT NULL CHECK (on_hand >= 0),
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'active', 'expired', 'closed')),
  discount_rate REAL NOT NULL DEFAULT 0,
  point_rate REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS lots_by_mart ON lots (mart_id, period, status);

CREATE TABLE IF NOT EXISTS lot_days (
  lot_id INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  mart_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  on_hand_open INTEGER NOT NULL,
  remaining_days INTEGER NOT NULL,
  discount_rate REAL NOT NULL,
  point_rate REAL NOT NULL,
  fresher_available INTEGER NOT NULL,
  PRIMARY KEY (lot_id, day)
);

CREATE TABLE IF NOT EXISTS cart_items (
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  lot_id INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (participant_id, lot_id)
);

CREATE TABLE IF NOT EXISTS visits (
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  mart_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  entered_at TEXT NOT NULL,
  PRIMARY KEY (participant_id, period, day)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  receipt_no TEXT NOT NULL,
  mart_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  policy TEXT NOT NULL,
  list_total INTEGER NOT NULL,
  discount_total INTEGER NOT NULL,
  net_total INTEGER NOT NULL,
  points_used INTEGER NOT NULL,
  cash_paid INTEGER NOT NULL,
  points_earned INTEGER NOT NULL,
  points_capped INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (participant_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS order_lines (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  lot_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  list_price INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  discount_rate REAL NOT NULL,
  point_rate REAL NOT NULL,
  expiry_day INTEGER NOT NULL,
  remaining_days INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL,
  points_earned REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS point_ledger (
  id INTEGER PRIMARY KEY,
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  mart_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('earn', 'use')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  available_from_day INTEGER NOT NULL,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS waste (
  id INTEGER PRIMARY KEY,
  lot_id INTEGER NOT NULL,
  mart_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL,
  disposal_cost INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS point_plans (
  id INTEGER PRIMARY KEY,
  mart_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  remaining_budget REAL NOT NULL,
  expected_issued REAL NOT NULL,
  detail TEXT NOT NULL,
  UNIQUE (mart_id, period, day)
);

CREATE TABLE IF NOT EXISTS calibrations (
  id INTEGER PRIMARY KEY,
  source_experiment_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  params TEXT NOT NULL,
  diagnostics TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment_id INTEGER,
  mart_id INTEGER,
  period INTEGER,
  day INTEGER,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_by_experiment ON events (experiment_id, seq);
`;

export class Store {
  readonly db: DatabaseSync;
  private statements = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  private depth = 0;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.db.exec(schema);
  }

  private statement(sql: string) {
    let prepared = this.statements.get(sql);
    if (!prepared) {
      prepared = this.db.prepare(sql);
      this.statements.set(sql, prepared);
    }
    return prepared;
  }

  all<T = Row>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.statement(sql).all(...params) as T[];
  }

  get<T = Row>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.statement(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: SQLInputValue[]) {
    const result = this.statement(sql).run(...params);
    return { changes: Number(result.changes), id: Number(result.lastInsertRowid) };
  }

  /**
   * 하나의 쓰기 트랜잭션으로 실행합니다. BEGIN IMMEDIATE로 다른 연결의 쓰기를 막고,
   * 중첩 호출은 SAVEPOINT로 처리합니다. 서버는 단일 프로세스에서 동기 SQLite를 쓰므로
   * 트랜잭션 안의 재고 확인과 차감 사이에 다른 요청이 끼어들 수 없습니다.
   */
  transaction<T>(work: () => T): T {
    const savepoint = `sp${this.depth}`;
    this.db.exec(this.depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
    this.depth++;
    try {
      const result = work();
      this.depth--;
      this.db.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
      return result;
    } catch (error) {
      this.depth--;
      this.db.exec(this.depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
      throw error;
    }
  }

  meta(key: string) {
    return this.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value;
  }

  setMeta(key: string, value: string) {
    this.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  close() {
    this.db.close();
  }
}
