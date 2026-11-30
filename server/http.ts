// 의존성 없이 쓰는 작은 HTTP 도우미(라우터, JSON, 쿠키)
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './model.ts';

export type Request = {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  cookies: Record<string, string>;
};

type Handler = (request: Request) => unknown | Promise<unknown>;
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

export function parseCookies(header: string | undefined) {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

export async function readJson(req: IncomingMessage) {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  const type = req.headers['content-type'] ?? '';
  // JSON 본문만 받습니다. 다른 사이트의 단순 폼 전송(CSRF)을 막는 효과도 있습니다.
  if (!type.startsWith('application/json')) throw new HttpError(415, 'JSON 요청만 받을 수 있어요.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 1_000_000) throw new HttpError(413, '요청이 너무 커요.');
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'JSON 형식이 올바르지 않아요.');
  }
}

export function sendJson(res: ServerResponse, status: number, value: unknown, headers: Record<string, string | string[]> = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(body);
}

export function cookie(name: string, value: string, maxAgeSeconds: number, secure = false) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function numberParam(value: string | undefined, label = 'id') {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new HttpError(400, `${label}가 올바르지 않아요.`);
  return parsed;
}
