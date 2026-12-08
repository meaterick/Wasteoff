import { useState, type FormEvent } from 'react';
import { CalendarRange, Package, Percent, Plus, Save, SlidersHorizontal, Target, Trash2, Truck } from 'lucide-react';
import { periodsOf } from '../../shared/exampleData.ts';
import type { ResponseParams } from '../../shared/pointsModel.ts';
import { designName, sequenceLabel, type Design } from '../../shared/pricing.ts';
import { api } from '../../src/api';
import type { Detail, LotPlan } from '../types';
import { Banner, Card, pct, Tabs } from '../ui';

type Props = { detail: Detail; onSaved: (message: string) => void; onError: (message: string) => void };
type Save = (method: string, path: string, body: unknown, message: string) => Promise<void>;
type Section = 'basic' | 'response' | 'products' | 'lots' | 'discount' | 'missions';

const sectionTabs: { id: Section; label: string }[] = [
  { id: 'basic', label: '기본·예산·포인트' },
  { id: 'response', label: '구매 반응 모수' },
  { id: 'products', label: '상품·가격·원가' },
  { id: 'lots', label: '재고·입고 일정' },
  { id: 'discount', label: '고정 할인표' },
  { id: 'missions', label: '장보기 미션' },
];

const responseFields: { key: keyof ResponseParams; label: string; hint: string; step: number }[] = [
  { key: 'discountElasticity', label: '할인 반응 탄력성', hint: '판매량 배수 = (1−할인율)^(−탄력성)', step: 0.01 },
  { key: 'pointElasticity', label: '포인트 반응 탄력성', hint: '판매량 배수 = (1−체감가치×적립률)^(−탄력성)', step: 0.01 },
  { key: 'pointValue', label: '1P 체감가치(원)', hint: '0~1', step: 0.01 },
  { key: 'redemptionRate', label: '예상 포인트 사용률', hint: 'K = 지급 포인트 × 사용률', step: 0.01 },
  { key: 'olderLotShare', label: '임박 로트 기본 점유율', hint: '더 신선한 로트가 함께 있을 때', step: 0.01 },
  { key: 'priorWeightDays', label: '초기 가정 가중(일)', hint: '(가중×초기 + 관측 합) ÷ (가중 + 지난 일수)', step: 0.5 },
  { key: 'extraDemand', label: '미션 외 추가 구매 비율', hint: '초기 예상 일판매량에 곱함', step: 0.01 },
];

export function SettingsPanel({ detail, onSaved, onError }: Props) {
  const { locked, experiment } = detail;
  const [section, setSection] = useState<Section>('basic');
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
    <div className="stack" key={experiment.id + ':' + (experiment.config_hash ?? 'setup')}>
      {locked
        ? <Banner tone="warning"><p><strong>설정이 고정되었어요.</strong> 실험이 시작되어 비교 조건에 영향을 주는 값은 바꿀 수 없어요. 시작할 때의 설정 전체가 해시 {experiment.config_hash?.slice(0, 12)}…로 기록에 남았어요.</p></Banner>
        : <Banner><p>시작 전까지 모든 값을 바꿀 수 있고, 바꿀 때마다 전·후 값이 기록돼요. '실험 시작'을 누르면 이 화면의 모든 값이 고정돼요.</p></Banner>}
      <Tabs tabs={sectionTabs} value={section} onChange={setSection} label="설정 항목" />
      {section === 'basic' && <BasicSettings detail={detail} save={save} />}
      {section === 'response' && <ResponseSettings detail={detail} save={save} />}
      {section === 'products' && <ProductSettings detail={detail} save={save} />}
      {section === 'lots' && <LotSettings detail={detail} save={save} />}
      {section === 'discount' && <DiscountSettings detail={detail} save={save} />}
      {section === 'basic' && <SurveyInfoSettings detail={detail} save={save} />}
      {section === 'missions' && <MissionSettings detail={detail} save={save} />}
    </div>
  );
}

const designHelp: Record<Design, string> = {
  crossover: '그룹 A 할인→포인트, 그룹 B 포인트→할인. 같은 사람이 두 방식을 모두 겪어 적은 인원으로 비교해요.',
  parallel: '같은 기간에 그룹 A는 할인, 그룹 B는 포인트. 순서 효과가 없지만 사람 간 비교라 인원이 더 필요해요.',
  discount: '모두 할인 방식만. 비교 없이 할인 방식의 수준을 따로 측정해요.',
  points: '모두 포인트 방식만. 비교 없이 포인트 방식의 수준을 따로 측정해요.',
};

function SurveyInfoSettings({ detail, save }: { detail: Detail; save: Save }) {
  const info = detail.surveyInfo;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save('PUT', '/survey-info', {
      title: form.get('title'), description: form.get('description'), contact: form.get('contact'), reward: form.get('reward'), minutes: Number(form.get('minutes')),
    }, '참여 안내를 저장했어요.');
  }
  return (
    <Card title="참여 안내(공유 링크 첫 화면)" icon={SlidersHorizontal} sub="인스타·카톡 링크로 들어온 사람이 처음 보는 소개예요. 실험 중에도 바꿀 수 있어요.">
      <form className="form-grid" onSubmit={submit}>
        <label className="field">제목<input name="title" maxLength={80} defaultValue={info?.title} /></label>
        <label className="field">예상 소요 시간(분)<input name="minutes" type="number" min={1} max={180} defaultValue={info?.minutes ?? 12} /></label>
        <label className="field field--wide">설명<textarea className="textarea" name="description" rows={3} maxLength={600} defaultValue={info?.description} /></label>
        <label className="field">문의처(이메일·인스타 계정 등)<input name="contact" maxLength={200} defaultValue={info?.contact} /></label>
        <label className="field">보상 안내(선택)<input name="reward" maxLength={200} defaultValue={info?.reward} placeholder="예: 완료 코드를 DM으로 보내면 추첨으로 커피 쿠폰" /></label>
        <div className="form-actions"><button className="btn btn-primary"><Save /> 저장</button></div>
      </form>
    </Card>
  );
}

function BasicSettings({ detail, save }: { detail: Detail; save: Save }) {
  const { config, locked, experiment } = detail;
  const [design, setDesign] = useState<Design>(config.design ?? 'crossover');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save('PUT', '/config', {
      name: String(form.get('name')), startDate: String(form.get('startDate')), budget: Number(form.get('budget')),
      pointCap: Number(form.get('pointCap')) / 100, pointStep: Number(form.get('pointStep')) / 100,
      pointBudget: Number(form.get('pointBudget')), cartHoldMinutes: Number(form.get('cartHoldMinutes')), stockBasisPerMart: Number(form.get('stockBasisPerMart')), mode: String(form.get('mode')), design: String(form.get('design')), ...(form.get('periods') ? { periods: Number(form.get('periods')) } : {}), dayMinutes: Number(form.get('dayMinutes')), objective: String(form.get('objective')), pointsUsableNow: form.get('pointsUsableNow') === 'now', spreadExtraDemand: form.get('spreadExtraDemand') === 'department', discountCap: Number(form.get('discountCap')) / 100,
    }, '기본 설정을 저장했어요.');
  }
  return (
    <Card title="실험·예산·포인트" icon={SlidersHorizontal} sub={`기간 ${config.daysPerPeriod}일 × ${periodsOf(config)}기간. 기간마다 같은 예산·재고·입고·미션으로 시작해요.`}>
      <form onSubmit={submit}>
        <fieldset className="form-grid" disabled={locked}>
          <label className="field">실험 이름<input name="name" defaultValue={experiment.name} maxLength={60} /></label>
          <label className="field">가상 1일차 날짜<input name="startDate" type="date" defaultValue={experiment.start_date} /></label>
          <label className="field">참가자 예산(기간당, 원)<input name="budget" type="number" min={1000} step={1000} defaultValue={config.budget} /></label>
          <label className="field">포인트 적립률 상한(%)<input name="pointCap" type="number" min={0} max={90} step={1} defaultValue={Math.round(config.pointCap * 100)} /></label>
          <label className="field">적립률 후보 간격(%p)<input name="pointStep" type="number" min={1} max={50} step={1} defaultValue={Math.round(config.pointStep * 100)} /></label>
          <label className="field">포인트 지급 예산(마트·기간당, P)<input name="pointBudget" type="number" min={0} step={1000} defaultValue={config.pointBudget} /></label>
          <label className="field">장바구니 확보 시간(분)<input name="cartHoldMinutes" type="number" min={1} max={240} defaultValue={config.cartHoldMinutes} /></label>
          <label className="field">실험 설계<select name="design" defaultValue={config.design ?? 'crossover'} onChange={event => setDesign(event.target.value as Design)}>
            {/* 한 사람은 한 가지 혜택만 겪습니다. 교차 비교는 예전 실험에만 보입니다. */}
            {(Object.keys(designName) as Design[]).filter(key => key !== 'crossover' || config.design === 'crossover' || config.design === undefined).map(key => <option key={key} value={key}>{designName[key]}</option>)}
          </select><small>{designHelp[design]}</small></label>
          <label className="field">진행 방식<select name="mode" defaultValue={config.mode ?? 'shared'}>
            <option value="solo">개인 진행: 각자 개인 마트, 자기 속도</option>
            <option value="shared">공유 진행: 같은 마트 재고·날짜 공유</option>
          </select><small>개인 진행은 같은 마트의 다른 손님을 가상 구매자(기준 인원 − 1명)가 대신해요.</small></label>
          <label className="field">가상 하루 기본 길이(분, 개인 진행)<input name="dayMinutes" type="number" min={0.5} max={1440} step={0.5} defaultValue={config.dayMinutes ?? 5} />
            <small>참가자는 1·2·4·8배속으로 바꾸거나 바로 다음 날로 넘길 수 있어요.</small></label>
          <label className="field">혜택 결정 기준<select name="objective" defaultValue={config.objective ?? 'profit'}>
            <option value="waste">폐기 최소(이익 유지): 할인·포인트 모두 계산</option>
            <option value="profit">이익 최대(예전): 할인표 · 포인트 이익 최대</option>
          </select><small>폐기 최소는 로트마다 혜택 없음보다 이익이 줄지 않는 비율 중 예상 폐기가 가장 적은 비율을 매일 골라요.</small></label>
          <label className="field">신선식품 추가 구매 수요<select name="spreadExtraDemand" defaultValue={config.spreadExtraDemand ? 'department' : 'mission'}>
            <option value="department">같은 코너의 신선식품에 나눔</option>
            <option value="mission">미션에 포함된 상품에 비례</option>
          </select><small>코너에 나누면 미션에 없는 상품도 폐기 위험에 따라 혜택을 받을 수 있어요.</small></label>
          <label className="field">적립 포인트 사용 시점<select name="pointsUsableNow" defaultValue={config.pointsUsableNow ? 'now' : 'next-day'}>
            <option value="now">바로 다음 결제부터(실제 포인트 앱처럼)</option>
            <option value="next-day">다음 날부터(예전)</option>
          </select><small>결과를 보고할 때 이 조건을 함께 밝혀 주세요.</small></label>
          <label className="field">할인율 상한(%, 폐기 최소 기준)<input name="discountCap" type="number" min={0} max={90} step={5} defaultValue={Math.round((config.discountCap ?? .5) * 100)} /></label>
          <label className="field">재고 기준 인원(마트당)<input name="stockBasisPerMart" type="number" min={0} max={10000} defaultValue={config.stockBasisPerMart ?? 0} />
            <small>입고 계획이 이 인원 기준이에요. 공유 진행은 실제 인원에 비례해 조정하고, 개인 진행은 참가자 1명 + 가상 구매자로 이 인원을 채워요.</small></label>
          <div className="form-actions"><button className="btn btn-primary"><Save /> 저장</button></div>
        </fieldset>
      </form>
      <p className="muted">마트: {detail.marts.map(mart => `${mart.name}(그룹 ${mart.group_code}, ${sequenceLabel(mart.sequence, periodsOf(config))})`).join(', ')}</p>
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
    <Card title="구매 반응 모수(포인트 추천에 사용)" icon={Target} sub={<>현재 적용: <strong>{response.label}</strong></>}>
      <Banner><p>할인 반응과 포인트 반응을 따로 둡니다. 초기 가정은 문헌·설계값이고, 예비 실험을 마치면 '예비 실험 보정'에서 계산한 값을 고를 수 있어요. 고른 값은 시작할 때 함께 고정돼요.</p></Banner>
      <form onSubmit={submit}>
        <fieldset className="form-grid" disabled={locked}>
          <label className="field field--wide">적용할 값
            <select value={source} onChange={event => setSource(event.target.value)}>
              <option value="initial">초기 가정</option>
              {calibrations.map(item => <option key={item.id} value={`calibration:${item.id}`}>예비 실험 보정값 #{item.id}(실험 #{item.sourceExperimentId})</option>)}
            </select>
          </label>
          {responseFields.map(field => (
            <label key={field.key} className="field">{field.label}<small>{field.hint}</small>
              <span className="field-pair">
                <input name={field.key} type="number" step={field.step} min={0} defaultValue={config.response[field.key]} aria-label={`${field.label} 초기 가정`} />
                {selected && <span className="chip chip--warning chip--small" title="보정값">보정 {selected.params[field.key] ?? '초기 유지'}</span>}
              </span>
            </label>
          ))}
          <div className="form-actions"><button className="btn btn-primary"><Save /> 저장</button></div>
        </fieldset>
      </form>
    </Card>
  );
}

function ProductSettings({ detail, save }: { detail: Detail; save: Save }) {
  const [edits, setEdits] = useState<Record<number, { price: number; cost: number; disposalCost: number }>>({});
  return (
    <Card title="상품·판매가·매입원가·폐기비" icon={Package} flush sub="판매가는 한국소비자원 실제 조사 가격(중앙값), 원가·폐기비는 수정 가능한 가정값이에요.">
      <div className="table-wrap">
        <table className="table table--dense">
          <thead><tr><th scope="col">상품</th><th scope="col">판매가</th><th scope="col">매입원가</th><th scope="col">폐기비</th><th scope="col">구분</th><th scope="col">근거</th><th scope="col"><span className="sr-only">저장</span></th></tr></thead>
          <tbody>
            {detail.products.map(product => {
              const value = edits[product.id] ?? { price: product.price, cost: product.cost, disposalCost: product.disposal_cost };
              const changed = !!edits[product.id];
              const set = (key: keyof typeof value, next: number) => setEdits(current => ({ ...current, [product.id]: { ...value, [key]: next } }));
              return (
                <tr key={product.id}>
                  <th scope="row">{product.name}<small>{product.size}</small></th>
                  <td><input className="input input--number" type="number" min={10} value={value.price} disabled={detail.locked} aria-label={`${product.name} 판매가`} onChange={event => set('price', Number(event.target.value))} /></td>
                  <td><input className="input input--number" type="number" min={0} value={value.cost} disabled={detail.locked} aria-label={`${product.name} 매입원가`} onChange={event => set('cost', Number(event.target.value))} /></td>
                  <td><input className="input input--number" type="number" min={0} value={value.disposalCost} disabled={detail.locked} aria-label={`${product.name} 폐기비`} onChange={event => set('disposalCost', Number(event.target.value))} /></td>
                  <td>{product.perishable ? <span className="chip chip--primary chip--small">신선(임박 대상)</span> : <span className="chip chip--small">장기 보관</span>}</td>
                  <td className="source-cell"><span>가격: {product.price_source}</span><span>원가·폐기비: {product.cost_source}</span></td>
                  <td>{changed && <button type="button" className="btn btn-primary" onClick={() => void save('PUT', `/products/${product.id}`, value, `${product.name}을(를) 저장했어요.`).then(() => setEdits(current => { const next = { ...current }; delete next[product.id]; return next; }))}><Save /> 저장</button>}</td>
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
    <Card title="유통기한별 재고와 입고 일정" icon={Truck} sub="1일차 입고 = 기간 시작 재고. 유통기한일 영업이 끝나면 남은 수량은 폐기돼요. 두 기간 모두 이 계획으로 같은 재고를 받아요(마트당 참가자 8명 기준 예시)."
      actions={<span className="inline-form">
        <label className="field field--inline">재고 배율<input className="input input--number" type="number" min={0.1} max={20} step={0.1} value={factor} disabled={detail.locked} onChange={event => setFactor(Number(event.target.value))} /></label>
        <button type="button" className="btn btn-outline" disabled={detail.locked || factor === 1} onClick={() => void save('POST', '/scale-stock', { factor }, `모든 로트 수량에 ${factor}배를 적용했어요.`)}>일괄 적용</button>
      </span>}>
      <div className="plan-grid">
        {detail.products.map(product => {
          const plans = plansOf(product.id);
          const changed = !!drafts[product.id];
          return (
            <div className="mini-card" key={product.id}>
              <div className="mini-card-head"><strong>{product.name}</strong>{product.perishable ? <span className="chip chip--primary chip--small">신선</span> : <span className="chip chip--small">장기</span>}</div>
              <table className="table table--compact">
                <thead><tr><th scope="col">입고일</th><th scope="col">수량</th><th scope="col">유통기한일</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
                <tbody>
                  {plans.map((plan, index) => (
                    <tr key={index}>
                      {(['arrival_day', 'quantity', 'expiry_day'] as const).map(key => (
                        <td key={key}><input className="input input--tiny" type="number" min={key === 'quantity' ? 0 : 1} value={plan[key]} disabled={detail.locked}
                          aria-label={`${product.name} ${key === 'arrival_day' ? '입고일' : key === 'quantity' ? '수량' : '유통기한일'}`}
                          onChange={event => update(product.id, plans.map((item, position) => position === index ? { ...item, [key]: Number(event.target.value) } : item))} /></td>
                      ))}
                      <td><button type="button" className="icon-btn icon-btn--small" aria-label="로트 삭제" disabled={detail.locked} onClick={() => update(product.id, plans.filter((_, position) => position !== index))}><Trash2 /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mini-card-actions">
                <button type="button" className="btn btn-text" disabled={detail.locked} onClick={() => update(product.id, [...plans, { id: -1, product_id: product.id, arrival_day: 1, quantity: 1, expiry_day: product.perishable ? 3 : 400 }])}><Plus /> 로트 추가</button>
                {changed && <button type="button" className="btn btn-primary" onClick={() => void save('PUT', `/products/${product.id}/lots`, { lots: plans.map(plan => ({ arrivalDay: plan.arrival_day, quantity: plan.quantity, expiryDay: plan.expiry_day })) }, `${product.name} 재고 계획을 저장했어요.`).then(() => setDrafts(current => { const next = { ...current }; delete next[product.id]; return next; }))}><Save /> 저장</button>}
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
    <Card title="고정 할인표(기존 할인)" icon={Percent} flush
      sub={`할인 기간에는 신선 상품 로트의 남은 판매일(오늘 포함)에 따라 그대로 적용해요. 현재: ${detail.discountRules.map(rule => `${rule.remainingDays}일 남음 ${pct(rule.rate, 0)}`).join(' · ') || '없음'}`}>
      <div className="table-wrap">
        <table className="table table--dense">
          <thead><tr><th scope="col">남은 판매일</th><th scope="col">할인율</th><th scope="col">출처·적용 근거</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
          <tbody>
            {rules.map((rule, index) => (
              <tr key={index}>
                <td><span className="input-suffix"><input className="input input--tiny" type="number" min={1} value={rule.remainingDays} disabled={detail.locked} aria-label="남은 판매일"
                  onChange={event => setRules(rules.map((item, position) => position === index ? { ...item, remainingDays: Number(event.target.value) } : item))} />일</span></td>
                <td><span className="input-suffix"><input className="input input--tiny" type="number" min={0} max={90} value={Math.round(rule.rate * 100)} disabled={detail.locked} aria-label="할인율"
                  onChange={event => setRules(rules.map((item, position) => position === index ? { ...item, rate: Number(event.target.value) / 100 } : item))} />%</span></td>
                <td><textarea className="input textarea" rows={2} value={rule.basis} disabled={detail.locked} aria-label="적용 근거"
                  onChange={event => setRules(rules.map((item, position) => position === index ? { ...item, basis: event.target.value } : item))} /></td>
                <td><button type="button" className="icon-btn icon-btn--small" aria-label="행 삭제" disabled={detail.locked} onClick={() => setRules(rules.filter((_, position) => position !== index))}><Trash2 /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-footer">
        <button type="button" className="btn btn-text" disabled={detail.locked} onClick={() => setRules([...rules, { remainingDays: Math.max(0, ...rules.map(rule => rule.remainingDays)) + 1, rate: 0.05, basis: '' }])}><Plus /> 행 추가</button>
        <span className="muted footer-note">할인 깊이는 확인된 실제 사례에서, 적용 시점은 연구 설계 가정으로 정했어요('데이터 출처').</span>
        {changed && <button type="button" className="btn btn-primary" onClick={() => void save('PUT', '/discount-rules', { rules }, '할인표를 저장했어요.')}><Save /> 저장</button>}
      </div>
    </Card>
  );
}

function MissionSettings({ detail, save }: { detail: Detail; save: Save }) {
  const [missions, setMissions] = useState(detail.missions);
  const changed = JSON.stringify(missions) !== JSON.stringify(detail.missions);
  const names = new Map(detail.products.map(product => [product.id, product]));
  return (
    <Card title="장보기 미션(두 기간 동일)" icon={CalendarRange} sub="참가자는 마트 안에서 미션 유형이 번갈아 배정돼요. 사용일 이전에 사고, 사용일까지 유통기한이 남은 상품만 달성으로 인정해요."
      actions={changed && <button type="button" className="btn btn-primary" onClick={() => void save('PUT', '/missions', { missions: missions.map(item => ({ template: item.template, productId: item.product_id, quantity: item.quantity, useDay: item.use_day })) }, '미션을 저장했어요.')}><Save /> 미션 저장</button>}>
      <div className="plan-grid plan-grid--wide">
        {detail.config.templates.map(template => (
          <div key={template.id} className="mini-card">
            <div className="mini-card-head"><strong>{template.name}</strong>
              <span className="muted">정가 합계 {missions.filter(item => item.template === template.id).reduce((sum, item) => sum + (names.get(item.product_id)?.price ?? 0) * item.quantity, 0).toLocaleString('ko-KR')}원</span></div>
            <p className="muted">{template.description}</p>
            <table className="table table--compact">
              <thead><tr><th scope="col">상품</th><th scope="col">수량</th><th scope="col">사용일</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
              <tbody>
                {missions.map((mission, index) => mission.template !== template.id ? null : (
                  <tr key={index}>
                    <td><select className="input" value={mission.product_id} disabled={detail.locked} aria-label="미션 상품"
                      onChange={event => setMissions(missions.map((item, position) => position === index ? { ...item, product_id: Number(event.target.value) } : item))}>
                      {detail.products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
                    </select></td>
                    <td><input className="input input--tiny" type="number" min={1} value={mission.quantity} disabled={detail.locked} aria-label="수량"
                      onChange={event => setMissions(missions.map((item, position) => position === index ? { ...item, quantity: Number(event.target.value) } : item))} /></td>
                    <td><input className="input input--tiny" type="number" min={1} max={detail.config.daysPerPeriod} value={mission.use_day} disabled={detail.locked} aria-label="사용일"
                      onChange={event => setMissions(missions.map((item, position) => position === index ? { ...item, use_day: Number(event.target.value) } : item))} /></td>
                    <td><button type="button" className="icon-btn icon-btn--small" aria-label="미션 삭제" disabled={detail.locked} onClick={() => setMissions(missions.filter((_, position) => position !== index))}><Trash2 /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mini-card-actions"><button type="button" className="btn btn-text" disabled={detail.locked} onClick={() => setMissions([...missions, { id: -1, template: template.id, product_id: detail.products[0].id, quantity: 1, use_day: 1 }])}><Plus /> 미션 추가</button></div>
          </div>
        ))}
      </div>
    </Card>
  );
}
