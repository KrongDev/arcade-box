# 아케이드박스 저장소 안내

픽셀 오락실 게임 모음 앱이다. 안드로이드 앱(껍데기: Capacitor 8 + 부품 다섯)이 폰 기능만 맡고, 화면·게임·규칙은 모두 **웹 묶음** 하나에 있다. 묶음은 운영자가 서명해 서버에 올리고, 앱이 켤 때 받아 갈아 끼운다 (`docs/release.md`). 서버(`server/`)는 손님·구글·카카오 계정, 통일 코인, 코인으로 사기, 출석·광고 보상, 게임 목록, 묶음 버전을 맡는다 (`server/README.md`). 광고와 카카오 로그인은 서버 스위치(`ads_enabled`, `kakao_login_enabled`)로 켜고 끈다 (`docs/deploy.md`).

설계가 정본이다: `docs/superpowers/specs/2026-11-27-app-v2-design.md`(앱), `docs/superpowers/specs/2026-11-26-server-v2-design.md`(서버), `docs/superpowers/specs/2026-12-01-ads-kakao-design.md`(광고 보상과 카카오 로그인).

## 명령

```bash
npm install && (cd server && npm ci)   # 앱 테스트가 서버를 프로세스 안에서 띄워서 서버 의존성도 있어야 한다
npm run dev                            # 브라우저에서 보기 http://localhost:5173 (로컬 서버는 docs/release.md '로컬에서 처음부터 끝까지')
npm test                               # 앱 테스트 (node --test 'test/**/*.test.ts')
npx tsc -b && npm run lint             # 타입 검사, oxlint
(cd server && npm test && npm run typecheck)   # 서버 테스트 (PGlite). 진짜 PostgreSQL은 npm run test:pg
npm run release -- --notes "<메모>"    # 묶음을 테스트·빌드·서명해 운영 서버에 올림 (테스터만). 나머지 release:* 명령은 docs/release.md
npm run build:android                  # 스토어용 앱의 웹 (운영 키가 있는 맥에서만)
npm run build:android:rehearsal        # 확인용 앱의 웹 (로컬 서버, 개발용 키)
npm run catalog:snapshot               # 묶음에 넣는 처음 목록(src/catalog/builtin-catalog.json)을 서버 처음 자료에서 다시 만듦
(cd server && npm run legal)           # docs/privacy-policy.md·terms.md·delete-account.md를 고쳤으면 서버 페이지를 다시 만듦
```

매 작업의 끝: `npm test`, `npx tsc -b`, `npm run lint`가 통과한다. 서버를 고쳤으면 `cd server && npm test && npm run typecheck`도.

## 폴더 구조

```text
src/
  main.tsx        시작
  app/            화면 전환(App.tsx), 게임 열기(GameScreen.tsx, host.ts), 공개 설정값(config.ts), 켜기(boot.ts)
  update/         켤 때 새 묶음 확인·받기·갈아 끼우기, 시작 화면 (받을지 정하는 규칙은 decide.ts, 순수)
  account/        손님 세션, 구글·카카오 연결·충돌·로그아웃·삭제
  wallet/ catalog/ entitlement/ shop/ play/ reward/ settings/
                  도메인: 저장소(store.ts), 순수 규칙(rules.ts), 화면(*.tsx), 밖에 보이는 것(index.ts)
  sync/           보내기 대기열과 내 상태(/v2/me)
  api/            서버 부르기 (client.ts, 오류, 타입)
  home/           메인 화면(오락기)
  games/
    index.ts      게임 등록 (게임마다 한 줄)
    contract.ts   GameModule · GameHost · 타입 (게임과 앱의 약속)
    pinball/ minesweeper/ breakout/    게임 하나 = 폴더 하나 (module.ts가 GameModule을 내놓음)
  game-kit/       게임들이 함께 쓰는 것: 캔버스 반복·충돌·칸 그림, 일시정지·결과 창, 뒤로 버튼, 한 판 한 번 마무리
  ui/             스타일(styles/tokens.css), 글꼴, 픽셀 아이콘, 소리, 진동, 안전 여백, 작은 저장소
  platform/       폰 기능의 인터페이스(types.ts)와 구현 고르기. native/만 Capacitor와 부품을 부름
tools/release/    묶음 도구 (키, 빌드, 서명, 올리기, 스토어용 판정)
test/             src와 같은 폴더 이름 + structure/(구조 규칙) · integration/(서버를 띄운 왕복) · tools/
server/src/       서버 도메인별 폴더 (server/README.md)
android/          안드로이드 껍데기 (빌드 종류 debug · rehearsal · release, docs/android.md)
```

### 기대는 방향

- 허용 목록은 `test/structure/layers.ts`에 있고 구조 테스트가 지킨다. 아래로만 기댄다: `app` → `home` → 도메인 → `sync` · `api` · `ui` → `platform`.
- 도메인끼리는 그 폴더의 `index.ts`로만 가져오고, 허용 목록에 있는 방향만 쓴다 (예: `shop`은 `wallet`·`entitlement`·`catalog`를 쓴다).
- 게임(`src/games/<id>/`)은 `src/game-kit`, `src/ui`, `src/games/contract.ts`만 가져온다. 도메인을 모르고 게임끼리도 모른다. 코인·장착·기록·결과 알리기·나가기는 모두 `GameHost`로 받는다.
- `@capacitor/*`, `@capacitor-community/*`, `@capawesome/*`, `@aparajita/*`는 `src/platform/native/` 안에서만 가져온다 (목록은 `test/structure/layers.ts`의 `NATIVE_SCOPES`). 나머지는 `src/platform/index.ts`로만 폰 기능을 쓴다 (브라우저에서도 돌게).
- `node --test`가 읽는 파일(규칙과 저장소)은 `.ts`이고 React·DOM·CSS·`import.meta`·`@capacitor/*`를 가져오지 않는다. 상대 import에 `.ts` 확장자를 쓴다. 지울 수 있는 문법만 쓴다 (`erasableSyntaxOnly`).
- 한 파일은 400줄이 기준이고 600줄을 넘으면 테스트가 실패한다.
- 새 런타임 의존성을 들이지 않는다 (들여야 하면 버전을 `^`·`~` 없이 정확히 고정한다).

## 게임을 더하는 방법

1. **폴더**: `src/games/<id>/`를 만들고 `module.ts`에서 `GameModule`을 내놓는다: `id`, 이름·설명, 메인 화면 그림(`art`)과 아이콘, 순위표(`boards`), 꾸미기 자리(`slots`)와 아이템(`items`, ID는 서버 상품 ID와 같다), 게임 화면(`load: () => import('./Screen.tsx')`). 화면은 `GameHost`를 받아 `host.finishRun(...)`으로 한 판을 마무리하고 `host.exit()`로 나간다. 지금 있는 게임(`breakout/`이 가장 작다)을 본뜬다.
2. **등록 한 줄**: `src/games/index.ts`의 `GAME_MODULES`에 한 줄을 더한다. 게임 약속 테스트(`test/games/contract.test.ts`, `registry.test.ts`)가 등록된 모든 게임을 본다.
3. **서버 등록**: 처음 자료 `server/src/seed-data.ts`에 게임, 게임 상품(`game.<id>`와 가격), 아이템 상품, 순위표를 더하고 판당 코인 상한을 정한다. 앱과 서버의 값이 같은지는 `test/parity.test.ts`가 본다. 그다음 `npm run catalog:snapshot`. 운영 서버에는 명령줄로 넣는다: `game add` → `product add` → `price set` → `board add` → `game update <id> --status live` (`server/README.md`).
4. 묶음을 올린다 (`npm run release`). 게임은 묶음에 들어 있어서 스토어 업데이트가 필요 없다. 서버 목록에서 `live`인 게임만 메인 화면에 나온다.

## 화면 규칙

전문은 `docs/design-guide.md`. 시안은 `docs/superpowers/specs/2026-11-27-app-v2-mockups/`.

- 글자 12px 이상, 본문 15px 이상. 굵기는 400~700만.
- 누르는 곳 44px 이상. 화면 끝까지 그리고 안전 여백(`src/ui/useSafeArea.ts`)을 지킨다.
- 한글은 `word-break: keep-all`. 꺾쇠·화살표는 글자 대신 SVG(`currentColor`).
- 색·간격·글자 크기는 `src/ui/styles/tokens.css`의 토큰으로. 오락기 그림체는 `src/ui/styles/arcade.css`.
- 뒤로 버튼: 게임 중이면 일시정지 창, 창이 떠 있으면 창만 닫음, 메인 화면이면 종료 확인 창, 그 밖의 화면이면 메인으로.
- 화면 글은 해요체이고 "뽑기"를 쓰지 않는다. 막다른 화면과 가짜 버튼을 만들지 않는다.
- 앱은 설정한 서버 주소, 구글·카카오 로그인, 구글 애드몹(사용자가 누를 때만 보는 보상형 광고) 말고는 통신하지 않는다. 바깥 글꼴, CDN, 사용 통계, 오류 보고를 넣지 않는다 (콘텐츠 보안 정책이 막는다. 로그인 창과 광고는 웹뷰가 아니라 네이티브 화면이라 `connect-src`를 넓히지 않는다).

## 지킬 것

- 기기 비밀값과 세션 토큰은 `platform.secrets`에만 둔다. 일반 저장소, 로그, 오류 글, 테스트 출력에 넣지 않는다.
- 묶음 서명 개인 키(`~/dev/secrit/**`)와 업로드 키의 내용을 읽거나 출력하지 않는다. 테스트에 쓰는 키는 테스트 안에서 만든다. `.env*.local`을 커밋하지 않는다.
- 공개해도 되는 값(서버 주소, 묶음 공개 키, 구글 웹 클라이언트 ID, 애드몹 앱 ID·보상형 광고 단위 ID, 카카오 네이티브 앱 키)은 `app.config.json`에만 둔다. 카카오 어드민 키는 서버 비밀값(깃허브 secret `KAKAO_ADMIN_KEY`)으로만 두고 저장소·앱·로그에 넣지 않는다.
- 확인용 빌드와 개발은 구글의 테스트 광고 ID만 쓴다. 진짜 광고 단위로 개발 중에 광고를 누르지 않는다 (애드몹 계정이 막힐 수 있다).
- 로컬 서버와 DB는 `127.0.0.1`에만 묶는다. 이 맥의 5432는 다른 프로젝트가 쓸 수 있다.
- 주석과 테스트 이름은 한국어로 쓴다. 게임의 규칙과 균형을 바꿀 때는 `test/games/pinball/**` 같은 균형 테스트를 함께 본다.
- 푸시, 운영 서버 배포, 운영 DB 변경, 스토어 올리기는 사용자 확인 뒤에 한다.
