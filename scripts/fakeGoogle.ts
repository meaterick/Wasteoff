// 테스트·시뮬레이션 전용: 가짜 구글 서명키로 ID 토큰을 만들어 실제 검증 경로(서명·발급자·대상·만료)를 그대로 거칩니다.
import { generateKeyPairSync, sign } from 'node:crypto';

export const FAKE_GOOGLE_CLIENT_ID = 'wasteoff-test.apps.googleusercontent.com';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'fake-1' };

export const fakeGoogleKeys = async () => ({ keys: [jwk], maxAgeSeconds: 3600 });

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** email을 sub로도 씁니다. claims로 원하는 값을 덮어써 잘못된 토큰을 만들 수 있습니다. */
export function fakeGoogleToken(email: string, claims: Record<string, unknown> = {}) {
  const head = encode({ alg: 'RS256', kid: 'fake-1', typ: 'JWT' });
  const body = encode({
    iss: 'https://accounts.google.com', aud: FAKE_GOOGLE_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600,
    sub: 'sub-' + email, email, email_verified: true, ...claims,
  });
  return `${head}.${body}.${sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url')}`;
}

export const fakeGoogleOptions = (operatorEmails = 'operator@test.local') => ({
  googleClientId: FAKE_GOOGLE_CLIENT_ID, googleKeys: fakeGoogleKeys, operatorEmails, participantGoogleLogin: true,
});
