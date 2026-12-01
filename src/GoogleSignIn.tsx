// 참가자·운영자 화면이 함께 쓰는 구글 로그인 버튼(Google Identity Services).
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type ParticipantState } from './api';

export type SignInResult = { role: 'operator' } | { role: 'participant'; state: ParticipantState | null };
type Config = { googleClientId: string | null; operatorsConfigured: boolean };
type Gis = { accounts: { id: {
  initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void;
  renderButton: (element: HTMLElement, options: Record<string, unknown>) => void;
} } };

let script: Promise<Gis> | undefined;
function loadGis() {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://accounts.google.com/gsi/client';
    tag.async = true;
    tag.onload = () => resolve((window as unknown as { google: Gis }).google);
    tag.onerror = () => { script = undefined; reject(new Error('구글 로그인을 불러오지 못했어요. 네트워크를 확인하고 새로고침해 주세요.')); };
    document.head.appendChild(tag);
  });
  return script;
}

export function GoogleSignIn({ as, onResult }: { as?: 'operator'; onResult: (result: SignInResult) => void }) {
  const [config, setConfig] = useState<Config>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const target = useRef<HTMLDivElement>(null);
  const done = useRef(onResult);
  done.current = onResult;

  useEffect(() => {
    api<Config>('GET', '/api/config').then(setConfig).catch(() => setError('서버에 연결하지 못했어요. 새로고침해 주세요.'));
  }, []);

  useEffect(() => {
    const clientId = config?.googleClientId;
    const element = target.current;
    if (!clientId || !element) return;
    let cancelled = false;
    loadGis().then(google => {
      if (cancelled) return;
      google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          setBusy(true);
          setError('');
          try {
            done.current(await api<SignInResult>('POST', '/api/login/google', { credential, ...(as ? { as } : {}) }));
          } catch (reason) {
            setError(reason instanceof ApiError ? reason.message : '로그인하지 못했어요. 다시 시도해 주세요.');
          }
          setBusy(false);
        },
      });
      const root = document.documentElement.dataset.theme;
      const dark = root === 'dark' || (!root && matchMedia('(prefers-color-scheme: dark)').matches);
      google.accounts.id.renderButton(element, {
        type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'ko',
        width: Math.min(element.clientWidth || 320, 400),
      });
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : '구글 로그인을 불러오지 못했어요.'); });
    return () => { cancelled = true; };
  }, [config?.googleClientId, as]);

  if (config && !config.googleClientId) {
    return <div className="banner banner--warning" role="status"><p>구글 로그인이 아직 설정되지 않았어요. 서버에 GOOGLE_CLIENT_ID를 넣어 주세요.</p></div>;
  }
  return (
    <>
      <div className="google-button" ref={target} aria-busy={busy || !config} />
      {busy && <p className="login-hint" role="status">확인 중…</p>}
      {config && as === 'operator' && !config.operatorsConfigured && <div className="banner banner--warning" role="status"><p>운영자 이메일이 지정되지 않았어요. 서버에 OPERATOR_EMAILS를 넣어 주세요.</p></div>}
      {error && <div className="banner banner--error" role="alert"><p>{error}</p></div>}
    </>
  );
}
