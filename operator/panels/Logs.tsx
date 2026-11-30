import { useEffect, useState } from 'react';
import { Download, ListTree, ShieldCheck } from 'lucide-react';
import { api } from '../../src/api';
import type { EventRow } from '../types';
import { Card } from '../ui';

const typeLabel: Record<string, string> = {
  experiment_created: '실험 생성', settings_changed: '설정 변경', participants_added: '참가자 추가', participant_removed: '참가자 삭제',
  participants_assigned: '무작위 배정', experiment_started: '실험 시작(설정 고정)', period_started: '기간 시작(초기화)', day_opened: '가상일 시작',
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
      case 'point_plan': return `남은 예산 ${Math.round(Number(payload.remainingBudget))}P · 예상 지급 ${Math.round(Number(payload.expectedIssued))}P`;
      case 'participants_assigned': return `시드 ${payload.seed}`;
      case 'cart_add': case 'cart_remove': return `로트 #${payload.lotId} ${payload.from}→${payload.to}`;
      default: return '';
    }
  } catch {
    return '';
  }
}

export function LogPanel({ id, tick }: { id: number; tick: number }) {
  const [events, setEvents] = useState<EventRow[]>();
  const [type, setType] = useState('');
  const [verify, setVerify] = useState<{ ok: boolean; count: number; brokenAt: number | null }>();
  useEffect(() => {
    let active = true;
    api<EventRow[]>('GET', `/api/operator/experiments/${id}/events?limit=300${type ? `&type=${type}` : ''}`).then(result => { if (active) setEvents(result); });
    return () => { active = false; };
  }, [id, tick, type]);

  return (
    <div className="op-stack">
      <Card title="실험 기록" icon={<ListTree size={18} aria-hidden="true" />}
        actions={<span className="op-inline-form">
          <select value={type} onChange={event => setType(event.target.value)} aria-label="기록 종류">
            <option value="">전체</option>
            {Object.entries(typeLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button type="button" className="button button-secondary" onClick={() => void api<typeof verify>('GET', '/api/operator/events/verify').then(setVerify)}><ShieldCheck size={15} /> 해시 체인 검증</button>
          <a className="button button-secondary" href={`/api/operator/experiments/${id}/export/events.csv`} download><Download size={15} /> CSV</a>
        </span>}>
        <p className="op-hint">설정 변경(전·후 값), 구매, 적립, 사용, 폐기, 배정, 날짜 진행을 시간순으로 남겨요. 각 기록은 앞 기록의 해시를 포함해 사후 수정 여부를 검증할 수 있어요. 최근 300건을 보여요.</p>
        {verify && <p className={verify.ok ? 'op-ok' : 'auth-error'} role="status">{verify.ok ? `전체 ${verify.count}건의 해시 체인이 이어져 있어요.` : `#${verify.brokenAt} 기록에서 해시가 맞지 않아요(수정 의심).`}</p>}
        {!events ? <p className="loading-copy">불러오는 중…</p> : (
          <div className="table-scroll op-log">
            <table className="op-table op-table--compact">
              <thead><tr><th scope="col">#</th><th scope="col">시각</th><th scope="col">주체</th><th scope="col">종류</th><th scope="col">기간·일</th><th scope="col">내용</th></tr></thead>
              <tbody>
                {events.map(event => (
                  <tr key={event.seq}>
                    <td>{event.seq}</td>
                    <td>{new Date(event.at).toLocaleTimeString('ko-KR')}</td>
                    <td>{event.actor.replace('participant:', '')}</td>
                    <td>{typeLabel[event.type] ?? event.type}</td>
                    <td>{event.period ? `${event.period}-${event.day ?? '-'}` : ''}</td>
                    <td className="op-payload" title={event.payload}>{summary(event)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
