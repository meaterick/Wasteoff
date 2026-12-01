// 서버 진입점: npm start (빌드한 화면 + API), npm run dev (Vite 개발 서버가 /api를 이쪽으로 전달)
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = resolve(process.env.WASTEOFF_DB ?? resolve(root, 'data', 'wasteoff.sqlite'));
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';

mkdirSync(dirname(dbFile), { recursive: true });
const app = createApp({
  dbFile,
  operatorPassword: process.env.OPERATOR_PASSWORD,
  staticDir: resolve(root, 'dist'),
  seedExample: process.env.WASTEOFF_SEED !== '0',
  log: message => console.error(message),
  trustProxy: process.env.TRUST_PROXY === '1',
  googleClientId: process.env.GOOGLE_CLIENT_ID,
});

app.server.listen(port, host, () => {
  console.log(`Wasteoff 실험 서버: http://${host}:${port}`);
  console.log(`  고객(참가자) 화면: http://${host}:${port}/`);
  console.log(`  점주·운영자 화면: http://${host}:${port}/operator`);
  console.log(`  데이터베이스: ${dbFile}`);
  if (app.generatedPassword) {
    console.log(`  운영자 비밀번호(처음 한 번만 표시): ${app.generatedPassword}`);
    console.log('  OPERATOR_PASSWORD 환경변수로 직접 정할 수 있어요.');
  }
});

function shutdown() {
  app.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
