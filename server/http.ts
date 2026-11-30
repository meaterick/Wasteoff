// 표준 Web Request/Response 위의 작은 HTTP 도우미(라우터, JSON, 쿠키). Node와 Cloudflare Workers가 함께 씁니다.
import { HttpError } from './model.ts';

export type ApiRequest = {
  request: Request;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  cookies: Record<string, string>;
  ip: string;
  /** 응답에 붙일 Set-Cookie 값 */
  setCookies: string[];
};

type Handler = (request: ApiRequest) => unknown | Promise<unknown>;
type Route = { method: string; pattern: RegExp; keys: string[]; handler: Handler };

export class Router {
  private routes: Route[] = [];

  add(method: string, path: string, handler: Handler) {
    const keys: string[] = [];
    const pattern = new RegExp('^' + path.replace(/:([a-zA-Z]+)/g, (_, key: string) => { keys.push(key); return '([^/]+)'; }) + '$');
    this.routes.push({ method, pattern, keys, handler });
  }

  match(method: string, path: string) {
    let allowed = false;
    for (const route of this.routes) {
      const found = route.pattern.exec(path);
      if (!found) continue;
      if (route.method !== method) { allowed = true; continue; }
      const params = Object.fromEntries(route.keys.map((key, index) => [key, decodeURIComponent(found[index + 1])]));
      return { route, params };
    }
    return allowed ? 'method' as const : undefined;
  }
}

export function parseCookies(header: string | null) {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    try { cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim()); } catch { /* 잘못된 쿠키는 무시 */ }
  }
  return cookies;
}

export async function readJson(request: Request) {
  if (request.method === 'GET' || request.method === 'HEAD') return {};
  const type = request.headers.get('content-type') ?? '';
  // JSON 본문만 받습니다. 다른 사이트의 단순 폼 전송(CSRF)을 막는 효과도 있습니다.
  if (!type.startsWith('application/json')) throw new HttpError(415, 'JSON 요청만 받을 수 있어요.');
  const text = await request.text();
  if (text.length > 1_000_000) throw new HttpError(413, '요청이 너무 커요.');
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'JSON 형식이 올바르지 않아요.');
  }
}

export function json(status: number, value: unknown, cookies: string[] = []) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  for (const item of cookies) headers.append('set-cookie', item);
  return new Response(JSON.stringify(value), { status, headers });
}

export function cookie(name: string, value: string, maxAgeSeconds: number, secure = false) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function numberParam(value: string | undefined, label = 'id') {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new HttpError(400, `${label}가 올바르지 않아요.`);
  return parsed;
}
