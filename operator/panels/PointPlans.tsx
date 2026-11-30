import { useEffect, useMemo, useState } from 'react';
import { Calculator, Sigma } from 'lucide-react';
import { api } from '../../src/api';
import type { Detail, PointPlan } from '../types';
import { Card, num, pct, pts, won } from '../ui';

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
    <div className="op-stack">
      <Card title="포인트 적립률 계산식" icon={<Sigma size={18} aria-hidden="true" />}>
        <ol className="op-formula">
          <li>로트마다 재고 Q, 오늘을 포함한 남은 판매일 T, 혜택 없는 예상 일판매량 d를 구해요. d = 상품 예상 일판매량 × 기본 점유율(더 신선한 로트가 있으면 임박 로트 기본 점유율, 없으면 1).</li>
          <li>상품 예상 일판매량 = (초기 가정 가중 × 초기 가정 + 이번 기간 관측 판매 합) ÷ (가중 + 지난 일수). 초기 가정 = 배정된 참가자 미션 수량 ÷ 7일 × (1 + 미션 외 구매 비율).</li>
          <li>예상 폐기량 = max(0, Q − d·T). 0보다 큰 로트만 폐기 위험으로 보고 후보 적립률(0%부터 상한까지)을 계산해요.</li>
          <li>후보 r마다 S = min(Q, d × 반응 배수 × T), 반응 배수 = (1 − 1P 체감가치 × r)^(−포인트 탄력성), K = r × 판매가 × S × 예상 사용률.</li>
          <li>예상이익 = 판매가×S − 매입원가×Q − 폐기비×(Q−S) − K가 가장 큰 r을 고르고, 0%보다 나아지지 않으면 지급하지 않아요. 예상 지급 포인트 합이 남은 지급 예산을 넘으면, 1P당 예상이익 손실이 가장 작은 로트부터 한 단계씩 낮춰요.</li>
          <li>매 가상일 시작에 다시 계산하고, 계산에 쓴 값과 후보 전체를 아래에 그대로 저장해요. 식에는 신선 로트 판매 잠식이 들어 있지 않으니 결과 비교의 일반 상품 매출로 함께 확인하세요.</li>
        </ol>
      </Card>
      {!plans ? <p className="loading-copy" role="status">불러오는 중…</p> : plans.length === 0 ? <p className="op-hint">포인트 기간이 시작되면 매 가상일 계산 결과가 여기에 쌓여요.</p> : plan && (
        <Card title="일자별 추천 근거" icon={<Calculator size={18} aria-hidden="true" />}
          actions={<select value={plan.id} onChange={event => setChoice(Number(event.target.value))} aria-label="계산 시점 선택">
            {plans.map(item => <option key={item.id} value={item.id}>{marts.get(item.mart_id)?.name} · {item.period}기간 {item.day}일차</option>)}
          </select>}>
          <dl className="op-kpis">
            <div><dt>반응 모수</dt><dd>{plan.detail.label}</dd></div>
            <div><dt>포인트 탄력성 · 1P 체감가치</dt><dd>{num(plan.detail.params.pointElasticity, 2)} · {num(plan.detail.params.pointValue, 2)}원</dd></div>
            <div><dt>예상 사용률 · 임박 로트 점유율</dt><dd>{pct(plan.detail.params.redemptionRate)} · {pct(plan.detail.params.olderLotShare)}</dd></div>
            <div><dt>상한 · 후보 간격</dt><dd>{pct(plan.detail.cap, 0)} · {pct(plan.detail.step, 0)}p</dd></div>
            <div><dt>지급 예산 남음</dt><dd>{pts(plan.remaining_budget)} / {pts(plan.detail.pointBudget)}</dd></div>
            <div><dt>이번 계산 예상 지급</dt><dd>{pts(plan.expected_issued)}</dd></div>
          </dl>
          <details className="method">
            <summary>상품별 예상 일판매량</summary>
            <div className="table-scroll">
              <table className="op-table op-table--compact">
                <thead><tr><th scope="col">상품</th><th scope="col">초기 가정(개/일)</th><th scope="col">이번 기간 관측 합</th><th scope="col">예상 일판매량</th></tr></thead>
                <tbody>{plan.detail.demand.map(row => <tr key={row.productId}><th scope="row">{row.name}</th><td>{num(row.prior, 2)}</td><td>{row.observed}</td><td>{num(row.forecast, 2)}</td></tr>)}</tbody>
              </table>
            </div>
          </details>
          <label className="op-check"><input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} /> 폐기 위험이 없는 로트도 보기</label>
          <div className="op-plan-list">
            {plan.detail.plans.filter(lot => showAll || lot.atRisk).map(lot => {
              const zero = lot.candidates[0];
              return (
                <article key={lot.lotId} className={'op-plan' + (lot.chosenRate > 0 ? ' op-plan--chosen' : '')}>
                  <header>
                    <strong>{lot.name}</strong>
                    <span>로트 #{lot.lotId} · {lot.expiryDay}일차까지</span>
                    <span className={lot.chosenRate > 0 ? 'op-tag op-tag--points' : 'op-tag'}>{lot.chosenRate > 0 ? `적립 ${pct(lot.chosenRate, 0)}` : '지급 안 함'}</span>
                  </header>
                  <p className="op-hint">Q {lot.quantity}개 · T {lot.remainingDays}일 · d {num(lot.baseDailySales, 2)}개/일 · 예상 폐기 {num(lot.expectedWaste, 2)}개 · 판매가 {won(lot.price)} · 원가 {won(lot.cost)} · 폐기비 {won(lot.disposalCost)}</p>
                  <p className="op-reason">{lot.reason}</p>
                  {lot.candidates.length > 0 && <div className="table-scroll">
                    <table className="op-table op-table--compact">
                      <thead><tr><th scope="col">적립률</th><th scope="col">반응 배수</th><th scope="col">예상 판매 S</th><th scope="col">예상 지급</th><th scope="col">사용비용 K</th><th scope="col">예상이익</th><th scope="col">0% 대비</th></tr></thead>
                      <tbody>
                        {lot.candidates.map(candidate => (
                          <tr key={candidate.rate} className={candidate.rate === lot.chosenRate ? 'op-row--chosen' : undefined}>
                            <th scope="row">{pct(candidate.rate, 0)}{candidate.rate === lot.chosenRate ? ' ✓' : ''}</th>
                            <td>×{num(candidate.factor, 2)}</td><td>{num(candidate.sales, 2)}</td><td>{pts(candidate.issued)}</td>
                            <td>{won(candidate.pointCost)}</td><td>{won(candidate.profit)}</td>
                            <td>{candidate.profit - zero.profit >= 0 ? '+' : ''}{won(candidate.profit - zero.profit)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>}
                </article>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
