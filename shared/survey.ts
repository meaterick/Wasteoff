// 설문형 공개 실험의 동의·사전/사후 설문 문항. 화면과 서버 검증이 같은 정의를 씁니다.
// 문항을 바꾸면 결과 CSV의 열도 함께 바뀝니다(문항 id가 열 이름).

export type Question =
  | { id: string; type: 'choice'; label: string; options: string[]; required?: boolean }
  | { id: string; type: 'scale'; label: string; min: number; max: number; left: string; right: string; required?: boolean }
  | { id: string; type: 'text'; label: string; required?: boolean; maxLength?: number };

export type Stage = 'pre' | 'post';

export const preQuestions: Question[] = [
  { id: 'age', type: 'choice', label: '나이대', options: ['14–19세', '20–24세', '25–29세', '30대', '40대', '50대 이상'], required: true },
  { id: 'gender', type: 'choice', label: '성별', options: ['여성', '남성', '응답하지 않음'], required: true },
  { id: 'household', type: 'choice', label: '함께 사는 사람 수(본인 포함)', options: ['1명', '2명', '3명', '4명 이상'], required: true },
  { id: 'shopping', type: 'choice', label: '마트·편의점에서 식료품을 사는 빈도', options: ['거의 매일', '주 2–3회', '주 1회', '월 2–3회', '거의 안 함'], required: true },
  { id: 'nearExpiryExperience', type: 'scale', label: '유통기한이 임박해 할인하는 상품을 사 본 적이 많다', min: 1, max: 5, left: '전혀 아니다', right: '매우 그렇다', required: true },
  { id: 'pointsApp', type: 'choice', label: '마트·편의점 포인트나 멤버십 적립을 쓰나요?', options: ['자주 쓴다', '가끔 쓴다', '거의 안 쓴다', '없다'], required: true },
];

/** 조작 확인(manipulation check) 정답은 참가자의 혜택 방식으로 채점합니다. */
export const manipulationOptions = ['임박 상품 할인', '임박 상품 포인트 적립', '혜택이 없었다', '잘 모르겠다'] as const;

export const postQuestions: Question[] = [
  { id: 'manipulation', type: 'choice', label: '이번 장보기에서 유통기한 임박 상품에는 어떤 혜택이 있었나요?', options: [...manipulationOptions], required: true },
  { id: 'attractiveness', type: 'scale', label: '임박 상품 혜택이 매력적이었다', min: 1, max: 7, left: '전혀 아니다', right: '매우 그렇다', required: true },
  { id: 'influence', type: 'scale', label: '혜택 때문에 임박 상품을 골랐다', min: 1, max: 7, left: '전혀 아니다', right: '매우 그렇다', required: true },
  { id: 'attention', type: 'scale', label: '응답 확인 문항입니다. 이 문항에는 3을 골라 주세요', min: 1, max: 7, left: '1', right: '7', required: true },
  { id: 'intention', type: 'scale', label: '실제 마트에서 이런 혜택이 있으면 임박 상품을 더 살 것 같다', min: 1, max: 7, left: '전혀 아니다', right: '매우 그렇다', required: true },
  { id: 'wasteConcern', type: 'scale', label: '장을 볼 때 음식물 쓰레기(폐기)를 줄이는 것을 생각했다', min: 1, max: 7, left: '전혀 아니다', right: '매우 그렇다', required: true },
  { id: 'preferred', type: 'choice', label: '같은 금액이라면 어느 쪽을 더 좋아하나요?', options: ['즉시 할인', '포인트 적립', '상관없다'], required: true },
  { id: 'comment', type: 'text', label: '하고 싶은 말이 있으면 적어 주세요(선택)', maxLength: 500 },
];

export const questionsFor = (stage: Stage) => (stage === 'pre' ? preQuestions : postQuestions);

/** 응답을 검증하고 정리합니다. 잘못되면 오류 문구를 돌려줍니다. */
export function cleanAnswers(stage: Stage, raw: Record<string, unknown>): { answers: Record<string, string | number>; error?: string } {
  const answers: Record<string, string | number> = {};
  for (const question of questionsFor(stage)) {
    const value = raw[question.id];
    const empty = value === undefined || value === null || value === '';
    if (empty) {
      if (question.required) return { answers, error: `'${question.label}'에 답해 주세요.` };
      continue;
    }
    if (question.type === 'choice') {
      if (typeof value !== 'string' || !question.options.includes(value)) return { answers, error: `'${question.label}' 답이 올바르지 않아요.` };
      answers[question.id] = value;
    } else if (question.type === 'scale') {
      const number = Number(value);
      if (!Number.isInteger(number) || number < question.min || number > question.max) return { answers, error: `'${question.label}' 답이 올바르지 않아요.` };
      answers[question.id] = number;
    } else {
      answers[question.id] = String(value).slice(0, question.maxLength ?? 500);
    }
  }
  return { answers };
}

/** 공개 실험 안내(운영자가 실험 설정에서 바꿈) */
export type SurveyInfo = {
  title: string;
  description: string;
  contact: string;
  minutes: number;
  reward: string;
};

export const defaultSurveyInfo: SurveyInfo = {
  title: '가상 마트 장보기 실험',
  description: '가상 예산으로 3D 마트에서 일주일 치 장을 보는 연구 참여입니다. 유통기한이 임박한 상품의 혜택 방식이 구매에 어떤 영향을 주는지 알아봅니다.',
  contact: '',
  minutes: 12,
  reward: '',
};
