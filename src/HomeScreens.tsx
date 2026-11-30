import { CalendarDays, CheckCircle2, Circle, Clock3, Coins, DoorOpen, Hourglass, Leaf, ListChecks, Percent, Store as StoreIcon } from 'lucide-react';
import { policyName } from '../shared/pricing.ts';
import { dateLabel, type Catalog, type ParticipantState } from './api';
import { expiryText, incentiveText, Packaging } from './ShopDialogs';

export function MissionList({ state, catalog, compact = false }: { state: ParticipantState; catalog?: Catalog; compact?: boolean }) {
  const mission = state.mission;
  if (!mission) return null;
  const names = new Map(catalog?.products.map(product => [product.id, product.name]));
  const day = state.experiment.day;
  return (
    <section className={'rail-section mission-panel' + (compact ? ' mission-panel--compact' : '')} aria-labelledby="mission-heading">
      <div className="rail-title"><ListChecks size={18} aria-hidden="true" /><h2 id="mission-heading">장보기 미션</h2>
        <span className="count-badge">{mission.fulfilled}/{mission.required}</span></div>
      {mission.template && <p className="mission-intro">{mission.template.name} · {mission.template.description}</p>}
      <ul className="mission-list">
        {mission.tasks.map(task => {
          const done = task.fulfilled >= task.quantity;
          const late = !done && day > task.useDay;
          return (
            <li key={task.id} className={done ? 'mission--done' : late ? 'mission--late' : undefined}>
              {done ? <CheckCircle2 size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
              <span>{names.get(task.productId) ?? '상품'} {task.quantity}개<small>{task.useDay}일차에 사용{late ? ' · 기한 지남' : ''}</small></span>
              <strong>{task.fulfilled}/{task.quantity}</strong>
            </li>
          );
        })}
      </ul>
      <p className="mission-foot">사용일까지 유통기한이 남은 상품을 사용일 전에 사야 인정돼요.</p>
    </section>
  );
}

export function PolicyNote({ state }: { state: ParticipantState }) {
  if (!state.policy) return null;
  return (
    <section className="rail-section policy-note" aria-labelledby="policy-heading">
      <div className="rail-title">{state.policy === 'discount' ? <Percent size={18} aria-hidden="true" /> : <Coins size={18} aria-hidden="true" />}
        <h2 id="policy-heading">이번 기간 혜택: {policyName[state.policy]}</h2></div>
      {state.policy === 'discount'
        ? <p>유통기한이 얼마 남지 않은 상품은 남은 판매일에 따라 정해진 비율로 할인돼요. 할인율은 기간 내내 같은 기준을 써요.</p>
        : <p>유통기한이 얼마 남지 않은 일부 상품을 사면 결제한 금액의 일부를 포인트로 적립해요. 포인트는 다음 날 방문부터 모든 상품에 원하는 만큼 쓸 수 있고, 이번 기간이 끝나면 사라져요.</p>}
    </section>
  );
}

export function TodayDeals({ catalog }: { catalog: Catalog }) {
  const deals = catalog.products.flatMap(product => product.lots
    .filter(lot => (lot.discountRate > 0 || lot.pointRate > 0) && lot.onHand > 0)
    .map(lot => ({ product, lot })));
  return (
    <section className="rail-section deals" aria-labelledby="deals-heading">
      <div className="rail-title"><Leaf size={18} aria-hidden="true" /><h2 id="deals-heading">오늘의 임박 상품</h2><span className="count-badge">{deals.length}</span></div>
      {deals.length === 0 ? <p className="empty-copy">오늘 혜택이 붙은 임박 상품이 없어요.</p> : (
        <ul className="deal-list">
          {deals.map(({ product, lot }) => (
            <li key={lot.id}>
              <Packaging product={product} />
              <span><strong>{product.name}</strong><small>{expiryText(lot, false)} · 진열 {lot.available}개</small></span>
              <span className={lot.discountRate > 0 ? 'offer-tag offer-tag--discount' : 'offer-tag offer-tag--points'}>{incentiveText(lot)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Waiting({ state }: { state: ParticipantState }) {
  const { experiment, mart } = state;
  let icon = <Hourglass size={30} aria-hidden="true" />;
  let title = '실험 시작을 기다리고 있어요';
  let body = '운영자가 실험을 시작하면 이 화면이 자동으로 바뀌어요.';
  if (!mart) {
    title = '마트 배정을 기다리고 있어요';
  } else if (experiment.status === 'running' && !experiment.dayOpen) {
    icon = <Clock3 size={30} aria-hidden="true" />;
    title = '다음 날 영업을 준비하고 있어요';
    body = '운영자가 다음 가상일을 열면 다시 장을 볼 수 있어요.';
  } else if (experiment.status === 'intermission') {
    icon = <CalendarDays size={30} aria-hidden="true" />;
    title = '1기간이 끝났어요';
    body = '2기간에는 재고·예산·포인트가 처음 상태로 돌아가고, 혜택 방식이 바뀌어요. 운영자가 2기간을 시작할 때까지 기다려 주세요.';
  } else if (experiment.status === 'completed') {
    icon = <CheckCircle2 size={30} aria-hidden="true" />;
    title = '실험이 모두 끝났어요';
    body = '참여해 주셔서 감사합니다. 구매 내역은 위의 버튼에서 볼 수 있어요.';
  }
  return (
    <section className="waiting-card" role="status">
      {icon}
      <h2>{title}</h2>
      <p>{body}</p>
      {mart && <p className="waiting-meta"><StoreIcon size={15} aria-hidden="true" /> {mart.name}</p>}
    </section>
  );
}

export function EntryCard({ state, busy, onEnter }: { state: ParticipantState; busy: boolean; onEnter: () => void }) {
  const { experiment } = state;
  return (
    <section className="entry-card" aria-labelledby="entry-heading">
      <p className="entry-kicker">{experiment.period}기간 · {experiment.day}/{experiment.daysPerPeriod}일차</p>
      <h2 id="entry-heading">오늘은 {dateLabel(experiment.date)}이에요</h2>
      <p>오늘 마트에 갈지 정해 주세요. 방문하지 않아도 되고, 방문 여부도 실험 기록에 남아요.</p>
      <button type="button" className="button button-primary entry-button-main" disabled={busy} onClick={onEnter}>
        <DoorOpen size={18} aria-hidden="true" /> {state.mart?.name ?? '마트'}에 입장하기
      </button>
      {state.points.usable > 0 && <p className="entry-points"><Coins size={15} aria-hidden="true" /> 오늘 쓸 수 있는 포인트 {state.points.usable.toLocaleString('ko-KR')}P</p>}
    </section>
  );
}
