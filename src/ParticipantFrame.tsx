import { Leaf } from 'lucide-react';
import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';

export function MarketBrand() {
  return <span className="market-brand"><span><Leaf size={19} aria-hidden="true" /></span>Wasteoff</span>;
}

export function ParticipantFrame({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="participant-shell">
      <header className="participant-header">
        <MarketBrand />
        <div className="participant-header-actions"><ThemeToggle />{actions}</div>
      </header>
      <main id="main" className="participant-frame">
        <div className="participant-cover" aria-hidden="true" />
        <div className="participant-content">{children}</div>
      </main>
    </div>
  );
}
