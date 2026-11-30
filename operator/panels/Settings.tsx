import { useState, type FormEvent } from 'react';
import { CalendarRange, Lock, Package, Percent, Plus, Save, SlidersHorizontal, Target, Trash2, Truck } from 'lucide-react';
import type { ResponseParams } from '../../shared/pointsModel.ts';
import { api } from '../../src/api';
import type { Detail, LotPlan } from '../types';
import { Card, pct } from '../ui';

type Props = { detail: Detail; onSaved: (message: string) => void; onError: (message: string) => void };

const responseFields: { key: keyof ResponseParams; label: string; hint: string; step: number }[] = [
  { key: 'discountElasticity', label: '할인 반응 탄력성', hint: '판매량 배수 = (1−할인율)^(−탄력성)', step: 0.01 },
  { key: 'pointElasticity', label: '포인트 반응 탄력성', hint: '판매량 배수 = (1−체감가치×적립률)^(−탄력성)', step: 0.01 },
  { key: 'pointValue', label: '1P 체감가치(원)', hint: '0~1', step: 0.01 },
  { key: 'redemptionRate', label: '예상 포인트 사용률', hint: 'K = 지급 포인트 × 사용률', step: 0.01 },
  { key: 'olderLotShare', label: '임박 로트 기본 점유율', hint: '더 신선한 로트가 함께 있을 때', step: 0.01 },
  { key: 'priorWeightDays', label: '초기 가정 가중(일)', hint: '예상 일판매량 = (가중×초기 + 관측 합) ÷ (가중 + 지난 일수)', step: 0.5 },
  { key: 'extraDemand', label: '미션 외 추가 구매 비율', hint: '초기 예상 일판매량에 곱함', step: 0.01 },
];

export function SettingsPanel({ detail, onSaved, onError }: Props) {
  const { locked, experiment } = detail;
  const base = `/api/operator/experiments/${experiment.id}`;
  async function save(method: string, path: string, body: unknown, message: string) {
    try {
      await api(method, base + path, body);
      onSaved(message);
    } catch (error) {
      onError(error instanceof Error ? error.message : '저장하지 못했어요.');
    }
  }
  return (
    <div className="op-stack" key={experiment.id + ':' + (experiment.config_hash ?? 'setup')}>
      {locked && <p className="op-locked"><Lock size={16} aria-hidden="true" /> 실험이 시작되어 비교 조건에 영향을 주는 설정이 고정되었어요. 시작 시 설정 전체가 해시 {experiment.config_hash?.slice(0, 12)}…로 기록에 남았어요.</p>}
      <BasicSettings detail={detail} save={save} />
      <ResponseSettings detail={detail} save={save} />
      <ProductSettings detail={detail} save={save} />
      <LotSettings detail={detail} save={save} />
      <DiscountSettings detail={detail} save={save} />
      <MissionSettings detail={detail} save={save} />
    </div>
  );
}

type Save = (method: string, path: string, body: unknown, message: string) => Promise<void>;

function BasicSettings({ detail, save }: { detail: Detail; save: Save }) {
  const { config, locked, experiment } = detail;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save('PUT', '/config', {
      name: String(form.get('name')), startDate: String(form.get('startDate')), budget: Number(form.get('budget')),
      pointCap: Number(form.get('pointCap')) / 100, pointStep: Number(form.get('pointStep')) / 100,
      pointBudget: Number(form.get('pointBudget')), cartHoldMinutes: Number(form.get('cartHoldMinutes')),
    }, '기본 설정을 저장했어요.');
  }
  return (
    <Card title="실험·예산·포인트 기본 설정" icon={<SlidersHorizontal size={18} aria-hidden="true" />}>
      <form className="op-grid-form" onSubmit={submit}>
        <fieldset disabled={locked}>
          <label>실험 이름<input name="name" defaultValue={experiment.name} maxLength={60} /></label>
          <label>가상 1일차 날짜<input name="startDate" type="date" defaultValue={experiment.start_date} /></label>
          <label>참가자 예산(기간당, 원)<input name="budget" type="number" min={1000} step={1000} defaultValue={config.budget} /></label>
          <label>포인트 적립률 상한(%)<input name="pointCap" type="number" min={0} max={90} step={1} defaultValue={Math.round(config.pointCap * 100)} /></label>
          <label>적립률 후보 간격(%p)<input name="pointStep" type="number" min={1} max={50} step={1} defaultValue={Math.round(config.pointStep * 100)} /></label>
          <label>포인트 지급 예산(마트·기간당, P)<input name="pointBudget" type="number" min={0} step={1000} defaultValue={config.pointBudget} /></label>
          <label>장바구니 확보 시간(분)<input name="cartHoldMinutes" type="number" min={1} max={240} defaultValue={config.cartHoldMinutes} /></label>
          <p className="op-hint op-span">기간은 {config.daysPerPeriod}일, 두 기간 모두 같은 예산·재고·입고·미션으로 시작해요. 마트: {detail.marts.map(mart => `${mart.name}(그룹 ${mart.group_code}, ${mart.sequence === 'DP' ? '할인→포인트' : '포인트→할인'})`).join(', ')}.</p>
          <button className="button button-primary op-span-end"><Save size={16} /> 저장</button>
        </fieldset>
      </form>
    </Card>
  );
}

function ResponseSettings({ detail, save }: { detail: Detail; save: Save }) {
  const { config, locked, response, calibrations } = detail;
  const [source, setSource] = useState(config.responseSource);
  const selected = calibrations.find(item => `calibration:${item.id}` === source);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(responseFields.map(field => [field.key, Number(form.get(field.key))]));
    void save('PUT', '/config', { response: values, responseSource: source }, '반응 모수를 저장했어요.');
  }
  return (
    <Card title="구매 반응 모수(포인트 추천에 사용)" icon={<Target size={18} aria-hidden="true" />}>
      <p className="op-hint">할인 반응과 포인트 반응을 따로 둡니다. 초기 가정은 문헌·설계값이고, 예비 실험을 마치면 '예비 보정' 탭의 추정값을 고를 수 있어요. 현재 적용: <strong>{response.label}</strong></p>
      <form className="op-grid-form" onSubmit={submit}>
        <fieldset disabled={locked}>
          <label className="op-span">적용할 값
            <select value={source} onChange={event => setSource(event.target.value)}>
              <option value="initial">초기 가정</option>
              {calibrations.map(item => <option key={item.id} value={`calibration:${item.id}`}>예비 실험 보정값 #{item.id}(실험 #{item.sourceExperimentId})</option>)}
            </select>
          </label>
          {responseFields.map(field => (
            <label key={field.key}>{field.label} <small>{field.hint}</small>
              <span className="op-pair">
                <input name={field.key} type="number" step={field.step} min={0} defaultValue={config.response[field.key]} aria-label={`${field.label} 초기 가정`} />
                {selected && <output title="보정값">보정 {selected.params[field.key] ?? '초기 유지'}</output>}
              </span>
            </label>
          ))}
          <button className="button button-primary op-span-end"><Save size={16} /> 저장</button>
        </fieldset>
      </form>
    </Card>
  );
}

function ProductSettings({ detail, save }: { detail: Detail; save: Save }) {
  const [edits, setEdits] = useState<Record<number, { price: number; cost: number; disposalCost: number }>>({});
  return (
    <Card title="상품·판매가·매입원가·폐기비" icon={<Package size={18} aria-hidden="true" />}>
      <p className="op-hint">판매가는 한국소비자원 실제 조사 가격(중앙값), 원가·폐기비는 수정 가능한 가정값이에요. 근거는 각 행의 출처 열에 적혀 있어요.</p>
      <div className="table-scroll">
        <table className="op-table">
          <thead><tr><th scope="col">상품</th><th scope="col">판매가</th><th scope="col">매입원가</th><th scope="col">폐기비</th><th scope="col">구분</th><th scope="col">근거</th><th scope="col"><span className="sr-only">저장</span></th></tr></thead>
          <tbody>
            {detail.products.map(product => {
              const value = edits[product.id] ?? { price: product.price, cost: product.cost, disposalCost: product.disposal_cost };
              const changed = !!edits[product.id];
              const set = (key: keyof typeof value, next: number) => setEdits(current => ({ ...current, [product.id]: { ...value, [key]: next } }));
              return (
                <tr key={product.id}>
                  <th scope="row">{product.name}<small>{product.size}</small></th>
                  <td><input className="op-num" type="number" min={10} value={value.price} disabled={detail.locked} aria-label={`${product.name} 판매가`} onChange={event => set('price', Number(event.target.value))} /></td>
                  <td><input className="op-num" type="number" min={0} value={value.cost} disabled={detail.locked} aria-label={`${product.name} 매입원가`} onChange={event => set('cost', Number(event.target.value))} /></td>
                  <td><input className="op-num" type="number" min={0} value={value.disposalCost} disabled={detail.locked} aria-label={`${product.name} 폐기비`} onChange={event => set('disposalCost', Number(event.target.value))} /></td>
                  <td>{product.perishable ? '신선(임박 대상)' : '장기 보관'}</td>
                  <td className="op-source"><span>가격: {product.price_source}</span><span>원가·폐기비: {product.cost_source}</span></td>
                  <td>{changed && <button type="button" className="button button-primary" onClick={() => void save('PUT', `/products/${product.id}`, value, `${product.name}을(를) 저장했어요.`).then(() => setEdits(current => { const next = { ...current }; delete next[product.id]; return next; }))}><Save size={15} /> 저장</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function LotSettings({ detail, save }: { detail: Detail; save: Save }) {
  const [drafts, setDrafts] = useState<Record<number, LotPlan[]>>({});
  const [factor, setFactor] = useState(1);
  const plansOf = (productId: number) => drafts[productId] ?? detail.lotPlans.filter(plan => plan.product_id === productId);
  const update = (productId: number, next: LotPlan[]) => setDrafts(current => ({ ...current, [productId]: next }));
  return (
    <Card title="유통기한별 재고와 입고 일정" icon={<Truck size={18} aria-hidden="true" />}
      actions={<span className="op-inline-form">
        <label>재고 배율<input className="op-num" type="number" min={0.1} max={20} step={0.1} value={factor} disabled={detail.locked} onChange={event => setFactor(Number(event.target.value))} /></label>
        <button type="button" className="button button-secondary" disabled={detail.locked || factor === 1} onClick={() => void save('POST', '/scale-stock', { factor }, `모든 로트 수량에 ${factor}배를 적용했어요.`)}>일괄 적용</button>
      </span>}>
      <p className="op-hint">1일차 입고 = 기간 시작 재고. 유통기한일 영업이 끝나면 남은 수량은 폐기돼요. 두 기간 모두 이 계획으로 같은 재고를 받아요(마트당 참가자 8명 기준 예시).</p>
      <div className="op-lot-grid">
        {detail.products.map(product => {
          const plans = plansOf(product.id);
          const changed = !!drafts[product.id];
          return (
            <div className="op-lot-card" key={product.id}>
              <strong>{product.name}</strong>
              <table className="op-table op-table--compact">
                <thead><tr><th scope="col">입고일</th><th scope="col">수량</th><th scope="col">유통기한일</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
                <tbody>
                  {plans.map((plan, index) => (
                    <tr key={index}>
                      {(['arrival_day', 'quantity', 'expiry_day'] as const).map(key => (
                        <td key={key}><input className="op-num" type="number" min={key === 'quantity' ? 0 : 1} value={plan[key]} disabled={detail.locked}
                          aria-label={`${product.name} ${key}`}
                          onChange={event => update(product.id, plans.map((item, position) => position === index ? { ...item, [key]: Number(event.target.value) } : item))} /></td>
                      ))}
                      <td><button type="button" className="icon-button" aria-label="로트 삭제" disabled={detail.locked} onClick={() => update(product.id, plans.filter((_, position) => position !== index))}><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="op-row-actions">
                <button type="button" className="text-button" disabled={detail.locked} onClick={() => update(product.id, [...plans, { id: -1, product_id: product.id, arrival_day: 1, quantity: 1, expiry_day: product.perishable ? 3 : 400 }])}><Plus size={14} /> 로트 추가</button>
                {changed && <button type="button" className="button button-primary" onClick={() => void save('PUT', `/products/${product.id}/lots`, { lots: plans.map(plan => ({ arrivalDay: plan.arrival_day, quantity: plan.quantity, expiryDay: plan.expiry_day })) }, `${product.name} 재고 계획을 저장했어요.`).then(() => setDrafts(current => { const next = { ...current }; delete next[product.id]; return next; }))}><Save size={15} /> 저장</button>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function DiscountSettings({ detail, save }: { detail: Detail; save: Save }) {
  const [rules, setRules] = useState(detail.discountRules);
  const changed = JSON.stringify(rules) !== JSON.stringify(detail.discountRules);
  return (
    <Card title="고정 할인표(기존 할인)" icon={<Percent size={18} aria-hidden="true" />}>
      <p className="op-hint">할인 기간에는 신선 상품 로트의 남은 판매일(오늘 포함)에 따라 아래 비율을 그대로 적용해요. 할인 깊이는 확인된 실제 사례에서, 적용 시점은 연구 설계 가정으로 정했어요('데이터 출처' 탭).</p>
      <div className="table-scroll">
        <table className="op-table">
          <thead><tr><th scope="col">남은 판매일</th><th scope="col">할인율</th><th scope="col">출처·적용 근거</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
          <tbody>
            {rules.map((rule, index) => (
              <tr key={index}>
                <td><input className="op-num" type="number" min={1} value={rule.remainingDays} disabled={detail.locked} aria-label="남은 판매일"
                  onChange={event => setRules(rules.map((item, position) => position === index ? { ...item, remainingDays: Number(event.target.value) } : item))} />일</td>
                <td><input className="op-num" type="number" min={0} max={90} value={Math.round(rule.rate * 100)} disabled={detail.locked} aria-label="할인율"
                  onChange={event => setRules(rules.map((item, position) => position === index ? { ...item, rate: Number(event.target.value) / 100 } : item))} />%</td>
                <td><textarea className="op-text" rows={2} value={rule.basis} disabled={detail.locked} aria-label="적용 근거"
                  onChange={event => setRules(rules.map((item, position) => position === index ? { ...item, basis: event.target.value } : item))} /></td>
                <td><button type="button" className="icon-button" aria-label="행 삭제" disabled={detail.locked} onClick={() => setRules(rules.filter((_, position) => position !== index))}><Trash2 size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="op-row-actions">
        <button type="button" className="text-button" disabled={detail.locked} onClick={() => setRules([...rules, { remainingDays: Math.max(0, ...rules.map(rule => rule.remainingDays)) + 1, rate: 0.05, basis: '' }])}><Plus size={14} /> 행 추가</button>
        {changed && <button type="button" className="button button-primary" onClick={() => void save('PUT', '/discount-rules', { rules }, '할인표를 저장했어요.')}><Save size={15} /> 저장</button>}
      </div>
      <p className="op-hint">현재 표: {detail.discountRules.map(rule => `${rule.remainingDays}일 남음 ${pct(rule.rate, 0)}`).join(' · ') || '없음'}</p>
    </Card>
  );
}

function MissionSettings({ detail, save }: { detail: Detail; save: Save }) {
  const [missions, setMissions] = useState(detail.missions);
  const changed = JSON.stringify(missions) !== JSON.stringify(detail.missions);
  const names = new Map(detail.products.map(product => [product.id, product]));
  return (
    <Card title="장보기 미션(두 기간 동일)" icon={<CalendarRange size={18} aria-hidden="true" />}>
      <p className="op-hint">참가자는 마트 안에서 미션 유형이 번갈아 배정돼요. 사용일 이전에 사고, 사용일까지 유통기한이 남은 상품만 달성으로 인정해요.</p>
      <div className="op-mission-grid">
        {detail.config.templates.map(template => (
          <div key={template.id} className="op-lot-card">
            <strong>{template.name}</strong><small className="op-muted">{template.description} · 정가 합계 {missions.filter(item => item.template === template.id).reduce((sum, item) => sum + (names.get(item.product_id)?.price ?? 0) * item.quantity, 0).toLocaleString('ko-KR')}원</small>
            <table className="op-table op-table--compact">
              <thead><tr><th scope="col">상품</th><th scope="col">수량</th><th scope="col">사용일</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
              <tbody>
                {missions.map((mission, index) => mission.template !== template.id ? null : (
                  <tr key={index}>
                    <td><select value={mission.product_id} disabled={detail.locked} aria-label="미션 상품"
                      onChange={event => setMissions(missions.map((item, position) => position === index ? { ...item, product_id: Number(event.target.value) } : item))}>
                      {detail.products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
                    </select></td>
                    <td><input className="op-num" type="number" min={1} value={mission.quantity} disabled={detail.locked} aria-label="수량"
                      onChange={event => setMissions(missions.map((item, position) => position === index ? { ...item, quantity: Number(event.target.value) } : item))} /></td>
                    <td><input className="op-num" type="number" min={1} max={detail.config.daysPerPeriod} value={mission.use_day} disabled={detail.locked} aria-label="사용일"
                      onChange={event => setMissions(missions.map((item, position) => position === index ? { ...item, use_day: Number(event.target.value) } : item))} /></td>
                    <td><button type="button" className="icon-button" aria-label="미션 삭제" disabled={detail.locked} onClick={() => setMissions(missions.filter((_, position) => position !== index))}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="text-button" disabled={detail.locked} onClick={() => setMissions([...missions, { id: -1, template: template.id, product_id: detail.products[0].id, quantity: 1, use_day: 1 }])}><Plus size={14} /> 미션 추가</button>
          </div>
        ))}
      </div>
      {changed && <div className="op-row-actions"><button type="button" className="button button-primary" onClick={() => void save('PUT', '/missions', { missions: missions.map(item => ({ template: item.template, productId: item.product_id, quantity: item.quantity, useDay: item.use_day })) }, '미션을 저장했어요.')}><Save size={15} /> 미션 저장</button></div>}
    </Card>
  );
}
