// 개발용: 실험 서버(8787)와 Vite 개발 서버(5173)를 함께 실행합니다.
import { spawn } from 'node:child_process';

const flags = ['--experimental-strip-types', '--experimental-sqlite', '--disable-warning=ExperimentalWarning'];
const children = [
  spawn(process.execPath, [...flags, '--watch-path=server', '--watch-path=shared', 'server/index.ts'], { stdio: 'inherit', env: process.env }),
  spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', '--host', '127.0.0.1'], { stdio: 'inherit', env: process.env }),
];

console.log('\n고객 화면: http://127.0.0.1:5173/  ·  운영자 화면: http://127.0.0.1:5173/operator.html\n');

function stop() {
  for (const child of children) child.kill('SIGTERM');
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', code => { if (code) stop(); });
