import { useState } from 'react';
import { FlaskConical, Play, Sigma } from 'lucide-react';
import type { ResponseParams } from '../../shared/pointsModel.ts';
import { api } from '../../src/api';
import type { Detail, ExperimentSummary } from '../types';
import { Banner, Card, num } from '../ui';

const labels: Record<keyof ResponseParams, string> = {
  discountElasticity: '할인 반응 탄력성', pointElasticity: '포인트 반응 탄력성', pointValue: '1P 체감가치', redemptionRate: '포인트 사용률',
  olderLotShare: '임박 로트 기본 점유율', priorWeightDays: '초기 가정 가중(일)', extraDemand: '미션 외 추가 구매 비율',
};

type Fit = { estimate: number; se: number | null; n: number; censored: number; atBoundary: boolean } | null;

export function CalibrationPanel({ experiments, detail, onChanged, onError }: {
  experiments: ExperimentSummary[]; detail: Detail; onChanged: (message: string) => void; onError: (message: string) => void;
}) {
  const candidates = experiments.filter(item => item.status !== 'setup');
  const [source, setSource] = useState<number | undefined>(candidates.find(item => item.kind === 'pilot')?.id ?? candidates[0]?.id);
  const [busy, setBusy] = useState(false);

  async function run() {
    if (!source) return;
    setBusy(true);
    try {
      const result = await api<{ id: number }>('POST', '/api/operator/calibrations', { sourceExperimentId: source });
      onChanged(`보정값 #${result.id}을(를) 계산했어요. 설정 탭에서 적용할 값으로 고를 수 있어요.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : '보정하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Card title="예비 실험으로 구매 반응 보정" icon={FlaskConical}
        sub="예비 실험의 로트·일별 판매량으로 할인 반응과 포인트 반응을 따로 추정해요. 초기 가정은 그대로 남고, 본 실험 설정에서 어느 값을 쓸지 고르면 시작할 때 함께 고정돼요.">
        <p className="muted">판매량 ~ 포아송(기본 판매량 × 반응 배수)의 최대우도 탄력성을 0~8 격자에서 구하고, 포인트 사용률은 마지막 날 전에 지급된 포인트 중 사용된 비율로 계산해요.</p>
        <div className="inline-form">
          <label className="field field--inline">보정에 쓸 실험
            <select value={source ?? ''} onChange={event => setSource(Number(event.target.value))}>
              {candidates.map(item => <option key={item.id} value={item.id}>#{item.id} {item.name}({item.kind === 'pilot' ? '예비' : '본'})</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-primary" disabled={!source || busy} onClick={() => void run()}><Play /> 보정 계산</button>
        </div>
        {!candidates.length && <Banner tone="warning"><p>시작한 실험이 없어요. 예비 실험을 만들어 진행한 뒤 보정하세요.</p></Banner>}
      </Card>
      {detail.calibrations.map(calibration => {
        const diagnostics = calibration.diagnostics as { initial: ResponseParams; discount: Fit; points: Fit; notes: string[]; olderLotShare: { olderUnits: number; productUnits: number }; redemption: { issuedBeforeLastDay: number; used: number } };
        return (
          <Card key={calibration.id} title={`보정값 #${calibration.id}`} icon={Sigma} flush sub={`실험 #${calibration.sourceExperimentId} · ${calibration.createdAt.slice(0, 16).replace('T', ' ')}`}>
            <div className="table-wrap">
              <table className="table table--dense">
                <thead><tr><th scope="col">모수</th><th scope="col" className="num">초기 가정</th><th scope="col" className="num">예비 실험 보정값</th><th scope="col">근거 관측</th></tr></thead>
                <tbody>
                  {(Object.keys(labels) as (keyof ResponseParams)[]).map(key => {
                    const fit = key === 'discountElasticity' ? diagnostics.discount : key === 'pointElasticity' ? diagnostics.points : undefined;
                    const evidence = fit ? `관측 ${fit.n}건, 품절 ${fit.censored}건${fit.se ? `, 표준오차 ${num(fit.se, 2)}` : ''}${fit.atBoundary ? ', 탐색 경계값' : ''}`
                      : key === 'olderLotShare' ? `${diagnostics.olderLotShare.olderUnits}/${diagnostics.olderLotShare.productUnits}개`
                        : key === 'redemptionRate' || key === 'pointValue' ? `사용 ${diagnostics.redemption.used}P / 지급 ${diagnostics.redemption.issuedBeforeLastDay}P` : '';
                    return <tr key={key}><th scope="row">{labels[key]}</th><td className="num">{num(diagnostics.initial[key], 3)}</td>
                      <td className="num">{calibration.params[key] === undefined ? <span className="muted">초기 가정 유지</span> : num(calibration.params[key], 3)}</td><td className="muted">{evidence}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
            <div className="card-body"><ul className="bullet-list">{diagnostics.notes.map((note, index) => <li key={index}>{note}</li>)}</ul></div>
          </Card>
        );
      })}
    </div>
  );
}
