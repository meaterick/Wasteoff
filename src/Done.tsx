// 실험을 마친 화면: 인사와 함께 내 일주일 장보기를 돌아봅니다(장 본 날, 산 상품, 쓴 돈, 임박 상품, 받은 혜택).
import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Coins, Leaf, Share2, ShoppingBasket, Wallet } from 'lucide-react';
import { pointsText, won } from '../shared/pricing.ts';
import { api, type ParticipantState, type Receipt } from './api';
import { ParticipantFrame } from './ParticipantFrame';

export function Done({ state, onLeave }: { state: ParticipantState; onLeave: () => void }) {
  const [receipts, setReceipts] = useState<Receipt[]>();
  const [shared, setShared] = useState(false);
  useEffect(() => { api<Receipt[]>('GET', '/api/orders').then(setReceipts).catch(() => setReceipts([])); }, []);

  const summary = useMemo(() => {
    const list = receipts ?? [];
    const lines = list.flatMap(receipt => receipt.lines);
    const byName = new Map<string, number>();
    for (const line of lines) byName.set(line.name, (byName.get(line.name) ?? 0) + line.quantity);
    return {
      days: new Set(list.map(receipt => `${receipt.period}-${receipt.day}`)).size,
      items: lines.reduce((sum, line) => sum + line.quantity, 0),
      spent: list.reduce((sum, receipt) => sum + receipt.cashPaid, 0),
      // 남은 판매일 3일 이내(유통기한 임박) 상품을 몇 개 사서 버려지지 않게 했는지
      nearExpiry: lines.filter(line => line.remainingDays <= 3).reduce((sum, line) => sum + line.quantity, 0),
      saved: list.reduce((sum, receipt) => sum + receipt.discountTotal, 0),
      earned: list.reduce((sum, receipt) => sum + receipt.pointsEarned, 0),
      used: list.reduce((sum, receipt) => sum + receipt.pointsUsed, 0),
      favorites: [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
    };
  }, [receipts]);

  const stopReason = state.solo?.stopReason;
  const days = state.experiment.daysPerPeriod * (state.experiment.periods ?? 1);
  const budget = state.budget.total * (state.experiment.periods ?? 1);
  const link = `${location.origin}/?e=${state.experiment.id}`;

  async function share() {
    const data = { title: '3D 가상 마트 장보기 실험', text: '가상 예산으로 일주일 장을 보는 짧은 실험이에요. 같이 해 볼래요?', url: link };
    try {
      if (navigator.share) await navigator.share(data);
      else if (navigator.clipboard) { await navigator.clipboard.writeText(link); setShared(true); }
    } catch { /* 공유 취소 */ }
  }

  return (
    <ParticipantFrame coverTitle={<>나의 장보기<br />기록</>} coverDetail={stopReason === 'experiment_ended' ? '장보기 실험 종료' : '장보기 실험 완료'}>
      <section className="done-card" aria-labelledby="done-title">
        <h1 id="done-title">수고하셨습니다</h1>
        <p className="done-lead">{stopReason
          ? stopReason === 'inactivity' ? '30분 동안 활동이 없어 장보기 참여를 완료 처리했어요. 그동안의 기록은 저장됐어요.' : '실험 기간이 끝났어요. 그동안의 장보기 기록은 저장됐어요.'
          : `${(state.experiment.periods ?? 1) > 1 ? '두 주' : '일주일'} 장보기를 모두 마쳤어요. 참여해 주셔서 고맙습니다.`}</p>

        {receipts === undefined ? <p className="loading" role="status">내 장보기를 정리하는 중…</p> : (
          <>
            <div className="done-stats">
              <div style={{ animationDelay: '.05s' }}><CalendarCheck aria-hidden="true" /><small>장 본 날</small><b className="tabular">{summary.days}<span>/{days}일</span></b></div>
              <div style={{ animationDelay: '.12s' }}><ShoppingBasket aria-hidden="true" /><small>산 상품</small><b className="tabular">{summary.items}<span>개</span></b></div>
              <div style={{ animationDelay: '.19s' }}><Wallet aria-hidden="true" /><small>쓴 돈</small><b className="tabular">{won(summary.spent)}</b>
                <i className="done-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round(summary.spent / Math.max(1, budget) * 100))}%` }} /></i>
                <em>예산 {won(budget)} 중</em></div>
              <div className="done-highlight" style={{ animationDelay: '.26s' }}><Leaf aria-hidden="true" /><small>구매한 임박 상품</small><b className="tabular">{summary.nearExpiry}<span>개</span></b></div>
            </div>

            {(summary.saved > 0 || summary.earned > 0) && <p className="done-benefit">
              <Coins size={16} aria-hidden="true" />
              {summary.saved > 0 && <>임박 할인으로 <b>{won(summary.saved)}</b> 아꼈어요. </>}
              {summary.earned > 0 && <>포인트 <b>{pointsText(summary.earned)}</b> 적립{summary.used > 0 ? <>, <b>{pointsText(summary.used)}</b> 사용</> : ''}했어요.</>}
            </p>}

            {summary.favorites.length > 0 && <div className="done-favorites">
              <small>많이 담은 상품</small>
              <ol>{summary.favorites.map(([name, count]) => <li key={name}><span>{name}</span><b className="tabular">{count}개</b></li>)}</ol>
            </div>}
            {summary.items === 0 && <p className="muted done-empty">이번에는 아무것도 사지 않았어요. 그것도 하나의 선택으로 기록돼요.</p>}
          </>
        )}

        <p className="done-about">이 연구는 유통기한이 임박한 상품에 주는 혜택 방식에 따라 장보기가 어떻게 달라지는지 알아보는 연구예요. 기록은 이름 없이 통계로만 쓰여요.</p>

        <div className="done-actions">
          <button type="button" className="btn btn-primary btn-large" onClick={() => void share()}><Share2 size={18} /> {shared ? '링크를 복사했어요' : '친구에게 알려 주기'}</button>
          <button type="button" className="btn btn-text" onClick={onLeave}>나가기</button>
        </div>
      </section>
    </ParticipantFrame>
  );
}
