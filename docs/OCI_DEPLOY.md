# OCI VM으로 옮기기

doster 저장소가 쓰던 OCI VM(1 vCPU / 1GB, Ubuntu, PM2, Caddy, `dostervibes.kro.kr`)에서 doster 대신 Wasteoff를 돌립니다.
배포 방식은 doster와 같습니다: main에 올리면 GitHub 러너가 테스트·빌드하고, VM의 self-hosted runner가 결과물을 받아 PM2로 실행합니다.

| 파일 | 역할 |
| --- | --- |
| `.github/workflows/deploy-oci.yml` | build(GitHub 러너) → deploy(VM runner). 저장소 Variable `DEPLOY_OCI=true`일 때만 deploy |
| `scripts/oci-package.sh` | 화면(dist)·서버·공용 코드·설정을 번들로 묶음(약 10MB, VM에 npm 설치 불필요) |
| `scripts/oci-deploy.sh` | VM에서 `~/apps/wasteoff/current`로 교체, DB 백업, 예전 doster 앱(chatting·hall-presence) 중지, PM2 시작, 헬스 체크, Caddyfile 반영 |
| `deploy/oci/ecosystem.config.cjs` | PM2 설정(127.0.0.1:3000, 데이터는 `~/apps/wasteoff/data/wasteoff.sqlite`) |
| `deploy/oci/Caddyfile` | `dostervibes.kro.kr` HTTPS → 127.0.0.1:3000 (실시간 스트림은 버퍼링 없이) |

## 직접 하실 일 (순서대로)

1. **doster 배포 끄기**: GitHub `meaterick/doster` → Actions → `Deploy` → 오른쪽 ⋯ → **Disable workflow**.
   (켜 두면 doster에 push할 때 chatting이 다시 올라와 Wasteoff를 덮습니다.)

2. **VM의 Node 버전 확인**: `node -v`가 **v22.6 이상**이어야 합니다. 낮으면 Node 22 최신으로 올려 주세요.

3. **Wasteoff용 runner 등록** (VM에서):
   GitHub `meaterick/Wasteoff` → Settings → Actions → Runners → **New self-hosted runner** → Linux / x64를 고르면 나오는 명령을
   **새 폴더**(예: `~/actions-runner-wasteoff`)에서 그대로 실행한 뒤 서비스로 등록합니다.
   ```bash
   cd ~/actions-runner-wasteoff
   sudo ./svc.sh install
   sudo ./svc.sh start
   ```
   doster용 runner는 필요 없으면 그 폴더에서 `sudo ./svc.sh stop && sudo ./svc.sh uninstall`.

4. **GitHub 설정** (`meaterick/Wasteoff` → Settings → Secrets and variables → Actions):
   - Secrets: `OPERATOR_EMAILS`(운영자 구글 이메일, 쉼표로 여러 개), `GOOGLE_CLIENT_ID`(지금 Cloudflare에 넣은 값과 같음)
   - Variables: `DEPLOY_OCI` = `true`

5. **구글 로그인 주소 추가**: Google Cloud Console → API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 →
   **승인된 JavaScript 원본**에 `https://dostervibes.kro.kr` 추가.

6. **배포 실행**: Wasteoff → Actions → `Deploy (OCI)` → **Run workflow** (이후에는 main에 올릴 때마다 자동).

7. 확인: `https://dostervibes.kro.kr/api/health`가 `{"ok":true}`면 성공. 운영자 화면은 `https://dostervibes.kro.kr/operator`.

## 이 VM 기록

- runner: `/home/server/actions-runner`(또는 새 폴더)에서 `ubuntu` 사용자로 Wasteoff에 등록, 서비스로 실행.

## 알아 둘 점

- **데이터는 새로 시작합니다.** Cloudflare의 실험 기록은 옮겨지지 않으니, 필요하면 Cloudflare 쪽 결과 CSV를 먼저 받아 두세요. 새 DB에는 예시 실험을 넣지 않습니다.
- **doster 사이트는 내려갑니다.** 같은 도메인·포트를 Wasteoff가 씁니다(3D 전시장 방문자 중계 hall-presence도 멈춤).
- **백업**: 배포할 때마다 `~/apps/wasteoff/backups`에 DB 사본을 7개까지 남깁니다.
- **Caddyfile 반영**: runner 사용자에게 비밀번호 없는 sudo가 없으면 경고만 나옵니다. 그때는 VM에서
  `sudo cp ~/apps/wasteoff/current/Caddyfile /etc/caddy/Caddyfile && sudo systemctl reload caddy`.
- **Cloudflare**: 그대로 두면 `wasteoff.inchanshome.workers.dev`도 계속 배포됩니다(무료 한도에 걸리면 멈춤). 안 쓸 거면 Cloudflare → Workers & Pages → wasteoff → Settings → Builds에서 저장소 연결을 끊으세요.
- 로그: `pm2 logs wasteoff --lines 50 --nostream`, Caddy: `sudo journalctl -u caddy -n 30 --no-pager -l`
