import { CalendarDays, Check, FastForward, Play, CheckCircle2, Circle, CircleAlert, Clock3, Coins, DoorOpen, Hourglass, Info, ListChecks, Store as StoreIcon, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { policyName } from '../shared/pricing.ts';
import { dateLabel, shortDate, type Catalog, type ParticipantState } from './api';
import { expiryText, IncentiveChip, Packaging } from './ShopDialogs';

export function Stat({ icon: Icon, label, value, sub, progress }: {
  icon: LucideIcon; label: string; value: string; sub?: string; progress?: number;
}) {
  return (
    <div className="stat">
      <span className="stat-label"><Icon size={16} />{label}</span>
      <strong className="stat-value">{value}</strong>
      {progress !== undefined && <span className="progress" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></span>}
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

const clock = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
/** 일정이 있을 때 다음 전환까지 남은 시간 */
export function untilText(iso?: string | null) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60_000));
  if (minutes < 1) return '곧';
  if (minutes < 60) return `${minutes}분 뒤`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}시간 ${minutes % 60}분 뒤`;
  return clock.format(new Date(iso));
}

/** 현재 기간의 가상 7일 진행 표시 */
export function DayStrip({ state }: { state: ParticipantState }) {
  const { experiment } = state;
  if (experiment.period < 1) return null;
  const finished = experiment.status === 'intermission' || experiment.status === 'completed';
  const start = new Date(experiment.startDate + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() + (experiment.period - 1) * experiment.daysPerPeriod);
  const days = Array.from({ length: experiment.daysPerPeriod }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return { day: index + 1, iso: date.toISOString().slice(0, 10) };
  });
  return (
    <nav className="day-strip card" aria-label="실험 진행 단계">
      <span className="day-strip-period"><CalendarDays size={18} aria-hidden="true" /> {(experiment.periods ?? 2) > 1 ? <>{experiment.period}기간<small>/ {experiment.periods ?? 2}기간</small></> : '일주일'}</span>
      <ol className="stepper">
        {days.map(({ day, iso }) => {
          const done = finished || day < experiment.day || (day === experiment.day && !experiment.dayOpen);
          const current = !finished && day === experiment.day;
          return (
            <li key={day} className={done ? 'is-done' : current ? 'is-current' : undefined} aria-current={current ? 'step' : undefined}>
              <span className="step-dot">{done ? <Check aria-hidden="true" /> : day}</span>
              <span>{shortDate(iso)}</span>
            </li>
          );
        })}
      </ol>
      {experiment.nextChangeAt && experiment.status === 'running' && <span className="day-strip-next muted"><Clock3 size={16} aria-hidden="true" /> 다음 날 {untilText(experiment.nextChangeAt)}</span>}
    </nav>
  );
}

export function MissionCard({ state, catalog, compact = false }: { state: ParticipantState; catalog?: Catalog; compact?: boolean }) {
  const mission = state.mission;
  if (!mission) return null;
  const names = new Map(catalog?.products.map(product => [product.id, product.name]));
  const day = state.experiment.day;
  return (
    <section className={'card mission-card' + (compact ? ' mission-card--compact' : '')} aria-labelledby="mission-heading">
      <div className="card-header">
        <ListChecks size={20} aria-hidden="true" />
        <div><h2 id="mission-heading">장보기 미션</h2>{mission.template && <p className="card-sub">{mission.template.name}<span className="mission-desc"> · {mission.template.description}</span></p>}</div>
        <span className="card-actions chip chip--outline chip--small tabular">{mission.fulfilled}/{mission.required}</span>
      </div>
      <div className="mission-progress"><span className="progress" aria-hidden="true"><span style={{ width: `${Math.round(mission.ratio * 100)}%` }} /></span></div>
      <ul className="list mission-list">
        {mission.tasks.map(task => {
          const done = task.fulfilled >= task.quantity;
          const late = !done && day > task.useDay;
          return (
            <li key={task.id} className={'list-item' + (done ? ' mission--done' : late ? ' mission--late' : '')}>
              {done ? <CheckCircle2 size={20} aria-hidden="true" /> : late ? <CircleAlert size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
              <span><strong>{names.get(task.productId) ?? '상품'} {task.quantity}개</strong><small>{task.useDay}일차에 사용{late ? ' · 기한 지남' : done ? ' · 완료' : ''}</small></span>
              <span className="tabular muted">{task.fulfilled}/{task.quantity}</span>
            </li>
          );
        })}
      </ul>
      <p className="card-note">사용일까지 유통기한이 남은 상품을 그 전에 사야 인정돼요.</p>
    </section>
  );
}

export function PolicyBanner({ state }: { state: ParticipantState }) {
  if (!state.policy) return null;
  return (
    <div className="banner">
      <Info aria-hidden="true" />
      <div>
        <strong>혜택: {policyName[state.policy]}</strong>
        {state.policy === 'discount'
          ? <p>유통기한이 임박한 상품은 남은 날짜에 따라 할인돼요.</p>
          : <p>임박 상품을 사면 결제액 일부를 포인트로 적립해요. {state.experiment.pointsUsableNow ? '다음 결제부터 바로' : '다음 날부터'} 모든 상품에 쓸 수 있고, 기간이 끝나면 사라져요.</p>}
      </div>
    </div>
  );
}

export function TodayDeals({ catalog, solo = false }: { catalog: Catalog; solo?: boolean }) {
  const deals = catalog.products.flatMap(product => product.lots
    .filter(lot => (lot.discountRate > 0 || lot.pointRate > 0) && lot.onHand > 0)
    .map(lot => ({ product, lot })));
  return (
    <section className="card" aria-labelledby="deals-heading">
      <div className="card-header">
        <Coins size={20} aria-hidden="true" />
        <div><h2 id="deals-heading">오늘의 임박 상품</h2><p className="card-sub">{solo ? '마감 때 가상 구매자도 이 진열에서 사 가요' : '진열 수량은 같은 마트 참가자와 함께 써요'}</p></div>
        <span className="card-actions chip chip--outline chip--small">{deals.length}개</span>
      </div>
      {deals.length === 0 ? <p className="card-body muted">오늘 혜택이 붙은 임박 상품이 없어요.</p> : (
        <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">상품</th><th scope="col" className="hide-phone">유통기한</th><th scope="col" className="num">진열</th><th scope="col">혜택</th></tr></thead>
            <tbody>
              {deals.map(({ product, lot }) => (
                <tr key={lot.id}>
                  <th scope="row"><span className="cell-product"><Packaging product={product} /><span>{product.name}<small className="only-phone">{expiryText(lot, false)}</small></span></span></th>
                  <td className="hide-phone">{expiryText(lot, false)}</td>
                  <td className="num">{lot.available}개</td>
                  <td><IncentiveChip lot={lot} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Waiting({ state }: { state: ParticipantState }) {
  const { experiment, mart } = state;
  let Icon = Hourglass;
  let title = '실험 시작을 기다리고 있어요';
  let body = '시작되면 이 화면이 자동으로 바뀌어요.';
  if (!mart) {
    title = '참여 등록 완료';
    body = experiment.nextChangeAt && experiment.status === 'setup'
      ? `${clock.format(new Date(experiment.nextChangeAt))}에 시작해요. 그때 마트가 정해지고 이 화면이 바뀌어요.`
      : '실험이 시작되면 마트가 정해지고 이 화면이 바뀌어요.';
  } else if (experiment.status === 'running' && !experiment.dayOpen) {
    Icon = Clock3;
    title = '다음 날 영업 준비 중';
    body = '다음 가상일이 열리면 다시 장을 볼 수 있어요.';
  } else if (experiment.status === 'intermission') {
    Icon = CalendarDays;
    title = '1기간이 끝났어요';
    body = `2기간에는 재고, 예산, 포인트가 처음으로 돌아가요.${experiment.design === 'crossover' ? ' 혜택 방식도 바뀌어요.' : ''}`;
  } else if (experiment.status === 'completed') {
    Icon = CheckCircle2;
    title = '실험이 끝났어요';
    body = '참여해 주셔서 감사합니다. 구매 내역은 위쪽 버튼에서 볼 수 있어요.';
  }
  return (
    <section className="card" role="status">
      <div className="empty">
        <span className="empty-icon"><Icon /></span>
        <h2>{title}</h2>
        <p>{body}</p>
        {mart && <span className="chip chip--outline"><StoreIcon size={16} aria-hidden="true" /> {mart.name}</span>}
      </div>
    </section>
  );
}

export function EntryCard({ state, busy, onEnter }: { state: ParticipantState; busy: boolean; onEnter: () => void }) {
  const { experiment } = state;
  return (
    <section className="card hero-card" aria-labelledby="entry-heading">
      <div className="card-body">
        <p className="eyebrow">{(experiment.periods ?? 2) > 1 ? `${experiment.period}기간 · ` : ''}{experiment.day}/{experiment.daysPerPeriod}일차</p>
        <h2 id="entry-heading">오늘은 {dateLabel(experiment.date)}이에요</h2>
        <p className="muted">오늘 마트에 갈지 정해 주세요. 방문하지 않아도 되고, 방문 여부도 실험 기록에 남아요.</p>
        <div className="hero-actions">
          <button type="button" className="btn btn-primary btn-large" disabled={busy} onClick={onEnter}>
            <DoorOpen aria-hidden="true" /> {state.mart?.name ?? '마트'}에 입장하기
          </button>
          {state.points.usable > 0 && <span className="chip chip--primary"><Coins aria-hidden="true" /> 오늘 쓸 수 있는 포인트 {state.points.usable.toLocaleString('ko-KR')}P</span>}
        </div>
      </div>
    </section>
  );
}

const pad = (value: number) => String(value).padStart(2, '0');
function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` : `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
}

/** 개인 진행: 오늘 남은 시간, 배속, 다음 날로 넘기기 */
export function SoloClock({ state, busy, onAction }: { state: ParticipantState; busy: boolean; onAction: (action: string, speed?: number) => void }) {
  const solo = state.solo;
  const [now, setNow] = useState(Date.now());
  const [at, setAt] = useState(Date.now());
  useEffect(() => { setAt(Date.now()); }, [solo?.remainingMs, solo?.speed, state.experiment.day]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  if (!solo?.started || state.experiment.status !== 'running' || solo.remainingMs === null) return null;
  const left = solo.remainingMs - (now - at);
  const ratio = 1 - Math.max(0, left) * solo.speed / solo.dayMs;
  const lastDay = state.experiment.day >= state.experiment.daysPerPeriod;
  return (
    <section className="card solo-clock" aria-label="내 가상 시계">
      <div className="solo-clock-time">
        <span className="muted">{(state.experiment.periods ?? 2) > 1 ? `${state.experiment.period}기간 ` : ''}{state.experiment.day}일차 마감까지</span>
        <strong className="tabular" aria-live="off">{countdown(left)}</strong>
        <span className="progress" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} /></span>
      </div>
      <div className="segmented" role="group" aria-label="시간 속도">
        {solo.speeds.map(speed => (
          <button key={speed} type="button" aria-pressed={solo.speed === speed} disabled={busy} onClick={() => onAction('speed', speed)}>{speed}×</button>
        ))}
      </div>
      <button type="button" className="btn btn-outline" disabled={busy} onClick={() => onAction('skip')}>
        <FastForward /> {lastDay ? ((state.experiment.periods ?? 2) > 1 ? `${state.experiment.period}기간 마치기` : '마치기') : '다음 날로'}
      </button>
    </section>
  );
}

/** 개인 진행: 시작 전·기간 사이·끝난 뒤 안내 */
export function SoloGate({ state, busy, onAction }: { state: ParticipantState; busy: boolean; onAction: (action: string) => void }) {
  const solo = state.solo!;
  const { experiment } = state;
  const minutes = Math.round(solo.dayMs / 60_000 * 10) / 10;
  let title = '실험 기간이 아직 열리지 않았어요';
  let body = experiment.nextChangeAt ? `${clock.format(new Date(experiment.nextChangeAt))}에 열려요.` : '운영자가 기간을 열면 시작할 수 있어요.';
  let action: { label: string; run: string } | undefined;
  if (solo.canStart) {
    title = '내 마트에서 장보기 시작';
    body = `${(experiment.periods ?? 2) > 1 ? `1기간 ${experiment.daysPerPeriod}일, 2기간 ${experiment.daysPerPeriod}일을` : `${experiment.daysPerPeriod}일을`} 내 속도로 진행해요. 하루는 기본 ${minutes}분이고, 배속하거나 바로 다음 날로 넘길 수 있어요. 같은 마트의 다른 손님은 가상 구매자가 대신해요.`;
    action = { label: '시작하기', run: 'start' };
  } else if (experiment.status === 'intermission') {
    title = '1기간을 마쳤어요';
    body = `2기간에는 재고, 예산, 포인트가 처음으로 돌아가요.${experiment.design === 'crossover' ? ' 혜택 방식도 바뀌어요.' : ''}`;
    action = { label: '2기간 시작', run: 'next-period' };
  } else if (experiment.status === 'completed') {
    title = '실험이 끝났어요';
    body = '참여해 주셔서 감사합니다. 구매 내역은 위쪽 버튼에서 볼 수 있어요.';
  }
  return (
    <section className="card" role="status">
      <div className="empty">
        <span className="empty-icon">{action ? <Play /> : experiment.status === 'completed' ? <CheckCircle2 /> : <Hourglass />}</span>
        <h2>{title}</h2>
        <p>{body}</p>
        {solo.endsAt && experiment.status !== 'completed' && <p className="muted">참여 마감 {clock.format(new Date(solo.endsAt))}</p>}
        {action && <button type="button" className="btn btn-primary btn-large" disabled={busy} onClick={() => onAction(action!.run)}><Play /> {action.label}</button>}
      </div>
    </section>
  );
}
