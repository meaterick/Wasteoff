import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Leaf } from 'lucide-react';
import { api, ApiError, type ParticipantState } from './api';

export function LoginScreen({ onSignedIn }: { onSignedIn: (state: ParticipantState) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
      <section className="login-card" aria-labelledby="login-title">
        <span className="logo-tile logo-tile--large"><Leaf size={26} strokeWidth={2.3} aria-hidden="true" /></span>
        <h1 id="login-title">Wasteoff 가상 마트</h1>
        <p>가상 예산으로 7일씩 두 번 장을 보는 연구 실험이에요. 실제 결제는 일어나지 않아요.</p>
        <form onSubmit={submit}>
          <label>참가자 코드<input name="code" autoComplete="username" required maxLength={12} placeholder="예: P01" autoCapitalize="characters" readOnly={busy} /></label>
          <label>PIN<input name="pin" type="password" inputMode="numeric" autoComplete="current-password" required maxLength={8} readOnly={busy} /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="button button-primary button-wide" type="submit" disabled={busy}>
            <KeyRound size={17} aria-hidden="true" /> {busy ? '확인 중…' : '실험 입장'} <ArrowRight size={17} aria-hidden="true" />
          </button>
        </form>
        <p className="auth-foot">코드와 PIN은 실험 운영자에게 받으세요. 이름 등 개인정보는 입력하지 않아요.</p>
      </section>
    </main>
  );
}
