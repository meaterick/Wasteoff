import { useState, type FormEvent } from 'react';
import { Leaf, ShieldCheck } from 'lucide-react';
import { api, ApiError, type ParticipantState } from './api';
import { ThemeToggle } from './ThemeToggle';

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
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card login-card" aria-labelledby="login-title">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        <h1 id="login-title">Wasteoff 가상 마트</h1>
        <p className="muted">가상 예산으로 7일씩 두 번 장을 보는 연구 실험이에요. 실제 결제는 일어나지 않아요.</p>
        <form onSubmit={submit}>
          <label className="field">참가자 코드<input name="code" autoComplete="username" required maxLength={12} placeholder="예: P01" autoCapitalize="characters" readOnly={busy} /></label>
          <label className="field">PIN<input name="pin" type="password" inputMode="numeric" autoComplete="current-password" required maxLength={8} readOnly={busy} /></label>
          {error && <div className="banner banner--error" role="alert"><p>{error}</p></div>}
          <button className="btn btn-primary btn-block btn-large" type="submit" disabled={busy}>{busy ? '확인 중…' : '실험 입장'}</button>
        </form>
        <p className="login-foot"><ShieldCheck size={16} aria-hidden="true" /> 코드와 PIN은 실험 운영자에게 받으세요. 이름 등 개인정보는 입력하지 않아요.</p>
      </section>
    </main>
  );
}
