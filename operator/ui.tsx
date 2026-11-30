import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export const fmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
export const won = (value: number | null | undefined) => value === null || value === undefined ? '—' : fmt.format(Math.round(value)) + '원';
export const pts = (value: number | null | undefined) => value === null || value === undefined ? '—' : fmt.format(Math.round(value)) + 'P';
export const pct = (value: number | null | undefined, digits = 1) => value === null || value === undefined || !Number.isFinite(value) ? '—' : (value * 100).toFixed(digits) + '%';
export const num = (value: number | null | undefined, digits = 1) => value === null || value === undefined || !Number.isFinite(value) ? '—' : Number(value.toFixed(digits)).toLocaleString('ko-KR');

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

export function Card({ title, icon, actions, children, className = '' }: { title: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section className={'op-card ' + className} aria-labelledby={id}>
      <div className="op-card-title">{icon}<h2 id={id}>{title}</h2>{actions && <div className="op-card-actions">{actions}</div>}</div>
      {children}
    </section>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={ref} className="store-dialog op-modal" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="store-dialog-frame">
        <div className="dialog-title"><div><h2 id={id}>{title}</h2></div>
          <button type="button" className="icon-button dialog-dismiss" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
        {children}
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
