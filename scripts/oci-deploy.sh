#!/usr/bin/env bash
# OCI VM에서 실행: 번들을 ~/apps/wasteoff/current로 바꿔 넣고 PM2로 (재)시작합니다.
# 이전에 이 VM에서 돌던 doster 앱(chatting, hall-presence)은 멈춥니다. 데이터는 ~/apps/wasteoff/data에 남습니다.
# 사용법: bash oci-deploy.sh <압축 푼 번들 디렉터리>
set -euo pipefail
BUNDLE="${1:?번들 디렉터리를 지정하세요}"
APP_DIR="${APP_DIR:-$HOME/apps/wasteoff}"
PORT="${PORT:-3000}"
export PORT
export GIT_COMMIT="${GIT_COMMIT:-unknown}"
export GIT_COMMIT="${GIT_COMMIT:0:7}"

# Node 22.6 이상이 필요합니다(TypeScript 바로 실행·내장 SQLite).
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<22 || (a===22 && b<6)) { console.error("Node 22.6 이상이 필요해요. 지금: "+process.version); process.exit(1); }'
test -f "$BUNDLE/server/index.ts" || { echo "$BUNDLE/server/index.ts 가 없습니다. 올바른 번들인지 확인하세요." >&2; exit 1; }

mkdir -p "$APP_DIR/data"
rm -rf "$APP_DIR/.staging"
cp -a "$BUNDLE" "$APP_DIR/.staging"
rm -rf "$APP_DIR/previous"
[ -d "$APP_DIR/current" ] && mv "$APP_DIR/current" "$APP_DIR/previous"
mv "$APP_DIR/.staging" "$APP_DIR/current"

# 배포 전 데이터베이스 백업(최근 7개 보관)
if [ -f "$APP_DIR/data/wasteoff.sqlite" ]; then
  mkdir -p "$APP_DIR/backups"
  cp "$APP_DIR/data/wasteoff.sqlite" "$APP_DIR/backups/wasteoff-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
  ls -1t "$APP_DIR/backups"/wasteoff-*.sqlite | tail -n +8 | xargs -r rm -f
fi

# 예전 doster 앱은 내립니다(같은 3000 포트를 씀).
for old in chatting hall-presence; do
  if pm2 describe "$old" >/dev/null 2>&1; then pm2 delete "$old"; echo "예전 앱 중지: $old"; fi
done

cd "$APP_DIR/current"
pm2 describe wasteoff >/dev/null 2>&1 && pm2 delete wasteoff
pm2 start ecosystem.config.cjs
pm2 save

healthy=false
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then healthy=true; break; fi
  sleep 1
done
if [ "$healthy" != true ]; then
  echo "헬스 체크 실패" >&2
  pm2 logs wasteoff --lines 60 --nostream || true
  exit 1
fi
echo "배포 성공: $GIT_COMMIT (port $PORT)"

# Caddyfile 반영(러너 사용자에게 비밀번호 없는 sudo가 있을 때만)
SRC="$APP_DIR/current/Caddyfile"
if [ -f "$SRC" ] && command -v caddy >/dev/null 2>&1; then
  if cmp -s "$SRC" /etc/caddy/Caddyfile; then
    echo "Caddyfile 변경 없음"
  elif sudo -n true 2>/dev/null; then
    caddy validate --config "$SRC" --adapter caddyfile
    sudo cp "$SRC" /etc/caddy/Caddyfile
    sudo systemctl reload-or-restart caddy
    echo "Caddyfile 적용 완료"
  else
    echo "::warning::Caddyfile이 바뀌었지만 sudo 권한이 없어 적용하지 못했어요. 서버에서 'sudo cp $SRC /etc/caddy/Caddyfile && sudo systemctl reload caddy' 하세요."
  fi
fi
