import { useEffect, useState } from 'react';
import { Boxes, Store, Users } from 'lucide-react';
import { periodsOf } from '../../shared/exampleData.ts';
import { policyFor, sequenceLabel } from '../../shared/pricing.ts';
import { api } from '../../src/api';
import type { Dashboard } from '../types';
import { Banner, Card, FilterField, pct, policyLabel, pts, StatTile, won } from '../ui';

type ForceComplete = (id: number, code: string) => void;

export function DashboardPanel({ id, tick, onForceComplete }: { id: number; tick: number; onForceComplete: ForceComplete }) {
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
  if (data.progress) return <SoloDashboard data={data} query={query} onQuery={setQuery} onForceComplete={onForceComplete} />;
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
              sub={`${sequenceLabel(mart.sequence, periodsOf(data.config))} · 참가자 ${mart.participants}명`}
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
      ) : <Banner><p>시작하면 재고가 여기에 실시간으로 보여요. 공유 링크를 인스타·카톡 등에 올린 뒤, 지금 시작하거나 기간을 예약하세요.</p></Banner>}
    </div>
  );
}

const stateLabel = { running: '진행 중', intermission: '기간 사이', completed: '완료' } as const;

/** 개인 진행: 그룹 요약과 참가자별 진행 상황 */
function SoloDashboard({ data, query, onQuery, onForceComplete }: { data: Dashboard; query: string; onQuery: (value: string) => void; onForceComplete: ForceComplete }) {
  const flow = data.funnel;
  const rows = (data.progress ?? []).filter(row => (row.code + (row.email ?? '')).toLowerCase().includes(query.trim().toLowerCase()));
  const total = data.config.daysPerPeriod * periodsOf(data.config);
  return (
    <div className="stack">
      {flow && <Card title="참여 단계" icon={Users} sub="공유 링크로 들어온 사람이 단계마다 몇 명 남았는지예요(운영자 테스트 제외).">
        <div className="funnel">
          {([['visited', '링크 방문'], ['joined', '등록'], ['started', '장보기 시작'], ['finished', '장보기 완료'], ['post', '사후 설문·완료']] as const).map(([key, label], index, all) => {
            const value = flow[key];
            const first = flow[all[0][0]] || flow.joined || 1;
            return <div key={key} className="funnel-step"><span>{label}</span><b className="tabular">{value}</b>
              <span className="funnel-bar"><span style={{ width: `${Math.min(100, Math.round(value / first * 100))}%` }} /></span>
              <small>{index ? `${Math.round(value / (flow[all[index - 1][0]] || 1) * 100)}% 남음` : ''}</small></div>;
          })}
        </div>
        {!!flow.stopped && <p className="muted">중도 종료 {flow.stopped}명 · 종료 전 기록은 집계에 포함돼요.</p>}
      </Card>}
      <div className="mart-grid">
        {data.marts.map(mart => {
          const members = (data.progress ?? []).filter(row => row.group_code === mart.group_code && !row.test);
          const completed = members.filter(row => row.status === 'completed' && (!row.stop_reason || row.forced_at)).length;
          const forced = members.filter(row => row.forced_at).length;
          const stopped = members.filter(row => row.stop_reason && !row.forced_at).length;
          const breakdown = [forced && `강제 완료 ${forced}명`, stopped && `중도 종료 ${stopped}명`].filter(Boolean).join(' · ');
          return (
            <Card key={mart.id} title={`그룹 ${mart.group_code}`} icon={Store} sub={sequenceLabel(mart.sequence, periodsOf(data.config))}>
              <div className="tile-grid">
                <StatTile label="참가자" value={`${members.length}명`} />
                <StatTile label="완료" value={`${completed}명`} progress={members.length ? completed / members.length : 0} sub={breakdown || undefined} />
                <StatTile label="결제" value={`${members.reduce((sum, row) => sum + row.orders, 0)}건`} sub={won(members.reduce((sum, row) => sum + row.spent, 0))} />
                <StatTile label="폐기" value={`${members.reduce((sum, row) => sum + row.waste, 0)}개`} sub="가상 구매자 몫 포함" />
              </div>
            </Card>
          );
        })}
      </div>
      <Card title="참가자별 진행" icon={Users} flush sub="참가자마다 개인 마트에서 자기 속도로 진행해요."
        actions={<FilterField value={query} onChange={onQuery} placeholder="코드·이메일로 필터" />}>
        <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">코드</th><th scope="col">계정</th><th scope="col">그룹</th><th scope="col">진행</th><th scope="col" className="num">속도</th><th scope="col" className="num">결제</th><th scope="col" className="num">폐기</th><th scope="col">처리</th></tr></thead>
            <tbody>
              {rows.map(row => {
                const periodDone = row.status === 'intermission' || (row.status === 'completed' && !row.stop_reason);
                const done = row.period ? (row.period - 1) * data.config.daysPerPeriod + (periodDone ? data.config.daysPerPeriod : (row.day ?? 1) - 1) : 0;
                const label = row.forced_at ? '강제 완료' : row.stop_reason === 'inactivity' ? '미접속 종료' : row.stop_reason ? '기간 종료' : row.status ? stateLabel[row.status] : '';
                return (
                  <tr key={row.participant_id}>
                    <th scope="row" className="tabular">{row.code}{row.test ? <span className="chip chip--warning chip--small" style={{ marginLeft: 6 }}>테스트</span> : null}</th>
                    <td className="muted">{row.email ?? '—'}</td>
                    <td>{row.group_code ?? <span className="muted">시작 전</span>}</td>
                    <td>{row.status
                      ? <span className="progress-cell"><span>{row.status === 'running' ? `${row.period}기간 ${row.day}일차` : label}</span><span className="progress" aria-hidden="true"><span style={{ width: `${Math.round(done / total * 100)}%` }} /></span></span>
                      : <span className="muted">시작 전</span>}</td>
                    <td className="num">{row.speed ? `${row.speed}×` : '—'}</td>
                    <td className="num">{row.orders}건 <small>{won(row.spent)}</small></td>
                    <td className="num">{row.waste}개</td>
                    <td>{row.stop_reason === 'inactivity' && !row.forced_at && !row.test
                      ? <button type="button" className="btn btn-outline btn-small" aria-label={`${row.code} 강제 완료`} onClick={() => onForceComplete(row.participant_id, row.code)}>강제 완료</button>
                      : '—'}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={8} className="muted">{(data.progress ?? []).length ? '조건에 맞는 참가자가 없어요.' : '아직 참가자가 없어요. 위 공유 링크를 올려 참여를 받으세요.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
