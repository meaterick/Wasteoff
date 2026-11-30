import { useEffect, useState } from 'react';
import { Boxes, Store } from 'lucide-react';
import { policyFor } from '../../shared/pricing.ts';
import { api } from '../../src/api';
import type { Dashboard } from '../types';
import { Card, pct, policyLabel, pts, won } from '../ui';

export function DashboardPanel({ id, tick }: { id: number; tick: number }) {
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<Dashboard>('GET', `/api/operator/experiments/${id}/dashboard`)
      .then(result => { if (active) { setData(result); setError(''); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '불러오지 못했어요.'); });
    return () => { active = false; };
  }, [id, tick]);

  if (error) return <p className="auth-error">{error}</p>;
  if (!data) return <p className="loading-copy" role="status">불러오는 중…</p>;
  const { experiment } = data;
  const started = experiment.period > 0;
  const names = new Map(data.products.map(product => [product.id, product]));

  return (
    <div className="op-stack">
      <div className="op-mart-grid">
        {data.marts.map(mart => {
          const policy = started ? policyFor(mart.sequence, experiment.period) : null;
          return (
            <Card key={mart.id} title={`${mart.name} · 그룹 ${mart.group_code}`} icon={<Store size={18} aria-hidden="true" />}
              actions={policy && <span className={'op-badge op-badge--' + policy}>{policyLabel[policy]} 기간</span>}>
              <p className="op-hint">{mart.sequence === 'DP' ? '1기간 할인 → 2기간 포인트' : '1기간 포인트 → 2기간 할인'} · 참가자 {mart.participants}명</p>
              <dl className="op-kpis">
                <div><dt>오늘 입장</dt><dd>{mart.visitsToday}/{mart.participants}</dd></div>
                <div><dt>오늘 결제</dt><dd>{mart.buyersToday}명</dd></div>
                <div><dt>장바구니 보유</dt><dd>{mart.cartsOpen}명</dd></div>
                <div><dt>기간 매출</dt><dd>{won(mart.totals.net)}</dd></div>
                <div><dt>할인 비용</dt><dd>{won(mart.totals.discount)}</dd></div>
                <div><dt>포인트 지급/사용</dt><dd>{pts(mart.totals.issued)} / {pts(mart.totals.used)}</dd></div>
                <div><dt>지급 예산 사용</dt><dd>{pct(mart.pointBudget ? mart.totals.issued / mart.pointBudget : 0)}</dd></div>
                <div><dt>기간 폐기</dt><dd>{mart.waste}개</dd></div>
              </dl>
            </Card>
          );
        })}
      </div>
      {started && <Card title="로트별 공유 재고" icon={<Boxes size={18} aria-hidden="true" />}>
        <p className="op-hint">진열 가능 = 현재 재고 − 모든 참가자 장바구니 확보 수량. 예정 로트는 입고일에 진열돼요.</p>
        <div className="table-scroll">
          <table className="op-table">
            <thead><tr><th scope="col">상품</th>{data.marts.map(mart => <th scope="col" key={mart.id}>{mart.name}</th>)}</tr></thead>
            <tbody>
              {data.products.map(product => (
                <tr key={product.id}>
                  <th scope="row">{product.name}{!product.perishable && <small> · 장기 보관</small>}</th>
                  {data.marts.map(mart => (
                    <td key={mart.id}>
                      {mart.lots.filter(lot => lot.productId === product.id).map(lot => (
                        <div key={lot.id} className={'op-lot' + (lot.status === 'scheduled' ? ' op-lot--scheduled' : '')}>
                          <span>{lot.status === 'scheduled' ? `${lot.arrivalDay}일 입고 예정` : `~${lot.expiryDay > 99 ? '장기' : lot.expiryDay + '일'}`}</span>
                          <strong>{lot.status === 'scheduled' ? lot.received : `${lot.available}/${lot.onHand}`}</strong>
                          {lot.discountRate > 0 && <em className="op-tag op-tag--discount">할인 {pct(lot.discountRate, 0)}</em>}
                          {lot.pointRate > 0 && <em className="op-tag op-tag--points">적립 {pct(lot.pointRate, 0)}</em>}
                        </div>
                      ))}
                      {!mart.lots.some(lot => lot.productId === product.id) && <span className="op-muted">재고 없음</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {names.size === 0 && <p className="empty-copy">상품이 없어요.</p>}
      </Card>}
      {!started && <p className="op-hint">실험을 시작하면 마트별 방문·결제·재고가 실시간으로 보여요.</p>}
    </div>
  );
}
