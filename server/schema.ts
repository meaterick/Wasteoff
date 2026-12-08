// 실험 DB 스키마(Node SQLite와 Cloudflare Durable Object SQLite 공용)
export const schema = `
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

-- 구글 로그인으로 스스로 등록한 참가자. 구글 계정(sub)마다 실험별 참가자 한 명.
CREATE TABLE IF NOT EXISTS google_accounts (
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  sub TEXT NOT NULL,
  email TEXT NOT NULL,
  participant_id INTEGER NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (experiment_id, sub)
);

-- 실험 일정: 실제 시작·종료 시각. 그 사이를 가상일로 나눠 자동 진행합니다.
CREATE TABLE IF NOT EXISTS schedules (
  experiment_id INTEGER PRIMARY KEY REFERENCES experiments(id) ON DELETE CASCADE,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_error TEXT
);

-- 개인 진행: 참가자마다 개인 마트(재고)를 두고, 그룹 마트(A·B)는 정책 순서만 정합니다.
CREATE TABLE IF NOT EXISTS personal_marts (
  mart_id INTEGER PRIMARY KEY REFERENCES marts(id) ON DELETE CASCADE,
  participant_id INTEGER NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
  group_mart_id INTEGER NOT NULL REFERENCES marts(id) ON DELETE CASCADE
);

-- 개인 가상 시계. elapsed_ms는 오늘 흐른 가상 시간(1배 기준 실제 ms), speed는 배속.
CREATE TABLE IF NOT EXISTS participant_clocks (
  participant_id INTEGER PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('running', 'intermission', 'completed')),
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  day_open INTEGER NOT NULL DEFAULT 1,
  elapsed_ms REAL NOT NULL DEFAULT 0,
  speed REAL NOT NULL DEFAULT 1,
  last_tick_at INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

-- 중도 종료는 정상 완료와 구분합니다(기존 SQLite와 Durable Object에 추가되는 테이블).
CREATE TABLE IF NOT EXISTS participant_stops (
  participant_id INTEGER PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('inactivity', 'experiment_ended'))
);

-- 운영자 완료 인정은 실제 종료 사유와 일차를 덮어쓰지 않습니다.
CREATE TABLE IF NOT EXISTS participant_forced_completions (
  participant_id INTEGER PRIMARY KEY REFERENCES participant_stops(participant_id) ON DELETE CASCADE,
  completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS participant_completion_simulations (
  participant_id INTEGER PRIMARY KEY REFERENCES participant_stops(participant_id) ON DELETE CASCADE,
  first_period INTEGER NOT NULL,
  first_day INTEGER NOT NULL,
  days INTEGER NOT NULL,
  simulated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS participant_clocks_deadline ON participant_clocks (status, last_tick_at);

-- 가상 구매자(같은 마트의 다른 손님) 판매. 참가자 주문과 따로 기록합니다.
CREATE TABLE IF NOT EXISTS bot_sales (
  id INTEGER PRIMARY KEY,
  lot_id INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  mart_id INTEGER NOT NULL REFERENCES marts(id) ON DELETE CASCADE,
  period INTEGER NOT NULL,
  day INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  discount_rate REAL NOT NULL,
  point_rate REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('participant', 'operator')),
  participant_id INTEGER REFERENCES participants(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- 참가자 세션의 구글 계정. 한 사람이 여러 실험에 따로 참여할 수 있어, 세션은 계정에 묶고 고른 실험의 참가자로 들어갑니다.
CREATE TABLE IF NOT EXISTS session_identities (
  token_hash TEXT PRIMARY KEY,
  sub TEXT NOT NULL,
  email TEXT NOT NULL
);

-- 운영자가 참가자 화면을 시험해 보는 테스트 참가자. 결과·보정·그룹 인원에서 뺍니다.
CREATE TABLE IF NOT EXISTS test_participants (
  participant_id INTEGER PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE
);

-- 설문형 공개 실험: 사전·사후 설문 응답(문항 id → 답)과 소개 화면 방문(기기별 한 번)
CREATE TABLE IF NOT EXISTS survey_responses (
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('pre', 'post')),
  answers TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (participant_id, stage)
);

CREATE TABLE IF NOT EXISTS landing_visits (
  experiment_id INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (experiment_id, device)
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
CREATE INDEX IF NOT EXISTS events_by_mart_day ON events (mart_id, period, day, type);
-- 자주 쓰는 조회가 표 전체를 훑지 않도록(Cloudflare 무료 요금제는 '읽은 행' 수로 한도를 셉니다)
CREATE INDEX IF NOT EXISTS point_ledger_by_participant ON point_ledger (participant_id, period);
CREATE INDEX IF NOT EXISTS point_ledger_by_order ON point_ledger (order_id);
CREATE INDEX IF NOT EXISTS missions_by_template ON missions (experiment_id, template);
CREATE INDEX IF NOT EXISTS order_lines_by_order ON order_lines (order_id);
CREATE INDEX IF NOT EXISTS order_lines_by_lot ON order_lines (lot_id);
CREATE INDEX IF NOT EXISTS orders_by_participant ON orders (participant_id, period);
CREATE INDEX IF NOT EXISTS orders_by_mart ON orders (mart_id, period, day);
CREATE INDEX IF NOT EXISTS cart_items_by_lot ON cart_items (lot_id);
CREATE INDEX IF NOT EXISTS bot_sales_by_mart ON bot_sales (mart_id, period, day);
CREATE INDEX IF NOT EXISTS bot_sales_by_lot ON bot_sales (lot_id);
CREATE INDEX IF NOT EXISTS google_accounts_by_sub ON google_accounts (sub);
CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS participants_by_mart ON participants (mart_id);
CREATE INDEX IF NOT EXISTS personal_marts_by_group ON personal_marts (group_mart_id);
CREATE INDEX IF NOT EXISTS waste_by_mart ON waste (mart_id, period);
CREATE INDEX IF NOT EXISTS waste_by_lot ON waste (lot_id);
CREATE INDEX IF NOT EXISTS visits_by_mart ON visits (mart_id, period);
CREATE INDEX IF NOT EXISTS lot_days_by_mart ON lot_days (mart_id, period, day);
CREATE INDEX IF NOT EXISTS lot_plans_by_experiment ON lot_plans (experiment_id);
`;
