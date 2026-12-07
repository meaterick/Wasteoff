// PM2 설정(OCI VM). scripts/oci-deploy.sh가 배포 디렉터리(~/apps/wasteoff/current)에서 사용합니다.
// 서버는 TypeScript를 Node 22의 타입 제거 기능으로 바로 실행하고, 데이터는 current 밖(~/apps/wasteoff/data)에 둡니다.
const path = require('node:path');
const home = process.env.HOME || '/home/ubuntu';
module.exports = {
  apps: [{
    name: 'wasteoff',
    script: 'server/index.ts',
    interpreter: 'node',
    node_args: '--experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --max-old-space-size=320',
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    max_memory_restart: '450M',
    env: {
      NODE_ENV: 'production',
      PORT: process.env.PORT || 3000,
      HOST: '127.0.0.1',
      TRUST_PROXY: '1',
      // 새 서버 데이터베이스에는 예시 실험을 넣지 않습니다(운영자가 직접 만듦).
      WASTEOFF_SEED: '0',
      WASTEOFF_DB: process.env.WASTEOFF_DB || path.join(home, 'apps/wasteoff/data/wasteoff.sqlite'),
      OPERATOR_EMAILS: process.env.OPERATOR_EMAILS || '',
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
      GIT_COMMIT: process.env.GIT_COMMIT || 'unknown',
    },
  }],
};
