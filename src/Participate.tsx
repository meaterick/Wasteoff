// 로그인 없는 참여: 링크를 열면 묻는 것 없이 바로 등록하고 장보기로 들어갑니다. 같은 기기로 다시 오면 이어서 합니다.
import { useEffect, useRef, useState } from 'react';
import { Leaf } from 'lucide-react';
import type { SurveyInfo } from '../shared/survey.ts';
import { api, ApiError, type ParticipantState } from './api';
import { ThemeToggle } from './ThemeToggle';

export type PublicExperiment = {
  id: number; name: string; status: string; design: string; mode: string; periods: number; daysPerPeriod: number; dayMinutes: number;
  startAt: string | null; endAt: string | null; joinedAs: string | null; survey: SurveyInfo;
};

function linkedId() {
  const value = Number(new URLSearchParams(location.search).get('e'));
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

const closed = (item: PublicExperiment) => item.status === 'completed' || (!!item.endAt && Date.parse(item.endAt) < Date.now());

/** auto=false: 나가기를 누른 뒤에는 바로 다시 들어가지 않고 첫 화면(실험 고르기)을 보여 줍니다. */
export function Participate({ onJoined, auto = true }: { onJoined: (state: ParticipantState) => void; auto?: boolean }) {
  const [list, setList] = useState<PublicExperiment[]>();
  const [ended, setEnded] = useState<PublicExperiment>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const joining = useRef(false);

  async function join(item: PublicExperiment) {
    if (joining.current) return;
    if (closed(item)) { setEnded(item); return; }
    joining.current = true;
    setBusy(true);
    setError('');
    try {
      onJoined(await api<ParticipantState>('POST', '/api/join', { experimentId: item.id }));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : '참여하지 못했어요. 다시 시도해 주세요.');
      joining.current = false;
      setBusy(false);
    }
  }

  function load() {
    setError('');
    const id = linkedId();
    if (id) {
      api<PublicExperiment>('GET', `/api/public/experiments/${id}`).then(item => { setList([item]); if (auto || closed(item)) void join(item); })
        .catch(reason => { setError(reason instanceof Error ? reason.message : '실험을 불러오지 못했어요.'); setList([]); });
    } else {
      api<PublicExperiment[]>('GET', '/api/public/experiments').then(items => {
        setList(items);
        // 참여 중이거나 열린 실험이 하나뿐이면 고르지 않고 바로 들어갑니다.
        const open = items.filter(item => !closed(item));
        const resume = items.find(item => item.joinedAs && !closed(item));
        if (!auto) return;
        if (resume) void join(resume);
        else if (open.length === 1) void join(open[0]);
      }).catch(() => { setError('실험 목록을 불러오지 못했어요. 새로고침해 주세요.'); setList([]); });
    }
  }
  useEffect(load, []);

  const choices = list?.filter(item => !closed(item) || item.joinedAs) ?? [];
  const waiting = list === undefined || busy;

  return (
    <main className="participate" id="main">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card participate-card" aria-live="polite">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        {waiting && !error && <p className="loading" role="status">마트로 들어가는 중…</p>}

        {ended && <>
          <h1>{ended.survey.title || ended.name}</h1>
          <div className="banner banner--warning"><p>참여 기간이 끝났어요. 관심 가져 주셔서 감사합니다.</p></div>
        </>}

        {!waiting && !ended && !error && <>
          <h1>{auto ? '참여할 실험' : '장보기에서 나왔어요'}</h1>
          {!auto && <p className="muted">다시 들어가면 하던 곳부터 이어서 해요.</p>}
          {choices.length === 0 ? <p className="muted">지금 참여할 수 있는 실험이 없어요. 받은 링크로 다시 들어와 주세요.</p> : (
            <ul className="chooser-list">
              {choices.map(item => <li key={item.id}><button type="button" className="chooser-item" onClick={() => void join(item)}>
                <span className="chooser-main"><strong>{item.survey.title || item.name}</strong><small>{item.joinedAs ? '이어서 하기' : `약 ${item.survey.minutes}분 · 시작하기`}</small></span>
              </button></li>)}
            </ul>
          )}
        </>}

        {error && <>
          <div className="banner banner--error" role="alert"><p>{error}</p></div>
          <button type="button" className="btn btn-primary btn-block" onClick={load}>다시 시도</button>
        </>}
        <p className="participate-foot">Wasteoff 연구 · 로그인 없이 익명으로 기록돼요 · <a href="/operator">운영자</a></p>
      </section>
    </main>
  );
}
