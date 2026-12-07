// 로그인 없는 참여: 링크를 열면 묻는 것 없이 바로 등록하고 장보기로 들어갑니다. 같은 기기로 다시 오면 이어서 합니다.
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, KeyRound, Store } from 'lucide-react';
import type { SurveyInfo } from '../shared/survey.ts';
import { api, ApiError, type ParticipantState } from './api';
import { ParticipantFrame } from './ParticipantFrame';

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
  // 이 기기에 운영자로 로그인돼 있으면 참가자로 자동 등록하지 않습니다(결과에 운영자가 섞이지 않게).
  const [operator, setOperator] = useState(false);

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

  async function load() {
    setError('');
    const signedIn = await api<{ loggedIn: boolean }>('GET', '/api/operator/session').then(result => result.loggedIn).catch(() => false);
    setOperator(signedIn);
    const go = auto && !signedIn;
    const id = linkedId();
    if (id) {
      api<PublicExperiment>('GET', `/api/public/experiments/${id}`).then(item => { setList([item]); if (go || closed(item)) void join(item); })
        .catch(reason => { setError(reason instanceof Error ? reason.message : '실험을 불러오지 못했어요.'); setList([]); });
    } else {
      api<PublicExperiment[]>('GET', '/api/public/experiments').then(items => {
        setList(items);
        // 참여 중이거나 열린 실험이 하나뿐이면 고르지 않고 바로 들어갑니다.
        const open = items.filter(item => !closed(item));
        const resume = items.find(item => item.joinedAs && !closed(item));
        if (!go) return;
        if (resume) void join(resume);
        else if (open.length === 1) void join(open[0]);
      }).catch(() => { setError('실험 목록을 불러오지 못했어요. 새로고침해 주세요.'); setList([]); });
    }
  }
  useEffect(() => { void load(); }, []);

  const choices = list?.filter(item => !closed(item) || item.joinedAs) ?? [];
  const waiting = list === undefined || busy;

  return (
    <ParticipantFrame actions={<a className="btn btn-text participant-operator" href="/operator"><KeyRound size={16} aria-hidden="true" /><span>운영자 로그인</span></a>}>
      <section className="participant-intro" aria-live="polite">
        <p className="participant-kicker"><Store size={16} aria-hidden="true" /> 가상 마트 장보기 실험</p>
        {waiting && !error && <><h1>Wasteoff 가상 마트</h1><p className="loading" role="status">마트로 들어가는 중…</p></>}

        {ended && <>
          <h1>{ended.survey.title || ended.name}</h1>
          <div className="banner banner--warning"><p>참여 기간이 끝났어요. 관심 가져 주셔서 감사합니다.</p></div>
        </>}

        {!waiting && !ended && !error && <>
          <h1>{operator ? '운영자로 로그인돼 있어요' : auto ? '참여할 실험을 골라 주세요' : '장보기에서 나왔어요'}</h1>
          {operator ? <p className="muted">참가자로 자동 등록하지 않았어요. 참가자 화면은 운영 화면의 '참가자 화면 테스트'로 보면 결과에 섞이지 않아요.</p>
            : !auto && <p className="muted">다시 들어가면 하던 곳부터 이어서 해요.</p>}
          {choices.length === 0 ? <p className="muted">지금 참여할 수 있는 실험이 없어요. 받은 링크로 다시 들어와 주세요.</p> : (
            <ul className="chooser-list">
              {choices.map(item => {
                const title = item.survey.title || item.name;
                const duplicate = choices.some(other => other.id !== item.id && (other.survey.title || other.name) === title);
                return <li key={item.id}><button type="button" className="chooser-item" onClick={() => void join(item)}>
                  <span className="chooser-main"><strong>{duplicate ? item.name : title}</strong><small>{item.joinedAs ? '이어서 하기' : `약 ${item.survey.minutes}분 · 시작하기`}</small></span>
                  <ArrowUpRight size={19} aria-hidden="true" />
                </button></li>;
              })}
            </ul>
          )}
        </>}

        {error && <>
          <div className="banner banner--error" role="alert"><p>{error}</p></div>
          {error.includes('다른 실험') ? <a className="btn btn-primary btn-block" href="/">참여 중인 실험으로</a>
            : <button type="button" className="btn btn-primary btn-block" onClick={() => void load()}>다시 시도</button>}
        </>}
        {operator && <a className="btn btn-primary" href="/operator">운영자 화면으로 <ArrowUpRight size={16} aria-hidden="true" /></a>}
        <p className="participant-foot">로그인 없이 참여 · 가상 예산으로 장보기</p>
      </section>
    </ParticipantFrame>
  );
}
