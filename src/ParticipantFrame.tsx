import { Leaf } from 'lucide-react';
import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';

export function MarketBrand() {
  return <span className="market-brand"><span><Leaf size={19} aria-hidden="true" /></span>Wasteoff</span>;
}

export function ParticipantFrame({ children, actions, coverTitle, coverDetail }: {
  children: ReactNode;
  actions?: ReactNode;
  coverTitle?: ReactNode;
  coverDetail?: string;
}) {
  return (
    <div className="participant-shell">
      <header className="participant-header">
        <MarketBrand />
        <div className="participant-header-actions"><ThemeToggle />{actions}</div>
      </header>
      <main id="main" className="participant-frame">
        <div className="participant-cover">
          <div className="participant-cover-copy">
            <p>{coverTitle ?? <>가상 마트<br />장보기</>}</p>
            <span>{coverDetail ?? '가상 예산으로 일주일 장보기'}</span>
          </div>
        </div>
        <div className="participant-content">{children}</div>
      </main>
    </div>
  );
}
