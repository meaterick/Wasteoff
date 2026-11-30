// 화면 테마(시스템 설정 / 라이트 / 다크). 선택은 이 브라우저에만 저장하는 편의 기능이라, 저장이 막혀도 시스템 설정으로 동작합니다.
export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'wasteoff-theme';

export function readTheme(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // 저장할 수 없으면 이번 화면에만 적용합니다.
  }
}
