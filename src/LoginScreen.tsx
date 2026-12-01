import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Leaf, ShieldCheck } from 'lucide-react';
import { api, ApiError, type ParticipantState } from './api';
import { ThemeToggle } from './ThemeToggle';

type GoogleIdentity = {
  accounts: { id: {
    initialize: (options: { client_id: string; callback: (response: { credential: string }) => void; ux_mode?: string }) => void;
    renderButton: (element: HTMLElement, options: Record<string, unknown>) => void;
  } };
};

let gisScript: Promise<GoogleIdentity> | undefined;
function loadGoogle() {
  gisScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve((window as unknown as { google: GoogleIdentity }).google);
    script.onerror = () => { gisScript = undefined; reject(new Error('구글 로그인을 불러오지 못했어요.')); };
    document.head.appendChild(script);
  });
  return gisScript;
}

export function LoginScreen({ onSignedIn }: { onSignedIn: (state: ParticipantState) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const googleButton = useRef<HTMLDivElement>(null);
  const signedIn = useRef(onSignedIn);
  signedIn.current = onSignedIn;

  useEffect(() => {
    api<{ googleClientId: string | null }>('GET', '/api/config').then(config => setGoogleClientId(config.googleClientId)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleButton.current) return;
    const target = googleButton.current;
    let cancelled = false;
    loadGoogle().then(google => {
      if (cancelled) return;
      google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async ({ credential }) => {
          setBusy(true);
          setError('');
          try {
            signedIn.current(await api<ParticipantState>('POST', '/api/login/google', { credential }));
          } catch (reason) {
            setError(reason instanceof ApiError ? reason.message : '구글로 로그인하지 못했어요. 다시 시도해 주세요.');
            setBusy(false);
          }
        },
      });
      const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
      google.accounts.id.renderButton(target, { type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'ko', width: Math.min(target.clientWidth || 320, 400) });
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : '구글 로그인을 불러오지 못했어요.'); });
    return () => { cancelled = true; };
  }, [googleClientId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      onSignedIn(await api<ParticipantState>('POST', '/api/login', { code: String(form.get('code') ?? ''), pin: String(form.get('pin') ?? '') }));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : '로그인하지 못했어요. 다시 시도해 주세요.');
      setBusy(false);
    }
  }

  return (
    <main className="login-screen" id="main">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card login-card" aria-labelledby="login-title">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        <h1 id="login-title">Wasteoff 가상 마트</h1>
        <p className="muted">가상 예산으로 7일씩 두 번 장을 보는 연구 실험이에요. 실제 결제는 일어나지 않아요.</p>
        {googleClientId && <>
          <div className="google-button" ref={googleButton} aria-busy={busy} />
          <p className="login-hint">처음이면 구글 계정으로 바로 참여 등록돼요. 실험이 시작된 뒤에는 이미 등록한 계정만 들어올 수 있어요.</p>
          <div className="login-divider" role="separator"><span>또는 참가자 코드로</span></div>
        </>}
        <form onSubmit={submit}>
          <label className="field">참가자 코드<input name="code" autoComplete="username" required maxLength={12} placeholder="예: P01" autoCapitalize="characters" readOnly={busy} /></label>
          <label className="field">PIN<input name="pin" type="password" inputMode="numeric" autoComplete="current-password" required maxLength={8} readOnly={busy} /></label>
          {error && <div className="banner banner--error" role="alert"><p>{error}</p></div>}
          <button className={googleClientId ? 'btn btn-outline btn-block btn-large' : 'btn btn-primary btn-block btn-large'} type="submit" disabled={busy}>{busy ? '확인 중…' : '실험 입장'}</button>
        </form>
        <p className="login-foot"><ShieldCheck size={16} aria-hidden="true" /> {googleClientId
          ? '구글 로그인 시 운영자에게는 이메일 주소만 보이고, 분석 자료(CSV)에는 들어가지 않아요.'
          : '코드와 PIN은 실험 운영자에게 받으세요. 이름 등 개인정보는 입력하지 않아요.'}</p>
      </section>
    </main>
  );
}
