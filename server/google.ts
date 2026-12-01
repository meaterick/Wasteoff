// 구글 로그인(Google Identity Services)의 ID 토큰 검증. Web Crypto만 써서 Node와 Cloudflare Workers에서 함께 동작합니다.
import { HttpError } from './model.ts';

export type GoogleIdentity = { sub: string; email: string };
type Jwk = { kty?: string; n?: string; e?: string; kid?: string; [key: string]: unknown };
export type JwksFetcher = () => Promise<{ keys: Jwk[]; maxAgeSeconds: number }>;

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

export const fetchGoogleKeys: JwksFetcher = async () => {
  const response = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!response.ok) throw new HttpError(502, '구글 인증 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  const maxAge = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '');
  return { keys: ((await response.json()) as { keys: Jwk[] }).keys, maxAgeSeconds: maxAge ? Number(maxAge[1]) : 3600 };
};

function base64urlBytes(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

export function createGoogleVerifier(clientId: string, fetchKeys: JwksFetcher = fetchGoogleKeys) {
  let cache: { keys: Jwk[]; until: number } | undefined;

  async function keyFor(kid: string) {
    for (const refresh of [false, true]) {
      if (refresh || !cache || cache.until < Date.now()) {
        const fetched = await fetchKeys();
        cache = { keys: fetched.keys, until: Date.now() + fetched.maxAgeSeconds * 1000 };
      }
      const jwk = cache.keys.find(key => key.kid === kid);
      if (jwk) return crypto.subtle.importKey('jwk', { kty: 'RSA', n: String(jwk.n), e: String(jwk.e), alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    }
    return undefined;
  }

  return async function verify(credential: string): Promise<GoogleIdentity> {
    const invalid = () => new HttpError(401, '구글 로그인을 확인하지 못했어요. 다시 시도해 주세요.');
    const parts = credential.split('.');
    if (parts.length !== 3) throw invalid();
    let header: { alg?: string; kid?: string };
    let claims: { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean | string };
    try {
      header = JSON.parse(new TextDecoder().decode(base64urlBytes(parts[0])));
      claims = JSON.parse(new TextDecoder().decode(base64urlBytes(parts[1])));
    } catch { throw invalid(); }
    if (header.alg !== 'RS256' || !header.kid) throw invalid();
    const key = await keyFor(header.kid);
    if (!key) throw invalid();
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64urlBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    if (!ok) throw invalid();
    if (!ISSUERS.has(claims.iss ?? '') || claims.aud !== clientId || !claims.sub) throw invalid();
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now() - 60_000) throw new HttpError(401, '구글 로그인이 만료됐어요. 다시 시도해 주세요.');
    if (!claims.email || (claims.email_verified !== true && claims.email_verified !== 'true')) throw new HttpError(401, '이메일이 확인된 구글 계정만 쓸 수 있어요.');
    return { sub: claims.sub, email: claims.email };
  };
}
