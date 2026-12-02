// 장보기를 마친 뒤: 사후 설문 → 완료 코드와 공유
import { useState } from 'react';
import { CheckCircle2, Copy, Share2 } from 'lucide-react';
import { postQuestions } from '../shared/survey.ts';
import { api, ApiError, type ParticipantState } from './api';
import { missing, SurveyForm, type Answers } from './SurveyForm';

export function Finish({ state, onState }: { state: ParticipantState; onState: (state: ParticipantState) => void }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const survey = state.survey;
  const left = missing(postQuestions, answers);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ code: string; state: ParticipantState }>('POST', '/api/survey', { stage: 'post', answers });
      onState(result.state);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : '보내지 못했어요. 다시 시도해 주세요.');
    }
    setBusy(false);
  }

  if (survey?.code) {
    const link = `${location.origin}/?e=${state.experiment.id}`;
    return (
      <section className="card participate-card finish">
        <span className="finish-icon"><CheckCircle2 aria-hidden="true" /></span>
        <h1>참여해 주셔서 감사합니다</h1>
        <p className="muted">모든 과정을 마쳤어요. 보상이 있다면 아래 완료 코드로 확인해요.</p>
        <div className="finish-code"><small>완료 코드</small><b className="tabular">{survey.code}</b>
          <button type="button" className="btn btn-outline btn-small" onClick={() => void navigator.clipboard?.writeText(survey.code!).then(() => setCopied(true))}><Copy size={14} /> {copied ? '복사됨' : '복사'}</button></div>
        {survey.info.reward && <p className="muted">{survey.info.reward}</p>}
        <button type="button" className="btn btn-primary btn-block" onClick={() => {
          const data = { title: survey.info.title, text: '3D 가상 마트에서 장보기 실험에 참여해 보세요!', url: link };
          if (navigator.share) void navigator.share(data).catch(() => undefined);
          else void navigator.clipboard?.writeText(link).then(() => setCopied(true));
        }}><Share2 size={16} /> 친구에게 공유하기</button>
      </section>
    );
  }
  return (
    <section className="card participate-card">
      <h1>마지막으로 몇 가지만 물어볼게요</h1>
      <p className="muted">장보기를 마쳤어요. 솔직하게 답해 주세요.</p>
      <SurveyForm questions={postQuestions} answers={answers} onChange={setAnswers} />
      {error && <div className="banner banner--error" role="alert"><p>{error}</p></div>}
      <button type="button" className="btn btn-primary btn-block btn-large" disabled={busy || left > 0} onClick={() => void submit()}>
        {busy ? '보내는 중…' : left > 0 ? `${left}개 남았어요` : '제출하고 완료 코드 받기'}</button>
    </section>
  );
}
