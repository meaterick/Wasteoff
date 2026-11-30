import { useEffect, useState } from 'react';
import { Boxes, Store } from 'lucide-react';
import { policyFor } from '../../shared/pricing.ts';
import { api } from '../../src/api';
import type { Dashboard } from '../types';
import { Banner, Card, FilterField, pct, policyLabel, pts, StatTile, won } from '../ui';

export function DashboardPanel({ id, tick }: { id: number; tick: number }) {
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [freshOnly, setFreshOnly] = useState(false);
  useEffect(() => {
    let active = true;
    api<Dashboard>('GET', `/api/operator/experiments/${id}/dashboard`)
      .then(result => { if (active) { setData(result); setError(''); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '불러오지 못했어요.'); });
    return () => { active = false; };
  }, [id, tick]);

  if (error) return <Banner tone="error"><p>{error}</p></Banner>;
  if (!data) return <p className="loading" role="status">불러오는 중…</p>;
  const { experiment } = data;
  const started = experiment.period > 0;
  const products = data.products.filter(product => (!freshOnly || product.perishable) && product.name.includes(query.trim()));

  return (
    <div className="stack">
      <div className="mart-grid">
        {data.marts.map(mart => {
          const policy = started ? policyFor(mart.sequence, experiment.period) : null;
          return (
            <Card key={mart.id} title={`${mart.name} · 그룹 ${mart.group_code}`} icon={Store}
              sub={`${mart.sequence === 'DP' ? '1기간 할인 → 2기간 포인트' : '1기간 포인트 → 2기간 할인'} · 참가자 ${mart.participants}명`}
              actions={policy && <span className="chip chip--outline chip--small"><span className={'swatch swatch--' + policy} aria-hidden="true" />{policyLabel[policy]} 기간</span>}>
              <div className="tile-grid">
                <StatTile label="오늘 입장" value={`${mart.visitsToday}/${mart.participants}`} progress={mart.participants ? mart.visitsToday / mart.participants : 0} />
                <StatTile label="오늘 결제" value={`${mart.buyersToday}명`} progress={mart.participants ? mart.buyersToday / mart.participants : 0} />
                <StatTile label="장바구니 보유" value={`${mart.cartsOpen}명`} />
                <StatTile label="기간 매출" value={won(mart.totals.net)} sub={`주문 ${mart.totals.orders}건`} />
                <StatTile label="할인 비용" value={won(mart.totals.discount)} />
                <StatTile label="포인트 지급 / 사용" value={`${pts(mart.totals.issued)}`} sub={`사용 ${pts(mart.totals.used)}`} />
                <StatTile label="지급 예산 사용" value={pct(mart.pointBudget ? mart.totals.issued / mart.pointBudget : 0)} progress={mart.pointBudget ? mart.totals.issued / mart.pointBudget : 0} sub={`예산 ${pts(mart.pointBudget)}`} />
                <StatTile label="기간 폐기" value={`${mart.waste}개`} />
              </div>
            </Card>
          );
        })}
      </div>
      {started ? (
        <Card title="로트별 공유 재고" icon={Boxes} flush sub="진열 가능 = 현재 재고 − 모든 참가자 장바구니 확보 수량. 예정 로트는 입고일에 진열돼요."
          actions={<>
            <FilterField value={query} onChange={setQuery} placeholder="상품 이름으로 필터" />
            <label className="check"><input type="checkbox" checked={freshOnly} onChange={event => setFreshOnly(event.target.checked)} /> 신선 상품만</label>
          </>}>
          <div className="table-wrap">
            <table className="table table--dense stock-table">
              <thead><tr><th scope="col">상품</th>{data.marts.map(mart => <th scope="col" key={mart.id}>{mart.name} <small>유통기한 · 진열/재고 · 혜택</small></th>)}</tr></thead>
              <tbody>
                {products.map(product => (
                  <tr key={product.id}>
                    <th scope="row">{product.name}<small>{product.perishable ? '신선(임박 대상)' : '장기 보관'}</small></th>
                    {data.marts.map(mart => {
                      const lots = mart.lots.filter(lot => lot.productId === product.id);
                      return (
                        <td key={mart.id}>
                          {lots.length === 0 && <span className="muted">재고 없음</span>}
                          {lots.map(lot => (
                            <div key={lot.id} className={'lot-line' + (lot.status === 'scheduled' ? ' lot-line--scheduled' : '')}>
                              <span className="lot-when">{lot.status === 'scheduled' ? `${lot.arrivalDay}일 입고 예정` : lot.expiryDay > 99 ? '장기' : `${lot.expiryDay}일차까지`}</span>
                              <strong className="tabular">{lot.status === 'scheduled' ? `${lot.received}개` : `${lot.available}/${lot.onHand}`}</strong>
                              {lot.discountRate > 0 && <span className="chip chip--outline chip--small"><span className="swatch swatch--discount" aria-hidden="true" />할인 {pct(lot.discountRate, 0)}</span>}
                              {lot.pointRate > 0 && <span className="chip chip--outline chip--small"><span className="swatch swatch--points" aria-hidden="true" />적립 {pct(lot.pointRate, 0)}</span>}
                            </div>
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {products.length === 0 && <tr><td colSpan={data.marts.length + 1} className="muted">조건에 맞는 상품이 없어요.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      ) : <Banner><p>실험을 시작하면 마트별 방문·결제·재고가 실시간으로 보여요. 먼저 '실험 설정'을 확인하고 위의 진행 단계에서 배정과 시작을 누르세요.</p></Banner>}
    </div>
  );
}
