# 앱 묶음 내보내기

앱의 웹 부분(화면·게임·규칙) 전체를 서명한 zip 하나로 서버에 올리면, 앱이 켤 때 받아 갈아 끼워요 (앱 설계 5.2·5.3).
스토어로 바꾸는 것은 껍데기(안드로이드 앱)뿐이고, 화면과 게임은 이 문서의 명령으로 내보내요.

```text
npm run release (올림: 테스터만 받아요) ─▶ 운영자 폰에서 확인 ─▶ npm run release:publish (모두에게)
                                              └ 문제가 있으면 npm run release:withdraw
내보낸 뒤 문제가 보이면 ─▶ npm run release:rollback
```

- [처음 한 번 하는 준비](#처음-한-번-하는-준비): 서명 키, 구글 로그인 등록, 업로드 키, 카카오 로그인과 애드몹(2.1.0)
- [묶음 내보내기](#묶음-내보내기-올리기--테스터-폰에서-확인--내보내기): 평소에 하는 일
- [거두기와 되돌리기](#거두기와-되돌리기), [실패 보고 보는 법](#실패-보고-보는-법)
- [스토어용 앱 만들기](#스토어용-앱-만들기-안드로이드-200): 껍데기를 바꿀 때만
- [로컬에서 처음부터 끝까지](#로컬에서-처음부터-끝까지): 운영 서버 없이 맥과 에뮬레이터로 해 보기

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run release:keygen` | 운영 서명 키 쌍을 만들어요 (한 번만). 개인 키는 `~/dev/secrit/arcade-box-bundle/private.pem`에 600 권한으로 쓰고 공개 키만 보여 줘요. 이미 있으면 덮어쓰지 않고 멈춰요 |
| `npm run release:keygen -- --dev` | 로컬에서 확인할 때 쓰는 개발용 키 쌍 (`~/dev/secrit/arcade-box-bundle/dev/private.pem`) |
| `npm run release -- --notes "<메모>"` | 테스트·타입 검사 → 빌드(묶음 버전을 넣어서) → `release/<버전>.zip` → 확인(`unzip -t`, 맨 위 `index.html`, 30MB 이하) → SHA-256·크기 → 서명 → `release/<버전>.json` → `admin.sh upload` → `admin.sh app add-version`. 올린 버전은 테스터만 받아요 |
| `npm run release:publish -- <버전>` | 모두에게 내보내요 (`app publish`) |
| `npm run release:withdraw -- <버전>` | 올리기만 한 버전을 거둬요 (`app withdraw`) |
| `npm run release:rollback` | 지금 버전을 거두고 직전에 내보낸 버전으로 되돌려요 (`app rollback`, `--to <버전>`으로 고를 수 있어요) |
| `npm run release:status` | 서버의 버전 목록과 실패 보고 수 (`app list`) |
| `npm run build:android` | 스토어용 앱의 웹을 만들어 `android/`에 넣어요. `app.config.json`의 애드몹 앱 ID·보상형 광고 단위가 비었거나 구글의 테스트 ID이면, 카카오 네이티브 앱 키가 비면 먼저 멈춰요(운영 키를 읽기 전에). `bundlePublicKey`가 운영 키의 공개 키가 아니면(비었거나 개발용·다른 키) 멈춰요. 운영 키가 없는 맥에서는 만들지 않아요 |
| `npm run build:android:rehearsal` | 확인용 앱(`debug`·`rehearsal`)의 웹: 로컬 서버 주소와 개발용 공개 키로 만들어 `android/`에 넣어요 |

모든 서버 명령은 `--local`(로컬 개발 서버)과 `--dry-run`(서버에 닿지 않고 무엇을 할지만 보여 줌)을 받아요.
`publish`·`withdraw`·`rollback`·`release`는 `--reason "<까닭>"`을 받아요 (없으면 도구가 적어요).
바꾸는 명령은 서버의 명령줄 도구가 무엇을 할지 보여 주고 확인(y/N)을 받아요. 터미널이 아니면 `--yes`가 있어야 바뀌어요.

- **버전**은 한국 날짜의 `YYMMDD` + 그날 순번 두 자리예요 (예: `26112801`). 서버의 가장 큰 버전(거둔 것 포함)과 이 컴퓨터의 `release/`에서 가장 큰 버전보다 하나 커요. 같은 값이 묶음 안(`config.bundleVersion`), zip 이름, 서명하는 글, 서버에 등록하는 값에 들어가요. 앱의 시작 화면 맨 아래 `VER 2.0.0 · <버전>`으로 보여요.
- **키**: 개인 키 파일이 저장소 안이거나 그룹·다른 사람이 읽을 수 있으면 멈춰요. 도구는 키의 내용을 화면에 내지 않아요.
  - 운영 키의 자리는 `~/dev/secrit/arcade-box-bundle/private.pem` 하나예요. 환경 변수로 바꾸지 않아요: 시험용 키가 스토어용 판정과 운영 묶음의 서명에 끼어들지 못하게요.
  - 환경 변수 `ARCADE_BUNDLE_KEY`는 로컬 쪽(`--local`, `release:keygen -- --dev`, `build:android:rehearsal`)의 키 경로만 바꿔요. 확인용 앱을 운영 키로 만들어 볼 때는 `ARCADE_BUNDLE_KEY=~/dev/secrit/arcade-box-bundle/private.pem npm run build:android:rehearsal`처럼 넘겨요.
- **스토어용인지 보는 법**: 개발용 키인지를 알아보지 않고, 운영 키의 공개 키와 같은지만 봐요. 광고·카카오 값은 비었거나 구글의 테스트 ID(`ca-app-pub-3940256099942544…`)이면 멈춰요. `npm run build:android`(빌드 전, `app.config.json`)와 Gradle의 `release` 빌드(빌드한 웹 자체, 그리고 매니페스트에 들어갈 애드몹 앱 ID·카카오 키)가 같은 판정을 해요.
- **운영 서버로 올릴 때**(`--local` 없이): 운영 키로 서명하고, `app.config.json`의 `bundlePublicKey`가 운영 키의 공개 키와 같아야 해요. 묶음 안의 공개 키가 다음 묶음을 확인하기 때문이에요. 접속은 `server/scripts/admin.sh`가 읽는 환경 변수(`DEPLOY_HOST`, `DEPLOY_USER`, `GCP_PROJECT_ID`, `GCP_ZONE` …, [`docs/deploy.md`](deploy.md)의 '운영 도구')로 해요.
- `release/`는 git이 무시해요.

## 처음 한 번 하는 준비

순서대로 해요. 1과 2는 앱을 만드는 중에 한 번, 3과 4는 처음 운영에 올릴 때, 5는 광고 보상과 카카오 로그인을 넣은 2.1.0을 낼 때 해요.

### 1. 묶음 서명 키

```bash
npm run release:keygen
# 운영 서명 키를 만들었어요: /Users/<나>/dev/secrit/arcade-box-bundle/private.pem (권한 600, 내용은 보여 주지 않아요)
# 공개 키: <44글자 base64>
```

1. 나온 **공개 키**를 `app.config.json`의 `bundlePublicKey`에 넣고 커밋해요. 공개 키는 비밀이 아니에요.
2. 같은 공개 키를 운영 서버의 `BUNDLE_PUBLIC_KEY`(깃허브 variable, 아래 4의 2)에 넣어요.
3. **개인 키 파일(`private.pem`)을 백업해요** (암호를 건 외장 저장소 같은 곳. 저장소, 깃허브, 서버에는 두지 않아요).
   - 잃으면 묶음을 내보낼 수 없어요. 앱이 들고 있는 공개 키가 그대로라서, 새 키를 넣은 앱을 스토어로 다시 내기 전까지는 새 묶음을 받는 앱이 없어요.
   - 스토어용 앱도 이 키가 있는 맥에서만 만들어져요 (아래 '스토어용 앱 만들기').

### 2. 구글 로그인 등록 (구글 클라우드 콘솔)

앱의 "Google로 로그인"은 구글 클라우드 프로젝트의 OAuth 클라이언트 셋으로 돌아요. 웹 클라이언트 하나와 안드로이드 클라이언트 둘이에요.

| 넣을 값 | 어디서 |
|---|---|
| 패키지 이름 | `com.geonbox.arcadebox` |
| 확인용 빌드(`debug`·`rehearsal`)의 SHA-1 | `cd android && ./gradlew signingReport` → `Variant: rehearsal`(또는 `debug`) 아래 `SHA1:` 줄. 둘 다 이 맥의 디버그 키(`~/.android/debug.keystore`)라서 값이 같아요 |
| 구글 플레이 앱 서명 키의 SHA-1 | 구글 플레이 콘솔 → 아케이드박스 → 테스트 및 출시 → 앱 무결성 → 앱 서명 → '앱 서명 키 인증서'의 SHA-1 |

1. [console.cloud.google.com](https://console.cloud.google.com)에서 프로젝트를 고르거나 만들어요 (예: `arcade-box`).
2. **API 및 서비스 → OAuth 동의 화면(Google 인증 플랫폼)**: 사용자 유형 '외부', 앱 이름 `아케이드박스`, 지원 이메일과 개발자 연락처는 운영자 이메일. 범위는 더하지 않아요 (앱은 ID 토큰의 사용자 고유값만 써요). 게시 상태가 '테스트'이면 테스트 사용자로 넣은 계정만 로그인할 수 있으니, 비공개 테스트 전에 '앱 게시'로 바꾸거나 테스터 계정을 넣어요.
3. **사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID → 웹 애플리케이션**: 이름 `arcade-box web`. 승인된 출처·리디렉션 URI는 비워 둬요. 나온 **클라이언트 ID**(`….apps.googleusercontent.com`)를
   - `app.config.json`의 `googleWebClientId`에 넣고 커밋해요 (비밀이 아니에요. 클라이언트 보안 비밀번호는 쓰지 않아요),
   - 서버의 `GOOGLE_CLIENT_IDS`에 넣어요 (운영은 깃허브 variable, 로컬은 아래 '진짜 구글 로그인과 운영 키로 해 보기').
4. 같은 화면에서 **OAuth 클라이언트 ID → Android**를 두 번 만들어요. 패키지 이름은 둘 다 `com.geonbox.arcadebox`이고, SHA-1은 하나는 확인용 빌드의 값, 하나는 앱 서명 키의 값이에요. 이 둘의 클라이언트 ID는 앱과 서버 어디에도 넣지 않아요 (구글이 앱의 서명을 알아보는 데만 써요).
   - 앱 서명 키는 구글 플레이 콘솔에 AAB를 처음 올린 뒤에 생겨요. 그 전이면 확인용 빌드의 것만 먼저 만들어요.
   - **Android 클라이언트가 없으면 로그인이 되지 않아요.** 웹 클라이언트만 있으면 로그인 창은 뜨지만 Google이 `[16] Account reauth failed`로 끝내고, 앱은 "Google 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요."를 보여요 (2026-12-01 전의 묶음은 아무 글 없이 [Google로 로그인] 버튼으로 돌아와요. 서버에는 `POST /v2/auth/nonce`만 오고 `/v2/auth/link`는 오지 않아요). 이때는 이 프로젝트에 패키지 `com.geonbox.arcadebox`와 **그 폰에 깔린 앱을 서명한 키**의 SHA-1로 된 Android 클라이언트가 있는지 봐요: 확인용 빌드는 디버그 키, 구글 플레이에서 받은 앱은 앱 서명 키예요. 새로 만들면 구글에 적용되기까지 몇 분에서 몇 시간이 걸릴 수 있어요.
   - 깔린 앱의 서명 지문은 `keytool -printcert -jarfile <apk>`나 `apksigner verify --print-certs <apk>`로 볼 수 있어요.

### 3. 업로드 키 (구글 플레이)

스토어용 AAB에 서명하는 키예요. [`docs/android.md`](android.md)의 '서명 키 만들기 (업로드 키)'대로 `~/dev/secrit/arcade-box-android/`에 만들어요. 이미 있으면 그대로 써요.

### 4. 운영에 올릴 때 — 처음 출시 (운영자가 때를 정해요)

처음에는 운영 서버를 부르는 v2 앱이 어느 폰에도 없어요 (확인용 앱은 운영 주소로 만들 수 없어요). 그래서 테스터 폰으로 먼저 보는 차례를 쓸 수 없고, 아래 차례로 한 번 해요. 그 뒤부터는 '묶음 내보내기'의 차례를 따라요.

1. **로컬에서 먼저 봐요**: 아래 '진짜 구글 로그인과 운영 키로 해 보기'로, 내보낼 커밋을 운영 키·진짜 구글 로그인·코드 줄이기를 켠 앱으로 확인해요. 처음 묶음은 테스터 확인 없이 내보내서 이것이 그 확인이에요.
2. **깃허브 variable**: `BUNDLE_PUBLIC_KEY`(1의 공개 키), `GOOGLE_CLIENT_IDS`(2의 웹 클라이언트 ID), 필요하면 `ALLOWED_ORIGINS`, 배포 잠금을 푸는 `ALLOW_SERVER_V2_DEPLOY=yes` ([`docs/deploy.md`](deploy.md)).
3. **개인정보처리방침·이용약관의 시행일**: 새 방침은 서버 v2를 배포해야 `/privacy`·`/terms`에 올라가고, 문서에는 "시행 7일 전부터 알려요"라고 적혀 있어요. 배포하는 날이 두 문서의 시행일보다 7일 넘게 앞서지 않으면 `docs/privacy-policy.md`·`docs/terms.md`의 시행일(과 약관 부칙)을 배포일 + 7일 뒤로 고치고 `cd server && npm run legal`을 돌려 커밋해요.
4. **서버 v2 배포**: Actions → `서버 배포`. 새 DB면 `server/scripts/admin.sh seed --reason "처음 자료"`.
5. **게임 가격**: 처음 세 게임(핀볼, 지뢰찾기, 벽돌깨기)은 기본 게임이라 누구나 가져요 (값 없음). 뒤에 더하는 게임은 3,000코인에 팔아요 (`product add … --access purchase` 뒤 `price set <상품ID> COIN 3000`). 지금 값은 `server/scripts/admin.sh product list`로 봐요 ([`server/README.md`](../server/README.md)).
6. **처음 묶음 N을 올리고 바로 내보내요**: `npm run release -- --notes "2.0.0 첫 묶음"` → `npm run release:publish -- <N> --reason "2.0.0 첫 묶음"`. 아직 v2 앱을 가진 사람이 없어서 테스터만 먼저 받게 할 까닭이 없어요.
7. **스토어용 앱**: `ARCADE_BUNDLE_VERSION=<N>`으로 아래 '스토어용 앱 만들기'의 2·3을 해서 AAB를 만들고, 구글 플레이 콘솔의 비공개 테스트(또는 내부 테스트)에 올려요.
8. **구글 로그인의 스토어 앱 클라이언트**: 처음 올리면 구글 플레이가 앱 서명 키를 만들어요. 그 SHA-1로 Android 클라이언트를 하나 더 만들어요 (준비 2의 4). 이것이 없으면 스토어에서 받은 앱의 구글 로그인이 되지 않아요.
9. **운영자 폰을 테스터로**: 폰에 스토어에서 앱을 받아 켜고, 시작 화면 맨 아래 `VER 2.0.0 · <N>`인지 봐요. 설정 → 계정의 사용자 번호로 아래 '묶음 내보내기'의 1을 해요. 구글 로그인도 한 번 해 봐요.
10. **구글 플레이 데이터 보안 양식**: 운영자 서버가 모으는 것은 '사용자 ID(기기를 알아보는 값 = 기기 비밀값의 해시, 계정을 연결하면 구글 계정의 고유값·카카오 회원번호)', '앱 활동(게임 기록, 출석·광고 보상 기록)', '구매 기록(게임 안 코인으로 산 것)'이고 공유하지 않아요. 2.1.0부터는 앱 안의 애드몹 SDK가 모으는 것도 적어요 (아래 5의 '구글 플레이 콘솔'). '전송 중 암호화', '삭제 요청 가능(앱의 설정 → 계정 삭제)'. 이메일·이름·연락처는 수집하지 않아요. 무엇을 모으는지의 원본은 [`docs/privacy-policy.md`](privacy-policy.md)예요 (서버가 `/privacy`로 보여 줘요).
11. **예전 토스 미니앱의 기록**: 서버 v2를 배포하면 미니앱은 서버를 쓸 수 없어요. 미니앱을 접기로 정하면 [`server/README.md`](../server/README.md)의 'v1 테이블 지우기'로 그 기록을 지워요 (개인정보처리방침 1절이 그렇게 약속해요).

### 5. 카카오 로그인과 애드몹 (2.1.0을 낼 때 한 번)

광고 보상과 카카오 로그인(광고·카카오 설계)에 필요한 바깥 준비예요. 공개 값 셋(`kakaoNativeAppKey`, `admobAppId`, `admobRewardedUnitId`)은 `app.config.json`에 넣고 커밋해요. 셋 가운데 하나라도 비었거나 애드몹 값이 구글의 테스트 ID이면 스토어용 앱이 만들어지지 않아요 (위 '명령'의 `build:android`와 Gradle의 `release`).

**카카오 개발자 사이트** ([developers.kakao.com](https://developers.kakao.com) → 내 애플리케이션. 지금 앱은 ID 1674589 `아케이드박스`)

1. 앱을 만들고 **카카오 로그인**과 **OpenID Connect**를 켜요. 앱은 카카오 ID 토큰의 회원번호(`sub`)만 써요.
2. 동의항목은 닉네임(`profile_nickname`)만 **'이용 중 동의'**로 두고 나머지는 '사용 안 함'이에요. 카카오가 국외 이전 정보를 등록하려면 동의항목이 하나 있어야 해서 둔 것이고, 앱은 닉네임 동의를 요청하지 않아요 (그래서 동의 화면에 닉네임이 나오지 않아요). 혹시 토큰에 닉네임이 들어와도 서버는 ID 토큰에서 `sub`와 `nonce`만 꺼내고 저장하지 않아요 (서버 테스트 `test/account/kakao-link.test.ts`가 지켜요).
   - 개인정보 → **국외 이전 정보**: 이전되는 국가 미국, 법인명 Google LLC (Google Cloud), 연락처 `https://cloud.google.com/terms/cloud-privacy-notice`. 카카오 로그인 동의 화면에 '(필수) 개인정보 국외이전 제3자 제공 동의' 한 줄이 나와요. 개인정보처리방침 3·4번과 이용약관 제11조가 이 동의를 적고 있어요 (방침 4번 표의 국외 이전은 모두 방침 공개로, 「개인정보 보호법」 제28조의8 제1항 제3호. 카카오 계정은 여기에 더해 이 동의).
3. 앱 키 → **네이티브 앱 키**의 Android 플랫폼에 패키지 `com.geonbox.arcadebox`와 **키 해시** 세 가지를 넣어요. 키 해시는 서명 인증서 SHA-1의 base64예요.

   | 키 해시 | 만드는 법 |
   |---|---|
   | 이 맥의 디버그 키 (확인용 빌드 `debug`·`rehearsal`) | `keytool -exportcert -alias androiddebugkey -keystore ~/.android/debug.keystore -storepass android \| openssl sha1 -binary \| openssl base64` |
   | 업로드 키 | `keytool -exportcert -alias upload -keystore ~/dev/secrit/arcade-box-android/upload.jks \| openssl sha1 -binary \| openssl base64` (비밀번호는 직접 입력) |
   | 구글 플레이 앱 서명 키 (스토어에서 받은 앱) | 플레이 콘솔 → 앱 무결성 → 앱 서명 → '앱 서명 키 인증서'의 SHA-1에서 콜론을 빼고 `echo <SHA-1> \| xxd -r -p \| openssl base64` |

   그 폰의 앱을 서명한 키의 해시가 없으면 카카오가 로그인을 키 해시 오류로 끝내고, 앱은 "카카오 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요."를 보여요.
4. **네이티브 앱 키**(공개 값)를 `app.config.json`의 `kakaoNativeAppKey`에 넣고 커밋해요. 같은 값을 서버의 `KAKAO_APP_KEYS`(깃허브 variable, 여럿이면 쉼표)에 넣어요. 카카오 ID 토큰의 대상(`aud`)이 이 키라서 둘이 다르면 카카오 연결이 모두 `401 token_invalid`이에요.
5. **어드민 키**(비밀값)는 운영자가 앱 키 화면에서 복사해 깃허브 secret `KAKAO_ADMIN_KEY`에 직접 넣어요. 저장소·앱·채팅·로그에 두지 않아요. 계정을 지울 때 서버가 카카오 연결을 끊는 데만 써요. 없으면 끊기를 미루고 운영 기록에 남겨요 ([`docs/deploy.md`](deploy.md)의 '광고 보상과 카카오 로그인 켜고 끄기'). REST API 키와 클라이언트 시크릿은 쓰지 않아요.
   - 넣기 전에 **앱 1674589(`아케이드박스`)의 앱 키 화면에 있는 어드민 키**인지 확인해요. 다른 카카오 앱의 어드민 키면 모든 회원번호가 "이 앱에 연결되지 않은 사용자"(-101)로 와서, 서버가 끊은 것으로 보고 기다림을 지워 버려요 (카카오 쪽 연결은 그대로 남음). 운영에서 처음 카카오 계정을 지운 뒤 서버 로그에 `[kakao] 카카오 쪽에서 이미 끊긴 사용자예요` 경고가 없는지 봐요.

**애드몹** ([admob.google.com](https://admob.google.com))

1. 앱 → 앱 추가: Android, 이름 `아케이드박스`. 공개 출시 전에는 스토어에 등록되지 않은 앱으로 만들고, 스토어와 잇는 것은 공개 출시 날 해요 (아래 '스위치를 켜는 때'의 3). 나온 **앱 ID**(`ca-app-pub-…~…`)를 `app.config.json`의 `admobAppId`에 넣어요. Gradle이 스토어용 매니페스트에 넣어요.
2. 광고 단위 → **보상형**: 이름 `광고 보고 코인`. 보상 값은 앱이 쓰지 않아요 (받는 코인은 서버 설정 `ad_reward_coins`, 하루 횟수는 `ad_rewards_per_day`). 나온 **광고 단위 ID**(`ca-app-pub-…/…`)를 `admobRewardedUnitId`에 넣어요.
3. 개인 정보 보호 및 메시지 → 유럽 규정(GDPR) **동의 메시지**를 만들어 이 앱에 게시해요. 개인정보처리방침 주소는 `https://arcade-api.geonbox.com/privacy`. 동의가 필요한 지역의 사용자에게 앱이 이 창을 띄우고(UMP), 그 지역에서는 설정에 '광고 개인정보 설정' 줄이 보여요. 한국에서는 창도 줄도 나오지 않아요.
4. 설정 → **테스트 기기**에 운영자 폰을 더해요 (폰의 설정 › Google › 광고에 나오는 광고 ID). 공개 출시 전에 진짜 광고 단위로 볼 때는 이 폰으로만 봐요: 테스트 광고 표시가 붙고 눌러도 계정이 막히지 않아요.
5. 확인용 빌드(`debug`·`rehearsal`)와 개발 서버는 `app.config.json`과 상관없이 구글의 테스트 ID(앱 `ca-app-pub-3940256099942544~3347511713`, 보상형 `ca-app-pub-3940256099942544/5224354917`)를 써요.
6. **app-ads.txt**: 애드몹 → 앱 → app-ads.txt에 나오는 한 줄(`google.com, pub-<게시자 ID>, DIRECT, …` 꼴)을 그대로, 구글 플레이 등록 정보의 **개발자 웹사이트** 호스트의 맨 위 폴더에 `app-ads.txt`로 올려요 (`https://<호스트>/app-ads.txt`). 애드몹의 수집기는 그 호스트와 한 단계 위 도메인까지 보고, `www.`·`m.`은 보지 않아요. 어디에 둘지는 개발자 웹사이트 주소에 따라 운영자가 정해요: 서버(`arcade-api.geonbox.com`)에 두려면 서버에 정적 경로를 더하는 작은 작업이 필요해요 (지금은 없어요). 올린 뒤 애드몹의 app-ads.txt 상태가 확인됨이 되는지 봐요. 없거나 틀리면 광고가 적게 나와요.

**구글 플레이 콘솔** (2.1.0을 올릴 때)

- 앱 콘텐츠 → **광고 포함**: '예'.
- **데이터 보안**: 위 4의 10에 더해, 애드몹 SDK가 모으는 것을 구글의 'Google Mobile Ads SDK 데이터 공개' 표대로 적어요 (구글은 아래를 광고·분석·사기 방지 목적으로 **자동으로 수집하고 공유**한다고 적어요. 전송 중 암호화).
  - IP 주소 (기기의 대략적인 위치를 짐작하는 데 쓰일 수 있음) → 위치 › 대략적인 위치
  - 사용자의 제품 상호작용 (앱 실행, 탭, 동영상 보기) → 앱 활동 › 앱 상호작용
  - 진단 정보 (비정상 종료 기록, 앱 실행 시간 등) → 앱 정보 및 성능 › 비정상 종료 로그·진단
  - 기기와 계정의 ID (광고 ID, 앱 세트 ID) → 기기 또는 기타 ID
  - 사용자 ID에 카카오 회원번호를 더해요 (운영자 서버, 공유 안 함)
  - 양식의 답이 개인정보처리방침의 3·4번과 맞는지 함께 봐요.

**스위치를 켜는 때** (켜고 끄는 명령은 [`docs/deploy.md`](deploy.md)의 '광고 보상과 카카오 로그인 켜고 끄기')

1. 새 개인정보처리방침·이용약관(광고·카카오, 시행일 2026년 12월 9일)을 담은 서버를 배포해요. 배포일 + 7일이 시행일보다 늦으면 두 문서의 시행일(과 약관 부칙)을 배포일 + 7일로 고치고 `cd server && npm run legal`을 돌려 커밋해요 (위 4의 3과 같은 규칙).
2. **카카오 로그인**: 새 방침의 **시행일**에 `config set kakao_login_enabled 1`. 그 전에 운영 서버에 `KAKAO_APP_KEYS`가 들어가 있어야 해요.
3. **애드몹 앱을 스토어와 잇기**: 구글 플레이 **공개 출시 뒤**(앱이 스토어에 보이면) 애드몹 → 앱 → 아케이드박스 → 앱 설정 → **앱 스토어 세부정보** 추가에서 구글 플레이의 `com.geonbox.arcadebox`를 찾아 이어요. 이은 뒤 애드몹의 app-ads.txt 상태가 확인됨인지 봐요 (준비 5 애드몹의 6. 스토어와 잇기 전에는 '검토 필요 · 광고 게재 제한'이에요).
4. **광고**: 구글 플레이 **공개 출시 날**, 3 다음에 `config set ads_enabled 1`. 비공개 테스트 동안에는 꺼 둬요: 애드몹이 앱을 스토어 정보와 잇지 못해 광고가 적게 나오고, 테스터가 코인을 모으려고 광고를 누르면 부정 클릭으로 애드몹 계정이 막힐 수 있어요.
5. 문제가 생기면 그 스위치를 `0`으로 해요. 서버는 바로 받지 않고(`403 feature_off`), 쓰던 앱은 그 응답을 받는 순간 버튼을 숨겨요. 다른 앱의 버튼은 목록을 다시 받을 때(켤 때, 받은 지 10분 넘어 메인 화면을 열 때) 사라져요.

## 묶음 내보내기 (올리기 → 테스터 폰에서 확인 → 내보내기)

1. **운영자 폰을 테스터로 (한 번만).** 폰의 앱 → 설정 → 계정 → '사용자 번호'를 눌러 복사해요. 그 번호로:
   ```bash
   server/scripts/admin.sh user tester <사용자 번호> on --reason "운영자 폰"
   ```
   계정을 연결했다면 같은 계정으로 들어간 다른 폰도 테스터예요 (테스터 표시는 사용자에 붙어요).
2. **올려요.** 커밋한 코드에서:
   ```bash
   npm run release -- --notes "벽돌깨기 패들 색 고침"
   # … 올렸어요: 26120101 (테스터만 받아요). 확인한 뒤 npm run release:publish -- 26120101
   ```
   테스트·타입 검사가 실패하면 올리지 않아요. 서버가 받아들이지 않으면(서명, 버전) `release/<버전>.json`이 `uploaded: false`로 남고 다음에 같은 번호를 다시 써요.
3. **테스터 폰에서 확인해요.** 앱을 완전히 닫았다가 켜요 (뒤에 30분 넘게 있던 앱은 메인 화면으로 돌아오기만 해도 다시 확인해요).
   - 시작 화면이 `UPDATE` · "새 버전 받는 중"을 지나 `READY`가 되고, 꼬리표 옆에 `TEST`, 맨 아래 `VER 2.0.0 · <버전>`이 보여요.
   - 고친 곳과 게임 하나를 해 봐요. 다른(테스터가 아닌) 폰은 아직 받지 않아요.
4. **모두에게 내보내요.**
   ```bash
   npm run release:publish -- 26120101 --reason "테스터 폰에서 확인"
   npm run release:status
   ```
   다른 폰은 다음에 켤 때 받아요.

## 거두기와 되돌리기

| 언제 | 명령 | 앱에서 |
|---|---|---|
| 올리기만 하고 아직 내보내지 않았는데 문제가 있음 | `npm run release:withdraw -- <버전> --reason "…"` | 테스터 폰도 더는 받지 않아요. 이미 받은 테스터 폰은 다음에 켤 때 지금 내보낸 버전으로 돌아가요 |
| 내보낸 뒤 문제가 보임 | `npm run release:rollback -- --reason "…"` | 지금 버전을 거두고 직전에 내보낸 버전이 '지금 버전'이 돼요. 폰은 다음에 켤 때 그 버전을 받거나(기기에 남아 있으면 바로) 갈아 끼워요 |
| 더 앞의 버전으로 | `npm run release:rollback -- --to <버전> --reason "…"` | 위와 같아요 |

- 되돌린 버전이 앱에 들어 있던 묶음보다 낮으면, 그 앱은 받지 않고 지금 묶음에 머물러요 (스토어에서 새 앱을 받은 직후 뒤로 가지 않게. 앱 설계 5.2의 4번 줄).
- 거둔 번호는 다시 쓰지 않아요. 고친 묶음은 `npm run release`로 새 번호를 받아요.
- 켜지지 않는 묶음(첫 화면이 10초 안에 뜨지 않음)은 앱이 스스로 들어 있던 묶음으로 돌아오고 그 버전을 다시 받지 않아요. 그래도 고친 묶음을 내기 전까지 되돌려 두는 것이 좋아요.

## 실패 보고 보는 법

```bash
npm run release:status
# 지금 버전: 26120101
# 26120101  live  1834512B  shell 2  실패 보고 0  ← 지금  벽돌깨기 패들 색 고침
# 26112802  withdrawn  1834020B  shell 2  실패 보고 3
```

- **실패 보고**는 그 버전을 받았지만 켜지지 않아(10초 안에 "켜졌다"고 알리지 못해) 되돌아간 폰, 또는 받은 파일이 세 번 깨진 폰이 다음에 켤 때 한 번 알려 온 수예요. 누가 보냈는지는 남기지 않아요.
- 로그인 없이 누구나 보낼 수 있는 값이라 참고값이에요. 내보낸 뒤 수가 오르면 테스터 폰으로 그 버전을 켜 보고 되돌릴지 정해요.
- 상태: `uploaded`(테스터만), `live`(모두), `withdrawn`(거둠).

## 스토어용 앱 만들기 (안드로이드 2.0.0)

껍데기(부품, 권한, 첫 화면)를 바꿀 때만 해요. 스토어용 앱에는 그때의 묶음이 하나 들어가요. **그 묶음과 같은 버전을 서버에도 내보내야** 새로 설치한 사람이 켜자마자 같은 것을 다시 받지 않아요.

준비: 운영 키(`~/dev/secrit/arcade-box-bundle/private.pem`), 업로드 키와 `keystore.properties`(`~/dev/secrit/arcade-box-android/`), `app.config.json`에 운영 공개 키와 웹 클라이언트 ID(2.1.0부터는 애드몹 앱 ID·보상형 단위 ID·카카오 네이티브 앱 키도, 준비 5), JDK 21, `node`가 PATH에 있음.

```bash
# 1. 같은 커밋에서 묶음을 올리고 테스터 폰에서 확인한 뒤 내보내요 (위의 '묶음 내보내기'). 그 버전을 N이라 해요
#    처음 출시 때는 테스터 폰이 없어요: 위 '4. 운영에 올릴 때 — 처음 출시'의 차례로 해요
npm run release -- --notes "스토어용 2.0.0과 같은 묶음"
npm run release:publish -- <N> --reason "스토어용 2.0.0과 같은 묶음"

# 2. 스토어용 웹: 공개 키가 운영 키의 것인지 보고, 묶음 버전 N을 넣어 빌드해 android/에 넣어요
ARCADE_BUNDLE_VERSION=<N> npm run build:android

# 3. AAB (Gradle이 시작 전에 android/의 웹을 다시 확인해요)
cd android
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
ARCADE_KEYSTORE_PROPERTIES=~/dev/secrit/arcade-box-android/keystore.properties \
ANDROID_VERSION_CODE=5 ./gradlew :app:bundleRelease
# → android/app/build/outputs/bundle/release/app-release.aab
```

- `ANDROID_VERSION_CODE`는 올릴 때마다 1씩 올려요. `2.0.0`은 **5**예요 (`1.0.2`가 4). `2.1.0`은 **6**이고 `build.gradle`의 기본값이라 따로 주지 않아도 돼요. 마지막으로 만든 값은 [`docs/android.md`](android.md)에 적어 둬요.
- 2가 멈추면: `bundlePublicKey`가 비었거나 운영 키의 것이 아니에요(1을 다시 봐요), 또는 이 맥에 운영 키가 없어요.
- 3이 `스토어용 웹이 아니라 release를 만들지 않아요`로 멈추면: 마지막에 `android/`에 넣은 웹이 확인용 웹이에요 (`build:android:rehearsal`을 그 뒤에 돌렸음). 2를 다시 해요.
- 만든 AAB는 운영자가 구글 플레이 콘솔 → 테스트 및 출시 → 비공개 테스트에 올려요. 처음 올린 뒤 생기는 앱 서명 키의 SHA-1로 구글 로그인의 안드로이드 클라이언트를 만들어요 (준비 2의 4).
- 확인용 앱(`rehearsal`)과 스토어 앱은 앱 ID가 같아서 한 폰에 함께 깔리지 않아요. 테스터 폰에 확인용 앱이 있으면 지우고 스토어에서 받아요.

## 로컬에서 처음부터 끝까지

운영 서버 없이 이 맥의 로컬 서버와 안드로이드 에뮬레이터(또는 USB로 연결한 폰)로 올리기 → 받기 → 내보내기 → 되돌리기를 해 봐요. 키는 개발용 키를 쓰고, 운영 쪽 명령은 건드리지 않아요.

```bash
# 1. 개발용 키 (한 번만). 나온 공개 키를 2의 BUNDLE_PUBLIC_KEY에 넣어요
npm run release:keygen -- --dev
#    다른 자리에 둔 키를 쓰려면 아래 모든 명령 앞에 ARCADE_BUNDLE_KEY=<키 경로>를 붙여요

# 2. 로컬 서버 (server 폴더). 서버 8080, DB 5432가 이 맥에서만 열려요.
#    다른 프로젝트와 겹치면 DEV_DB_PORT=55432 DEV_SERVER_PORT=58080을 앞에 붙이고, 아래의 8080을 모두 그 포트로 바꿔요
cd server
BUNDLE_PUBLIC_KEY=<공개 키> docker compose -f docker-compose.dev.yml up -d --build
docker compose -f docker-compose.dev.yml exec server node src/cli.ts seed --reason "처음 자료" --yes   # 새 DB일 때만
curl -s http://localhost:8080/healthz      # {"ok":true}
cd ..

# 3. 확인용 앱의 웹과 앱. ARCADE_DEV_LOGIN=1이면 개발용 로그인(구글 대신 지어낸 계정)이 켜져요.
#    설정은 release/local.json에 적혀서 5의 묶음도 같은 설정으로 빌드돼요
ARCADE_LOCAL_API_BASE=http://localhost:8080 ARCADE_DEV_LOGIN=1 npm run build:android:rehearsal
(cd android && JAVA_HOME=$(/usr/libexec/java_home -v 21) ./gradlew :app:assembleDebug :app:assembleRehearsal)
#    → android/app/build/outputs/apk/debug/app-debug.apk, android/app/build/outputs/apk/rehearsal/app-rehearsal.apk

# 4. 에뮬레이터에 깔고 로컬 서버에 닿게 해요 (adb devices로 이름을 보고 -s <이름>으로 골라요)
adb -s <이름> install -r android/app/build/outputs/apk/rehearsal/app-rehearsal.apk
adb -s <이름> reverse tcp:8080 tcp:8080
#    앱을 켜면 시작 화면 → 메인 화면. 설정 → 계정의 '사용자 번호'를 적어 둬요

# 5. 묶음을 올리고(테스터만), 그 폰을 테스터로 정하고, 확인한 뒤 내보내요
npm run release -- --local --notes "로컬 확인"
(cd server && docker compose -f docker-compose.dev.yml exec server node src/cli.ts user tester <사용자 번호> on --reason "에뮬레이터" --yes)
#    앱을 닫았다 켜면 UPDATE → READY와 TEST 꼬리표, 맨 아래 VER 2.0.0 · <버전>
npm run release:publish -- <버전> --local
npm run release:status -- --local

# 6. 되돌리기: 하나 더 올려 내보낸 뒤 되돌리면, 다음에 켤 때 직전 버전이 돼요
npm run release -- --local --notes "로컬 확인 2"
npm run release:publish -- <새 버전> --local
npm run release:rollback -- --local
```

- `docker compose`에 프로젝트 이름을 줬거나(`-p <이름>`) 덮어쓰기 파일을 썼으면 같은 것을 도구에도 알려요: 프로젝트 이름은 `COMPOSE_PROJECT_NAME=<이름>`으로 넘겨요 (`npm run release -- --local`이 그 이름의 컨테이너를 불러요).
- 에뮬레이터와 테스터 폰(USB)은 `adb reverse tcp:<포트> tcp:<포트>`로 맥의 로컬 서버를 `http://localhost:<포트>`로 불러요. 앱의 화면은 `https://localhost`에서 뜨지만 `http://localhost`는 브라우저가 믿을 만한 주소로 봐서 섞인 콘텐츠로 막히지 않아요. 에뮬레이터를 다시 켜면 `adb reverse`를 다시 해요. 확인용 빌드(`debug`·`rehearsal`)만 `localhost`와 `10.0.2.2`에 평문을 열어요. 스토어용(`release`)에는 평문·섞인 콘텐츠 허용이 없어요.
- `release --local`은 확인용 앱에 넣은 공개 키(`release/local.json`)와 지금 서명 키가 다르면 멈춰요. 앱이 그 묶음을 받지 않기 때문이에요. 키를 바꿨으면 3부터 다시 해요.
- `rehearsal`은 `release`와 같은 설정(코드 줄이기 포함)에 디버그 키로 서명해요. 스토어에 올릴 앱과 가장 가까운 것이라 확인은 이것으로 해요. `debug`는 웹뷰를 크롬(`chrome://inspect`)에서 들여다볼 수 있어요.
- Gradle의 `release` 빌드는 시작하기 전에 `android/`에 들어 있는 웹을 묶음 도구로 확인해요 (`node tools/release/cli.ts store-check --web android/app/src/main/assets/public`, 저장소 맨 위에서). 서버 주소가 `app.config.json`의 것이고, 개발용 로그인이 꺼져 있고, 공개 키가 운영 키의 것이고, `connect-src`가 서버 주소 하나이고, 로컬 서버 주소가 없어야 해요. 확인용 웹이 들어 있으면 멈춰요.
- `--dry-run`의 기록은 `release/<버전>.dry-run.json`이라 버전 번호를 쓰지 않아요. `release/<버전>.json`의 `uploaded`는 서버가 `app add-version`을 받아들인 뒤에야 `true`가 돼요. 묶음에 숨은 파일·심볼릭 링크·소스맵이 있으면 묶지 않아요.
- 다 쓰면 `cd server && docker compose -f docker-compose.dev.yml down` (자료를 지우려면 `-v`).

### 진짜 구글 로그인과 운영 키로 해 보기

스토어에 낼 것과 같은 조건(진짜 구글 로그인, 운영 키로 서명한 묶음, 코드 줄이기)을 로컬에서 봐요. 준비 1·2를 마친 뒤에 해요.

1. 로컬 서버를 개발용 로그인 없이 다시 띄워요. 저장소의 compose 파일은 고치지 않고, 저장소 밖에 덮어쓰기 파일을 둬요 (예: `~/arcade-local/real.override.yml`):
   ```yaml
   services:
     server:
       environment:
         AUTH_DEV: "0"
         GOOGLE_CLIENT_IDS: <웹 클라이언트 ID>
   ```
   ```bash
   cd server
   BUNDLE_PUBLIC_KEY=<운영 공개 키> docker compose -f docker-compose.dev.yml -f ~/arcade-local/real.override.yml up -d --build
   cd ..
   ```
2. 확인용 앱을 운영 키와 진짜 로그인으로 만들어요 (`ARCADE_BUNDLE_KEY`는 로컬 쪽 키 경로만 바꿔요):
   ```bash
   ARCADE_BUNDLE_KEY=~/dev/secrit/arcade-box-bundle/private.pem ARCADE_LOCAL_API_BASE=http://localhost:8080 ARCADE_DEV_LOGIN=0 npm run build:android:rehearsal
   (cd android && ./gradlew :app:assembleRehearsal)
   ```
3. 깔고 설정 → 계정 → Google로 로그인. 묶음은 `ARCADE_BUNDLE_KEY=<운영 키> npm run release -- --local …`로 올려요. 개발용 키로 서명한 묶음은 서버가 받지 않고(공개 키가 달라요), 서버를 거쳐 오더라도 앱이 받지 않아요.

### 진짜 카카오 로그인과 테스트 광고로 해 보기

준비 5의 카카오 앱이 있으면, 로컬 서버와 확인용 앱으로 진짜 카카오 계정의 연결·이어 하기·로그아웃·삭제를 볼 수 있어요. 광고는 확인용 빌드라 늘 구글의 테스트 광고예요. 한 일의 예는 [`docs/verification/2026-12-ads-kakao.md`](verification/2026-12-ads-kakao.md)에 있어요.

1. 로컬 서버를 개발용 로그인 없이 띄우고 카카오 키와 스위치를 넣어요. 저장소 밖 덮어쓰기 파일에 `AUTH_DEV: "0"`, `KAKAO_APP_KEYS: <네이티브 앱 키>`, `GOOGLE_CLIENT_IDS: <웹 클라이언트 ID>`를 두고(개발용 로그인을 끄면 구글 로그인도 진짜로 확인해서, `GOOGLE_CLIENT_IDS`가 없으면 구글 로그인이 모두 거절돼요. 어드민 키는 넣지 않으면 삭제 때 끊기가 기다림 표에 남아요), 뜬 뒤 `config set kakao_login_enabled 1`·`config set ads_enabled 1`.
2. `app.config.json`에 `kakaoNativeAppKey`가 들어간 커밋에서 `ARCADE_LOCAL_API_BASE=http://localhost:<포트> ARCADE_DEV_LOGIN=0 npm run build:android:rehearsal` → `(cd android && ./gradlew :app:assembleRehearsal)` → 깔고 `adb reverse`.
3. 설정 → 계정 → 카카오로 로그인. 이 맥의 디버그 키 해시가 카카오 앱에 있어야 해요 (준비 5의 3).
