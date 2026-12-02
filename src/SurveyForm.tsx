// 설문 문항 렌더러(사전·사후 공통). 보기형은 버튼, 척도형은 숫자 버튼, 서술형은 입력칸.
import type { Question } from '../shared/survey.ts';

export type Answers = Record<string, string | number>;

export function SurveyForm({ questions, answers, onChange }: { questions: Question[]; answers: Answers; onChange: (next: Answers) => void }) {
  const set = (id: string, value: string | number) => onChange({ ...answers, [id]: value });
  return (
    <div className="survey">
      {questions.map((question, index) => (
        <fieldset key={question.id} className="survey-q">
          <legend><span className="survey-num">{index + 1}</span>{question.label}{!question.required && <small> (선택)</small>}</legend>
          {question.type === 'choice' && <div className="survey-choices">
            {question.options.map(option => (
              <label key={option} className={'survey-choice' + (answers[question.id] === option ? ' is-on' : '')}>
                <input type="radio" name={question.id} value={option} checked={answers[question.id] === option} onChange={() => set(question.id, option)} />{option}
              </label>
            ))}
          </div>}
          {question.type === 'scale' && <div className="survey-scale">
            <div className="survey-scale-row" role="radiogroup" aria-label={question.label}>
              {Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i).map(value => (
                <label key={value} className={'survey-point' + (answers[question.id] === value ? ' is-on' : '')}>
                  <input type="radio" name={question.id} value={value} checked={answers[question.id] === value} onChange={() => set(question.id, value)} />{value}
                </label>
              ))}
            </div>
            <div className="survey-ends"><span>{question.left}</span><span>{question.right}</span></div>
          </div>}
          {question.type === 'text' && <textarea className="input" rows={3} maxLength={question.maxLength ?? 500} value={String(answers[question.id] ?? '')} onChange={event => set(question.id, event.target.value)} />}
        </fieldset>
      ))}
    </div>
  );
}

export const missing = (questions: Question[], answers: Answers) =>
  questions.filter(question => question.required && (answers[question.id] === undefined || answers[question.id] === '')).length;
