// 참가자 화면이 쓰는 서버 API와 실시간 재고 스트림
import type { Policy } from '../shared/pricing.ts';

export type Status = 'setup' | 'running' | 'intermission' | 'completed';

export type MissionTask = { id: number; productId: number; quantity: number; useDay: number; fulfilled: number };
export type CartLine = {
  lotId: number;
  productId: number;
  quantity: number;
  expiryDay: number;
  listPrice: number;
  unitPrice: number;
  discountRate: number;
  pointRate: number;
};

export type OpenExperiment = {
  id: number; name: string; status: Status; design: string; mode: string; periods: number; daysPerPeriod: number;
  startAt: string | null; endAt: string | null; joinedAs: string | null;
};

export type ParticipantState = {
  participant: { id: number; code: string };
  experiment: { id: number; name: string; status: Status; period: number; day: number; dayOpen: boolean; daysPerPeriod: number; date: string; startDate: string; nextChangeAt?: string | null; periods?: number; design?: string; pointsUsableNow?: boolean };
  mart: { id: number; code: string; name: string } | null;
  policy: Policy | null;
  budget: { total: number; left: number };
  points: { usable: number; pending: number; used: number; earned: number };
  visitedToday: boolean;
  mission?: { template?: { id: string; name: string; description: string }; tasks: MissionTask[]; required: number; fulfilled: number; ratio: number };
  cart: CartLine[];
  cartHoldMinutes: number;
  /** 설문(동의·사전/사후)과 완료 코드 */
  survey?: { enabled: boolean; pre: boolean; post: boolean; code: string | null; info: import('../shared/survey.ts').SurveyInfo };
  /** 운영자 테스트 참가자(결과에서 제외) */
  preview?: boolean;
  /** 개인 진행 실험일 때만: 개인 가상 시계 */
  solo?: { started: boolean; stopReason?: 'inactivity' | 'experiment_ended'; canStart: boolean; speed: number; speeds: number[]; dayMs: number; elapsedMs: number; remainingMs: number | null; endsAt: string | null };
};

export type Lot = {
  id: number;
  expiryDay: number;
  expiryDate: string;
  remainingDays: number;
  onHand: number;
  available: number;
  inMyCart: number;
  discountRate: number;
  pointRate: number;
  unitPrice: number;
};

export type Product = {
  id: number;
  sku: string;
  name: string;
  label: string;
  department: string;
  form: string;
  color: string;
  art: number;
  size: string;
  price: number;
  perishable: boolean;
  lots: Lot[];
};

export type Catalog = { period: number; day: number; dayOpen: boolean; products: Product[] };

export type ReceiptLine = {
  sku: string; name: string; quantity: number; listPrice: number; unitPrice: number; discountRate: number; pointRate: number;
  expiryDay: number; remainingDays: number; pointsEarned: number;
};

export type Receipt = {
  id: number; receiptNo: string; period: number; day: number; policy: Policy; listTotal: number; discountTotal: number; netTotal: number;
  pointsUsed: number; cashPaid: number; pointsEarned: number; pointsCapped: number; usableFromDay: number; createdAt: string; lines: ReceiptLine[];
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, '서버에 연결할 수 없어요. 네트워크와 실험 서버 실행 상태를 확인해 주세요.');
  }
  const text = await response.text();
  let data: unknown = undefined;
  try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
  if (!response.ok) {
    const message = (data as { error?: string } | undefined)?.error ?? `요청을 처리하지 못했어요(${response.status}).`;
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export type StreamHandlers = {
  stock?: (data: { martId: number; lots: Record<string, { onHand: number; available: number }> }) => void;
  day?: () => void;
  activity?: () => void;
  presence?: (avatars: { id: number; x: number; z: number; yaw: number }[]) => void;
  status?: (connected: boolean) => void;
};

/** 서버가 보내는 재고·날짜 변경을 받습니다. 연결이 끊기면 브라우저가 자동으로 다시 연결합니다. */
export function openStream(url: string, handlers: StreamHandlers) {
  const source = new EventSource(url, { withCredentials: true });
  const parse = (event: MessageEvent) => {
    try { return JSON.parse(event.data); } catch { return undefined; }
  };
  source.addEventListener('stock', event => handlers.stock?.(parse(event as MessageEvent)));
  source.addEventListener('day', () => handlers.day?.());
  source.addEventListener('activity', () => handlers.activity?.());
  source.addEventListener('presence', event => handlers.presence?.(parse(event as MessageEvent) ?? []));
  source.addEventListener('open', () => handlers.status?.(true));
  source.addEventListener('error', () => handlers.status?.(false));
  return () => source.close();
}

export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
export function dateLabel(iso: string) {
  const date = new Date(iso + 'T00:00:00Z');
  return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${weekdays[date.getUTCDay()]})`;
}

export function shortDate(iso: string) {
  const date = new Date(iso + 'T00:00:00Z');
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}(${weekdays[date.getUTCDay()]})`;
}
