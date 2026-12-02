// 로그인 없는 참여: 실험 소개 → 동의 → 사전 설문 → 참여. 같은 기기로 다시 오면 '이어서 하기'.
import { useEffect, useState } from 'react';
import { Clock3, Leaf, ShieldCheck } from 'lucide-react';
import { preQuestions, type SurveyInfo } from '../shared/survey.ts';
import { api, ApiError, type ParticipantState } from './api';
import { missing, SurveyForm, type Answers } from './SurveyForm';
import { ThemeToggle } from './ThemeToggle';

export type PublicExperiment = {
  id: number; name: string; status: string; design: string; mode: string; periods: number; daysPerPeriod: number; dayMinutes: number;
  startAt: string | null; endAt: string | null; joinedAs: string | null; survey: SurveyInfo;
};

const when = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });

function linkedId() {
  const value = Number(new URLSearchParams(location.search).get('e'));
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function Participate({ onJoined }: { onJoined: (state: ParticipantState) => void }) {
  const [list, setList] = useState<PublicExperiment[]>();
  const [chosen, setChosen] = useState<PublicExperiment>();
  const [step, setStep] = useState<'intro' | 'consent' | 'pre'>('intro');
  const [consent, setConsent] = useState(false);
  const [age14, setAge14] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = linkedId();
    if (id) {
      api<PublicExperiment>('GET', `/api/public/experiments/${id}`).then(item => { setChosen(item); setList([item]); })
        .catch(reason => { setError(reason instanceof Error ? reason.message : '실험을 불러오지 못했어요.'); setList([]); });
    } else {
      api<PublicExperiment[]>('GET', '/api/public/experiments').then(items => { setList(items); if (items.length === 1) setChosen(items[0]); })
        .catch(() => { setError('실험 목록을 불러오지 못했어요. 새로고침해 주세요.'); setList([]); });
    }
  }, []);

  async function join(body: Record<string, unknown>) {
    if (!chosen || busy) return;
    setBusy(true);
    setError('');
    try {
      onJoined(await api<ParticipantState>('POST', '/api/join', { experimentId: chosen.id, ...body }));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : '참여하지 못했어요. 다시 시도해 주세요.');
      setBusy(false);
    }
  }

  const info = chosen?.survey;
  const closed = chosen && (chosen.status === 'completed' || (chosen.endAt && Date.parse(chosen.endAt) < Date.now()));
  const notYet = chosen && chosen.status === 'setup' && chosen.startAt && Date.parse(chosen.startAt) > Date.now();

  return (
    <main className="participate" id="main">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card participate-card" aria-live="polite">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        {list === undefined && <p className="loading" role="status">불러오는 중…</p>}

        {list && !chosen && <>
          <h1>참여할 실험</h1>
          {list.length === 0 ? <p className="muted">지금 참여할 수 있는 실험이 없어요. 받은 링크로 다시 들어와 주세요.</p> : (
            <ul className="chooser-list">
              {list.map(item => <li key={item.id}><button type="button" className="chooser-item" onClick={() => setChosen(item)}>
                <span className="chooser-main"><strong>{item.survey.title || item.name}</strong><small>약 {item.survey.minutes}분{item.joinedAs ? ' · 참여 중' : ''}</small></span>
              </button></li>)}
            </ul>
          )}
        </>}

        {chosen && info && step === 'intro' && <>
          <h1>{info.title || chosen.name}</h1>
          <p className="participate-lead">{info.description}</p>
          <ul className="participate-facts">
            <li><Clock3 size={16} aria-hidden="true" /> 약 {info.minutes}분 · 휴대폰·PC 모두 가능</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> 로그인 없음 · 이름·연락처를 묻지 않아요</li>
            {chosen.endAt && <li><Clock3 size={16} aria-hidden="true" /> 참여 마감 {when.format(new Date(chosen.endAt))}</li>}
            {info.reward && <li>🎁 {info.reward}</li>}
          </ul>
          {closed ? <div className="banner banner--warning"><p>참여 기간이 끝났어요. 관심 가져 주셔서 감사합니다.</p></div>
            : chosen.joinedAs ? <button type="button" className="btn btn-primary btn-block btn-large" disabled={busy} onClick={() => void join({})}>이어서 하기</button>
              : <button type="button" className="btn btn-primary btn-block btn-large" onClick={() => setStep('consent')}>참여하기</button>}
          {notYet && !closed && <p className="muted participate-note">{when.format(new Date(chosen.startAt!))}부터 장보기가 열려요. 지금 등록해 두면 그때 이어서 할 수 있어요.</p>}
        </>}

        {chosen && info && step === 'consent' && <>
          <h1>연구 참여 동의</h1>
          <div className="consent-text">
            <p><b>무엇을 하나요?</b> 가상 예산으로 3D 마트에서 가상 일주일 동안 장을 봅니다. 하루는 약 {chosen.dayMinutes}분이고, 빠르게 넘길 수 있어요. 앞뒤로 짧은 설문이 있어요.</p>
            <p><b>무엇을 모으나요?</b> 설문 응답, 장보기 기록(고른 상품·시간), 접속 기기 확인용 무작위 번호. 이름·연락처·이메일은 모으지 않아요.</p>
            <p><b>어디에 쓰나요?</b> 유통기한 임박 상품의 혜택 방식(할인·포인트)에 관한 연구 분석에만 쓰고, 개인을 알아볼 수 없는 통계로만 발표합니다.</p>
            <p><b>그만두고 싶으면?</b> 언제든 창을 닫으면 됩니다. 불이익은 없어요. 실제 결제는 일어나지 않아요.</p>
            {info.contact && <p><b>문의</b> {info.contact}</p>}
          </div>
          <label className="check consent-check"><input type="checkbox" checked={age14} onChange={event => setAge14(event.target.checked)} /> 만 14세 이상입니다.</label>
          <label className="check consent-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> 위 내용을 읽었고 연구 참여에 동의합니다.</label>
          <div className="participate-actions">
            <button type="button" className="btn btn-text" onClick={() => setStep('intro')}>이전</button>
            <button type="button" className="btn btn-primary btn-large" disabled={!consent || !age14} onClick={() => setStep('pre')}>다음</button>
          </div>
        </>}

        {chosen && step === 'pre' && <>
          <h1>시작 전 몇 가지만 물어볼게요</h1>
          <SurveyForm questions={preQuestions} answers={answers} onChange={setAnswers} />
          <div className="participate-actions">
            <button type="button" className="btn btn-text" onClick={() => setStep('consent')}>이전</button>
            <button type="button" className="btn btn-primary btn-large" disabled={busy || missing(preQuestions, answers) > 0}
              onClick={() => void join({ consent: true, age14: true, pre: answers })}>{busy ? '준비 중…' : missing(preQuestions, answers) > 0 ? `${missing(preQuestions, answers)}개 남았어요` : '장보기 시작'}</button>
          </div>
        </>}

        {error && <div className="banner banner--error" role="alert"><p>{error}</p></div>}
        <p className="participate-foot">Wasteoff 연구 · <a href="/operator">운영자</a></p>
      </section>
    </main>
  );
}
