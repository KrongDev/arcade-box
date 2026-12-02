# 광고 보상과 카카오 로그인: 손으로 한 확인 (2026-12-01)

계획 `docs/superpowers/plans/2026-12-01-ads-kakao.md`의 Task 7 Step 4, 미션 17 `finish` 노드. 에뮬레이터의 2.1.0 `rehearsal` 앱으로 운영자의 진짜 카카오 계정과 구글의 테스트 광고를 봤어요. 운영 서버와 카카오의 연결 끊기 API에는 요청하지 않았어요.

갈무리는 저장소 밖 `/Users/geon/dev/toystory/.mission-17/finish/`에 있어요 (닉네임·이메일·계정 정보가 보이는 화면은 남기지 않았어요).

## 무엇으로 했나

| | |
|---|---|
| 커밋 | `ac4b3e4` (카카오 네이티브 앱 키를 넣은 커밋. 앱 코드는 `63b7e4d`부터 같음) |
| 카카오 앱 | 카카오 개발자 사이트 앱 1674589 `아케이드박스`. 카카오 로그인·OpenID Connect 켬, 네이티브 앱 키의 Android에 패키지 `com.geonbox.arcadebox`와 키 해시 셋(이 맥의 디버그 키, 업로드 키, 플레이 앱 서명 키). 동의항목은 닉네임만 '이용 중 동의', 국외 이전 정보(미국, Google LLC (Google Cloud)) 등록 |
| 애드몹 | 확인용 빌드라 구글의 테스트 ID (앱 `ca-app-pub-3940256099942544~3347511713`, 보상형 `ca-app-pub-3940256099942544/5224354917`) |
| 에뮬레이터 | AVD `arcade-m15` (`sdk_gphone64_arm64`, `emulator-5554`). 카카오톡이 깔려 있지 않아 카카오 계정(웹) 로그인 |
| 앱 | 2.1.0 `rehearsal` (`versionCode` 6, R8 켬, 디버그 키 서명). 매니페스트의 카카오 리다이렉트 화면 `enabled=true`, 스킴 `kakao46e06111dd027c59c1b758f84a2f72d8`, 애드몹 앱 ID는 테스트 ID |
| 묶음 | 로컬 서버에 `ac4b3e4`의 묶음 `26120107`을 올리고 내보냄 (개발용 키). 앱이 그 묶음을 받아 씀 |
| 로컬 서버 | `127.0.0.1:58080`, 프로젝트 `arcade-m15`, 개발용 로그인 끔(`AUTH_DEV=0`), `KAKAO_APP_KEYS`=네이티브 앱 키, `GOOGLE_CLIENT_IDS`=구글 웹 클라이언트 ID(12-02에 더함, 아래), 어드민 키 없음, `kakao_login_enabled 1`, `ads_enabled 1`, `ad_reward_coins 100`, `ad_rewards_per_day 3` |

### 명령

```bash
# 로컬 서버 (저장소의 server 폴더). real.override.yml (저장소 밖): AUTH_DEV "0", KAKAO_APP_KEYS <네이티브 앱 키>,
#   GOOGLE_CLIENT_IDS <구글 웹 클라이언트 ID> — 개발용 로그인을 끄면 진짜 구글 확인기가 이 목록을 써서, 없으면 구글 로그인이 모두 거절돼요
docker compose --env-file /Users/geon/dev/toystory/.mission-15/dev.env -p arcade-m15 \
  -f docker-compose.dev.yml -f /Users/geon/dev/toystory/.mission-15/dev.override.yml \
  -f /Users/geon/dev/toystory/.mission-17/real.override.yml up -d --build
docker compose … exec server node src/cli.ts config get      # ads_enabled 1, kakao_login_enabled 1

# 확인용 앱 (저장소 맨 위)
ARCADE_LOCAL_API_BASE=http://localhost:58080 ARCADE_DEV_LOGIN=0 ARCADE_BUNDLE_KEY=<시험용 키> npm run build:android:rehearsal
(cd android && ./gradlew :app:assembleRehearsal)          # JDK 21
adb -s emulator-5554 install app-rehearsal.apk && adb -s emulator-5554 reverse tcp:58080 tcp:58080

# 이 커밋의 묶음을 로컬 서버에 (에뮬레이터가 예전 묶음 26120104를 받아 카카오 버튼이 없었음)
COMPOSE_PROJECT_NAME=arcade-m15 ARCADE_BUNDLE_KEY=<시험용 키> npm run release -- --local --yes --notes "finish: 진짜 카카오 확인 (ac4b3e4)"
COMPOSE_PROJECT_NAME=arcade-m15 npm run release:publish -- 26120107 --local --yes --reason "finish 진짜 카카오 확인"
```

- 12-02: 운영자가 에뮬레이터에서 Google 로그인을 하지 못했어요 (처음 띄울 때 덮어쓰기에 `GOOGLE_CLIENT_IDS`를 넣지 않아, 개발용 로그인을 끈 서버의 구글 확인기가 빈 목록으로 모든 토큰을 거절함). 지휘자가 `real.override.yml`에 `GOOGLE_CLIENT_IDS`(웹 클라이언트 ID, 공개 값)를 더하고 server 컨테이너만 다시 띄웠어요 (DB 그대로). 아래 카카오·광고 확인은 그 전에 한 것이라 영향이 없어요.

## 본 것

### 0. 켜자마자 (손님)

- 메인에 "광고 보고 100코인 / 오늘 3번 남았어요", 설정에 [Google로 로그인] 아래 노란 [카카오로 로그인] (공식 말풍선 심볼, 모서리 12px) — `02-settings-guest-kakao-button.png`
- 처음에는 카카오 버튼이 없었어요: 앱이 로컬 서버의 예전 묶음 `26120104`(카카오 키를 넣기 전의 커밋)로 갈아 끼웠기 때문이에요. `ac4b3e4`의 묶음 `26120107`을 올려 내보낸 뒤 다시 켜자 보였어요.
- 설정의 도움말에 "광고 개인정보 설정" 줄이 없어요 (한국은 UMP가 개인정보 옵션을 요구하지 않음) — `05-settings-no-ad-privacy-row-korea.png`

### 1. 카카오로 잇기 (사용자 `f77ea16e…`)

- 운영자에게 처음 두 번 부탁했을 때는 에뮬레이터 창에 누름이 닿지 않아 아무 일도 없었어요 (서버에 nonce 요청 없음, logcat에 화면 전환 없음). 세 번째에는 작업자가 adb로 앱의 [카카오로 로그인]을 눌러 카카오 로그인 페이지를 열어 두고(`03-kakao-login-page.png`), 운영자가 아이디·비밀번호와 동의를 넣었어요. Chrome의 첫 실행 화면은 "Use without an account"로 넘겼어요 (구글 로그인 없음).
- logcat의 흐름: `com.kakao.sdk.auth.CustomTabLauncherActivity` → Chrome Custom Tab `https://kauth.kakao.com/...` → 리다이렉트 `kakao46e06111dd027c59c1b758f84a2f72d8://oauth/...` → 다시 `CustomTabLauncherActivity` → 앱. 비정상 종료·`NoSuchMethodError`·`NoClassDefFoundError`·OkHttp 오류 없음. 카카오 SDK가 바라는 OkHttp 4.9 대신 빌드에 든 5.3.2로 토큰 받기까지 돌았어요 (R8을 켠 `rehearsal`).
- 서버가 진짜 카카오 ID 토큰을 받아들였어요: 카카오 공개 키로 서명 확인, `aud` = 네이티브 앱 키 (`KAKAO_APP_KEYS`)가 맞았어요.
- 화면: "카카오 계정으로 이어져 있어요", [Google도 연결하기], 로그아웃 — `04-kakao-linked.png` (12-02 운영자 결정으로 바뀜: 이제 "카카오 연동 완료"이고 다른 쪽 연결 버튼이 없어요, 아래 6)
- 서버: 이 사용자의 `user_identities`가 `guest` 1, `kakao` 1 (회원번호 10자리). 닉네임·이메일은 서버에 오지 않아요 (카카오 앱이 닉네임을 묻지 않음, 서버는 `sub`만 꺼냄).

### 광고 (테스트 광고, 같은 사용자)

- 광고 카드를 누르면 구글의 "Test Ad"가 나오고(`06-test-ad-playing.png`), 끝까지 보면 "Reward granted"(`07-test-ad-reward-granted.png`), 닫으면 보상 창 "광고 보상 +100 · 코인 100개를 받았어요 · 오늘 2번 남았어요" (`08-ad-reward-popup-100.png`).
- 보상 창은 2.6초쯤 뒤 저절로 닫혀서, 그때 누른 자리가 광고 카드였어요: 두 번째 테스트 광고도 끝까지 봐서 100코인 더. 카드 "오늘 1번 남았어요" (`09-kakao-account-200-coins-1-left.png`).
- 서버: `reward_claims`에 `ad_reward` seq 1·2 (2026-12-01), 잔액 200.

### 2. 다른 기기에서 같은 카카오로 이어 하기

- `adb shell pm clear com.geonbox.arcadebox`로 앱 자료를 지우고 켬 → 새 손님 `9b0f8515…`, 코인 0. 출석 보상으로 50 (`10-other-device-new-guest-50.png`).
- [카카오로 로그인] → 카카오가 이미 로그인한 계정으로 "아케이드박스에 이 카카오계정으로 로그인" 화면을 보여 줌 (계정 이름이 보여 갈무리를 남기지 않음). 운영자가 [Continue].
- 앱: "이 카카오 계정에 하던 기록이 있어요 · 카카오 계정에 있는 기록 코인 200 · 게임 0개 / 이 폰에서 손님으로 한 기록 코인 50 · 게임 0개", [카카오 계정 기록으로 이어 하기] / [취소하고 손님으로 계속] (`11-conflict-dialog-kakao-200-vs-guest-50.png`). 이미 기록이 있는 계정의 경우예요.
- [카카오 계정 기록으로 이어 하기] → 처음 화면 코인 200, 광고 카드 "오늘 1번 남았어요"(같은 계정의 오늘 횟수) (`12-continued-kakao-account-200.png`).
- 서버: 손님 `9b0f8515…`의 사용자 행이 없어지고(손님 기록은 합치지 않고 지움), `f77ea16e…`에 이 기기의 손님 신원이 붙어 `guest` 2, `kakao` 1. 잔액 200.

### 3. 로그아웃

- 설정 › 로그아웃 → "로그아웃할까요? 로그아웃하면 이 폰은 새 손님으로 시작해요. 기록은 카카오 계정에 남아 있어요." (`13-logout-confirm.png`) → [로그아웃].
- 처음 화면: 새 손님 `aff15ffc…`, 코인 0, "오늘 3번 남았어요" (`14-after-logout-new-guest-0.png`). 앱이 카카오 SDK의 로그아웃(기기의 카카오 토큰 지우기)을 불러도 비정상 종료 없음.
- 서버: `f77ea16e…`는 그대로 남고(`guest` 1 · `kakao` 1, 잔액 200), 이 기기의 손님 신원만 떨어짐.

### 4. 계정 삭제와 카카오 연결 끊기

- 다시 [카카오로 로그인] → 운영자가 카카오 화면에서 [Continue] → 빈 손님이라 묻지 않고 그 계정으로 이어 함, 코인 200 (`15-relogin-kakao-200.png`). 서버: 빈 손님 `aff15ffc…` 행이 없어짐.
- 설정 › 계정 삭제 → "계정을 삭제할까요? … 지운 기록은 되돌릴 수 없어요." (`16-delete-confirm.png`) → [계정 삭제] → 처음 화면 새 손님, 코인 0, "오늘 3번 남았어요" (`17-after-delete-new-guest-0.png`).
- 서버 (지우기 전 `kakao_unlinks` 0행, 운영 기록 마지막 #195):
  - `users`에 `f77ea16e…` 없음, 그 사용자의 `user_identities` 0행.
  - `kakao_unlinks` 1행: 회원번호(10자리), `attempts` 0, `last_tried_at` 없음 — 이 로컬 서버에는 어드민 키가 없어 카카오의 연결 끊기를 부르지 않고 기다림 표에 남겼어요 (설계대로).
  - 운영 기록 #196: actor `server`, `account.kakao_unlink_no_admin_key`, `target_ref`는 64자 해시이고 기다림 표의 회원번호의 SHA-256과 같음(SQL로 견줌, 값은 꺼내지 않음), 사유 "KAKAO_ADMIN_KEY가 없어 카카오 연결 끊기를 미뤘어요 (키를 넣은 뒤 account kakao-unlink-retry)".
  - `account kakao-unlink-retry --reason "로컬 확인" --yes` → "KAKAO_ADMIN_KEY가 없어 카카오 연결을 끊을 수 없어요…"로 거절.
- 진짜 카카오의 연결 끊기 API는 부르지 않았어요 (로컬에 어드민 키가 없음). 어드민 키로 끊는 길은 서버 테스트(`server/test/account/kakao-unlink.test.ts`, 가짜 카카오)가 봐요: 끊으면 기다림 표가 비고, 실패하면 5번까지 다시 해 보고, 이미 끊긴 사용자(오류 코드 -101)는 끊은 것으로 봐요.

### logcat (확인 내내)

- 앱 프로세스 넷(`com.geonbox.arcadebox`, 다시 켬·자료 지움 포함)에서 `FATAL EXCEPTION`·`AndroidRuntime`·ANR 0건, `NoSuchMethodError`·`NoClassDefFoundError`·`ClassNotFoundException` 0건, OkHttp 오류 0건.
- 카카오 SDK `v2-user` 2.26.0이 바라는 OkHttp 4.9 대신 빌드에 든 OkHttp 5.3.2로, R8을 켠 `rehearsal`에서 카카오 계정 로그인(토큰 받기 포함)이 세 번 모두 됐어요. 카카오톡 앱으로 로그인하는 길은 에뮬레이터에 카카오톡이 없어 보지 못했어요.

### 5. 쓰는 도중 광고 스위치 끄기 (검토 1차 뒤, `63b7e4d`의 새 흐름)

- 계정을 지운 뒤의 새 손님, 앱은 받아 둔 목록대로 광고 카드 "오늘 3번 남았어요"를 보이는 채로 `config set ads_enabled 0 --reason "finish 검토: 쓰는 도중 끄기 확인" --yes` (운영 기록 #197).
- 광고 카드를 누름 → 테스트 광고를 끝까지 보고 닫음 → 곧바로 광고 카드가 사라지고 메인 화면 토스트 "지금은 광고 보상을 받을 수 없어요", 코인 0 (`18-ads-switch-off-midway-card-hidden-toast.png`). 서버는 `403 feature_off`로 받지 않아 `reward_claims` 0건.
- 확인 뒤 `config set ads_enabled 1`로 되돌림 (#198).
- 카카오의 같은 흐름(버튼 숨김과 "지금은 카카오 로그인을 쓸 수 없어요")은 카카오 화면에서 운영자의 [Continue]가 있어야 서버에 닿아서 손으로 보지 않았어요 (`test/account/kakao.test.ts`, `test/integration/kakao-account.test.ts`).

### 6. 한 기록에는 로그인 수단 하나 (12-02 운영자 결정, d1)

- 운영자가 에뮬레이터를 보고 "Google이나 Kakao 중 하나로만 연동해도 {연동플랫폼명} 연동 완료로 하면 될 것 같아. 둘 다 동시에 할 의미가 없어 보여"라고 정했어요 (운영자의 확인 중에 구글·카카오를 둘 다 이은 계정이 생겼어요).
- 앱(`6c63538`): 하나라도 이었으면 연결 버튼이 없고("…도 연결하기" 없앰), 이어진 줄은 "Google 연동 완료"·"카카오 연동 완료". 손님은 그대로 [Google로 로그인][카카오로 로그인]. 그 전에 둘 다 이은 기록은 줄 둘.
- 서버(`4331b82`): 이미 구글이나 카카오가 이어진 사용자가 다른 수단(또는 같은 수단의 다른 계정)을 이으려 하면 `409 already_linked`. 같은 계정을 다시 이으면 그대로 성공, 손님의 연결·충돌·이어 하기는 그대로.
- 로컬에 반영: `ac4b3e4` 뒤의 묶음 `26120201`(`6c63538`)을 올려 내보내고, 서버 컨테이너를 `4331b82`로 다시 빌드 (DB 그대로, 지휘자가 더한 `GOOGLE_CLIENT_IDS` 그대로).
- 에뮬레이터: 손님 설정은 그대로 [Google로 로그인][카카오로 로그인]. 작업자가 [카카오로 로그인]을 눌러 두고 운영자가 카카오 화면에서 [Continue] → 운영자의 카카오 계정이 이어진 기록(`9c6f69eb…`)으로 이어 함. 설정: "Google 연동 완료 / 카카오 연동 완료", 그 아래 바로 로그아웃·사용자 번호이고 연결 버튼이 없음 (`19-d1-linked-no-connect-buttons.png`, 이메일이 없게 자름). 이 기록은 운영자가 12-02 확인 중에 바뀌기 전의 앱으로 구글과 카카오를 둘 다 이은 것이라 줄이 둘이에요. 카카오만 이은 기록의 한 줄 "카카오 연동 완료"는 `test/account/kakao.test.ts`가 봐요.
- 서버가 둘째 수단을 거절하는 것은 `server/test/account/kakao-link.test.ts`·`server/test-pg/kakao.test.ts`·`test/integration/kakao-account.test.ts`(앱 왕복, 옛 묶음이 불러도 'error')가 봐요.

## 계획 Task 7 Step 4 항목을 본 곳

| 항목 | 본 곳 |
|---|---|
| 테스트 광고를 끝까지 보면 100코인 | 이 노드 (위 '광고', 갈무리 06~08) · android 확인 (`.mission-17/android-verify-r1.md`, 02~04) |
| 중간에 닫으면 0 | android 확인 (09·10, 시작 3초 뒤 앱으로 돌아옴 → claim 없음). 테스트 `test/platform/native-ads.test.ts`·`test/reward/ad.test.ts` |
| 하루 3번 뒤 막힘 | 버튼이 "내일 다시 받을 수 있어요"로 막히는 것은 android 확인 (11·12)과 app 확인(`app-verify-r1.md`, ad-3). 서버가 `429 daily_limit`으로 거절하는 길은 테스트만 (`test/reward/ad.test.ts`, 서버 `test/reward/*`) |
| 광고 본 직후 연결 끊김 → 연결되면 한 번만 | app 확인 (브라우저, 서버 컨테이너를 멈춰 끊음: ad-4·ad-5, 광고 보상 1건). 에뮬레이터의 비행기 모드로는 보지 않았어요. 테스트 `test/integration/ad-reward.test.ts` |
| 스위치를 끄면 버튼이 사라짐 | 다시 켠 뒤: app 확인 (sw-6)·android 확인 (14·18). 쓰는 도중: 이 노드 5 (18) |
| 2.0.0 APK에 새 묶음 → 버튼 없음 | android 확인 (36~38, 2.0.0 rehearsal에 이 브랜치 묶음) |
| 진짜 카카오 연결·이어 하기·로그아웃·삭제 | 이 노드 1~4 |

## 남은 것

- **카카오 쪽 연결**: 로컬에서 지운 운영자의 카카오 계정은 카카오 쪽에서 아직 아케이드박스(앱 1674589)와 이어져 있어요. 운영자가 카카오계정 설정 › 연결된 서비스 관리에서 끊거나, 로컬 서버에 어드민 키를 넣고 `account kakao-unlink-retry`를 돌리면 끊겨요. 로컬 개발 DB(`arcade-m15`)의 `kakao_unlinks`에 그 회원번호가, 운영 기록 #196에 그 해시가 남아 있어요. 카카오 설정에서 직접 끊었다면 `account kakao-unlink-forget --hash <#196의 target_ref>`로 로컬 기다림을 뺄 수 있어요.
- **카카오톡 앱 로그인**: 카카오톡이 깔린 진짜 폰에서 한 번 봐야 해요 (이 확인은 카카오 계정(웹) 길만).
- **스토어용 2.1.0**: 진짜 애드몹 앱 ID·보상형 단위(`2078d12`)로 만든 스토어용 앱과 운영자 폰의 테스트 기기 확인은 출시 때 해요. 확인용 빌드는 늘 구글 테스트 ID예요.
- **광고 개인정보 설정**: 동의가 필요한 지역(유럽 등)에서 줄이 보이는지는 에뮬레이터에서 보지 못했어요 (한국에서 보이지 않는 것만 봄). 흐름은 `test/platform/native-ads.test.ts`가 봐요.
