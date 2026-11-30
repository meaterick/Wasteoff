// Node 실행용: SQLite 파일 저장소 + 실험 코어 + 정적 화면 제공. Cloudflare에서는 worker/index.ts가 같은 코어를 씁니다.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { createCore, type CoreOptions } from './core.ts';
import { SqliteStore } from './db.ts';

export type AppOptions = Omit<CoreOptions, 'store'> & { dbFile: string; staticDir?: string };

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
};

export function createApp(options: AppOptions) {
  const core = createCore({ ...options, store: new SqliteStore(options.dbFile) });
  const staticRoot = options.staticDir ? resolve(options.staticDir) : undefined;

  function serveStatic(res: ServerResponse, pathname: string) {
    if (!staticRoot || !existsSync(staticRoot)) return false;
    let target = pathname === '/' ? '/index.html' : pathname === '/operator' || pathname === '/operator/' ? '/operator.html' : pathname;
    try { target = normalize(decodeURIComponent(target)); } catch { return false; }
    const file = resolve(join(staticRoot, target));
    if (!file.startsWith(staticRoot + sep) || !existsSync(file) || !statSync(file).isFile()) return false;
    const immutable = target.startsWith(`${sep}assets${sep}`) || target.startsWith('/assets/');
    res.writeHead(200, {
      'content-type': mime[extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(readFileSync(file));
    return true;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (!url.pathname.startsWith('/api/')) {
      if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(res, url.pathname)) return;
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '페이지를 찾을 수 없어요.' }));
      return;
    }
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) for (const item of value) headers.append(key, item);
      else if (value !== undefined) headers.set(key, value);
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const request = new Request(url, {
      method: req.method, headers, signal: controller.signal,
      body: hasBody ? Readable.toWeb(req) as ReadableStream : undefined,
      ...(hasBody ? { duplex: 'half' } : {}),
    } as RequestInit);
    const response = await core.handle(request, req.socket.remoteAddress ?? 'unknown');
    const outHeaders: Record<string, string | string[]> = {};
    response.headers.forEach((value, key) => { if (key !== 'set-cookie') outHeaders[key] = value; });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) outHeaders['set-cookie'] = cookies;
    res.writeHead(response.status, outHeaders);
    if (!response.body) { res.end(); return; }
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        res.write(value);
      }
    } catch { /* 연결 종료 */ }
    res.end();
  }

  const server = createServer((req, res) => { void handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); });
  return {
    server,
    store: core.store,
    generatedPassword: core.generatedPassword,
    close() {
      core.close();
      server.closeAllConnections?.();
      server.close();
      core.store.close();
    },
  };
}
