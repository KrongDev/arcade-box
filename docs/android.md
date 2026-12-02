# 안드로이드 앱 (구글 플레이)

아케이드박스 안드로이드 앱을 만들고 구글 플레이에 내는 방법이에요. 앱 v2(`2.0.0`)부터 안드로이드 앱이 아케이드박스의 본 앱이에요. 지금 버전은 `2.1.0`(광고 보상과 카카오 로그인의 부품을 더함)이에요.

## 무엇이 들어가나

- 안드로이드 앱은 **껍데기**예요: Capacitor 8과 부품 다섯(묶음 갈아 끼우기 `@capawesome/capacitor-live-update`, 구글 로그인 `@capawesome/capacitor-google-sign-in`, 비밀값 저장 `@aparajita/capacitor-secure-storage`, 보상형 광고 `@capacitor-community/admob`, 우리가 만든 카카오 로그인 부품 `KakaoLogin`(`android/app/src/main/java/com/geonbox/arcadebox/kakao/`, 카카오 SDK `v2-user`)). 폰 기능만 맡아요.
- 애드몹 앱 ID와 카카오 네이티브 앱 키는 `app.config.json`(웹과 같은 파일)에서 Gradle이 읽어 매니페스트와 카카오 SDK에 넣어요. 확인용 빌드(`debug`·`rehearsal`)는 구글의 테스트 앱 ID를 써요. 카카오 키가 비면 카카오 부품을 등록하지 않아서 카카오 로그인 버튼이 없어요. 카카오 로그인은 그 앱을 서명한 키(이 맥의 디버그 키, 업로드 키, 구글 플레이 앱 서명 키)의 키 해시가 카카오 앱에 있어야 돼요. 카카오 앱과 애드몹을 만드는 법은 [`docs/release.md`](release.md)의 '처음 한 번 하는 준비' 5예요.
- `2.0.0` 앱도 새 묶음을 받아요(껍데기 번호 2 그대로). 그 앱에는 애드몹·카카오 부품이 없어서 묶음이 광고·카카오 버튼을 그리지 않아요.
- 화면·게임·규칙은 **웹 묶음**에 있어요. 앱에는 만들 때의 묶음이 하나 들어 있고, 켤 때 서버에서 새 묶음을 받아 갈아 끼워요. 묶음을 만들고 내보내는 법은 [`docs/release.md`](release.md)에 있어요.
- 기록(코인, 산 게임과 아이템, 게임 기록)은 서버(`https://arcade-api.geonbox.com`)에 저장해요. 손님으로 시작하고, 구글 계정을 연결하면 다른 폰에서도 이어져요.
- 권한은 인터넷, 진동, 연결 상태(`ACCESS_NETWORK_STATE`, 연결이 돌아오면 못 보낸 판을 바로 보내려고)와, `2.1.0`부터 애드몹 광고 SDK가 더하는 광고 ID(`AD_ID`), 안드로이드 광고 서비스(`ACCESS_ADSERVICES_AD_ID`·`ATTRIBUTION`·`TOPICS`), 광고 SDK가 쓰는 WorkManager의 `WAKE_LOCK`·`FOREGROUND_SERVICE`예요. 모두 묻는 창이 없어요. 카카오 SDK는 권한을 더하지 않아요(카카오톡 앱과 브라우저를 찾는 `<queries>`만). 비밀값 저장 부품이 끌어오는 생체 인증 권한 둘은 뺐어요.
  - 이 목록은 `android/app/build.gradle`의 `ALLOWED_PERMISSIONS`예요. 빌드할 때마다 합쳐진 매니페스트와 견줘서, 의존성이 권한을 더하거나 빼면 빌드가 멈춰요. 바꿀 때는 데이터 보안 양식도 함께 봐요.
- 안드로이드 백업과 기기 옮기기에 앱 자료를 넣지 않아요 (`allowBackup="false"`, `data_extraction_rules.xml`).
- 광고는 사용자가 누를 때만 나오는 보상형 광고뿐이에요. 결제와 점수 공유는 없어요.

| 빌드 종류 | 웹 | 서버 | 서명 | 쓰는 곳 |
|---|---|---|---|---|
| `debug` | `npm run build:android:rehearsal` (확인용 웹) | 로컬 서버 (`adb reverse`, 평문 `localhost`·`10.0.2.2`만) | 디버그 키 | 에뮬레이터에서 고치며 보기. 크롬 `chrome://inspect`로 웹뷰를 볼 수 있어요 |
| `rehearsal` | 위와 같음 | 위와 같음 | 디버그 키 | 확인용: `release`와 같은 설정(R8 코드 줄이기 포함). 스토어에 올리지 않아요 |
| `release` | `npm run build:android` (스토어용 웹) | 운영 서버 (평문 허용 없음) | 업로드 키 | 구글 플레이에 올리는 AAB |

- `rehearsal`과 `release`는 앱 ID(`com.geonbox.arcadebox`)가 같아서 한 폰에 함께 깔리지 않아요.
- 웹은 빌드 종류마다 따로가 아니라 `android/app/src/main/assets/public` 하나예요. 마지막에 넣은 웹이 들어가요. 그래서 Gradle의 `release`는 시작 전에 그 웹이 스토어용인지(운영 서버 주소, 개발용 로그인 꺼짐, 운영 키의 공개 키) 묶음 도구로 확인하고, 아니면 멈춰요.

## 빌드 준비 (한 번만)

- **Android SDK**: Android Studio를 설치하면 함께 깔려요.
- **JDK 21**: Capacitor 8은 Java 21이 필요해요. Android Studio에 들어 있는 JDK가 25라면 Gradle 8.14가 실행되지 않으니 JDK 21을 따로 써요.
  - 예: `export JAVA_HOME=$(/usr/libexec/java_home -v 21)`

### 서명 키 만들기 (업로드 키)

구글 플레이는 앱 서명 키를 구글이 관리하고(Play 앱 서명), 개발자는 **업로드 키**로 서명해 올려요. 업로드 키를 잃으면 구글 플레이 고객센터에 재설정을 요청해야 하니 안전한 곳에 백업해 두세요.

```bash
mkdir -p ~/dev/secrit/arcade-box-android
"$JAVA_HOME/bin/keytool" -genkeypair -v -keystore ~/dev/secrit/arcade-box-android/upload.jks \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=arcade-box"
```

비밀번호는 직접 입력해요(PKCS12 형식이라 키 비밀번호도 같은 값이에요). 그다음 같은 폴더에 `keystore.properties`를 만들어요(저장소에 올리지 않아요). 아래처럼 하면 비밀번호가 셸 기록에 남지 않아요(zsh).

```bash
read -s "P?키 비밀번호: "; echo
printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=upload\nkeyPassword=%s\n' \
  "$HOME/dev/secrit/arcade-box-android/upload.jks" "$P" "$P" \
  > ~/dev/secrit/arcade-box-android/keystore.properties
chmod 600 ~/dev/secrit/arcade-box-android/keystore.properties; unset P
```

비밀번호에 `\`는 쓰지 않아요(properties 파일에서 이스케이프 문자로 읽혀요).

## 확인용 빌드 (debug · rehearsal)

```bash
ARCADE_LOCAL_API_BASE=http://localhost:8080 ARCADE_DEV_LOGIN=1 npm run build:android:rehearsal   # 확인용 웹 + android/에 복사
cd android && ./gradlew :app:assembleDebug :app:assembleRehearsal
adb -s <기기> install -r app/build/outputs/apk/rehearsal/app-rehearsal.apk
adb -s <기기> reverse tcp:8080 tcp:8080
```

로컬 서버를 띄우고 묶음을 올려 보는 순서는 [`docs/release.md`](release.md)의 '로컬에서 처음부터 끝까지'예요.

## 출시용 빌드 (release)

운영 묶음 서명 키(`~/dev/secrit/arcade-box-bundle/private.pem`)가 있는 맥에서만 만들어져요. 차례(같은 버전의 묶음을 서버에도 내보내기 포함)는 [`docs/release.md`](release.md)의 '스토어용 앱 만들기'를 따라요.

```bash
ARCADE_BUNDLE_VERSION=<서버에 내보낸 묶음 버전> npm run build:android   # 공개 키 확인 + 스토어용 웹 + android/에 복사
cd android
ARCADE_KEYSTORE_PROPERTIES=~/dev/secrit/arcade-box-android/keystore.properties \
./gradlew :app:bundleRelease   # 버전 코드는 build.gradle의 기본값 (2.1.0은 6)
# → android/app/build/outputs/bundle/release/app-release.aab
```

- 올릴 때마다 버전 코드를 1씩 올려요. `build.gradle`의 `versionCode` 기본값이 지금 버전의 코드예요(2.1.0은 6, 2.0.0은 5). 다른 값으로 만들 때만 `ANDROID_VERSION_CODE`를 줘요. 버전 이름의 첫 자리는 껍데기 번호예요: 묶음이 새 폰 기능을 꼭 써야 할 때만 올리고(`3.0.0`), 부품을 더하거나 고친 업데이트는 뒤 자리만 올려요(`2.1.0`은 애드몹·카카오 부품을 더함).
- Gradle은 `release` 앞에서 앱 설정도 봐요(`checkStoreNativeConfig`): `app.config.json`의 애드몹 앱 ID가 비었거나 구글의 테스트 앱 ID이면, 카카오 네이티브 앱 키가 비면 멈춰요. 이 관문이 웹 관문보다 먼저 돌아요.
- Gradle은 시작 전에 `node tools/release/cli.ts store-check --web …`을 불러요. `node`가 PATH에 있어야 해요.
- 출시 빌드는 R8(코드·리소스 줄이기, 최적화)이 켜져 있어요. 난독화 매핑 파일은 AAB 안에 함께 들어가서 구글 플레이가 비정상 종료 기록을 풀 때 써요. Capacitor와 부품 클래스는 그 라이브러리가 주는 보호 규칙으로 지켜져요. 코드 줄이기 뒤에도 부품이 도는지는 `rehearsal`로 확인해요.
- 구글 플레이 'R8 구성'의 리소스 축소 최적화(`android/gradle.properties`의 `android.r8.optimizedResourceShrinking`)와 클래스 리패키징(`android/app/proguard-rules.pro`의 `-repackageclasses`)도 켜 두었어요.

## 구글 플레이 콘솔에 올리기

1. **앱 만들기**: 앱 이름 `아케이드박스`, 기본 언어 한국어, 게임, 무료.
2. **개발자 이름 확인**: 구글 플레이 개발자 이름과 개인정보처리방침의 운영자 이름을 **geon**으로 맞춰요.
3. **스토어 등록정보** (아래 문구 사용)
4. **앱 콘텐츠**
   - 개인정보처리방침: `https://arcade-api.geonbox.com/privacy` (이용약관: `https://arcade-api.geonbox.com/terms`). 원본은 `docs/privacy-policy.md`·`docs/terms.md`이고, 고치면 `cd server && npm run legal`로 서버 페이지를 다시 만들어요
   - 광고: 예 (메인 화면에서 사용자가 누를 때만 보는 보상형 광고, 구글 애드몹. `2.1.0`부터)
   - 앱 액세스: 모든 기능을 제한 없이 쓸 수 있음
   - 콘텐츠 등급(IARC 설문): 아래 답변 참고
   - 타겟층: 13세 이상 (13세 미만을 고르면 가족 정책 요건이 추가돼요)
   - 데이터 보안: `2.0.0`부터 서버에 저장해요. 적을 항목은 [`docs/release.md`](release.md)의 '4. 운영에 올릴 때 — 처음 출시'의 10과, `2.1.0`의 애드몹 항목은 '5. 카카오 로그인과 애드몹'의 '구글 플레이 콘솔'에 있어요 (한곳에만 적어요)
5. **테스트·출시**
   - 2023년 11월 13일 이후 만든 **개인** 개발자 계정은 테스터 12명이 14일 연속 비공개 테스트를 해야 프로덕션에 낼 수 있어요. 그 전에 만든 계정이나 조직 계정은 바로 프로덕션 출시를 신청할 수 있어요.

### 스토어 등록정보 문구

- **앱 이름** (30자): 아케이드박스
- **간단한 설명** (80자): 핀볼, 지뢰찾기, 벽돌깨기를 한곳에 모은 픽셀 오락실 게임 모음
- **자세한 설명** (1.0 때 문구예요. 게임을 코인으로 여는 v2 규칙과 서버 저장에 맞게 고치는 일은 3번 작업의 스토어 등록 정보에서 해요. 마지막 줄의 "광고와 유료 결제가 없어요"는 `2.1.0`부터 맞지 않아요: 원할 때만 보는 보상형 광고가 있어요):

```
아케이드박스는 가볍게 즐기는 게임을 한곳에 모은 픽셀 오락실 게임 모음이에요.

핀볼: 화면을 누르고 있으면 발사대 스프링이 당겨지고, 손을 떼면 공이 발사돼요. 공이 판에 들어가면 화면 왼쪽과 오른쪽을 눌러 플리퍼를 움직이고, 범퍼를 맞히거나 판 위의 동전을 주워 점수를 올려요.

지뢰찾기: 초급, 중급, 고급 세 단계가 있어요. 칸을 눌러 열고, 길게 눌러 깃발을 꽂아요. 큰 판은 두 손가락으로 확대하고 끌어서 옮길 수 있어요.

벽돌깨기: 화면을 누른 채 좌우로 움직여 패들을 옮기고, 손을 떼면 공이 출발해요. 벽돌을 모두 깨면 다음 스테이지로 넘어가고, 떨어지는 동전과 아이템은 패들로 받아요.

핀볼 30,000점을 넘기면 지뢰찾기가, 지뢰찾기 중급을 깨면 벽돌깨기가 열려요. 게임에서 모은 코인과 출석 보상으로 판·공·발판·맵·패들·벽돌을 꾸며요.

코인과 기록은 이 기기에 저장되고, 개인정보를 받지 않아요. 광고와 유료 결제가 없어요.
```

- **카테고리**: 게임 › 아케이드
- **연락처 이메일**: leegeondev@gmail.com
- **그래픽** (`assets/google-play/`): 앱 아이콘 `icon-512.png`(512×512, 32비트), 그래픽 이미지 `feature-1024x500.png`, 휴대전화 스크린샷 `screenshot-1~5.png`(1080×1920, 홈·핀볼·지뢰찾기·벽돌깨기·상점). 1.0 화면이에요 (v2 화면으로 바꾸는 일은 3번 작업)

### 콘텐츠 등급 설문 답변 (IARC)

| 질문 | 답 |
|---|---|
| 폭력 · 유혈 | 없음 (공이 튕기는 물리 표현, 지뢰 칸의 작은 픽셀 폭발 효과뿐) |
| 공포 · 성적 콘텐츠 · 비속어 | 없음 |
| 약물 · 알코올 · 담배 | 없음 |
| 도박 · 모의 도박 | 없음 (베팅·뽑기·현금화 없음) |
| 사용자 간 상호작용 · 사용자 제작 콘텐츠 | 없음 (채팅·게시판 없음) |
| 위치 공유 | 없음 |
| 디지털 상품 구매 | 없음 |

## 출시 뒤 앱인토스 콘솔에 등급 넣기 (토스용, 지금은 쓰지 않음)

1. 게임물관리위원회 '자체등급분류 게임물 조회'에서 아케이드박스를 찾아요(구글 플레이 출시 뒤 등록돼요).
2. 앱인토스 콘솔 › 앱 정보 › 게임 등급분류에서 **스토어 링크**를 골라요.
   - 스토어 링크: `https://play.google.com/store/apps/details?id=com.geonbox.arcadebox`
   - 등록자명: 구글 플레이 개발자 이름(geon)
   - 자체등급분류사업자명: 구글
   - 등급분류일자 · 등급분류번호 · 이용등급 · 내용정보: 조회 결과와 똑같이
   - 대표자 인감 또는 사인 이미지
   - 플레이 화면: 구글 플레이판 2장 + 앱인토스판 2장(편집하지 않은 원본)
