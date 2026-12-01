import { Leaf, ShieldCheck } from 'lucide-react';
import type { ParticipantState } from './api';
import { GoogleSignIn } from './GoogleSignIn';
import { ThemeToggle } from './ThemeToggle';

export function LoginScreen({ onSignedIn }: { onSignedIn: (state: ParticipantState | null) => void }) {
  return (
    <main className="login-screen" id="main">
      <div className="login-theme"><ThemeToggle /></div>
      <section className="card login-card" aria-labelledby="login-title">
        <span className="brand-mark brand-mark--large"><Leaf size={24} aria-hidden="true" /></span>
        <h1 id="login-title">Wasteoff 가상 마트</h1>
        <p className="muted">가상 예산으로 7일씩 두 번 장을 보는 연구 실험이에요. 실제 결제는 일어나지 않아요.</p>
        <GoogleSignIn onResult={result => {
          if (result.role === 'operator') window.location.assign('/operator');
          else onSignedIn(result.state);
        }} />
        <p className="login-hint">처음이면 구글 계정으로 바로 참여 등록돼요. 실험이 시작된 뒤에는 이미 등록한 계정만 들어올 수 있어요.</p>
        <p className="login-foot"><ShieldCheck size={16} aria-hidden="true" /> 운영자에게는 이메일 주소만 보이고, 분석 자료(CSV)에는 들어가지 않아요.</p>
      </section>
    </main>
  );
}
