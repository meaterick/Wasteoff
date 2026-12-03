// 참가자: 공개된 실험 중 하나를 골라 들어갑니다. 할인 실험과 포인트 실험에 따로 참여할 수 있어요.
import { useState } from 'react';
import { ChevronRight, Leaf, LogOut } from 'lucide-react';
import type { OpenExperiment } from './api';
import { ThemeToggle } from './ThemeToggle';

const when = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const designText: Record<string, string> = { discount: '임박 상품 할인', points: '임박 상품 포인트 적립', parallel: '할인 또는 포인트(그룹별)', crossover: '할인과 포인트를 번갈아' };

function statusOf(item: OpenExperiment) {
  const now = Date.now();
  if (item.status === 'completed' || (item.endAt && Date.parse(item.endAt) <= now)) return { label: '끝남', tone: '' };
  if (item.status === 'running') return { label: '진행 중', tone: 'chip--success' };
  if (item.startAt && Date.parse(item.startAt) > now) return { label: '열릴 예정', tone: 'chip--warning' };
  return { label: '준비 중', tone: 'chip--warning' };
}

export function ExperimentChooser({ experiments, onEnter, onLogout }: { experiments: OpenExperiment[]; onEnter: (id: number) => Promise<void>; onLogout: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number>();
  async function enter(id: number) {
    setBusy(id);
    setError('');
    try { await onEnter(id); } catch (reason) { setError(reason instanceof Error ? reason.message : '들어가지 못했어요.'); setBusy(undefined); }
  }
  return (
    <main className="login-screen" id="main">
      <div className="login-theme"><ThemeToggle /> <button type="button" className="icon-btn" aria-label="나가기" title="나가기" onClick={onLogout}><LogOut /></button></div>
      <section className="card chooser" aria-labelledby="chooser-title">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        <h1 id="chooser-title">참여할 실험을 고르세요</h1>
        <p className="muted">실험마다 기간이 따로 있고, 여러 실험에 각각 참여할 수 있어요.</p>
        {experiments.length === 0 && <p className="banner"><span>지금 참여할 수 있는 실험이 없어요. 운영자가 실험을 열면 여기에 보여요.</span></p>}
        <ul className="chooser-list">
          {experiments.map(item => {
            const status = statusOf(item);
            return (
              <li key={item.id}>
                <button type="button" className="chooser-item" disabled={busy !== undefined} onClick={() => void enter(item.id)}>
                  <span className="chooser-main">
                    <strong>{item.name}</strong>
                    <small>{designText[item.design] ?? ''} · {item.periods > 1 ? `${item.daysPerPeriod}일 × ${item.periods}기간` : `${item.daysPerPeriod}일`}</small>
                    {(item.startAt || item.endAt) && <small>{item.startAt ? when.format(new Date(item.startAt)) : ''} ~ {item.endAt ? when.format(new Date(item.endAt)) : ''}</small>}
                  </span>
                  <span className={'chip chip--small ' + status.tone}>{status.label}</span>
                  {item.joinedAs && <span className="chip chip--small chip--outline">참여 중 {item.joinedAs}</span>}
                  <ChevronRight aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        {error && <div className="banner banner--error" role="alert"><p>{error}</p></div>}
      </section>
    </main>
  );
}
