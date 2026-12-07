import { useEffect, useMemo, useState } from 'react';
import { Calculator, ChevronRight, History, Sigma } from 'lucide-react';
import { api } from '../../src/api';
import type { Detail, PointPlan } from '../types';
import { Banner, Card, num, pct, pts, StatTile, won } from '../ui';

export function PointPlansPanel({ id, detail, tick }: { id: number; detail: Detail; tick: number }) {
  const [plans, setPlans] = useState<PointPlan[]>();
  const [choice, setChoice] = useState<number>();
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let active = true;
    api<PointPlan[]>('GET', `/api/operator/experiments/${id}/point-plans`).then(result => { if (active) setPlans(result); }).catch(() => { if (active) setPlans([]); });
    return () => { active = false; };
  }, [id, tick]);
  const marts = useMemo(() => new Map(detail.marts.map(mart => [mart.id, mart])), [detail.marts]);
  const plan = plans?.find(item => item.id === choice) ?? plans?.[0];

  return (
    <div className="stack">
      <details className="card formula">
        <summary className="card-header"><Sigma size={20} aria-hidden="true" /><h2>계산식</h2><span className="card-sub">펼쳐서 보기</span></summary>
        <ol className="formula-list">
          <li>로트마다 재고 Q, 오늘을 포함한 남은 판매일 T, 혜택 없는 예상 일판매량 d를 구해요. d = 상품 예상 일판매량 × 기본 점유율(더 신선한 로트가 있으면 임박 로트 기본 점유율, 없으면 1).</li>
          <li>상품 예상 일판매량 = (초기 가정 가중 × 초기 가정 + 이번 기간 관측 판매 합) ÷ (가중 + 지난 일수). 초기 가정 = 배정된 참가자 미션 수량 ÷ 7일 × (1 + 미션 외 구매 비율).</li>
          <li>예상 폐기량 = max(0, Q − d·T). 0보다 큰 로트만 폐기 위험으로 보고 후보 적립률(0%부터 상한까지)을 계산해요.</li>
          <li>후보 r마다 S = min(Q, d × 반응 배수 × T), 반응 배수 = (1 − 1P 체감가치 × r)^(−포인트 탄력성), K = r × 판매가 × S × 예상 사용률.</li>
          <li>예상이익 = 판매가×S − 매입원가×Q − 폐기비×(Q−S) − K가 가장 큰 r을 고르고, 0%보다 나아지지 않으면 지급하지 않아요. 예상 지급 포인트 합이 남은 지급 예산을 넘으면 1P당 예상이익 손실이 가장 작은 로트부터 한 단계씩 낮춰요.</li>
          <li>매 가상일 시작에 다시 계산하고 후보 전체를 저장해요. 식에는 신선 로트 판매 잠식이 없으니 결과 비교의 일반 상품 매출로 함께 확인하세요.</li>
        </ol>
      </details>

      {!plans ? <p className="loading" role="status">불러오는 중…</p> : plans.length === 0 ? <Banner><p>포인트 기간이 시작되면 매 가상일 계산 결과가 여기에 쌓여요.</p></Banner> : plan && (
        <div className="master-detail">
          <Card title="계산 시점" icon={History} flush>
            <ul className="list plan-index">
              {plans.map(item => (
                <li key={item.id}>
                  <button type="button" className={'list-item' + (item.id === plan.id ? ' is-selected' : '')} aria-current={item.id === plan.id ? 'true' : undefined} onClick={() => setChoice(item.id)}>
                    <span className="plan-index-day tabular">{item.period}-{item.day}</span>
                    <span><strong>{marts.get(item.mart_id)?.name} · {item.period}기간 {item.day}일차</strong><small>지급 대상 {item.detail.plans.filter(lot => lot.chosenRate > 0).length}개 · 예상 지급 {pts(item.expected_issued)}</small></span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <div className="stack">
            <div className="tile-grid">
              <StatTile label="반응 모수" value={<span className="stat-text">{plan.detail.label}</span>} sub={`포인트 탄력성 ${num(plan.detail.params.pointElasticity, 2)} · 1P 체감가치 ${num(plan.detail.params.pointValue, 2)}원`} />
              <StatTile label="예상 사용률 · 임박 로트 점유율" value={`${pct(plan.detail.params.redemptionRate, 0)} · ${pct(plan.detail.params.olderLotShare, 0)}`} />
              <StatTile label="상한 · 후보 간격" value={`${pct(plan.detail.cap, 0)} · ${pct(plan.detail.step, 0)}p`} />
              <StatTile label="지급 예산 남음" value={plan.remaining_budget < 0 ? '상한 없음' : pts(plan.remaining_budget)} progress={plan.remaining_budget < 0 ? 0 : plan.detail.pointBudget ? plan.remaining_budget / plan.detail.pointBudget : 0} sub={plan.remaining_budget < 0 ? `폐기 최소 기준 · 이번 계산 예상 지급 ${pts(plan.expected_issued)}` : `예산 ${pts(plan.detail.pointBudget)} · 이번 계산 예상 지급 ${pts(plan.expected_issued)}`} />
            </div>

            <Card title={`${marts.get(plan.mart_id)?.name} · ${plan.period}기간 ${plan.day}일차 로트별 계산`} icon={Calculator} flush
              actions={<label className="check"><input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} /> 폐기 위험 없는 로트도 보기</label>}>
              <div className="lot-plans">
                {plan.detail.plans.filter(lot => showAll || lot.atRisk).map(lot => {
                  const zero = lot.candidates[0];
                  return (
                    <details key={lot.lotId} className="lot-plan">
                      <summary>
                        <span className="lot-plan-name"><strong>{lot.name}</strong><small>로트 #{lot.lotId} · {lot.expiryDay}일차까지</small></span>
                        <span className="lot-plan-nums tabular">Q {lot.quantity} · T {lot.remainingDays} · d {num(lot.baseDailySales, 2)} · 예상 폐기 {num(lot.expectedWaste, 2)}</span>
                        <span className={'chip chip--small ' + (lot.chosenRate > 0 ? 'chip--primary' : '')}>{lot.chosenRate > 0 ? `적립 ${pct(lot.chosenRate, 0)}` : '지급 안 함'}</span>
                        <ChevronRight className="lot-plan-chevron" size={18} aria-hidden="true" />
                      </summary>
                      <div className="lot-plan-body">
                        <p className="lot-plan-reason">{lot.reason}</p>
                        <p className="muted">판매가 {won(lot.price)} · 매입원가 {won(lot.cost)} · 폐기비 {won(lot.disposalCost)}</p>
                        {lot.candidates.length > 0 && <div className="table-wrap">
                          <table className="table table--compact">
                            <thead><tr><th scope="col">적립률</th><th scope="col" className="num">반응 배수</th><th scope="col" className="num">예상 판매 S</th><th scope="col" className="num">예상 지급</th><th scope="col" className="num">사용비용 K</th><th scope="col" className="num">예상이익</th><th scope="col" className="num">0% 대비</th></tr></thead>
                            <tbody>
                              {lot.candidates.map(candidate => (
                                <tr key={candidate.rate} className={candidate.rate === lot.chosenRate ? 'row--selected' : undefined}>
                                  <th scope="row">{pct(candidate.rate, 0)}{candidate.rate === lot.chosenRate ? ' · 선택' : ''}</th>
                                  <td className="num">×{num(candidate.factor, 2)}</td><td className="num">{num(candidate.sales, 2)}</td><td className="num">{pts(candidate.issued)}</td>
                                  <td className="num">{won(candidate.pointCost)}</td><td className="num">{won(candidate.profit)}</td>
                                  <td className="num">{candidate.profit - zero.profit >= 0 ? '+' : ''}{won(candidate.profit - zero.profit)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>}
                      </div>
                    </details>
                  );
                })}
              </div>
            </Card>

            <details className="card formula">
              <summary className="card-header"><h2>상품별 예상 일판매량</h2><span className="card-sub">펼쳐서 보기</span></summary>
              <div className="table-wrap">
                <table className="table table--compact">
                  <thead><tr><th scope="col">상품</th><th scope="col" className="num">초기 가정(개/일)</th><th scope="col" className="num">이번 기간 관측 합</th><th scope="col" className="num">예상 일판매량</th></tr></thead>
                  <tbody>{plan.detail.demand.map(row => <tr key={row.productId}><th scope="row">{row.name}</th><td className="num">{num(row.prior, 2)}</td><td className="num">{row.observed}</td><td className="num">{num(row.forecast, 2)}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
