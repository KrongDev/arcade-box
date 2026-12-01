# 배포와 비밀값 관리

> **⚠️ 서버 v2의 운영 배포는 운영자가 때를 정해요** (앱 설계 9절 "운영에 올릴 때").
> 앱은 v2(안드로이드 `2.0.0`)부터 `/v2`를 불러요. 서버 v2를 배포하면 `/v1`이 없어져서 예전 토스 미니앱은 서버를 쓸 수 없게 돼요. 지금 테스트 중인 안드로이드 1.0.x는 서버를 쓰지 않아서 그대로 돌아요.
> 운영 서버 배포는 사용자가 하라고 할 때만 해요.
>
> 실수로 누른 배포를 막는 잠금이 있어요: `서버 배포` 워크플로는 저장소 variable **`ALLOW_SERVER_V2_DEPLOY`가 `yes`일 때만** 진행하고, 아니면 이미지를 올리기 전에 실패해요. 배포하기로 정했을 때 이 값을 넣어요 (`gh variable set ALLOW_SERVER_V2_DEPLOY --body yes`).

## 로컬 개발

```bash
npm install && (cd server && npm ci)
(cd server && docker compose -f docker-compose.dev.yml up -d --build)   # 로컬 서버 v2 (개발용 가짜 로그인)
npm run dev                                                             # http://localhost:5173
```

서버가 꺼져 있어도 앱은 들어 있던 목록과 가진 게임으로 동작하고, 연결되면 모아 둔 판을 보내요. 에뮬레이터로 묶음을 올려 보는 순서는 [`docs/release.md`](release.md)의 '로컬에서 처음부터 끝까지'에, 포트를 바꿔 띄우는 법과 서버의 자세한 내용은 [`server/README.md`](../server/README.md)에 있어요.

## 비밀값 관리

저장소에는 비밀값을 넣지 않아요. 아래 값은 GitHub 저장소의 **Settings → Secrets and variables → Actions**에 등록하면 배포 워크플로가 채워 써요. `.env`, `.env.production`, `*.local`, 인증서·키 파일(`*.crt`, `*.key`, `*.pem`)은 `.gitignore`로 막혀 있어요.

### 서버 배포에 쓰는 secret

| Secret | 내용 |
|---|---|
| `DEPLOY_HOST` | 서버 주소 |
| `DEPLOY_USER` | SSH 사용자 (docker를 실행할 수 있어야 해요) |
| `DEPLOY_SSH_KEY` | 배포용 SSH 개인 키 (이 용도로만 새로 만든 키를 권해요) |
| `DEPLOY_KNOWN_HOSTS` | `ssh-keyscan -H <서버 주소>` 결과 — 접속한 서버가 진짜인지 확인하는 데 써요 |
| `DEPLOY_PORT` | (선택) SSH 포트, 기본 22 |
| `GCP_PROJECT_ID`, `GCP_ZONE`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT` | (GCP VM일 때) `setup-gcp.sh`가 출력하는 값. 있으면 공개 SSH 대신 IAP 터널로 접속해요 |
| `SERVER_DOMAIN` | 서버 도메인 이름만 (예: `arcade-api.geonbox.com`) |
| `CF_ORIGIN_CERT`, `CF_ORIGIN_KEY` | (Cloudflare 프록시를 켤 때) Cloudflare Origin 인증서와 개인 키. 없으면 Caddy가 Let's Encrypt로 직접 발급해요 |
| `POSTGRES_PASSWORD` | DB 비밀번호 — 영문·숫자·`-`·`_`만 (예: `openssl rand -hex 32`) |
| `KAKAO_ADMIN_KEY` | (카카오 로그인을 켤 때) 카카오 개발자 사이트 › 내 애플리케이션 › 앱 키의 **어드민 키**. 계정을 지울 때 서버가 카카오와의 연결을 끊는 데만 써요. **운영자가 직접 복사해 넣어요** (저장소·앱·로그·에이전트에 두지 않아요). 없어도 배포는 되고(경고만), 끊기를 미뤄 운영 기록에 남겨요 |

### 서버 배포에 쓰는 variable (비밀값이 아닌 설정)

같은 화면의 **Variables** 탭에 등록해요. 앱에도 그대로 들어가는 값이라 비밀이 아니에요.

| Variable | 내용 |
|---|---|
| `GOOGLE_CLIENT_IDS` | 구글 로그인에서 받아들이는 우리 앱의 클라이언트 ID. 여러 개면 쉼표로 이어요 (빈칸 없이). 없으면 구글 계정 연결이 모두 거절돼요 |
| `BUNDLE_PUBLIC_KEY` | 앱 묶음 서명을 확인하는 Ed25519 **공개 키**의 base64 한 줄. 공개 키라 비밀값이 아니에요. 없으면 앱 묶음을 올릴 수 없어요 (`app add-version`) |
| `KAKAO_APP_KEYS` | 카카오 로그인에서 받아들이는 우리 앱의 **네이티브 앱 키** (`app.config.json`의 `kakaoNativeAppKey`와 같은 값). 카카오 ID 토큰의 대상(aud)이 이 값이에요. 여러 개면 쉼표로 이어요 (빈칸 없이). 없으면 카카오 계정 연결이 모두 거절돼요 (배포는 경고만) |
| `ALLOWED_ORIGINS` | (선택) 앱의 origin을 쉼표로. 비우면 `https://localhost,capacitor://localhost` (안드로이드와 아이폰 앱) |
| `ALLOW_SERVER_V2_DEPLOY` | 배포 잠금. `yes`가 아니면 `서버 배포`가 맨 앞에서 실패해요. 운영자가 서버 v2를 배포하기로 정했을 때 `yes`를 넣어요 (배포하면 `/v1`이 없어져요) |

`BUNDLE_PUBLIC_KEY`와 `GOOGLE_CLIENT_IDS`의 값은 `app.config.json`의 `bundlePublicKey`, `googleWebClientId`와 같아요 ([`docs/release.md`](release.md)의 '처음 한 번 하는 준비').

**묶음 서명의 개인 키는 운영자 컴퓨터에만 있어요.** 저장소, GitHub(secret·variable), CI, 서버 어디에도 두지 않아요. 서버가 뚫려도 서명 없는 코드는 앱이 받지 않게 하려는 거예요.

`gh` CLI로 등록하는 예:

```bash
openssl rand -hex 32 | gh secret set POSTGRES_PASSWORD
gh variable set GOOGLE_CLIENT_IDS --body "<클라이언트 ID>"
gh variable set BUNDLE_PUBLIC_KEY --body "<공개 키 base64>"
gh variable set KAKAO_APP_KEYS --body "<카카오 네이티브 앱 키>"
gh secret set KAKAO_ADMIN_KEY            # 값을 물어보면 붙여 넣어요 (명령줄·셸 기록에 남지 않게)
```

토스 연결을 걷어 내서 `TOSS_MTLS_CERT`, `TOSS_MTLS_KEY` secret은 더 쓰지 않아요. 토스 미니앱을 접는 것이 확정되면 이 두 secret과, 예전 배포가 서버에 써 둔 `~/arcade-box/mtls/`를 지워요 (배포 워크플로는 이 폴더를 만들지도 지우지도 않아요).

- 배포 워크플로는 `production` 환경으로 돌아요. **Settings → Environments → production**에서 승인자를 지정하면 배포 전에 승인을 받게 할 수 있어요.
- DB는 처음 배포할 때의 `POSTGRES_PASSWORD`로 만들어져요. 나중에 secret만 바꿔서는 DB 비밀번호가 바뀌지 않아요.
- 바깥에서는 Caddy(80·443)로만 들어와요. 서버 8080 포트는 VM 안(127.0.0.1)에서만 열려요.

## 워크플로

| 워크플로 | 언제 | 하는 일 |
|---|---|---|
| `CI` | push·PR마다 | 앱 lint·테스트(서버를 프로세스 안에서 띄운 왕복 포함)·빌드, 서버 타입 검사·테스트, PostgreSQL 컨테이너를 붙인 서버 동시 요청 테스트. secret을 쓰지 않아요 |
| `서버 배포` | 직접 실행 (main만) | 서버 이미지를 GHCR에 올리고, SSH로 서버에 `.env`(와 Cloudflare Origin 인증서)를 쓴 뒤 `docker compose`로 다시 띄워요. variable `ALLOW_SERVER_V2_DEPLOY`가 `yes`가 아니면 맨 앞에서 실패해요 |

앱 묶음은 깃허브에서 내보내지 않아요. 서명 개인 키를 깃허브에 두지 않기로 해서, 운영자 맥에서 `npm run release`로 내보내요 ([`docs/release.md`](release.md)).

## GCP 무료 VM에 띄우기

Compute Engine 무료 등급(e2-micro 1대)에 서버·DB·Caddy를 함께 올려요. `server/deploy/setup-gcp.sh` 하나로 잠근 VM을 만들고 배포 준비까지 해요.

무료 조건: 리전 `us-west1`·`us-central1`·`us-east1`, 표준 영구 디스크 30GB 이하, 나가는 트래픽 월 1GB. 스냅샷 백업은 유료예요. 결제 계정에 예산 알림을 꼭 걸어 두세요.

### 보안 구성

| 구분 | 허용 | 막는 것 |
|---|---|---|
| 들어오기 | 80·443 (전체) — 앱 사용자 접속, HTTPS 인증서 발급 | SSH 공개 접속, RDP, ICMP (GCP 기본 규칙 삭제) |
| 들어오기 | 22 (구글 IAP 대역 `35.235.240.0/20`만) — 구글 계정 인증을 거친 접속 | |
| 나가기 | 80·443 — 구글 로그인 공개 키 받기, 인증서 발급, 이미지 받기, 보안 업데이트 | 그 밖의 모든 포트 |

- 배포는 GitHub Actions가 GCP 키 파일 없이 Workload Identity로 인증하고 IAP 터널로 접속해요. 이 저장소의 `main` 브랜치에서 실행될 때만 인증돼요.
- VM에는 GCP 서비스 계정을 붙이지 않아요. VM이 뚫려도 GCP 프로젝트로 넘어갈 수 없어요. Shielded VM(보안 부팅·무결성 검사)을 켜요.
- SSH는 키 로그인만 받고 비밀번호·root 로그인은 꺼요. 보안 업데이트는 자동으로 설치돼요.
- 컨테이너는 Caddy만 바깥(80·443)에 열려요. 서버 8080은 VM 안(127.0.0.1)에서만, DB는 컨테이너 네트워크 안에서만 닿아요.
- 관리 기능은 HTTP로 열려 있지 않아요. 운영자는 SSH(IAP)로 들어가 서버 컨테이너 안의 명령줄 도구를 실행해요 (아래 '운영 도구').

### 1. 배포 키 만들기 (내 컴퓨터)

```bash
ssh-keygen -t ed25519 -f ~/.ssh/arcade-box-deploy -N "" -C arcade-box-deploy
gh secret set DEPLOY_SSH_KEY < ~/.ssh/arcade-box-deploy
cat ~/.ssh/arcade-box-deploy.pub        # 공개 키 — 아래 명령에 넣어요
```

### 2. VM 만들기 (GCP 콘솔 오른쪽 위 Cloud Shell)

```bash
curl -fsSL https://raw.githubusercontent.com/KrongDev/arcade-box/main/server/deploy/setup-gcp.sh -o setup-gcp.sh
bash setup-gcp.sh "<공개 키 한 줄>"
```

마지막에 `VM_IP`, `DEPLOY_HOST`, `GCP_*`, `DEPLOY_KNOWN_HOSTS` 값이 출력돼요. 비밀값이 아니니 그대로 secret으로 등록하면 돼요.

외부 IP는 VM을 '중지 → 시작'하면 바뀔 수 있어요(재부팅은 그대로). 바뀌면 Cloudflare A 레코드의 IP만 새로 바꿔 주세요.

### 3. 도메인 연결 (Cloudflare 프록시)

서버 앞에 Cloudflare 프록시를 둬요. 서버 IP가 숨겨지고 DDoS 공격을 Cloudflare가 막아 줘요.

1. Cloudflare DNS에 A 레코드를 만들어요. 이름 `arcade-api`, 값 `VM_IP`, 프록시 **켜기**(주황 구름).
2. **SSL/TLS → Overview**에서 암호화 모드를 **Full (strict)**로 바꿔요. Flexible로 두면 요청이 무한히 리다이렉트돼요.
3. **SSL/TLS → Origin Server → Create Certificate**를 기본값으로 만들고, Origin Certificate와 Private Key를 파일로 저장해 `CF_ORIGIN_CERT`, `CF_ORIGIN_KEY` secret으로 등록해요. 개인 키는 이 화면에서 한 번만 보여요.
   ```bash
   # 화면의 값을 복사한 뒤 붙여 넣기 (macOS)
   pbpaste > ~/안전한/경로/origin.pem   # Origin Certificate
   pbpaste > ~/안전한/경로/origin.key   # Private Key
   chmod 600 ~/안전한/경로/origin.*
   gh secret set CF_ORIGIN_CERT < ~/안전한/경로/origin.pem
   gh secret set CF_ORIGIN_KEY  < ~/안전한/경로/origin.key
   ```
4. Cloud Shell에서 VM의 80·443을 Cloudflare IP 대역에서만 받게 좁혀요. Cloudflare를 건너뛴 직접 접속이 막혀요.
   ```bash
   gcloud compute firewall-rules update arcade-allow-web \
     --source-ranges="$(curl -fsSL https://www.cloudflare.com/ips-v4 | paste -sd, -)"
   ```
   Cloudflare가 대역을 바꾸면(드물어요) 같은 명령을 다시 실행해요.
5. **`/v2/` 응답을 캐시하는 규칙(Cache Rules, Page Rules의 Cache Everything)을 만들지 않아요.** Cloudflare는 기본으로 JSON을 캐시하지 않으니 그대로 두면 돼요. `/v2/catalog`의 `cache-control: public, max-age=60`은 앱이 쓰는 값이에요. 앞단이 캐시하면 한 origin에 맞춰 붙인 CORS 허용 헤더가 다른 origin의 앱에도 가서(안드로이드와 아이폰은 origin이 달라요) 그 앱이 목록을 읽지 못해요.

#### 요청한 쪽의 IP (`CLIENT_IP_HEADER`)

서버는 손님 등록·로그인 같은 요청의 수를 IP별로 세요. 서버 앞에는 늘 Caddy가 있어서 서버가 보는 소켓 주소는 Caddy예요. 그래서 서버는 **Caddy가 직접 채운 헤더 `X-Real-IP` 하나만** 믿어요 (운영 compose의 `CLIENT_IP_HEADER: x-real-ip`). 배포 방식과 상관없이 같아요.

- 요청이 Cloudflare 대역에서 왔으면: Caddy가 Cloudflare의 `CF-Connecting-IP` 값을 넣어요 (진짜 요청한 쪽의 IP).
- 그 밖이면 (프록시 없이 직접 받는 배포, Cloudflare를 건너뛰고 서버 IP로 바로 온 요청): 소켓의 상대 주소를 넣어요.
- 앱이 보낸 `X-Real-IP`, `CF-Connecting-IP`, `X-Forwarded-For`는 지어내도 통하지 않아요. Caddy가 덮어쓰거나 쓰지 않아요. 위 4번의 방화벽이 없어도 그래요 (방화벽은 서버 IP를 숨기고 공격을 Cloudflare가 받게 하려고 여전히 권해요).

Cloudflare 대역은 `server/Caddyfile`에 적혀 있어요 (`trusted_proxies`). **Cloudflare가 대역을 바꾸면 Caddyfile도 고쳐요** ([ips-v4](https://www.cloudflare.com/ips-v4), [ips-v6](https://www.cloudflare.com/ips-v6)). 낡으면 새 대역으로 들어온 사용자들이 Cloudflare의 주소 하나로 세어져서 한도에 빨리 걸려요.

배포 뒤에 한 번 확인해요: 같은 곳에서 헤더를 바꿔 가며 손님 등록을 11번 보내면 열 번은 200, 열한 번째는 429여야 해요 (분당 10번). 빈 손님 계정이 10개 생겨요.

```bash
for i in $(seq 1 11); do
  curl -s -o /dev/null -w '%{http_code} ' -X POST https://<도메인>/v2/auth/guest \
    -H 'content-type: application/json' -H "X-Real-IP: 198.51.100.$i" -H "X-Forwarded-For: 198.51.100.$i" \
    -d "{\"deviceSecret\":\"$(openssl rand -hex 32)\"}"
done; echo   # 200 200 200 200 200 200 200 200 200 200 429
```

프록시 없이(DNS only) 쓰려면 1번에서 프록시를 끄고 2~5번을 건너뛰어요. 그러면 Caddy가 Let's Encrypt 인증서를 직접 받아요. IP별 요청 수 제한은 이때도 그대로 걸려요 (Caddy가 소켓의 상대 주소를 넣어요).

### 4. secret 등록하고 배포

위 표의 secret과 variable을 등록해요. `DEPLOY_USER`는 `deploy`예요.

**먼저 확인해요: 운영자가 서버 v2를 배포하기로 정했나요?** 아니면 여기서 멈춰요 (맨 위의 경고). 맞으면 variable `ALLOW_SERVER_V2_DEPLOY`에 `yes`를 넣어요. 이 값이 없으면 워크플로가 맨 앞에서 실패해요.

1. Actions → `서버 배포` → Run workflow. 마지막 단계가 `https://<도메인>/healthz` 응답까지 확인해요. 서버는 뜰 때 테이블을 만들어요 (스키마 `app`. v1의 `public` 테이블은 건드리지 않아요). 배포 뒤에 위 '요청한 쪽의 IP'의 확인(11번째에 429)을 한 번 해 봐요.
2. **새 DB라면 그다음에 처음 자료를 넣어요.** 순서가 중요해요: 서버를 먼저 한 번 띄워 테이블을 만든 뒤에 `seed`를 돌려요.
   ```bash
   server/scripts/admin.sh seed --reason "처음 자료"
   ```
   이미 있는 게임·순위표·상품은 건드리지 않아서 두 번 돌려도 돼요.
3. 앱 묶음을 올리고 내보내요. **처음 출시 때**는 운영 서버를 부르는 v2 앱이 아직 없어서 테스터 폰으로 먼저 볼 수 없어요: [`docs/release.md`](release.md)의 '4. 운영에 올릴 때 — 처음 출시' 차례(첫 묶음을 바로 내보내고, 그 버전으로 스토어용 앱을 만들어 올린 뒤 운영자 폰을 테스터로 정함)를 따라요. 그 뒤부터는 '묶음 내보내기'(테스터 폰에서 확인한 뒤 내보내기)예요.

앱 묶음과 아이콘은 VM의 docker 볼륨 `data`에 있어요. DB(`pgdata`)와 함께 지켜야 하는 자료예요.

## 운영 도구

운영자는 자기 컴퓨터에서 `server/scripts/admin.sh`로 서버의 명령줄 도구를 불러요. 스크립트는 SSH로 VM에 들어가 `docker compose exec -e ADMIN_ACTOR=… server node src/cli.ts <명령…>`을 실행해요. 접속 정보는 환경 변수로만 받고 (스크립트와 저장소에 적지 않아요), 배포 워크플로와 같은 두 방식으로 붙어요.

| 환경 변수 | 내용 |
|---|---|
| `DEPLOY_HOST` | 서버 주소. IAP로 붙을 때는 VM 이름 (secret `DEPLOY_HOST`와 같은 값) |
| `DEPLOY_USER` | SSH 사용자 (`deploy`) |
| `DEPLOY_PORT` | (선택) SSH 포트, 기본 22 |
| `GCP_PROJECT_ID`, `GCP_ZONE` | (GCP VM일 때) 있으면 공개 SSH 대신 IAP 터널로 접속해요. `gcloud auth login`을 먼저 해 둬요 |
| `ADMIN_SSH_KEY` | (선택) SSH 개인 키 파일의 경로 (예: 아래 '1. 배포 키 만들기'에서 만든 `~/.ssh/arcade-box-deploy`). 없으면 ssh가 평소 쓰는 키를 써요 |
| `ADMIN_ACTOR` | (선택) 운영 기록에 남는 "누가". 없으면 이 컴퓨터의 사용자 이름 |
| `ADMIN_DRY_RUN` | `1`이면 접속하지 않고 무엇을 실행할지만 보여 줘요 |

```bash
# GCP VM (IAP 터널)
export DEPLOY_HOST=<VM 이름> DEPLOY_USER=deploy GCP_PROJECT_ID=<프로젝트 ID> GCP_ZONE=us-west1-b
# 바로 SSH로 닿는 서버라면 GCP_* 없이 DEPLOY_HOST=<서버 주소>

server/scripts/admin.sh product list
server/scripts/admin.sh user show <사용자 ID>
server/scripts/admin.sh grant <사용자 ID> game.minesweeper --reason "문의 #12 보상"
server/scripts/admin.sh wallet verify
```

- 서버가 진짜인지는 ssh가 `known_hosts`로 확인해요. 처음이라면 `setup-gcp.sh`가 출력한 `DEPLOY_KNOWN_HOSTS` 한 줄을 `~/.ssh/known_hosts`에 더해 둬요.
- 바꾸는 명령은 `--reason`이 꼭 있어야 하고, 실행 전에 요약을 보여 주고 확인을 받아요. 누가·무엇을·왜 했는지 `admin_actions`에 남아요.

### 광고 보상과 카카오 로그인 켜고 끄기

광고 보상과 카카오 로그인은 서버의 스위치 둘로 켜고 꺼요 (광고·카카오 설계 5.5). 처음에는 둘 다 꺼져(`0`) 있고, 꺼져 있으면 앱은 버튼을 그리지 않고 서버도 받지 않아요(`403 feature_off`). 목록(`/v2/catalog`)이 60초 캐시라 바꾼 값은 1분 안에 앱에 퍼져요.

```bash
server/scripts/admin.sh config get                                                    # 지금 값 (ad_reward_coins, ads_enabled, kakao_login_enabled …)
server/scripts/admin.sh config set ad_reward_coins 100 --reason "광고 보상 100코인"      # 값이 따로 들어 있지 않으면 처음 값 100이라 할 필요 없어요
server/scripts/admin.sh config set kakao_login_enabled 1 --reason "새 개인정보처리방침 시행일"
server/scripts/admin.sh config set ads_enabled 1 --reason "구글 플레이 공개 출시"
server/scripts/admin.sh config set ads_enabled 0 --reason "애드몹 문제로 잠시 끔"       # 문제가 생기면 앱 업데이트 없이 바로 꺼요
```

- 켜는 때: 카카오 로그인은 새 개인정보처리방침의 시행일, 광고는 공개 출시 날이에요. 스위치는 `0`과 `1`만 받아요.
- 카카오 로그인에는 `KAKAO_APP_KEYS`(variable)가, 계정을 지울 때의 카카오 연결 끊기에는 `KAKAO_ADMIN_KEY`(secret)가 있어야 해요 (위 표).

**카카오 연결 끊기.** 카카오가 이어진 계정을 지우면 서버가 어드민 키로 카카오의 연결 끊기를 불러요. 계정 삭제는 카카오의 답을 기다리지 않고 끝나요. 끊지 못한 것은 기다림 표(`kakao_unlinks`)에 남아서 다음 계정 삭제 때(10분 넘게 지난 것) 다시 해 보고, 5번 실패하면 저절로는 더 하지 않고 운영 기록(`admin_actions`의 `account.kakao_unlink_gave_up`)에 남겨요. 어드민 키가 없으면 부르지 않고 `account.kakao_unlink_no_admin_key`로 남겨요. 사용자가 카카오 계정을 탈퇴해 카카오가 계속 오류로 답하는 것처럼 끊을 수 없는 기다림은, 운영 기록의 해시로 골라 `account kakao-unlink-forget`으로 빼요 (`account.kakao_unlink_forget`이 남아요). 운영 기록에는 회원번호 대신 그 SHA-256을 적어요. 이 해시는 기다림 표의 행과 맞춰 보는 값이고 가리는 값이 아니에요: 회원번호는 자릿수가 적은 숫자라 해시를 되돌리기 쉬워요 (운영 기록은 운영자만 봐요). 카카오 쪽에서 이미 끊긴 사용자(카카오 오류 코드 -101)는 끊은 것으로 보고, 끊기 바로 전에 그 카카오 계정을 다시 이었으면 끊지 않고 기다림 표에서 빼요.

```bash
server/scripts/admin.sh account kakao-unlink-retry --reason "어드민 키를 넣음"          # 남은 것을 (5번 실패한 것도) 지금 다시 해 봐요. 확인 전에 남은 수를 보여 줘요
server/scripts/admin.sh account kakao-unlink-forget --hash <운영 기록의 target_ref> --reason "카카오 계정을 탈퇴해 끊을 수 없음"   # 끊을 수 없는 기다림 하나를 빼요 (카카오를 부르지 않아요, 운영 기록을 남겨요)
```
- 명령의 목록과 앱 묶음을 올리는 순서는 [`server/README.md`](../server/README.md)에 있어요. v1 테이블을 지우는 SQL도 거기에 있어요 (사용자가 정한 때에만 실행해요).
