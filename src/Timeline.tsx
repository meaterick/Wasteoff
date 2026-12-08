// 실험의 흐름을 한 줄 슬라이드바로 보여 줍니다: 기간마다 가상일 칸, 지금 위치가 실시간으로 흐르고, 손잡이를 앞으로 끌면 그날까지 넘깁니다.
import { useEffect, useRef, useState } from 'react';
import { Clock3, FastForward } from 'lucide-react';
import { shortDate, type ParticipantState } from './api';

function dateOf(startDate: string, period: number, day: number, daysPerPeriod: number) {
  const date = new Date(startDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + (period - 1) * daysPerPeriod + day - 1);
  return date.toISOString().slice(0, 10);
}

const clockText = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export function Timeline({ state, busy, onAction }: { state: ParticipantState; busy: boolean; onAction: (action: string, speed?: number) => Promise<void> | void }) {
  const { experiment, solo } = state;
  const periods = experiment.periods ?? 2;
  const days = experiment.daysPerPeriod;
  const total = periods * days;
  const [now, setNow] = useState(Date.now());
  const [at, setAt] = useState(Date.now());
  const [drag, setDrag] = useState<number>();
  const committing = useRef(false);
  useEffect(() => { setAt(Date.now()); }, [solo?.remainingMs, solo?.speed, experiment.day, experiment.period]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, []);

  const running = experiment.status === 'running' && !!solo?.started && solo.remainingMs !== null;
  const left = running ? Math.max(0, solo!.remainingMs! - (now - at)) : 0;
  const fraction = running ? Math.min(1, 1 - (left * solo!.speed) / solo!.dayMs) : experiment.status === 'running' ? 0 : 1;
  const index = (experiment.period - 1) * days + (experiment.day - 1);
  const position = experiment.status === 'completed' ? total : experiment.status === 'intermission' ? experiment.period * days : index + fraction;
  const shown = drag ?? position;
  const percent = (shown / total) * 100;
  const target = drag !== undefined ? Math.min(Math.floor(drag), experiment.period * days - 1) : undefined;
  const skipCount = target !== undefined ? target - index : 0;

  async function commit() {
    if (drag === undefined || committing.current) return;
    const count = skipCount;
    setDrag(undefined);
    if (count <= 0 || !solo?.started) return;
    const label = `${experiment.period}기간 ${target! % days + 1}일차`;
    if (!window.confirm(`${label}로 넘어갈까요? 그 사이 ${count}일은 장을 보지 않은 날로 기록돼요.`)) return;
    committing.current = true;
    try { for (let i = 0; i < count; i++) await onAction('skip'); } finally { committing.current = false; }
  }

  return (
    <section className="timeline" aria-label="실험 흐름">
      <div className="timeline-head">
        <strong>{periods > 1 ? `${experiment.period}기간 ` : ''}{experiment.day}일차</strong>
        <span className="timeline-date">{shortDate(dateOf(experiment.startDate, Math.max(1, experiment.period), Math.max(1, experiment.day), days))}</span>
        {state.policy && <span className="timeline-policy">{state.policy === 'discount' ? '임박 할인' : '임박 포인트'}</span>}
        {running && <span className="timeline-left tabular" aria-label={`마감까지 ${clockText(left)}`}><Clock3 size={14} aria-hidden="true" /> {clockText(left)}</span>}
        {target !== undefined && skipCount > 0 && <span className="timeline-preview">→ {target % days + 1}일차로 넘기기</span>}
      </div>
      <div className="timeline-track">
        <div className="timeline-periods" aria-hidden="true">
          {Array.from({ length: periods }, (_, p) => (
            <div key={p} className={'timeline-period' + (p + 1 === experiment.period && experiment.status !== 'completed' ? ' is-current' : '')} style={{ flex: days }}>
              {Array.from({ length: days }, (_, d) => {
                const cell = p * days + d;
                return <span key={d} className={'timeline-day' + (cell < Math.floor(position) ? ' is-past' : cell === Math.floor(position) ? ' is-today' : '')}>
                  <small>{periods > 1 && d === 0 ? `${p + 1}기간 ` : ''}{shortDate(dateOf(experiment.startDate, p + 1, d + 1, days)).replace(/\(.\)/, '')}</small>
                </span>;
              })}
            </div>
          ))}
        </div>
        <input type="range" className="timeline-range" min={0} max={total} step={0.01} value={shown}
          style={{ '--fill': `${percent}%` } as React.CSSProperties}
          aria-label="실험 진행. 앞으로 끌면 그날까지 넘겨요" aria-valuetext={`${experiment.period}기간 ${experiment.day}일차, ${Math.round(percent)}% 진행`}
          disabled={!running || busy}
          onChange={event => setDrag(Math.max(position, Number(event.target.value)))}
          onPointerUp={() => void commit()} onPointerCancel={() => setDrag(undefined)} onKeyUp={event => { if (event.key === 'Enter') void commit(); }} onBlur={() => setDrag(undefined)} />
      </div>
      {running && solo && <div className="timeline-controls">
        <div className="segmented" role="group" aria-label="시간 속도">
          {solo.speeds.map(speed => (
            <button key={speed} type="button" aria-pressed={solo.speed === speed} disabled={busy} onClick={() => void onAction('speed', speed)}>{speed}×</button>
          ))}
        </div>
        <button type="button" className="timeline-skip" disabled={busy} onClick={() => void onAction('skip')} title="다음 날로"><FastForward size={16} aria-hidden="true" /> 다음 날</button>
      </div>}
    </section>
  );
}
