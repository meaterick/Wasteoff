import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity, BarChart3, BookOpen, Calculator, CalendarClock, Check, ChevronDown, ExternalLink, FlaskConical, Leaf, ListTree, LogOut, Menu,
  MonitorPlay, Play, Plus, Settings2, Shuffle, SkipForward, Square, Users, type LucideIcon,
} from 'lucide-react';
import { policyFor } from '../shared/pricing.ts';
import { api, ApiError, dateLabel, openStream } from '../src/api';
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

type Tab = 'dashboard' | 'participants' | 'plans' | 'settings' | 'results' | 'logs' | 'sources' | 'calibration';
const sections: { label: string; items: { id: Tab; label: string; Icon: LucideIcon; description: string }[] }[] = [
  {
    label: '운영',
    items: [
      { id: 'dashboard', label: '현황', Icon: Activity, description: '마트별 방문·결제·장바구니·재고를 실시간으로 봐요.' },
      { id: 'participants', label: '참가자·그룹', Icon: Users, description: '참가자 코드·PIN, 그룹과 마트 배정을 관리해요.' },
      { id: 'plans', label: '포인트 추천 근거', Icon: Calculator, description: '매 가상일 시작에 계산한 로트별 후보 적립률과 선택 이유예요.' },
    ],
  },
  { label: '구성', items: [{ id: 'settings', label: '실험 설정', Icon: Settings2, description: '상품·가격·원가·폐기비·재고·입고·할인표·포인트·예산·미션. 시작하면 고정돼요.' }] },
  {
    label: '분석',
    items: [
      { id: 'results', label: '결과 비교', Icon: BarChart3, description: '정책별·마트·그룹·기간 단위 결과와 교차설계 추정, CSV 내보내기.' },
      { id: 'logs', label: '실험 기록', Icon: ListTree, description: '설정 변경·구매·적립·사용·폐기를 해시로 이은 기록이에요.' },
    ],
  },
  {
    label: '참고',
    items: [
      { id: 'sources', label: '데이터 출처', Icon: BookOpen, description: '원문으로 확인한 자료의 제공 항목·접근·라이선스와 가정값이에요.' },
      { id: 'calibration', label: '예비 실험 보정', Icon: FlaskConical, description: '예비 실험 기록으로 할인·포인트 반응을 따로 추정해요.' },
    ],
  },
];
const allItems = sections.flatMap(section => section.items);

function Login({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('POST', '/api/operator/login', { password: String(new FormData(event.currentTarget).get('password') ?? '') });
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '로그인하지 못했어요.');
      setBusy(false);
    }
  }
  return (
    <main className="login-screen" id="main">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card login-card" aria-labelledby="operator-login">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        <h1 id="operator-login">Wasteoff 실험 콘솔</h1>
        <p className="muted">실험 서버를 처음 실행할 때 콘솔에 표시된 비밀번호, 또는 OPERATOR_PASSWORD 환경변수 값을 입력하세요.</p>
        <form onSubmit={submit}>
          <label className="field">운영자 비밀번호<input name="password" type="password" autoComplete="current-password" required readOnly={busy} /></label>
          {error && <Banner tone="error"><p>{error}</p></Banner>}
          <button className="btn btn-primary btn-block btn-large" disabled={busy}>{busy ? '확인 중…' : '로그인'}</button>
        </form>
      </section>
    </main>
  );
}

function ExperimentPicker({ experiments, selected, onSelect, onCreate, onClose }: {
  experiments: ExperimentSummary[]; selected?: number; onSelect: (id: number) => void; onCreate: () => void; onClose: () => void;
}) {
  return (
    <Modal title="실험 선택" detail="콘솔에서 볼 실험을 고르세요. 참가자는 '참가자 접속' 표시가 있는 실험으로 로그인해요." onClose={onClose} wide>
      <div className="dialog-actions dialog-actions--start"><button type="button" className="btn btn-outline" onClick={onCreate}><Plus /> 새 실험</button></div>
      <div className="table-wrap card">
        <table className="table table--dense">
          <thead><tr><th scope="col">이름</th><th scope="col">ID</th><th scope="col">종류</th><th scope="col">상태</th><th scope="col" className="num">참가자</th><th scope="col">생성</th></tr></thead>
          <tbody>
            {experiments.map(item => (
              <tr key={item.id} className={item.id === selected ? 'row--selected' : undefined}>
                <th scope="row"><button type="button" className="link-button" onClick={() => onSelect(item.id)}>{item.name}</button>
                  {item.active && <span className="chip chip--success chip--small">참가자 접속</span>}</th>
                <td className="tabular">#{item.id}</td>
                <td>{item.kind === 'pilot' ? '예비 실험' : '본 실험'}</td>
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

function NewExperiment({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ id: number }>('POST', '/api/operator/experiments', {
        name: String(form.get('name') ?? ''), kind: form.get('kind'), participants: Number(form.get('participants')), activate: form.get('activate') === 'on',
      });
      onCreated(result.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '만들지 못했어요.');
    }
  }
  return (
    <Modal title="새 실험" detail="예시 데이터(소비자원 가격의 상품 18종, 할인표, 미션, 마트 A·B)로 만들고, 시작 전까지 모든 설정을 바꿀 수 있어요." onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field">이름<input name="name" maxLength={60} placeholder="예: 2026 겨울 본 실험" /></label>
        <label className="field">종류<select name="kind" defaultValue="main"><option value="main">본 실험</option><option value="pilot">예비 실험(반응 보정용)</option></select></label>
        <label className="field">참가자 수<input name="participants" type="number" min={2} max={500} defaultValue={16} /></label>
        <label className="check"><input type="checkbox" name="activate" defaultChecked /> 참가자 로그인 대상으로 지정</label>
        {error && <Banner tone="error"><p>{error}</p></Banner>}
        <div className="dialog-actions"><button type="button" className="btn btn-text" onClick={onClose}>취소</button><button className="btn btn-primary">만들기</button></div>
      </form>
    </Modal>
  );
}

type Confirm = { title: string; body: string; action: (reason: string) => Promise<unknown>; label: string; withReason?: boolean; danger?: boolean };

function Lifecycle({ detail, onConfirm, onActivate }: { detail: Detail; onConfirm: (confirm: Confirm) => void; onActivate: () => void }) {
  const { experiment, config, marts, participants } = detail;
  const base = `/api/operator/experiments/${experiment.id}`;
  const unassigned = participants.filter(participant => !participant.mart_id).length;
  const lastDay = experiment.day >= config.daysPerPeriod;
  const stage = experiment.status === 'setup' ? 0 : experiment.status === 'intermission' ? 2 : experiment.status === 'completed' ? 4 : experiment.period === 1 ? 1 : 3;
  const steps = [
    { label: '설정·배정' },
    { label: '1기간', detail: experiment.period === 1 && experiment.status === 'running' ? `${experiment.day}/${config.daysPerPeriod}일차` : undefined },
    { label: '기간 전환' },
    { label: '2기간', detail: experiment.period === 2 && experiment.status === 'running' ? `${experiment.day}/${config.daysPerPeriod}일차` : undefined },
    { label: '완료' },
  ];
  const date = experiment.period > 0 ? dateLabel(virtual(experiment.start_date, experiment.period, experiment.day, config.daysPerPeriod)) : '';

  let primary: { label: string; Icon: LucideIcon; confirm: Confirm; disabled?: string } | undefined;
  if (experiment.status === 'setup' && unassigned > 0) {
    primary = {
      label: '무작위 배정', Icon: Shuffle, confirm: {
        title: '참가자 무작위 배정', label: '배정하기',
        body: `참가자 ${participants.length}명을 무작위로 섞어 ${marts.map(mart => `${mart.name}(${mart.sequence === 'DP' ? '할인→포인트' : '포인트→할인'})`).join('와 ')}에 번갈아 배정하고, 마트 안에서 미션 유형도 번갈아 배정해요. 시드는 기록에 남아요.`,
        action: () => api('POST', `${base}/assign`, {}),
      },
    };
  } else if (experiment.status === 'setup') {
    primary = {
      label: '실험 시작', Icon: Play, disabled: participants.length ? undefined : '참가자가 없어요', confirm: {
        title: '실험 시작', label: '시작하고 설정 고정',
        body: '시작하면 상품·가격·원가·폐기비·재고·입고 일정·할인표·포인트 상한·지급 예산·반응 모수·예산·미션·배정이 고정되고 해시로 기록돼요. 1기간 1일차가 바로 열려요.',
        action: () => api('POST', `${base}/start`, {}),
      },
    };
  } else if (experiment.status === 'running') {
    primary = {
      label: lastDay ? `${experiment.period}기간 마감` : '다음 날로', Icon: SkipForward, confirm: {
        title: lastDay ? `${experiment.period}기간 마감` : '다음 가상일로', label: lastDay ? '마감하기' : '다음 날 열기',
        body: `오늘 영업을 마감해요. 담겨 있던 장바구니는 비우고, 오늘까지인 로트는 폐기로 기록해요.${lastDay ? ' 마지막 날이라 기간을 끝내요.' : ' 이어서 다음 날 입고를 받고 할인표 또는 포인트 적립률을 다시 계산해요.'}`,
        action: () => api('POST', `${base}/advance`, {}),
      },
    };
  } else if (experiment.status === 'intermission') {
    primary = {
      label: '2기간 시작', Icon: CalendarClock, confirm: {
        title: '2기간 시작', label: '2기간 시작',
        body: '두 마트의 재고·예산·포인트를 기간 시작 조건으로 초기화하고, 혜택 방식을 바꿔 1일차를 열어요.',
        action: () => api('POST', `${base}/next-period`, {}),
      },
    };
  }

  return (
    <section className="card lifecycle" aria-label="실험 진행 단계">
      <div className="lifecycle-main">
        <ol className="stepper lifecycle-steps">
          {steps.map((step, index) => (
            <li key={step.label} className={index < stage ? 'is-done' : index === stage ? 'is-current' : undefined} aria-current={index === stage ? 'step' : undefined}>
              <span className="step-dot">{index < stage ? <Check aria-hidden="true" /> : index + 1}</span>
              <span>{step.label}{step.detail && <small> · {step.detail}</small>}</span>
            </li>
          ))}
        </ol>
        <div className="lifecycle-actions">
          {!detail.active && <button type="button" className="btn btn-outline" onClick={onActivate}><MonitorPlay /> 참가자 접속 실험으로</button>}
          {(experiment.status === 'running' || experiment.status === 'intermission') && <button type="button" className="btn btn-danger" onClick={() => onConfirm({
            title: '실험 종료', label: '종료하기', withReason: true, danger: true,
            body: '지금 실험을 끝내요. 영업 중이면 오늘 영업을 마감(장바구니 비우기, 오늘까지인 로트 폐기)하고 남은 재고를 기말 재고로 닫아요. 끝나지 않은 기간은 결과에 "진행 중 집계"로 표시돼요. 되돌릴 수 없어요.',
            action: reason => api('POST', `${base}/end`, { reason }),
          })}><Square /> 실험 종료</button>}
          {primary && <button type="button" className="btn btn-primary" disabled={!!primary.disabled} title={primary.disabled} onClick={() => onConfirm(primary!.confirm)}><primary.Icon /> {primary.label}</button>}
        </div>
      </div>
      <p className="lifecycle-meta">
        {experiment.period > 0
          ? <>{date} · {experiment.day_open ? <span className="status status--ok"><span className="dot" aria-hidden="true" /> 영업 중</span> : '영업 마감'} · {marts.map(mart => `${mart.name} ${policyLabel[policyFor(mart.sequence, experiment.period)]}`).join(' · ')}</>
          : <>참가자 {participants.length}명 · 미배정 {unassigned}명 · {marts.map(mart => `${mart.name}(그룹 ${mart.group_code}) ${mart.sequence === 'DP' ? '할인→포인트' : '포인트→할인'}`).join(' · ')}</>}
        {experiment.config_hash && <span className="hash">설정 해시 {experiment.config_hash.slice(0, 12)}…</span>}
      </p>
    </section>
  );
}

export default function OperatorApp() {
  const [loggedIn, setLoggedIn] = useState<boolean>();
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [selected, setSelected] = useState<number>();
  const [detail, setDetail] = useState<Detail>();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [navOpen, setNavOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [tick, setTick] = useState(0);
  const timer = useRef<number>();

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
                      onClick={() => { setTab(id); setNavOpen(false); }}>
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
          {detail && <Lifecycle detail={detail} onConfirm={next => { setReason(''); setConfirm(next); }}
            onActivate={() => void act(() => api('POST', `/api/operator/experiments/${detail.experiment.id}/activate`, {}), '참가자가 이 실험으로 로그인해요.')} />}
          <div className="page-head">
            <h1>{current.label}</h1>
            <p>{current.description}</p>
          </div>
          {!detail && tab !== 'sources' && <p className="loading" role="status">{experiments.length ? '불러오는 중…' : '실험이 없어요. 앱 바의 실험 선택에서 새 실험을 만들어 주세요.'}</p>}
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
          <footer className="console-footer"><span>Wasteoff 실험 콘솔</span><span>설정·구매·적립·사용·폐기는 해시로 이어진 기록에 남아요</span></footer>
        </main>
      </div>

      {picking && <ExperimentPicker experiments={experiments} selected={selected}
        onSelect={id => { setSelected(id); setDetail(undefined); setPicking(false); }}
        onCreate={() => { setPicking(false); setCreating(true); }} onClose={() => setPicking(false)} />}
      {creating && <NewExperiment onClose={() => setCreating(false)} onCreated={id => { setCreating(false); setSelected(id); setDetail(undefined); void act(async () => undefined, '새 실험을 만들었어요.'); }} />}
      {confirm && <Modal title={confirm.title} onClose={() => setConfirm(undefined)}>
        <p className="dialog-text">{confirm.body}</p>
        {confirm.withReason && <label className="field">종료 사유(기록에 남아요)<input value={reason} maxLength={300} onChange={event => setReason(event.target.value)} placeholder="예: 계획한 일정 완료, 기술 문제" /></label>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-text" onClick={() => setConfirm(undefined)}>취소</button>
          <button type="button" className={'btn ' + (confirm.danger ? 'btn-danger' : 'btn-primary')} disabled={confirm.withReason && !reason.trim()}
            onClick={() => { const action = confirm.action; const text = reason.trim(); setConfirm(undefined); void act(() => action(text), confirm.title + ' 완료'); }}>{confirm.label}</button>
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
