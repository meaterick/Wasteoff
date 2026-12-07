import { useEffect, useState } from 'react';
import { CircleDollarSign, Coins, Download, KeyRound, ListTree, Settings2, ShieldCheck, ShoppingCart, SkipForward, Trash2, type LucideIcon } from 'lucide-react';
import { api } from '../../src/api';
import type { EventRow } from '../types';
import { Banner, Card, FilterField } from '../ui';

function iconFor(type: string): LucideIcon {
  if (type.startsWith('settings') || type.startsWith('participant') || type === 'experiment_created' || type === 'calibration_created') return Settings2;
  if (type === 'purchase' || type.startsWith('cart')) return ShoppingCart;
  if (type.startsWith('points')) return Coins;
  if (type === 'waste') return Trash2;
  if (type.includes('login') || type === 'experiment_activated') return KeyRound;
  if (type === 'point_plan') return CircleDollarSign;
  return SkipForward;
}

const typeLabel: Record<string, string> = {
  experiment_created: '실험 생성', settings_changed: '설정 변경', participants_added: '참가자 추가', participant_removed: '참가자 삭제',
  participants_assigned: '그룹 배정', solo_force_completed: '참가자 강제 완료', experiment_started: '실험 시작(설정 고정)', period_started: '기간 시작(초기화)', day_opened: '가상일 시작',
  solo_auto_completed: '참가자 자동 완료',
  solo_completion_simulated: '완료 후 통계 계산',
  lot_received: '입고', point_plan: '포인트 적립률 계산', visit: '방문', cart_add: '장바구니 담기', cart_remove: '장바구니 빼기',
  purchase: '구매', points_earned: '포인트 적립', points_used: '포인트 사용', points_budget_exhausted: '지급 예산 소진', waste: '폐기',
  carts_cleared: '장바구니 비움', cart_hold_expired: '장바구니 확보 만료', day_closed: '영업 마감', period_ended: '기간 종료',
  experiment_completed: '실험 종료', login: '참가자 로그인', operator_login: '운영자 로그인', experiment_activated: '접속 실험 지정',
  calibration_created: '예비 보정 계산',
};

function summary(event: EventRow) {
  try {
    const payload = JSON.parse(event.payload) as Record<string, unknown>;
    switch (event.type) {
      case 'purchase': return `${payload.receiptNo} · 결제 ${Number(payload.cashPaid).toLocaleString('ko-KR')}원 · 할인 ${Number(payload.discountTotal).toLocaleString('ko-KR')}원 · 포인트 사용 ${payload.pointsUsed}P · 적립 ${payload.pointsEarned}P`;
      case 'waste': return `${payload.sku} 로트 #${payload.lotId} ${payload.quantity}개`;
      case 'points_earned': return `${payload.receiptNo} +${payload.amount}P(${payload.usableFromDay}일차부터)`;
      case 'points_used': return `${payload.receiptNo} −${payload.amount}P`;
      case 'settings_changed': return `${payload.target}`;
      case 'experiment_started': return `설정 해시 ${String(payload.settingsHash).slice(0, 16)}…`;
      case 'day_opened': return `${payload.policy === 'discount' ? '할인' : '포인트'} · 혜택 로트 ${(payload.incentives as unknown[]).length}개`;
      case 'point_plan': return `${Number(payload.remainingBudget) < 0 ? '지급 상한 없음' : `남은 예산 ${Math.round(Number(payload.remainingBudget))}P`} · 예상 지급 ${Math.round(Number(payload.expectedIssued))}P`;
      case 'discount_plan': return `할인율 결정(폐기 최소) · ${(payload.chosen as { rate: number }[] | undefined)?.filter(item => item.rate > 0).length ?? 0}개 로트에 할인`;
      case 'participants_assigned': return `시드 ${payload.seed}`;
      case 'cart_add': case 'cart_remove': return `로트 #${payload.lotId} ${payload.from}→${payload.to}`;
      default: return '';
    }
  } catch {
    return '';
  }
}

// 기록 시각: 연·월·일과 초까지(예: 2026. 12. 2. 오전 9:41:07)
const stamp = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export function LogPanel({ id, tick }: { id: number; tick: number }) {
  const [events, setEvents] = useState<EventRow[]>();
  const [type, setType] = useState('');
  const [query, setQuery] = useState('');
  const [verify, setVerify] = useState<{ ok: boolean; count: number; brokenAt: number | null }>();
  useEffect(() => {
    let active = true;
    api<EventRow[]>('GET', `/api/operator/experiments/${id}/events?limit=300${type ? `&type=${type}` : ''}`).then(result => { if (active) setEvents(result); });
    return () => { active = false; };
  }, [id, tick, type]);
  const text = query.trim();
  const rows = (events ?? []).filter(event => !text || event.actor.includes(text) || summary(event).includes(text) || (typeLabel[event.type] ?? event.type).includes(text));

  return (
    <div className="stack">
      {verify && (verify.ok
        ? <Banner tone="success"><p>전체 {verify.count}건의 해시 체인이 이어져 있어요. 기록이 수정되지 않았어요.</p></Banner>
        : <Banner tone="error"><p>#{verify.brokenAt} 기록에서 해시가 맞지 않아요(수정 의심).</p></Banner>)}
      <Card title="기록 탐색" icon={ListTree} flush sub="설정 변경(전·후 값), 구매, 적립, 사용, 폐기, 배정, 날짜 진행을 시간순으로 남겨요. 각 기록은 앞 기록의 해시를 포함해요. 최근 300건."
        actions={<>
          <select className="input select-compact" value={type} onChange={event => setType(event.target.value)} aria-label="기록 종류">
            <option value="">모든 종류</option>
            {Object.entries(typeLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <FilterField value={query} onChange={setQuery} placeholder="주체·내용으로 필터" />
          <button type="button" className="btn btn-outline" onClick={() => void api<typeof verify>('GET', '/api/operator/events/verify').then(setVerify)}><ShieldCheck /> 해시 체인 검증</button>
          <a className="btn btn-outline" href={`/api/operator/experiments/${id}/export/events.csv`} download><Download /> CSV</a>
        </>}>
        {!events ? <p className="loading">불러오는 중…</p> : (
          <div className="table-wrap log-table">
            <table className="table table--compact">
              <thead><tr><th scope="col">#</th><th scope="col">일시</th><th scope="col">종류</th><th scope="col">주체</th><th scope="col">기간-일</th><th scope="col">내용</th></tr></thead>
              <tbody>
                {rows.map(event => {
                  const Icon = iconFor(event.type);
                  return (
                    <tr key={event.seq}>
                      <td className="tabular muted">{event.seq}</td>
                      <td className="tabular log-when">{stamp.format(new Date(event.at))}</td>
                      <td><span className="log-type"><Icon aria-hidden="true" />{typeLabel[event.type] ?? event.type}</span></td>
                      <td className="tabular">{event.actor.replace('participant:', '')}</td>
                      <td className="tabular">{event.period ? `${event.period}-${event.day ?? '-'}` : ''}</td>
                      <td className="log-payload" title={event.payload}>{summary(event)}</td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td colSpan={6} className="muted">조건에 맞는 기록이 없어요.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
