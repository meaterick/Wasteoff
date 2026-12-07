import { useEffect, useState } from 'react';
import { BarChart3, Download, Scale, Table2, TriangleAlert } from 'lucide-react';
import { sequenceLabel, type Policy } from '../../shared/pricing.ts';
import { api } from '../../src/api';
import type { Results } from '../types';
import { Banner, Card, formatUnit, policyLabel, StatTile, Tabs } from '../ui';

const exportsList = [
  { name: 'summary', label: '요약(마트·그룹·정책·교차설계)' },
  { name: 'survey', label: '설문·참가자(한 명당 한 줄)' },
  { name: 'participants', label: '참가자×기간' },
  { name: 'daily', label: '일자별' },
  { name: 'lots', label: '로트별 판매·폐기' },
  { name: 'orders', label: '주문·구매 줄' },
  { name: 'point_plans', label: '포인트 후보 계산' },
  { name: 'events', label: '전체 기록' },
];

type Row = Record<string, number | string | null | boolean>;
const value = (row: Row | undefined, key: string) => {
  const raw = row?.[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
};

const chartMetrics: { key: string; label: string; unit: string }[] = [
  { key: 'wasteUnits', label: '폐기량', unit: 'units' },
  { key: 'wasteRate', label: '폐기율', unit: 'rate' },
  { key: 'profitExcludingRemaining', label: '최종 손익(잔여 포인트 제외)', unit: 'won' },
  { key: 'profitFullRedemption', label: '최종 손익(전액 사용 가정)', unit: 'won' },
  { key: 'incentiveCost', label: '혜택 비용(할인액 + 사용 포인트)', unit: 'won' },
  { key: 'regularSales', label: '일반 상품 매출', unit: 'won' },
  { key: 'revisitRate', label: '재방문율', unit: 'rate' },
  { key: 'missionAchievement', label: '미션 달성도', unit: 'rate' },
];

const tableMetrics = [
  { key: 'netSales', label: '매출(할인 반영, 포인트 결제 포함)', unit: 'won' },
  { key: 'cashSales', label: '현금(예산) 결제액', unit: 'won' },
  { key: 'profitExcludingRemaining', label: '최종 손익(잔여 포인트 제외)', unit: 'won' },
  { key: 'profitFullRedemption', label: '최종 손익(전액 사용 가정)', unit: 'won' },
  { key: 'wasteUnits', label: '폐기량', unit: 'units' },
  { key: 'wasteRate', label: '폐기율', unit: 'rate' },
  { key: 'wasteCost', label: '폐기 원가', unit: 'won' },
  { key: 'disposalFees', label: '폐기비', unit: 'won' },
  { key: 'discountCost', label: '할인 비용', unit: 'won' },
  { key: 'pointsIssued', label: '포인트 지급', unit: 'points' },
  { key: 'pointsUsed', label: '포인트 사용', unit: 'points' },
  { key: 'pointsRemaining', label: '포인트 잔액(소멸)', unit: 'points' },
  { key: 'pointsNotIssued', label: '지급 예산 소진으로 미적립', unit: 'points' },
  { key: 'regularSales', label: '일반 상품 매출', unit: 'won' },
  { key: 'incentiveUnits', label: '혜택 적용 판매 수량', unit: 'units' },
  { key: 'revisitRate', label: '재방문율(입장 기준)', unit: 'rate' },
  { key: 'purchaseRevisitRate', label: '재방문율(구매 기준)', unit: 'rate' },
  { key: 'missionAchievement', label: '미션 달성도', unit: 'rate' },
  { key: 'visits', label: '방문(참가자·일)', unit: 'count' },
  { key: 'endingUnits', label: '기말 재고', unit: 'units' },
  { key: 'endingSoonUnits', label: '기말 재고 중 2일 내 만료', unit: 'units' },
];

/** 정책 두 개를 한 지표씩 따로 비교하는 가로 막대(작은 다중 그래프). 축은 지표마다 하나입니다. */
function PolicyBars({ label, unit, values }: { label: string; unit: string; values: Record<Policy, number | null> }) {
  const [hover, setHover] = useState<Policy>();
  const numbers = Object.values(values).filter((item): item is number => item !== null);
  const min = Math.min(0, ...numbers);
  const max = Math.max(0, ...numbers);
  const span = max - min || 1;
  const zero = ((0 - min) / span) * 100;
  return (
    <figure className="bars">
      <figcaption>{label}</figcaption>
      {(['discount', 'points'] as Policy[]).map(policy => {
        const amount = values[policy];
        const left = amount === null ? zero : (Math.min(0, amount) - min) / span * 100;
        const width = amount === null ? 0 : Math.abs(amount) / span * 100;
        const text = formatUnit(amount, unit);
        return (
          <div className="bar-row" key={policy}>
            <span className="bar-name">{policyLabel[policy]}</span>
            <div className="bar-track" onPointerLeave={() => setHover(undefined)}>
              <span className="bar-zero" style={{ left: zero + '%' }} aria-hidden="true" />
              {amount !== null && amount !== 0 && <span tabIndex={0} role="img" aria-label={`${policyLabel[policy]} ${label} ${text}`}
                className={`bar bar--${policy}${amount < 0 ? ' bar--negative' : ''}`}
                style={{ left: left + '%', width: `max(${width}%, 2px)` }}
                onPointerEnter={() => setHover(policy)} onFocus={() => setHover(policy)} onBlur={() => setHover(undefined)} />}
              {hover === policy && <span className="bar-tip" role="tooltip"><strong>{text}</strong><span>{policyLabel[policy]} · {label}</span></span>}
            </div>
            <span className="bar-value tabular">{text}</span>
          </div>
        );
      })}
    </figure>
  );
}

type View = 'policy' | 'cells' | 'groups' | 'crossover' | 'parallel';

export function ResultsPanel({ id, tick }: { id: number; tick: number }) {
  const [data, setData] = useState<Results>();
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('policy');
  useEffect(() => {
    let active = true;
    api<Results>('GET', `/api/operator/experiments/${id}/results`)
      .then(result => { if (active) { setData(result); setError(''); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '불러오지 못했어요.'); });
    return () => { active = false; };
  }, [id, tick]);

  if (error) return <Banner tone="error"><p>{error}</p></Banner>;
  if (!data) return <p className="loading" role="status">불러오는 중…</p>;
  if (!data.cells.length) return <Banner><p>실험을 시작하면 구매·재고·폐기 결과가 표시돼요.</p></Banner>;

  const byPolicy: Partial<Record<Policy, Row>> = Object.fromEntries(data.byPolicy.map(row => [row.policy, { ...row, incentiveCost: (value(row, 'discountCost') ?? 0) + (value(row, 'pointsUsed') ?? 0) } as Row]));
  const projectedDays = data.cells.reduce((sum, cell) => sum + (value(cell, 'projectedDays') ?? 0), 0);
  const virtual = data.cells.some(cell => (value(cell, 'virtualUnits') ?? 0) > 0);
  const metrics = [...tableMetrics,
    ...(virtual ? [
      { key: 'virtualUnits', label: '가상 판매 수량', unit: 'units' },
      { key: 'virtualSales', label: '가상 판매액', unit: 'won' },
      { key: 'virtualCogs', label: '가상 판매 원가', unit: 'won' },
      { key: 'virtualPointValue', label: '가상 판매의 명목 적립액', unit: 'points' },
      { key: 'profitWithVirtualSales', label: '손익(가상 판매 포함, 잔여 포인트 제외)', unit: 'won' },
    ] : []),
    ...(projectedDays ? [
      { key: 'projectedDays', label: '완료 시뮬레이션 일수', unit: 'count' },
      { key: 'projectedWasteUnits', label: '완료 시뮬레이션 폐기량(총 폐기에 포함)', unit: 'units' },
    ] : []),
  ];
  const complete = data.cells.every(cell => cell.complete);
  const difference = (key: string, unit: string) => {
    const discount = value(byPolicy.discount, key);
    const points = value(byPolicy.points, key);
    return {
      value: discount === null || points === null ? '—' : formatUnit(points - discount, unit, true),
      sub: `할인 ${formatUnit(discount, unit)} · 포인트 ${formatUnit(points, unit)}`,
    };
  };
  const headline = [
    { key: 'wasteUnits', label: '폐기량 차이', unit: 'units' },
    { key: 'profitExcludingRemaining', label: '손익 차이(잔여 포인트 제외)', unit: 'won' },
    { key: 'profitFullRedemption', label: '손익 차이(전액 사용 가정)', unit: 'won' },
    { key: 'revisitRate', label: '재방문율 차이', unit: 'rate' },
  ];
  const martsPerGroup = Math.round(new Set(data.cells.map(cell => cell.mart)).size / Math.max(1, new Set(data.cells.map(cell => cell.group)).size));

  return (
    <div className="stack">
      <Banner tone={complete ? 'info' : 'warning'}>
        <p>{complete ? '모든 기간이 끝난 결과예요.' : '진행 중 집계예요. 끝나지 않은 기간의 값은 바뀔 수 있어요.'} {{
          crossover: '모든 참가자가 두 방식을 한 번씩 겪으므로 정책 합계끼리 비교할 수 있어요.',
          parallel: '그룹 A는 할인, 그룹 B는 포인트를 같은 기간에 겪어요. 차이는 서로 다른 사람 사이의 비교예요.',
          discount: '할인 방식만 진행한 실험이라 비교 대상 없이 수준만 보여요.',
          points: '포인트 방식만 진행한 실험이라 비교 대상 없이 수준만 보여요.',
        }[data.design]} 차이는 포인트 − 할인이며, 좋고 나쁨은 연구 질문에 따라 해석하세요.</p>
      </Banner>
      {projectedDays > 0 && <Banner><p>자동·강제 완료 후 계산한 {projectedDays}일의 재고와 폐기가 합계에 반영됐어요. 이 기간의 예상 구매는 가상 판매에 집계돼요.</p></Banner>}
      <div className="tile-grid">
        {headline.map(item => {
          const diff = difference(item.key, item.unit);
          return <StatTile key={item.key} label={item.label} value={diff.value} sub={diff.sub} />;
        })}
      </div>

      <Card title="정책별 비교" icon={BarChart3} sub="모든 마트·기간 합계. 막대는 지표마다 축이 따로예요."
        actions={<span className="legend"><span><i className="swatch swatch--discount" aria-hidden="true" /> 할인(고정 할인표)</span><span><i className="swatch swatch--points" aria-hidden="true" /> 포인트(적립률 최적화)</span></span>}>
        <div className="bars-grid">
          {chartMetrics.map(metric => (
            <PolicyBars key={metric.key} label={metric.label} unit={metric.unit}
              values={{ discount: value(byPolicy.discount, metric.key), points: value(byPolicy.points, metric.key) }} />
          ))}
        </div>
      </Card>

      <Card title="상세 표" icon={Table2} flush sub="같은 마트 참가자는 재고를 공유하므로 재고·폐기·손익은 마트·기간이 관측 단위예요.">
        <Tabs<View> label="결과 표" value={view} onChange={setView} tabs={[
          { id: 'policy', label: '정책별' }, { id: 'cells', label: '마트·기간' }, { id: 'groups', label: '그룹·기간' },
          ...(data.design === 'crossover' ? [{ id: 'crossover' as View, label: '교차설계 추정' }] : data.design === 'parallel' ? [{ id: 'parallel' as View, label: '동시 비교 추정' }] : []),
        ]} />
        {view === 'policy' && <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">지표</th><th scope="col" className="num">할인</th><th scope="col" className="num">포인트</th><th scope="col" className="num">포인트 − 할인</th></tr></thead>
            <tbody>
              {metrics.map(metric => {
                const discount = value(byPolicy.discount, metric.key);
                const points = value(byPolicy.points, metric.key);
                return <tr key={metric.key}><th scope="row">{metric.label}</th><td className="num">{formatUnit(discount, metric.unit)}</td><td className="num">{formatUnit(points, metric.unit)}</td>
                  <td className="num">{discount === null || points === null ? '—' : formatUnit(points - discount, metric.unit, true)}</td></tr>;
              })}
            </tbody>
          </table>
        </div>}
        {view === 'cells' && <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">지표</th>{data.cells.map(cell => <th scope="col" className="num" key={`${cell.mart}${cell.period}`}>{cell.mart} · {cell.period}기간<small>{policyLabel[cell.policy]} · {cell.participants}명{cell.complete ? '' : ' · 진행 중'}</small></th>)}</tr></thead>
            <tbody>{metrics.map(metric => <tr key={metric.key}><th scope="row">{metric.label}</th>{data.cells.map(cell => <td className="num" key={`${cell.mart}${cell.period}`}>{formatUnit(value(cell, metric.key), metric.unit)}</td>)}</tr>)}</tbody>
          </table>
        </div>}
        {view === 'groups' && <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">지표</th>{data.groups.map(group => <th scope="col" className="num" key={`${group.group}${group.period}`}>그룹 {group.group} · {group.period}기간<small>{sequenceLabel(group.sequence, data.periods)} · {policyLabel[group.policy]}</small></th>)}</tr></thead>
            <tbody>{metrics.map(metric => <tr key={metric.key}><th scope="row">{metric.label}</th>{data.groups.map(group => <td className="num" key={`${group.group}${group.period}`}>{formatUnit(value(group, metric.key), metric.unit)}</td>)}</tr>)}</tbody>
          </table>
        </div>}
        {view === 'parallel' && data.parallel && <div className="crossover">
          <p className="muted crossover-note"><Scale size={16} aria-hidden="true" /> 참가자마다 기간 평균을 낸 뒤, 포인트 그룹 평균 − 할인 그룹 평균. 95% 구간은 Welch 근사(독립성 가정)예요.</p>
          <div className="table-wrap">
            <table className="table table--compact">
              <thead><tr><th scope="col">지표</th><th scope="col" className="num">할인 그룹</th><th scope="col" className="num">포인트 그룹</th><th scope="col" className="num">차이</th><th scope="col" className="num">95% 구간</th><th scope="col" className="num">n(할인/포인트)</th></tr></thead>
              <tbody>{data.parallel.map(row => (
                <tr key={row.key}><th scope="row">{row.label}</th><td className="num">{formatUnit(row.discount, row.unit)}</td><td className="num">{formatUnit(row.points, row.unit)}</td>
                  <td className="num">{formatUnit(row.effect, row.unit, true)}</td>
                  <td className="num">{row.ci ? `${formatUnit(row.ci[0], row.unit, true)} ~ ${formatUnit(row.ci[1], row.unit, true)}` : '—'}</td><td className="num">{row.nDiscount}/{row.nPoints}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>}
        {view === 'crossover' && <div className="crossover">
          <p className="muted crossover-note"><Scale size={16} aria-hidden="true" /> 효과 = ½[(할인→포인트 그룹의 2기간 − 1기간) − (포인트→할인 그룹의 2기간 − 1기간)], 기간 효과 = 두 그룹 차이의 평균.{data.crossover.mart.some(row => row.complete) ? '' : ' 두 그룹의 두 기간이 모두 끝나야 계산해요.'}</p>
          <div className="two-col">
            <div className="table-wrap">
              <table className="table table--compact">
                <caption>마트 단위 점추정(그룹당 마트 {martsPerGroup}개)</caption>
                <thead><tr><th scope="col">지표</th><th scope="col" className="num">정책 효과</th><th scope="col" className="num">기간 효과</th></tr></thead>
                <tbody>{data.crossover.mart.map(row => <tr key={row.key}><th scope="row">{row.label}</th><td className="num">{formatUnit(row.effect, row.unit, true)}</td><td className="num">{formatUnit(row.periodEffect, row.unit, true)}</td></tr>)}</tbody>
              </table>
            </div>
            <div className="table-wrap">
              <table className="table table--compact">
                <caption>참가자 단위(95% 구간은 독립성 가정)</caption>
                <thead><tr><th scope="col">지표</th><th scope="col" className="num">효과</th><th scope="col" className="num">95% 구간</th><th scope="col" className="num">n(A/B)</th></tr></thead>
                <tbody>{data.crossover.participant.map(row => (
                  <tr key={row.key}><th scope="row">{row.label}</th><td className="num">{formatUnit(row.effect, row.unit, true)}</td>
                    <td className="num">{row.ci ? `${formatUnit(row.ci[0], row.unit, true)} ~ ${formatUnit(row.ci[1], row.unit, true)}` : '—'}</td><td className="num">{row.nA}/{row.nB}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        </div>}
      </Card>

      <Card title="표본 한계와 해석 주의" icon={TriangleAlert}>
        <ul className="bullet-list">{data.limitations.map((note, index) => <li key={index}>{note}</li>)}</ul>
        <details className="disclosure">
          <summary>지표 정의(중복 차감 방지)</summary>
          <ul className="bullet-list">{Object.values(data.definitions).map((text, index) => <li key={index}>{text}</li>)}</ul>
        </details>
      </Card>

      <Card title="CSV 내보내기" icon={Download} sub="UTF-8(BOM) CSV라 엑셀에서 바로 열려요. 요약에는 설정 고정 해시가 함께 기록돼요.">
        <div className="button-row">
          {exportsList.map(item => <a key={item.name} className="btn btn-outline" href={`/api/operator/experiments/${id}/export/${item.name}.csv`} download><Download /> {item.label}</a>)}
        </div>
      </Card>
    </div>
  );
}
