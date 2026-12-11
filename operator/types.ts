// 운영자 API 응답 타입(서버 server/*.ts 응답 구조와 같게 유지)
import type { ExperimentConfig } from '../shared/exampleData.ts';
import type { Candidate, ResponseParams } from '../shared/pointsModel.ts';
import type { DiscountRule, Policy, Sequence } from '../shared/pricing.ts';
import type { Assumption, SourceRecord } from '../shared/sources.ts';

export type Status = 'setup' | 'running' | 'intermission' | 'completed';

export type ExperimentSummary = { id: number; name: string; kind: 'pilot' | 'main'; status: Status; period: number; day: number; created_at: string; active: boolean; participants: number; design?: string };

export type ExperimentRow = {
  id: number; name: string; kind: 'pilot' | 'main'; status: Status; period: number; day: number; day_open: number; start_date: string;
  config_hash: string | null; random_seed: string | null; created_at: string; started_at: string | null; completed_at: string | null;
};

export type Mart = { id: number; code: string; name: string; group_code: string; sequence: Sequence };
export type ProductRow = {
  id: number; sku: string; name: string; label: string; department: string; price: number; cost: number; disposal_cost: number;
  perishable: number; price_source: string; cost_source: string; size: string;
};
export type LotPlan = { id: number; product_id: number; arrival_day: number; quantity: number; expiry_day: number };
export type MissionRow = { id: number; template: string; product_id: number; quantity: number; use_day: number };
export type ParticipantRow = { id: number; code: string; mart_id: number | null; group_mart_id?: number | null; mart_code: string | null; test?: number; template: string | null; google_email?: string | null };
export type Calibration = { id: number; sourceExperimentId: number; createdAt: string; params: Partial<ResponseParams>; diagnostics: Record<string, unknown> };

export type Detail = {
  experiment: ExperimentRow;
  config: ExperimentConfig;
  response: { params: ResponseParams; source: string; label: string };
  marts: Mart[];
  products: ProductRow[];
  lotPlans: LotPlan[];
  discountRules: DiscountRule[];
  missions: MissionRow[];
  participants: ParticipantRow[];
  schedule: { startAt: string; endAt: string; nextAt: string | null; minutesPerDay: number | null; error: string | null } | null;
  soloCounts: { joined: number; running: number; intermission: number; completed: number; stopped?: number } | null;
  funnel?: { visited: number; joined: number; started: number; finished: number; stopped?: number; post: number };
  surveyInfo?: { title: string; description: string; contact: string; minutes: number; reward: string };
  locked: boolean;
  active: boolean;
  calibrations: Calibration[];
};

export type DashboardLot = { id: number; productId: number; sku: string; status: string; arrivalDay: number; expiryDay: number; received: number; onHand: number; available: number; discountRate: number; pointRate: number };
export type SoloProgress = { participant_id: number; code: string; test?: number; email: string | null; group_code: string | null; sequence: string | null; status: 'running' | 'intermission' | 'completed' | null; stop_reason?: 'inactivity' | 'experiment_ended' | null; forced_at?: string | null; simulated_days: number | null; period: number | null; day: number | null; speed: number | null; started_at: string | null; finished_at: string | null; orders: number; spent: number; waste: number };
export type Funnel = { visited: number; joined: number; started: number; finished: number; stopped?: number; post: number };
export type Dashboard = {
  progress?: SoloProgress[] | null;
  funnel?: Funnel | null;
  experiment: ExperimentRow;
  config: ExperimentConfig;
  date: string | null;
  products: { id: number; sku: string; name: string; price: number; perishable: number }[];
  marts: (Mart & {
    participants: number; visitsToday: number; buyersToday: number; cartsOpen: number; waste: number; pointBudget: number;
    totals: { net: number; discount: number; issued: number; used: number; orders: number };
    lots: DashboardLot[];
  })[];
};

export type LotPlanDetail = {
  lotId: number; productId: number; sku: string; name: string; price: number; cost: number; disposalCost: number; quantity: number;
  remainingDays: number; expiryDay: number; baseDailySales: number; expectedWaste: number; atRisk: boolean; candidates: Candidate[];
  bestRate: number; chosenRate: number; budgetLimited: boolean; reason: string;
};
export type PointPlan = {
  id: number; mart_id: number; period: number; day: number; created_at: string; remaining_budget: number; expected_issued: number;
  detail: {
    source: string; label: string; params: ResponseParams; cap: number; step: number; pointBudget: number; issuedSoFar: number;
    demand: { productId: number; sku: string; name: string; prior: number; observed: number; forecast: number }[];
    plans: LotPlanDetail[];
  };
};

export type Cell = Record<string, number | string | boolean | null> & { mart: string; group: string; sequence: string; period: number; policy: Policy; complete: boolean; participants: number };
export type PolicyTotals = Record<string, number | string | null> & {
  policy: Policy; name: string; cells: number; orders: number; participants: number; receivedCost: number;
  perishableReceived: number; wasteUnits: number; cashSales: number; cogsSold: number; wasteCost: number; disposalFees: number;
  profitExcludingRemaining: number; profitFullRedemption: number;
};
export type Crossover = { key: string; label: string; unit: string; effect: number | null; periodEffect: number | null; se?: number | null; ci?: [number, number] | null; nA?: number; nB?: number; complete?: boolean };
export type Results = {
  experiment: { id: number; name: string; kind: string; status: Status; period: number; day: number; settingsHash: string | null };
  definitions: Record<string, string>;
  cells: Cell[];
  byPolicy: PolicyTotals[];
  groups: (Record<string, number | string | null> & { group: string; period: number; sequence: string; policy: Policy })[];
  crossover: { participant: Crossover[]; mart: Crossover[] };
  design: 'crossover' | 'parallel' | 'discount' | 'points';
  periods: number;
  parallel: { key: string; label: string; unit: string; nDiscount: number; nPoints: number; discount: number | null; points: number | null; effect: number | null; se: number | null; ci: [number, number] | null }[] | null;
  participants: Record<string, number | string | null>[];
  limitations: string[];
  pointForecast?: {
    mart: string; period: number; day: number; lots: number;
    profitChange: number; disposalSavings: number; wasteUnitsAvoided: number; pointCost: number;
  } | null;
};

export type EventRow = { seq: number; experiment_id: number; mart_id: number | null; period: number | null; day: number | null; at: string; actor: string; type: string; payload: string; hash: string };
export type Sources = { checkedOn: string; sources: SourceRecord[]; assumptions: Assumption[] };
