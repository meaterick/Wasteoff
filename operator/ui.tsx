import { useEffect, useId, useRef, type ReactNode } from 'react';
import { CircleAlert, Info, Search, TriangleAlert, X, type LucideIcon } from 'lucide-react';

export const fmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
export const won = (value: number | null | undefined) => value === null || value === undefined ? '—' : fmt.format(Math.round(value)) + '원';
export const pts = (value: number | null | undefined) => value === null || value === undefined ? '—' : fmt.format(Math.round(value)) + 'P';
export const pct = (value: number | null | undefined, digits = 1) => value === null || value === undefined || !Number.isFinite(value) ? '—' : (value * 100).toFixed(digits) + '%';
export const num = (value: number | null | undefined, digits = 1) => value === null || value === undefined || !Number.isFinite(value) ? '—' : Number(value.toFixed(digits)).toLocaleString('ko-KR');

export function formatProfit(value: number | null | undefined, difference = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const amount = Math.round(Math.abs(value));
  if (!amount) return difference ? '차이 없음' : '0원';
  if (difference) return `${won(amount)} ${value < 0 ? '감소' : '증가'}`;
  return `${value < 0 ? '손실' : '이익'} ${won(amount)}`;
}

export function formatUnit(value: number | null | undefined, unit: string, signed = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = signed && value > 0 ? '+' : '';
  if (unit === 'won') return sign + won(value);
  if (unit === 'points') return sign + pts(value);
  if (unit === 'rate') return sign + (value * 100).toFixed(1) + (signed ? '%p' : '%');
  if (unit === 'units') return sign + num(value) + '개';
  return sign + num(value);
}

export const policyLabel = { discount: '할인', points: '포인트' } as const;
export const statusLabel = { setup: '설정 중', running: '진행 중', intermission: '기간 전환 대기', completed: '완료' } as const;

export function Card({ title, sub, icon: Icon, actions, children, flush = false, className = '' }: {
  title: string; sub?: ReactNode; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string;
}) {
  const id = useId();
  return (
    <section className={'card ' + className} aria-labelledby={id}>
      <div className="card-header">
        {Icon && <Icon size={20} aria-hidden="true" />}
        <div className="card-title"><h2 id={id}>{title}</h2>{sub && <p className="card-sub">{sub}</p>}</div>
        {actions && <div className="card-actions">{actions}</div>}
      </div>
      {flush ? children : <div className="card-body">{children}</div>}
    </section>
  );
}

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'error' | 'success'; children: ReactNode }) {
  const Icon = tone === 'warning' ? TriangleAlert : tone === 'error' ? CircleAlert : Info;
  return <div className={'banner' + (tone === 'info' ? '' : ' banner--' + tone)}><Icon aria-hidden="true" /><div>{children}</div></div>;
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={tab.id === value} onClick={() => onChange(tab.id)}>{tab.label}</button>)}
    </div>
  );
}

export function StatTile({ label, value, sub, icon: Icon, progress }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon; progress?: number }) {
  return (
    <div className="stat">
      <span className="stat-label">{Icon && <Icon size={16} aria-hidden="true" />}{label}</span>
      <strong className="stat-value">{value}</strong>
      {progress !== undefined && <span className="progress" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, Math.round(progress * 100)))}%` }} /></span>}
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export function FilterField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="search-field filter-field">
      <Search aria-hidden="true" />
      <span className="sr-only">{placeholder}</span>
      <input className="input" type="search" value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
    </label>
  );
}

export function Modal({ title, detail, onClose, children, wide = false }: { title: string; detail?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={ref} className={'dialog' + (wide ? ' dialog--wide' : '')} aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="dialog-frame">
        <div className="dialog-head"><div><h2 id={id}>{title}</h2>{detail && <p>{detail}</p>}</div>
          <button type="button" className="icon-btn dialog-close" aria-label="닫기" onClick={onClose}><X /></button></div>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}

export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
