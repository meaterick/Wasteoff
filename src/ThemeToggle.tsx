import { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { applyTheme, readTheme, type ThemeChoice } from './theme';

const next: Record<ThemeChoice, ThemeChoice> = { system: 'light', light: 'dark', dark: 'system' };
const label: Record<ThemeChoice, string> = { system: '시스템 설정', light: '라이트', dark: '다크' };

export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  const Icon = choice === 'light' ? Sun : choice === 'dark' ? Moon : Monitor;
  return (
    <button type="button" className="icon-btn" title={`화면 테마: ${label[choice]} (누르면 ${label[next[choice]]})`}
      aria-label={`화면 테마 ${label[choice]}, ${label[next[choice]]}로 바꾸기`}
      onClick={() => { const value = next[choice]; applyTheme(value); setChoice(value); }}>
      <Icon />
    </button>
  );
}
