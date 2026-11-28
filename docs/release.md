# 앱 묶음 내보내기

앱의 웹 부분(화면·게임·규칙) 전체를 서명한 zip 하나로 서버에 올리면, 앱이 켤 때 받아 갈아 끼워요 (앱 설계 5.2·5.3).
이 문서는 묶음 도구(`tools/release/`)의 명령을 적어요. 처음 한 번 하는 준비와 테스터 폰에서 확인하는 순서는 Task 19에서 더해요.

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
| `npm run build:android` | 스토어용 앱의 웹을 만들어 `android/`에 넣어요. `app.config.json`의 `bundlePublicKey`가 운영 키의 공개 키가 아니면(비었거나 개발용·다른 키) 멈춰요. 운영 키가 없는 맥에서는 만들지 않아요 |
| `npm run build:android:rehearsal` | 확인용 앱(`debug`·`rehearsal`)의 웹: 로컬 서버 주소와 개발용 공개 키로 만들어 `android/`에 넣어요 |

모든 서버 명령은 `--local`(로컬 개발 서버)과 `--dry-run`(서버에 닿지 않고 무엇을 할지만 보여 줌)을 받아요.
`publish`·`withdraw`·`rollback`·`release`는 `--reason "<까닭>"`을 받아요 (없으면 도구가 적어요).
바꾸는 명령은 서버의 명령줄 도구가 무엇을 할지 보여 주고 확인(y/N)을 받아요. 터미널이 아니면 `--yes`가 있어야 바뀌어요.

- **버전**은 한국 날짜의 `YYMMDD` + 그날 순번 두 자리예요 (예: `26112801`). 서버의 가장 큰 버전(거둔 것 포함)과 이 컴퓨터의 `release/`에서 가장 큰 버전보다 하나 커요. 같은 값이 묶음 안(`config.bundleVersion`), zip 이름, 서명하는 글, 서버에 등록하는 값에 들어가요.
- **키**: 개인 키 파일이 저장소 안이거나 그룹·다른 사람이 읽을 수 있으면 멈춰요. 도구는 키의 내용을 화면에 내지 않아요.
  - 운영 키의 자리는 `~/dev/secrit/arcade-box-bundle/private.pem` 하나예요. 환경 변수로 바꾸지 않아요: 시험용 키가 스토어용 판정과 운영 묶음의 서명에 끼어들지 못하게요.
  - 환경 변수 `ARCADE_BUNDLE_KEY`는 로컬 쪽(`--local`, `release:keygen -- --dev`, `build:android:rehearsal`)의 키 경로만 바꿔요. 확인용 앱을 운영 키로 만들어 볼 때는 `ARCADE_BUNDLE_KEY=~/dev/secrit/arcade-box-bundle/private.pem npm run build:android:rehearsal`처럼 넘겨요.
- **스토어용인지 보는 법**: 개발용 키인지를 알아보지 않고, 운영 키의 공개 키와 같은지만 봐요. `npm run build:android`(빌드 전, `app.config.json`)와 Gradle의 `release` 빌드(빌드한 웹 자체)가 같은 판정을 해요.
- **운영 서버로 올릴 때**(`--local` 없이): 운영 키로 서명하고, `app.config.json`의 `bundlePublicKey`가 운영 키의 공개 키와 같아야 해요. 묶음 안의 공개 키가 다음 묶음을 확인하기 때문이에요. 접속은 `server/scripts/admin.sh`가 읽는 환경 변수(`DEPLOY_HOST`, `DEPLOY_USER` …)로 해요.
- `release/`는 git이 무시해요.

## 로컬에서 처음부터 끝까지

```bash
# 1. 개발용 키 (한 번만). 나온 공개 키를 로컬 서버의 BUNDLE_PUBLIC_KEY에 넣어요
npm run release:keygen -- --dev

# 2. 로컬 서버 (server 폴더). 다른 프로젝트와 포트가 겹치면 DEV_SERVER_PORT로 바꿔요
cd server && BUNDLE_PUBLIC_KEY=<공개 키> docker compose -f docker-compose.dev.yml up -d --build && cd ..

# 3. 확인용 앱의 웹. 서버 주소는 ARCADE_LOCAL_API_BASE(기본 http://localhost:8080),
#    개발용 로그인은 ARCADE_DEV_LOGIN=1(켬)·0(끔). 설정은 release/local.json에 적혀서 4의 묶음도 같은 설정으로 빌드돼요
npm run build:android:rehearsal
(cd android && ./gradlew :app:assembleRehearsal)

# 4. 묶음을 올리고 내보내요
npm run release -- --local --notes "시험"
npm run release:publish -- <버전> --local
npm run release:status -- --local
```

- `docker compose`의 프로젝트 이름을 따로 줬으면(`-p`) 같은 이름을 `COMPOSE_PROJECT_NAME`으로 넘겨요.
- 에뮬레이터와 테스터 폰(USB)은 `adb reverse tcp:<포트> tcp:<포트>`로 맥의 로컬 서버를 `http://localhost:<포트>`로 불러요. 앱의 화면은 `https://localhost`에서 뜨지만 `http://localhost`는 브라우저가 믿을 만한 주소로 봐서 섞인 콘텐츠로 막히지 않아요 (에뮬레이터에서 확인). 확인용 빌드(`debug`·`rehearsal`)만 `localhost`와 `10.0.2.2`에 평문을 열어요. 스토어용(`release`)에는 평문·섞인 콘텐츠 허용이 없어요.
- Gradle의 `release` 빌드는 시작하기 전에 `android/`에 들어 있는 웹을 묶음 도구로 확인해요 (`node tools/release/cli.ts store-check --web android/app/src/main/assets/public`, 저장소 맨 위에서). 서버 주소가 `app.config.json`의 것이고, 개발용 로그인이 꺼져 있고, 공개 키가 운영 키의 것이고, `connect-src`가 서버 주소 하나이고, 로컬 서버 주소가 없어야 해요. 아니면(확인용 웹, 빈 키로 만든 웹, 운영 키가 없는 맥, node가 없음) 멈춰요. `npm run build:android`로 스토어용 웹을 다시 넣어요.
- `--dry-run`의 기록은 `release/<버전>.dry-run.json`이라 버전 번호를 쓰지 않아요. `release/<버전>.json`의 `uploaded`는 서버가 `app add-version`을 받아들인 뒤에야 `true`가 돼요. 묶음에 숨은 파일·심볼릭 링크·소스맵이 있으면 묶지 않아요.
- 확인용 앱 만들기: `npm run build:android:rehearsal` 뒤 `cd android && ./gradlew :app:assembleDebug :app:assembleRehearsal` (JDK 21). `rehearsal`은 `release`와 같은 설정(코드 줄이기 포함)에 디버그 키로 서명해요. 스토어에 올리지 않아요.
