#!/usr/bin/env bash
# OCI 배포 번들: 빌드한 화면(dist)과 서버·공용 코드, PM2·Caddy 설정을 묶습니다(서버는 외부 패키지가 필요 없음).
set -euo pipefail
OUT="${1:-bundle.tar.gz}"
test -f dist/index.html || { echo "먼저 npm run build 를 실행하세요." >&2; exit 1; }
STAGE="$(mktemp -d)"
cp -a dist server shared package.json "$STAGE/"
cp deploy/oci/ecosystem.config.cjs deploy/oci/Caddyfile scripts/oci-deploy.sh "$STAGE/"
tar -czf "$OUT" -C "$STAGE" .
rm -rf "$STAGE"
echo "번들: $OUT"
