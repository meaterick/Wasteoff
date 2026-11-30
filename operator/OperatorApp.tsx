import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity, BarChart3, BookOpen, Calculator, CalendarClock, FlaskConical, KeyRound, Leaf, ListTree, LogOut, Play, Plus, Settings2,
  Shuffle, SkipForward, Users,
} from 'lucide-react';
import { policyFor } from '../shared/pricing.ts';
import { api, ApiError, dateLabel, openStream } from '../src/api';
import { CalibrationPanel } from './panels/Calibration';
import { DashboardPanel } from './panels/Dashboard';
import { LogPanel } from './panels/Logs';
import { ParticipantsPanel } from './panels/Participants';
import { PointPlansPanel } from './panels/PointPlans';
import { ResultsPanel } from './panels/Results';
import { SettingsPanel } from './panels/Settings';
import { SourcesPanel } from './panels/Sources';
import type { Detail, ExperimentSummary } from './types';
import { Modal, policyLabel, statusLabel } from './ui';

const tabs = [
  { id: 'dashboard', label: '현황', Icon: Activity },
  { id: 'settings', label: '설정', Icon: Settings2 },
  { id: 'participants', label: '참가자·그룹', Icon: Users },
  { id: 'plans', label: '포인트 추천 근거', Icon: Calculator },
  { id: 'results', label: '결과 비교', Icon: BarChart3 },
  { id: 'logs', label: '기록', Icon: ListTree },
  { id: 'sources', label: '데이터 출처', Icon: BookOpen },
  { id: 'calibration', label: '예비 보정', Icon: FlaskConical },
] as const;
type Tab = (typeof tabs)[number]['id'];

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
      <section className="login-card" aria-labelledby="operator-login">
        <span className="logo-tile logo-tile--large"><Leaf size={26} aria-hidden="true" /></span>
        <h1 id="operator-login">점주·운영자</h1>
        <p>실험 서버를 처음 실행할 때 콘솔에 표시된 비밀번호, 또는 OPERATOR_PASSWORD 환경변수 값을 입력하세요.</p>
        <form onSubmit={submit}>
          <label>운영자 비밀번호<input name="password" type="password" autoComplete="current-password" required readOnly={busy} /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="button button-primary button-wide" disabled={busy}><KeyRound size={17} aria-hidden="true" /> {busy ? '확인 중…' : '로그인'}</button>
        </form>
      </section>
    </main>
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
    <Modal title="새 실험 만들기" onClose={onClose}>
      <form className="op-form" onSubmit={submit}>
        <p className="op-hint">예시 데이터(소비자원 가격의 상품 18종, 할인표, 미션, 마트 A·B)로 만들고, 시작 전까지 모든 설정을 바꿀 수 있어요.</p>
        <label>이름<input name="name" maxLength={60} placeholder="예: 2026 겨울 본 실험" /></label>
        <label>종류<select name="kind" defaultValue="main"><option value="main">본 실험</option><option value="pilot">예비 실험(반응 보정용)</option></select></label>
        <label>참가자 수<input name="participants" type="number" min={2} max={500} defaultValue={16} /></label>
        <label className="op-check"><input type="checkbox" name="activate" defaultChecked /> 참가자 로그인 대상으로 지정</label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="button button-primary"><Plus size={16} /> 만들기</button>
      </form>
    </Modal>
  );
}

type Confirm = { title: string; body: string; action: (reason: string) => Promise<unknown>; label: string; withReason?: boolean };

export default function OperatorApp() {
  const [loggedIn, setLoggedIn] = useState<boolean>();
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [selected, setSelected] = useState<number>();
  const [detail, setDetail] = useState<Detail>();
  const [tab, setTab] = useState<Tab>('dashboard');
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

  if (loggedIn === undefined) return <main className="login-screen"><p className="loading-copy" role="status">불러오는 중…</p></main>;
  if (!loggedIn) return <Login onDone={() => setLoggedIn(true)} />;

  const experiment = detail?.experiment;
  const base = selected ? `/api/operator/experiments/${selected}` : '';
  const unassigned = detail?.participants.filter(participant => !participant.mart_id).length ?? 0;

  return (
    <>
      <a href="#main" className="skip-link">본문으로 건너뛰기</a>
      <header className="masthead">
        <div className="shell masthead-inner op-masthead">
          <span className="wordmark"><span className="logo-tile"><Leaf size={21} aria-hidden="true" /></span><span>Wasteoff<span>.</span></span><small className="op-role">점주·운영자</small></span>
          <label className="op-select">실험
            <select value={selected ?? ''} onChange={event => { setSelected(Number(event.target.value)); setDetail(undefined); }}>
              {experiments.map(item => <option key={item.id} value={item.id}>#{item.id} {item.name} · {item.kind === 'pilot' ? '예비' : '본'} · {statusLabel[item.status]}{item.active ? ' · 참가자 접속 중' : ''}</option>)}
            </select>
          </label>
          <div className="masthead-account">
            <button type="button" className="button button-secondary" onClick={() => setCreating(true)}><Plus size={16} /> 새 실험</button>
            <button type="button" className="icon-button" aria-label="로그아웃" title="로그아웃" onClick={() => void api('POST', '/api/operator/logout', {}).then(() => setLoggedIn(false))}><LogOut size={17} /></button>
          </div>
        </div>
      </header>

      <main className="shell main op-main" id="main">
        {experiment && detail && (
          <section className="op-status" aria-label="실험 진행">
            <div className="op-status-text">
              <h1>{experiment.name}</h1>
              <p>
                <span className={'op-badge op-badge--' + experiment.status}>{statusLabel[experiment.status]}</span>
                {experiment.period > 0 && <> {experiment.period}기간 {experiment.day}/{detail.config.daysPerPeriod}일차 · {dateLabel(virtual(experiment.start_date, experiment.period, experiment.day, detail.config.daysPerPeriod))}{experiment.day_open ? ' · 영업 중' : ' · 마감'}</>}
                {experiment.period > 0 && <> · {detail.marts.map(mart => `${mart.name} ${policyLabel[policyFor(mart.sequence, experiment.period)]}`).join(', ')}</>}
              </p>
              {experiment.config_hash && <p className="op-hash">설정 고정 해시 {experiment.config_hash.slice(0, 16)}…</p>}
            </div>
            <div className="op-controls">
              {!detail.active && <button type="button" className="button button-secondary" onClick={() => void act(() => api('POST', `${base}/activate`, {}), '참가자가 이 실험으로 로그인해요.')}>참가자 접속 실험으로 지정</button>}
              {experiment.status === 'setup' && <>
                <button type="button" className="button button-secondary" onClick={() => setConfirm({
                  title: '참가자 무작위 배정', label: '배정하기',
                  body: `참가자 ${detail.participants.length}명을 무작위로 섞어 ${detail.marts.map(mart => `${mart.name}(${mart.sequence === 'DP' ? '할인→포인트' : '포인트→할인'})`).join('와 ')}에 번갈아 배정하고, 마트 안에서 미션 유형도 번갈아 배정해요. 시드는 기록에 남아요.`,
                  action: () => api('POST', `${base}/assign`, {}),
                })}><Shuffle size={16} /> 무작위 배정</button>
                <button type="button" className="button button-primary" disabled={unassigned > 0 || !detail.participants.length} title={unassigned ? '먼저 무작위 배정을 실행하세요' : undefined} onClick={() => setConfirm({
                  title: '실험 시작', label: '시작하고 설정 고정',
                  body: '시작하면 상품·가격·원가·폐기비·재고·입고 일정·할인표·포인트 상한·지급 예산·반응 모수·예산·미션·배정이 고정되고 해시로 기록돼요. 1기간 1일차가 바로 열려요.',
                  action: () => api('POST', `${base}/start`, {}),
                })}><Play size={16} /> 실험 시작</button>
              </>}
              {experiment.status === 'running' && <button type="button" className="button button-primary" onClick={() => setConfirm({
                title: experiment.day >= detail.config.daysPerPeriod ? `${experiment.period}기간 마감` : '다음 가상일로',
                label: experiment.day >= detail.config.daysPerPeriod ? '마감하기' : '다음 날 열기',
                body: `오늘 영업을 마감해요: 담겨 있던 장바구니는 비우고, 오늘까지인 로트는 폐기로 기록해요.${experiment.day >= detail.config.daysPerPeriod ? ' 마지막 날이라 기간을 끝내요.' : ' 이어서 다음 날 입고를 받고 할인표 또는 포인트 적립률을 다시 계산해요.'}`,
                action: () => api('POST', `${base}/advance`, {}),
              })}><SkipForward size={16} /> {experiment.day >= detail.config.daysPerPeriod ? '기간 마감' : '다음 날로'}</button>}
              {(experiment.status === 'running' || experiment.status === 'intermission') && <button type="button" className="button button-secondary" onClick={() => { setReason(''); setConfirm({
                title: '실험 종료', label: '종료하기', withReason: true,
                body: '지금 실험을 끝내요. 영업 중이면 오늘 영업을 마감(장바구니 비우기, 오늘까지인 로트 폐기)하고 남은 재고를 기말 재고로 닫아요. 끝나지 않은 기간은 결과에 "진행 중 집계"로 표시돼요. 되돌릴 수 없어요.',
                action: text => api('POST', `${base}/end`, { reason: text }),
              }); }}>실험 종료</button>}
              {experiment.status === 'intermission' && <button type="button" className="button button-primary" onClick={() => setConfirm({
                title: '2기간 시작', label: '2기간 시작',
                body: '두 마트의 재고·예산·포인트를 기간 시작 조건으로 초기화하고, 혜택 방식을 바꿔 1일차를 열어요.',
                action: () => api('POST', `${base}/next-period`, {}),
              })}><CalendarClock size={16} /> 2기간 시작</button>}
            </div>
          </section>
        )}

        <nav className="op-tabs" aria-label="운영 메뉴">
          {tabs.map(({ id, label, Icon }) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}><Icon size={16} aria-hidden="true" /> {label}</button>
          ))}
        </nav>

        {!detail && tab !== 'sources' && <p className="loading-copy" role="status">{experiments.length ? '불러오는 중…' : '실험이 없어요. 새 실험을 만들어 주세요.'}</p>}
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
        <footer className="footer"><span>WASTEOFF 실험 운영</span><span>설정·구매·적립·사용·폐기는 해시로 이어진 기록에 남아요</span></footer>
      </main>

      {creating && <NewExperiment onClose={() => setCreating(false)} onCreated={id => { setCreating(false); setSelected(id); void act(async () => undefined, '새 실험을 만들었어요.'); }} />}
      {confirm && <Modal title={confirm.title} onClose={() => setConfirm(undefined)}>
        <div className="op-form">
          <p className="op-hint">{confirm.body}</p>
          {confirm.withReason && <label>종료 사유(기록에 남아요)<input value={reason} maxLength={300} onChange={event => setReason(event.target.value)} placeholder="예: 계획한 일정 완료, 기술 문제" /></label>}
          <div className="op-row-actions">
            <button type="button" className="button button-secondary" onClick={() => setConfirm(undefined)}>취소</button>
            <button type="button" className="button button-primary" disabled={confirm.withReason && !reason.trim()}
              onClick={() => { const action = confirm.action; const text = reason.trim(); setConfirm(undefined); void act(() => action(text), confirm.title + ' 완료'); }}>{confirm.label}</button>
          </div>
        </div>
      </Modal>}
      <span className={'notice' + (notice ? ' notice--shown' : '')} role="status">{notice}</span>
    </>
  );
}

function virtual(start: string, period: number, day: number, days: number) {
  const date = new Date(start + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + (period - 1) * days + day - 1);
  return date.toISOString().slice(0, 10);
}
