import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity, BarChart3, BookOpen, Calculator, CalendarClock, Check, ChevronDown, Clock, ExternalLink, FlaskConical, Leaf, ListTree, LogOut, Menu,
  Map, MonitorPlay, Play, Plus, Settings2, SkipForward, Square, Users, type LucideIcon,
} from 'lucide-react';
import { periodsOf } from '../shared/exampleData.ts';
import { designName, policyFor, sequenceLabel } from '../shared/pricing.ts';
import { api, ApiError, dateLabel, openStream } from '../src/api';
import { GoogleSignIn } from '../src/GoogleSignIn';
import { ThemeToggle } from '../src/ThemeToggle';
import { CalibrationPanel } from './panels/Calibration';
import { DashboardPanel } from './panels/Dashboard';
import { LogPanel } from './panels/Logs';
import { ParticipantsPanel } from './panels/Participants';
import { PointPlansPanel } from './panels/PointPlans';
import { ResultsPanel } from './panels/Results';
import { SettingsPanel } from './panels/Settings';
import { SourcesPanel } from './panels/Sources';
import type { Detail, ExperimentSummary } from './types';
import { Banner, Modal, policyLabel, statusLabel } from './ui';

const CampusTourPanel = lazy(() => import('./panels/CampusTour'));

type Tab = 'dashboard' | 'participants' | 'plans' | 'settings' | 'results' | 'logs' | 'sources' | 'calibration' | 'campus';
const sections: { label: string; items: { id: Tab; label: string; Icon: LucideIcon; description: string }[] }[] = [
  {
    label: '운영',
    items: [
      { id: 'dashboard', label: '현황', Icon: Activity, description: '마트별 방문, 결제, 재고를 실시간으로 봅니다.' },
      { id: 'campus', label: '죽전캠퍼스 체험', Icon: Map, description: '단국대학교 죽전캠퍼스를 항공 시점과 지상에서 둘러봅니다.' },
      { id: 'participants', label: '참가자·그룹', Icon: Users, description: '링크로 참여한 참가자와 그룹 배정입니다.' },
      { id: 'plans', label: '포인트 추천 근거', Icon: Calculator, description: '가상일마다 계산한 로트별 적립률과 근거입니다.' },
    ],
  },
  { label: '구성', items: [{ id: 'settings', label: '실험 설정', Icon: Settings2, description: '상품, 재고, 할인표, 포인트, 예산, 미션. 시작하면 고정됩니다.' }] },
  {
    label: '분석',
    items: [
      { id: 'results', label: '결과 비교', Icon: BarChart3, description: '점주 손익 발표 요약, 정책별 결과, CSV 내보내기.' },
      { id: 'logs', label: '실험 기록', Icon: ListTree, description: '모든 변경과 거래를 해시로 이은 기록입니다.' },
    ],
  },
  {
    label: '참고',
    items: [
      { id: 'sources', label: '데이터 출처', Icon: BookOpen, description: '가격·원가 근거 자료와 가정값입니다.' },
      { id: 'calibration', label: '예비 실험 보정', Icon: FlaskConical, description: '예비 실험으로 할인·포인트 반응을 추정합니다.' },
    ],
  },
];
const allItems = sections.flatMap(section => section.items);

function Login({ onDone }: { onDone: () => void }) {
  return (
    <main className="login-screen" id="main">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card login-card" aria-labelledby="operator-login">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        <h1 id="operator-login">Wasteoff 실험 콘솔</h1>
        <p className="muted">운영자 구글 계정으로 로그인하세요.</p>
        <GoogleSignIn as="operator" onResult={result => { if (result.role === 'operator') onDone(); }} />
      </section>
    </main>
  );
}

function ExperimentPicker({ experiments, selected, onSelect, onCreate, onClose }: {
  experiments: ExperimentSummary[]; selected?: number; onSelect: (id: number) => void; onCreate: () => void; onClose: () => void;
}) {
  return (
    <Modal title="실험 선택" detail="'공개' 표시가 있는 실험이 참가자 목록에 보여요. 여러 실험을 동시에 공개할 수 있어요." onClose={onClose} wide>
      <div className="dialog-actions dialog-actions--start"><button type="button" className="btn btn-outline" onClick={onCreate}><Plus /> 새 실험</button></div>
      <div className="table-wrap card">
        <table className="table table--dense">
          <thead><tr><th scope="col">이름</th><th scope="col">ID</th><th scope="col">설계</th><th scope="col">상태</th><th scope="col" className="num">참가자</th><th scope="col">생성</th></tr></thead>
          <tbody>
            {experiments.map(item => (
              <tr key={item.id} className={item.id === selected ? 'row--selected' : undefined}>
                <th scope="row"><button type="button" className="link-button" onClick={() => onSelect(item.id)}>{item.name}</button>
                  {item.active && <span className="chip chip--success chip--small">공개</span>}</th>
                <td className="tabular">#{item.id}</td>
                <td>{designName[(item.design ?? 'crossover') as keyof typeof designName]}{item.kind === 'pilot' ? ' · 예비' : ''}</td>
                <td>{statusLabel[item.status]}{item.period > 0 && item.status !== 'completed' ? ` · ${item.period}기간 ${item.day}일차` : ''}</td>
                <td className="num">{item.participants}</td>
                <td className="tabular">{item.created_at.slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

const designDefaults: Record<string, string> = { survey: '가상 마트 장보기 설문 실험', discount: '할인 실험', points: '포인트 실험', parallel: '할인·포인트 동시 비교', crossover: '할인↔포인트 교차 비교' };

function NewExperiment({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [error, setError] = useState('');
  const [design, setDesign] = useState('survey');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ id: number }>('POST', '/api/operator/experiments', {
        name: String(form.get('name') ?? '').trim() || designDefaults[design], kind: form.get('kind'), activate: form.get('activate') === 'on',
        ...(design === 'survey' ? { preset: 'survey' } : { design }),
      });
      onCreated(result.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '만들지 못했어요.');
    }
  }
  return (
    <Modal title="새 실험" detail="실험마다 기간과 공개를 따로 정해요. 할인 실험과 포인트 실험을 하나씩 만들면 각각 다른 기간에, 또는 같은 기간에 동시에 열 수 있어요." onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="field field--wide">무엇을 실험하나요
          <div className="choice-grid" role="radiogroup" aria-label="실험 종류">
            {([['survey', '설문형 공개 실험(추천)', '링크로 누구나 참여 · 할인/포인트 그룹 동시 비교 · 하루 3분 · 약 15분'], ['discount', '할인 실험', '임박 상품 할인(폐기 최소·이익 유지로 매일 계산)'], ['points', '포인트 실험', '임박 상품 포인트 적립(같은 규칙으로 매일 계산)'],
              ['parallel', '동시 비교', '한 실험 안에서 그룹 A 할인 · 그룹 B 포인트']] as const).map(([value, title, text]) => (
              <label key={value} className={'choice' + (design === value ? ' is-selected' : '')}>
                <input type="radio" name="design" value={value} checked={design === value} onChange={() => setDesign(value)} />
                <strong>{title}</strong><small>{text}</small>
              </label>
            ))}
          </div>
        </div>
        <label className="field">이름<input name="name" maxLength={60} placeholder={designDefaults[design]} /></label>
        <label className="field">종류<select name="kind" defaultValue="main"><option value="main">본 실험</option><option value="pilot">예비 실험(반응 보정용)</option></select></label>
        <label className="check field--wide"><input type="checkbox" name="activate" defaultChecked /> 참가자 화면에 공개(기간이 열리기 전에도 목록에 보여요)</label>
        {error && <div className="field--wide"><Banner tone="error"><p>{error}</p></Banner></div>}
        <div className="dialog-actions field--wide"><button type="button" className="btn btn-text" onClick={onClose}>취소</button><button className="btn btn-primary">만들기</button></div>
      </form>
    </Modal>
  );
}

type Confirm = { title: string; body: string; action: (reason: string) => Promise<unknown>; label: string; withReason?: boolean; danger?: boolean; success?: string };

const when = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const duration = (minutes: number) => minutes >= 1440 && minutes % 1440 === 0 ? `${minutes / 1440}일`
  : minutes >= 60 ? `${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${Math.round(minutes % 60)}분` : ''}` : `${Math.round(minutes)}분`;

/** 인스타·카카오톡 등에 붙일 참여 링크(로그인 없이 바로 이 실험 소개로 들어감) */
function ShareLink({ id }: { id: number }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/?e=${id}`;
  return (
    <span className="share-link">
      <code className="code">{link.replace(/^https?:\/\//, '')}</code>
      <button type="button" className="btn btn-outline btn-small" onClick={() => void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}>{copied ? '복사됨' : '복사'}</button>
    </span>
  );
}

function SoloLifecycle({ detail, onConfirm, onActivate, onSchedule }: { detail: Detail; onConfirm: (confirm: Confirm) => void; onActivate: () => void; onSchedule: () => void }) {
  const { experiment, participants, schedule, soloCounts, config } = detail;
  const base = `/api/operator/experiments/${experiment.id}`;
  const stage = experiment.status === 'setup' ? 0 : experiment.status === 'completed' ? 2 : 1;
  const counts = soloCounts ?? { joined: 0, running: 0, intermission: 0, completed: 0 };
  return (
    <section className="card lifecycle" aria-label="실험 진행">
      <div className="lifecycle-main">
        <ol className="stepper lifecycle-steps">
          {['준비', '참여 기간', '완료'].map((label, index) => (
            <li key={label} className={index < stage ? 'is-done' : index === stage ? 'is-current' : undefined} aria-current={index === stage ? 'step' : undefined}>
              <span className="step-dot">{index < stage ? <Check aria-hidden="true" /> : index + 1}</span><span>{label}</span>
            </li>
          ))}
        </ol>
        <div className="lifecycle-actions">
          {experiment.status !== 'completed' && <button type="button" className="btn btn-outline" onClick={onActivate} aria-pressed={detail.active}><MonitorPlay /> {detail.active ? '공개 중' : '참가자에게 공개'}</button>}
          {experiment.status !== 'completed' && <button type="button" className="btn btn-outline" onClick={onSchedule}><Clock /> {experiment.status === 'running' ? '기간 조정' : schedule ? '기간' : '기간 예약'}</button>}
          {experiment.status !== 'completed' && <button type="button" className="btn btn-outline" title="운영자 계정으로 참가자 화면을 열어 봅니다. 테스트 기록은 결과에서 빠져요."
            onClick={() => { const tab = window.open('about:blank', '_blank'); void api('POST', `${base}/preview`, {}).then(() => { if (tab) tab.location.href = '/'; }).catch(error => { tab?.close(); alert(error instanceof Error ? error.message : '열지 못했어요.'); }); }}>
            <ExternalLink /> 참가자 화면 테스트</button>}
          {experiment.status === 'running' && <button type="button" className="btn btn-danger" onClick={() => onConfirm({
            title: '참여 기간 닫기', label: '닫기', withReason: true, danger: true,
            body: '지금 기간을 닫습니다. 진행 중인 참가자는 그날까지 기록되고 더는 장을 볼 수 없어요. 되돌릴 수 없어요.',
            action: reason => api('POST', `${base}/end`, { reason }),
          })}><Square /> 닫기</button>}
          {experiment.status === 'setup' && <button type="button" className="btn btn-primary" onClick={() => onConfirm({
            title: '참여 기간 열기', label: '열기',
            body: '설정을 고정하고 지금부터 참가자가 각자 시작할 수 있게 합니다. 기간 중에도 새 참가자를 받아요.',
            action: () => api('POST', `${base}/start`, {}),
          })}><Play /> 지금 열기</button>}
        </div>
      </div>
      <dl className="lifecycle-facts">
        <div><dt>설계</dt><dd>{designName[config.design ?? 'crossover']}{(config.design ?? 'crossover') !== 'crossover' && <span className="muted">· {periodsOf(config)}기간</span>}</dd></div>
        <div><dt>진행 방식</dt><dd>개인 진행 <span className="muted">· 하루 기본 {config.dayMinutes ?? 5}분</span></dd></div>
        <div><dt>등록</dt><dd>{participants.length}명</dd></div>
        {experiment.status !== 'setup' && <>
          <div><dt>진행 중</dt><dd>{counts.running + counts.intermission}명</dd></div>
          <div><dt>완료</dt><dd>{counts.completed}명</dd></div>
        </>}
        <div><dt>공유 링크</dt><dd><ShareLink id={experiment.id} /></dd></div>
        {schedule && <div><dt>{experiment.status === 'setup' ? '기간' : '마감'}</dt><dd>{experiment.status === 'setup' ? `${when.format(new Date(schedule.startAt))} ~ ` : ''}{when.format(new Date(schedule.endAt))}</dd></div>}
      </dl>
      {schedule?.error && <Banner tone="error"><p>예약한 시각에 진행하지 못했어요: {schedule.error}</p></Banner>}
    </section>
  );
}

function Lifecycle({ detail, onConfirm, onActivate, onSchedule }: { detail: Detail; onConfirm: (confirm: Confirm) => void; onActivate: () => void; onSchedule: () => void }) {
  if (detail.config.mode === 'solo') return <SoloLifecycle detail={detail} onConfirm={onConfirm} onActivate={onActivate} onSchedule={onSchedule} />;
  const { experiment, config, marts, participants, schedule } = detail;
  const base = `/api/operator/experiments/${experiment.id}`;
  const unassigned = participants.filter(participant => !participant.mart_id).length;
  const lastDay = experiment.day >= config.daysPerPeriod;
  const periods = periodsOf(config);
  const steps = [
    { label: '모집' },
    { label: '1기간', detail: experiment.period === 1 && experiment.status === 'running' ? `${experiment.day}/${config.daysPerPeriod}일` : undefined },
    { label: '전환' },
    { label: '2기간', detail: experiment.period === 2 && experiment.status === 'running' ? `${experiment.day}/${config.daysPerPeriod}일` : undefined },
    { label: '완료' },
  ].filter((_, index) => periods === 2 || index === 0 || index === 1 || index === 4);
  const fullStage = experiment.status === 'setup' ? 0 : experiment.status === 'intermission' ? 2 : experiment.status === 'completed' ? 4 : experiment.period === 1 ? 1 : 3;
  const stage = periods === 2 ? fullStage : [0, 1, 1, 1, 2][fullStage];
  const date = experiment.period > 0 ? dateLabel(virtual(experiment.start_date, experiment.period, experiment.day, config.daysPerPeriod)) : '';
  const live = experiment.status === 'running' || experiment.status === 'intermission';

  let primary: { label: string; Icon: LucideIcon; confirm: Confirm; disabled?: string } | undefined;
  if (experiment.status === 'setup') {
    primary = {
      label: '지금 시작', Icon: Play, disabled: participants.length >= marts.length ? undefined : `참가자가 ${marts.length}명 이상 필요해요`, confirm: {
        title: '실험 시작', label: '시작',
        body: `참가자 ${participants.length}명을 등록 순서대로 마트에 번갈아 배정하고, 재고를 인원에 맞춘 뒤 1기간 1일차를 엽니다. 시작하면 설정이 고정되고 더는 참가자를 받지 않아요.`,
        action: () => api('POST', `${base}/start`, {}),
      },
    };
  } else if (experiment.status === 'running') {
    primary = {
      label: lastDay ? (periods === 1 ? '마감' : `${experiment.period}기간 마감`) : '다음 날', Icon: SkipForward, confirm: {
        title: lastDay ? `${experiment.period}기간 마감` : '다음 날로', label: lastDay ? '마감' : '넘기기',
        body: `오늘 영업을 마감합니다. 장바구니는 비우고 오늘까지인 상품은 폐기로 기록해요.${lastDay ? ' 마지막 날이라 기간이 끝나요.' : ''}`,
        action: () => api('POST', `${base}/advance`, {}),
      },
    };
  } else if (experiment.status === 'intermission') {
    primary = {
      label: '2기간 시작', Icon: CalendarClock, confirm: {
        title: '2기간 시작', label: '시작',
        body: '재고, 예산, 포인트를 초기화하고 혜택 방식을 바꿔 1일차를 엽니다.',
        action: () => api('POST', `${base}/next-period`, {}),
      },
    };
  }

  return (
    <section className="card lifecycle" aria-label="실험 진행">
      <div className="lifecycle-main">
        <ol className="stepper lifecycle-steps">
          {steps.map((step, index) => (
            <li key={step.label} className={index < stage ? 'is-done' : index === stage ? 'is-current' : undefined} aria-current={index === stage ? 'step' : undefined}>
              <span className="step-dot">{index < stage ? <Check aria-hidden="true" /> : index + 1}</span>
              <span>{step.label}{step.detail && <small> {step.detail}</small>}</span>
            </li>
          ))}
        </ol>
        <div className="lifecycle-actions">
          {experiment.status !== 'completed' && <button type="button" className="btn btn-outline" onClick={onActivate} aria-pressed={detail.active}><MonitorPlay /> {detail.active ? '공개 중' : '참가자에게 공개'}</button>}
          {(experiment.status === 'setup' || schedule) && experiment.status !== 'completed' && <button type="button" className="btn btn-outline" onClick={onSchedule}><Clock /> {schedule ? '일정' : '일정 예약'}</button>}
          {live && <button type="button" className="btn btn-danger" onClick={() => onConfirm({
            title: '실험 종료', label: '종료', withReason: true, danger: true,
            body: '지금 실험을 끝냅니다. 영업 중이면 오늘 영업을 마감하고 남은 재고를 닫아요. 되돌릴 수 없어요.',
            action: reason => api('POST', `${base}/end`, { reason }),
          })}><Square /> 종료</button>}
          {primary && <button type="button" className="btn btn-primary" disabled={!!primary.disabled} title={primary.disabled} onClick={() => onConfirm(primary!.confirm)}><primary.Icon /> {primary.label}</button>}
        </div>
      </div>
      <dl className="lifecycle-facts">
        {experiment.period > 0 ? <>
          <div><dt>가상 날짜</dt><dd>{date} {experiment.day_open ? <span className="status status--ok"><span className="dot" aria-hidden="true" />영업 중</span> : <span className="muted">마감</span>}</dd></div>
          {marts.map(mart => <div key={mart.id}><dt>{mart.name}</dt><dd>{policyLabel[policyFor(mart.sequence, experiment.period)]}</dd></div>)}
        </> : <>
          <div><dt>참가자</dt><dd>{participants.length}명{unassigned > 0 && participants.length > unassigned ? <span className="muted"> (미배정 {unassigned})</span> : null}</dd></div>
          {marts.map(mart => <div key={mart.id}><dt>{mart.name}</dt><dd>{sequenceLabel(mart.sequence, periodsOf(config))}</dd></div>)}
        </>}
        {schedule && <div><dt>자동 진행</dt><dd>{when.format(new Date(schedule.startAt))} ~ {when.format(new Date(schedule.endAt))} <span className="muted">· 하루 {duration(schedule.minutesPerDay ?? 0)}</span></dd></div>}
        {schedule?.nextAt && live && <div><dt>다음 전환</dt><dd>{when.format(new Date(schedule.nextAt))}</dd></div>}
      </dl>
      {schedule?.error && <Banner tone="error"><p>예약한 시각에 진행하지 못했어요: {schedule.error}</p></Banner>}
    </section>
  );
}

function toLocalInput(date: Date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

function SoloScheduleModal({ detail, onClose, onDone }: { detail: Detail; onClose: () => void; onDone: (message: string) => void }) {
  const base = `/api/operator/experiments/${detail.experiment.id}`;
  const running = detail.experiment.status === 'running';
  const nextHour = new Date(Math.ceil(Date.now() / 3600_000) * 3600_000);
  const [start, setStart] = useState(toLocalInput(detail.schedule ? new Date(detail.schedule.startAt) : running ? new Date(detail.experiment.started_at ?? Date.now()) : nextHour));
  const [end, setEnd] = useState(toLocalInput(detail.schedule ? new Date(detail.schedule.endAt) : new Date((running ? Date.now() : nextHour.getTime()) + 7 * 86_400_000)));
  const [error, setError] = useState('');
  const shift = (ms: number) => setEnd(toLocalInput(new Date(new Date(end).getTime() + ms)));
  const hours = (new Date(end).getTime() - Math.max(Date.now(), new Date(start).getTime())) / 3600_000;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api('PUT', `${base}/schedule`, { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() });
      onDone(running ? '마감 시각을 바꿨어요.' : '기간을 예약했어요.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '저장하지 못했어요.');
    }
  }
  async function cancel() {
    try {
      await api('DELETE', `${base}/schedule`, {});
      onDone('예약을 취소했어요.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '취소하지 못했어요.');
    }
  }
  return (
    <Modal title={running ? '참여 기간 조정' : '참여 기간'} detail={running ? '마감 시각을 늘리거나 줄일 수 있어요. 마감되면 진행 중인 참가자도 멈춰요.' : '시작 시각에 기간이 열리고 마감 시각에 닫혀요. 그 사이 참가자는 각자 원하는 속도로 진행해요.'} onClose={onClose}>
      <form className="form-grid" onSubmit={save}>
        <label className="field">시작<input type="datetime-local" value={start} onChange={event => setStart(event.target.value)} required disabled={running} /></label>
        <label className="field">마감<input type="datetime-local" value={end} onChange={event => setEnd(event.target.value)} required /></label>
        <div className="field field--wide">빠르게 조정
          <div className="button-row">
            {([[-86_400_000, '−1일'], [-3_600_000, '−1시간'], [3_600_000, '+1시간'], [86_400_000, '+1일'], [7 * 86_400_000, '+7일']] as const).map(([ms, label]) => (
              <button key={label} type="button" className="btn btn-outline btn-small" onClick={() => shift(ms)}>{label}</button>
            ))}
          </div>
        </div>
        <p className="field--wide muted">{hours > 0 ? `${running ? '지금부터 ' : ''}마감까지 ${duration(Math.round(hours * 60))}` : '마감은 시작과 지금보다 뒤여야 해요.'}</p>
        {error && <div className="field--wide"><Banner tone="error"><p>{error}</p></Banner></div>}
        <div className="dialog-actions field--wide">
          {detail.schedule && !running && <button type="button" className="btn btn-danger" onClick={() => void cancel()}>예약 취소</button>}
          <span className="appbar-spacer" />
          <button type="button" className="btn btn-text" onClick={onClose}>닫기</button>
          <button className="btn btn-primary">{running ? '마감 변경' : '저장'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ScheduleModal(props: { detail: Detail; onClose: () => void; onDone: (message: string) => void }) {
  return props.detail.config.mode === 'solo' ? <SoloScheduleModal {...props} /> : <SharedScheduleModal {...props} />;
}

function SharedScheduleModal({ detail, onClose, onDone }: { detail: Detail; onClose: () => void; onDone: (message: string) => void }) {
  const base = `/api/operator/experiments/${detail.experiment.id}`;
  const days = detail.config.daysPerPeriod * 2;
  const editable = detail.experiment.status === 'setup';
  const nextHour = new Date(Math.ceil(Date.now() / 3600_000) * 3600_000);
  const [start, setStart] = useState(toLocalInput(detail.schedule ? new Date(detail.schedule.startAt) : nextHour));
  const [end, setEnd] = useState(toLocalInput(detail.schedule ? new Date(detail.schedule.endAt) : new Date(nextHour.getTime() + days * 86_400_000)));
  const [error, setError] = useState('');
  const minutes = (new Date(end).getTime() - new Date(start).getTime()) / 60_000 / days;
  const preset = (perDayMinutes: number) => setEnd(toLocalInput(new Date(new Date(start).getTime() + perDayMinutes * days * 60_000)));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api('PUT', `${base}/schedule`, { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() });
      onDone('일정을 예약했어요.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '저장하지 못했어요.');
    }
  }
  async function cancel() {
    try {
      await api('DELETE', `${base}/schedule`, {});
      onDone('일정을 취소했어요. 이제 직접 진행합니다.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '취소하지 못했어요.');
    }
  }

  return (
    <Modal title="자동 진행 일정" detail={`시작 시각에 자동으로 시작하고, 기간을 가상일 ${days}일로 똑같이 나눠 하루씩 넘깁니다.`} onClose={onClose}>
      <form className="form-grid" onSubmit={save}>
        <label className="field">시작<input type="datetime-local" value={start} onChange={event => setStart(event.target.value)} required disabled={!editable} /></label>
        <label className="field">종료<input type="datetime-local" value={end} onChange={event => setEnd(event.target.value)} required disabled={!editable} /></label>
        {editable && <div className="field field--wide">가상일 하루 길이
          <div className="button-row">
            {[[60, '1시간'], [360, '6시간'], [720, '12시간'], [1440, '1일']].map(([value, label]) => (
              <button key={value} type="button" className={'btn btn-outline btn-small' + (Math.abs(minutes - (value as number)) < 0.5 ? ' is-selected' : '')} onClick={() => preset(value as number)}>{label}</button>
            ))}
          </div>
        </div>}
        <p className="field--wide muted">{Number.isFinite(minutes) && minutes > 0 ? `가상일 하루 = ${duration(minutes)}. 1기간 ${detail.config.daysPerPeriod}일이 끝나면 바로 2기간이 열려요.` : '종료가 시작보다 뒤여야 해요.'}</p>
        {!editable && <p className="field--wide muted">실험이 시작되어 시각은 바꿀 수 없어요. 일정을 취소하면 직접 진행합니다.</p>}
        {error && <div className="field--wide"><Banner tone="error"><p>{error}</p></Banner></div>}
        <div className="dialog-actions field--wide">
          {detail.schedule && <button type="button" className="btn btn-danger" onClick={() => void cancel()}>일정 취소</button>}
          <span className="appbar-spacer" />
          <button type="button" className="btn btn-text" onClick={onClose}>닫기</button>
          {editable && <button className="btn btn-primary">예약</button>}
        </div>
      </form>
    </Modal>
  );
}

export default function OperatorApp() {
  const [loggedIn, setLoggedIn] = useState<boolean>();
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [selected, setSelected] = useState<number>();
  const [detail, setDetail] = useState<Detail>();
  const [tab, setTab] = useState<Tab>(() => location.hash === '#campus' ? 'campus' : 'dashboard');
  const [navOpen, setNavOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [tick, setTick] = useState(0);
  const timer = useRef<number>();
  function navigateTab(next: Tab) {
    setTab(next);
    setNavOpen(false);
    if (next === 'campus' || location.hash === '#campus') {
      history.replaceState(null, '', location.pathname + location.search + (next === 'campus' ? '#campus' : ''));
    }
  }

  const notify = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 4000);
  }, []);

  const loadList = useCallback(async () => {
    const list = await api<ExperimentSummary[]>('GET', '/api/operator/experiments');
    setExperiments(list);
    setSelected(current => current ?? list.find(item => item.active)?.id ?? list[0]?.id);
  }, []);

  const loadDetail = useCallback(async () => {
    if (!selected) return;
    try {
      setDetail(await api<Detail>('GET', `/api/operator/experiments/${selected}`));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setLoggedIn(false);
      else notify(error instanceof Error ? error.message : '불러오지 못했어요.');
    }
  }, [selected, notify]);

  useEffect(() => {
    void api<{ loggedIn: boolean }>('GET', '/api/operator/session').then(result => setLoggedIn(result.loggedIn)).catch(() => setLoggedIn(false));
  }, []);
  useEffect(() => { if (loggedIn) void loadList(); }, [loggedIn, loadList]);
  useEffect(() => { void loadDetail(); }, [loadDetail, tick]);
  useEffect(() => {
    if (!loggedIn || !selected) return;
    let pending: number | undefined;
    const bump = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(() => setTick(value => value + 1), 400);
    };
    const close = openStream(`/api/stream?role=operator&experiment=${selected}`, { day: bump, activity: bump, stock: bump });
    return () => { close(); window.clearTimeout(pending); };
  }, [loggedIn, selected]);

  async function act(work: () => Promise<unknown>, done?: string) {
    try {
      await work();
      if (done) notify(done);
      await loadList();
      setTick(value => value + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : '요청을 처리하지 못했어요.');
    }
  }

  if (loggedIn === undefined) return <main className="login-screen"><p className="loading" role="status">불러오는 중…</p></main>;
  if (!loggedIn) return <Login onDone={() => setLoggedIn(true)} />;

  const current = allItems.find(item => item.id === tab)!;
  const summary = experiments.find(item => item.id === selected);

  return (
    <div className={'console' + (navOpen ? ' console--nav-open' : '')}>
      <a href="#main" className="skip-link">본문으로 건너뛰기</a>
      <header className="appbar">
        <div className="appbar-inner">
          <button type="button" className="icon-btn nav-toggle" aria-label="탐색 메뉴" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}><Menu /></button>
          <span className="brand"><span className="brand-mark"><Leaf size={18} aria-hidden="true" /></span><span className="brand-name">Wasteoff<span>실험 콘솔</span></span></span>
          <button type="button" className="picker" onClick={() => setPicking(true)} aria-haspopup="dialog">
            <FlaskConical aria-hidden="true" />
            <span className="picker-name">{summary ? summary.name : '실험 선택'}</span>
            {summary && <span className={'chip chip--small ' + (summary.status === 'running' ? 'chip--success' : summary.status === 'intermission' ? 'chip--warning' : summary.status === 'completed' ? 'chip--primary' : '')}>{statusLabel[summary.status]}</span>}
            <ChevronDown aria-hidden="true" />
          </button>
          <span className="appbar-spacer" />
          <div className="appbar-actions">
            <a className="btn btn-text appbar-link" href="/" target="_blank" rel="noreferrer">참가자 화면 <ExternalLink /></a>
            <ThemeToggle />
            <span className="account-chip"><span className="avatar" aria-hidden="true">운</span><span>운영자</span></span>
            <button type="button" className="icon-btn" aria-label="로그아웃" title="로그아웃" onClick={() => void api('POST', '/api/operator/logout', {}).then(() => setLoggedIn(false))}><LogOut /></button>
          </div>
        </div>
      </header>

      <div className="console-body">
        <nav className="sidenav" aria-label="콘솔 메뉴">
          {sections.map(section => (
            <div className="sidenav-section" key={section.label}>
              <p className="sidenav-label">{section.label}</p>
              <ul>
                {section.items.map(({ id, label, Icon }) => (
                  <li key={id}>
                    <button type="button" className={'sidenav-item' + (tab === id ? ' is-active' : '')} aria-current={tab === id ? 'page' : undefined}
                      onClick={() => navigateTab(id)}>
                      <Icon aria-hidden="true" />{label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        {navOpen && <button type="button" className="sidenav-scrim" aria-label="메뉴 닫기" onClick={() => setNavOpen(false)} />}

        <main className="console-main" id="main">
          {detail && tab !== 'campus' && <Lifecycle detail={detail} onConfirm={next => { setReason(''); setConfirm(next); }}
            onSchedule={() => setScheduling(true)}
            onActivate={() => void act(() => api('POST', `/api/operator/experiments/${detail.experiment.id}/activate`, { listed: !detail.active }),
              detail.active ? '참가자 목록에서 내렸어요. 이미 참여한 사람은 계속 볼 수 있어요.' : '참가자 목록에 공개했어요.')} />}
          <div className="page-head-row">
            <div className="page-head">
              <h1>{current.label}</h1>
              <p>{current.description}</p>
            </div>
            {tab === 'dashboard' && <div className="button-row">
              {detail && <button className="btn btn-outline" type="button" onClick={() => navigateTab('results')}>
                <BarChart3 size={17} aria-hidden="true" /> 점주 손익·발표
              </button>}
              <button className="btn btn-outline" type="button" onClick={() => navigateTab('campus')}>
                <Map size={17} aria-hidden="true" /> 죽전캠퍼스 체험
              </button>
            </div>}
          </div>
          {!detail && tab !== 'sources' && tab !== 'campus' && <p className="loading" role="status">{experiments.length ? '불러오는 중…' : '실험이 없어요. 앱 바의 실험 선택에서 새 실험을 만들어 주세요.'}</p>}
          {detail && selected && <>
            {tab === 'dashboard' && <DashboardPanel id={selected} tick={tick} />}
            {tab === 'settings' && <SettingsPanel detail={detail} onSaved={message => { notify(message); setTick(value => value + 1); }} onError={notify} />}
            {tab === 'participants' && <ParticipantsPanel detail={detail} onChanged={message => { notify(message); setTick(value => value + 1); }} onError={notify} />}
            {tab === 'plans' && <PointPlansPanel id={selected} detail={detail} tick={tick} />}
            {tab === 'results' && <ResultsPanel id={selected} tick={tick} />}
            {tab === 'logs' && <LogPanel id={selected} tick={tick} />}
            {tab === 'calibration' && <CalibrationPanel experiments={experiments} detail={detail} onError={notify} onChanged={message => { notify(message); setTick(value => value + 1); }} />}
          </>}
          {tab === 'sources' && <SourcesPanel />}
          {tab === 'campus' && <Suspense fallback={<p className="loading" role="status">캠퍼스를 불러오는 중…</p>}><CampusTourPanel /></Suspense>}
          
        </main>
      </div>

      {picking && <ExperimentPicker experiments={experiments} selected={selected}
        onSelect={id => { setSelected(id); setDetail(undefined); setPicking(false); }}
        onCreate={() => { setPicking(false); setCreating(true); }} onClose={() => setPicking(false)} />}
      {creating && <NewExperiment onClose={() => setCreating(false)} onCreated={id => { setCreating(false); setSelected(id); setDetail(undefined); void act(async () => undefined, '새 실험을 만들었어요.'); }} />}
      {scheduling && detail && <ScheduleModal detail={detail} onClose={() => setScheduling(false)} onDone={message => { setScheduling(false); void act(async () => undefined, message); }} />}
      {confirm && <Modal title={confirm.title} onClose={() => setConfirm(undefined)}>
        <p className="dialog-text">{confirm.body}</p>
        {confirm.withReason && <label className="field">종료 사유(기록에 남아요)<input value={reason} maxLength={300} onChange={event => setReason(event.target.value)} placeholder="예: 계획한 일정 완료, 기술 문제" /></label>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-text" onClick={() => setConfirm(undefined)}>취소</button>
          <button type="button" className={'btn ' + (confirm.danger ? 'btn-danger' : 'btn-primary')} disabled={confirm.withReason && !reason.trim()}
            onClick={() => { const action = confirm.action; const text = reason.trim(); setConfirm(undefined); void act(() => action(text), confirm.success ?? confirm.title + ' 완료'); }}>{confirm.label}</button>
        </div>
      </Modal>}
      <div className={'snackbar' + (notice ? ' snackbar--shown' : '')} role="status" aria-live="polite">{notice}</div>
    </div>
  );
}

function virtual(start: string, period: number, day: number, days: number) {
  const date = new Date(start + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + (period - 1) * days + day - 1);
  return date.toISOString().slice(0, 10);
}
