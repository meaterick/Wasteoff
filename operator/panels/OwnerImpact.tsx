import { BarChart3, Printer } from 'lucide-react';
import type { PolicyTotals, Results } from '../types';
import { Card, formatProfit, formatUnit, num, pct, policyLabel, statusLabel, won } from '../ui';

function tone(amount: number) {
  return amount > 0 ? 'gain' : amount < 0 ? 'loss' : 'neutral';
}

function ProfitDrivers({ discount, points }: { discount: PolicyTotals; points: PolicyTotals }) {
  const drivers = [
    { label: '판매 마진 차이', amount: (points.cashSales - points.cogsSold) - (discount.cashSales - discount.cogsSold) },
    { label: '폐기 상품의 원가 절감', amount: discount.wasteCost - points.wasteCost },
    { label: '폐기 처리비 절감', amount: discount.disposalFees - points.disposalFees },
  ];
  const maximum = Math.max(1, ...drivers.map(driver => Math.abs(driver.amount)));

  return (
    <figure className="impact-drivers">
      <figcaption>손익 차이의 구성</figcaption>
      <div className="impact-driver-axis" aria-hidden="true"><span>손익 감소</span><span>0원</span><span>손익 증가</span></div>
      {drivers.map(({ label, amount }) => {
        const width = Math.abs(amount) / maximum * 50;
        return (
          <div className="impact-driver" key={label}>
            <span>{label}</span>
            <div className="impact-driver-track" aria-hidden="true">
              <span className={`impact-driver-bar impact--${tone(amount)}`} style={{ left: `${amount < 0 ? 50 - width : 50}%`, width: `${width}%` }} />
            </div>
            <strong className={`impact--${tone(amount)} tabular`}>{formatProfit(amount, true)}</strong>
          </div>
        );
      })}
      <p className="muted">판매 마진은 할인과 사용 포인트를 반영한 결제액에서 판매 원가를 뺀 금액이에요.</p>
    </figure>
  );
}

export function OwnerImpact({ data, projectedDays, virtual }: { data: Results; projectedDays: number; virtual: boolean }) {
  const observed = data.byPolicy.filter(row => row.cells > 0 && (row.orders > 0 || row.perishableReceived > 0 || row.receivedCost > 0 || row.wasteUnits > 0));
  const discount = observed.find(row => row.policy === 'discount');
  const points = observed.find(row => row.policy === 'points');
  const profitChange = discount && points ? points.profitExcludingRemaining - discount.profitExcludingRemaining : null;
  const forecast = data.pointForecast;
  const status = data.cells.every(cell => cell.complete) ? '집계 완료'
    : data.experiment.status === 'completed' ? '종료 · 부분 집계' : `${statusLabel[data.experiment.status]} · 잠정 집계`;

  return (
    <Card title="점주 손익 요약" icon={BarChart3} className="owner-impact"
      sub={`${data.experiment.name} · ${status}`}
      actions={<button type="button" className="btn btn-outline" onClick={() => window.print()}><Printer aria-hidden="true" /> 발표용 인쇄 / PDF</button>}>
      <div className="impact-overview">
        <div className="impact-lead">
          <span>고정 할인 대비 포인트 방식 손익</span>
          <strong className={`tabular impact--${tone(profitChange ?? 0)}`}>{profitChange === null ? '비교 데이터 대기' : formatProfit(profitChange, true)}</strong>
          <p>실험 집계 · 잔여 포인트 제외</p>
          {discount && points && <p>잔여 포인트 전액 사용 시 {formatProfit(points.profitFullRedemption - discount.profitFullRedemption, true)}</p>}
          {profitChange === null && <p>{data.design === 'discount' || data.design === 'points' ? '이 실험은 한 가지 방식만 진행해요.' : '두 방식에 모두 입고나 판매 기록이 쌓이면 비교해요.'}</p>}
        </div>
        {discount && points && <dl className="impact-kpis">
          <div><dt>총 폐기비용 차이</dt><dd>{formatProfit(points.wasteCost + points.disposalFees - discount.wasteCost - discount.disposalFees, true)}</dd></div>
          <div>
            <dt>폐기 수량 차이</dt>
            <dd>{points.wasteUnits === discount.wasteUnits ? '차이 없음' : `${formatUnit(Math.abs(points.wasteUnits - discount.wasteUnits), 'units')} ${points.wasteUnits < discount.wasteUnits ? '감소' : '증가'}`}</dd>
            {discount.perishableReceived > 0 && points.perishableReceived > 0 && <p>입고 대비 폐기율<br />할인 {pct(discount.wasteUnits / discount.perishableReceived)} · 포인트 {pct(points.wasteUnits / points.perishableReceived)}</p>}
          </div>
        </dl>}
      </div>
      {!!observed.length && <div className="impact-policies">
        {observed.map(row => (
          <div className="impact-policy" key={row.policy}>
            <span><i className={`swatch swatch--${row.policy}`} aria-hidden="true" />{policyLabel[row.policy]} <small>마트·기간 {num(row.cells)}건 · 참가자·기간 {num(row.participants)}건</small></span>
            <strong className={`tabular impact--${tone(row.profitExcludingRemaining)}`}>{formatProfit(row.profitExcludingRemaining)}</strong>
            <p>폐기 원가 {won(row.wasteCost)} · 처리비 {won(row.disposalFees)}</p>
          </div>
        ))}
      </div>}
      {discount && points && <ProfitDrivers discount={discount} points={points} />}
      <p className="impact-note">
        정책별 손익은 실험의 단순 합계로, 인원과 진행 일차가 다를 수 있어요. 원가와 처리비는 실험 설정값이에요.
        {virtual && ' 결제액은 참가자 주문 기준이며, 재고와 폐기에는 가상 구매자 행동이 반영돼요.'}
        {projectedDays > 0 && ` 자동·강제 완료로 계산한 ${num(projectedDays)}일의 폐기비용도 포함돼요.`}
      </p>
      <div className="impact-forecast">
        <div>
          <h3>포인트 알고리즘 예상치</h3>
          <p>{forecast ? `${forecast.mart} 마트 · ${forecast.period}기간 ${forecast.day}일차 · 최근 계산 1건 · 적립률 0% 대비` : '저장된 포인트 계획이 쌓이면 적립률 0%와 비교해요.'}</p>
        </div>
        {forecast && (forecast.lots > 0 ? <dl className="impact-forecast-grid">
          <div><dt>예상 손익 차이</dt><dd className={`impact--${tone(forecast.profitChange)}`}>{formatProfit(forecast.profitChange, true)}</dd></div>
          <div><dt>예상 폐기 감소</dt><dd>{formatUnit(forecast.wasteUnitsAvoided, 'units')}</dd></div>
          <div><dt>예상 처리비 절감</dt><dd>{won(forecast.disposalSavings)}</dd></div>
          <div><dt>예상 포인트 사용비용</dt><dd>{won(forecast.pointCost)}</dd></div>
        </dl> : <p>이 계산 시점에 비교할 폐기 위험 로트가 없어요.</p>)}
        {forecast && forecast.lots > 0 && <p>폐기 위험 로트 {num(forecast.lots)}개 기준. 예상 손익 차이 = 추가 판매액 + 처리비 절감액 − 예상 포인트 사용비용.</p>}
      </div>
    </Card>
  );
}
