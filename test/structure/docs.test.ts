import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * 문서가 v2에 맞는지 (스펙 5.13, 9절). 운영자가 따라 하는 문서라서, 명령과 차례가 빠지거나 토스 시절 글이 남으면 잡는다.
 */

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

test('docs/release.md에 release:keygen, release, release:publish, release:withdraw, release:rollback, release:status가 모두 나온다', () => {
  const doc = read('docs/release.md');
  for (const cmd of ['release:keygen', 'release --', 'release:publish', 'release:withdraw', 'release:rollback', 'release:status', 'build:android', 'build:android:rehearsal']) {
    assert.ok(doc.includes(`npm run ${cmd}`), `npm run ${cmd}`);
  }
});

test('docs/release.md에 처음 한 번 하는 준비, 내보내는 순서, 거두기·되돌리기, 스토어용 앱, 로컬에서 처음부터 끝까지가 있다', () => {
  const doc = read('docs/release.md');
  const headings = [...doc.matchAll(/^##+ (.+)$/gm)].map((m) => m[1]);
  for (const want of ['처음 한 번 하는 준비', '묶음 내보내기', '거두기와 되돌리기', '실패 보고', '스토어용 앱 만들기', '로컬에서 처음부터 끝까지']) {
    assert.ok(headings.some((h) => h.includes(want)), `제목 "${want}" (있는 제목: ${headings.join(' / ')})`);
  }
  // 구글 로그인 등록에 넣을 값 (스펙 9절 2)
  assert.match(doc, /com\.geonbox\.arcadebox/);
  assert.match(doc, /signingReport/);
  assert.match(doc, /googleWebClientId/);
  assert.match(doc, /bundlePublicKey/);
  // 스토어용 2.0.0은 버전 코드 5 (스펙 8절 47)
  assert.match(doc, /ANDROID_VERSION_CODE=5/);
  // 스토어용 앱과 같은 묶음 버전을 서버에도 내보낸다 (스펙 5.3)
  assert.match(doc, /ARCADE_BUNDLE_VERSION/);
  assert.doesNotMatch(doc, /Task 19/);
});

test('AGENTS.md와 README.md에 "앱인토스"와 "ait "가 없다', () => {
  for (const path of ['AGENTS.md', 'README.md']) {
    const doc = read(path);
    assert.doesNotMatch(doc, /앱인토스/, path);
    assert.doesNotMatch(doc, /ait /, path);
    assert.doesNotMatch(doc, /미니앱/, path);
  }
});

test('AGENTS.md: 폴더 구조, 게임을 더하는 방법, 화면 규칙, 명령을 적었다', () => {
  const doc = read('AGENTS.md');
  for (const want of ['src/games/index.ts', 'test/structure/layers.ts', 'src/platform', 'game-kit', 'GameModule', 'GameHost', 'npm run dev', 'npm test', 'npm run release', 'seed-data.ts', '44px', 'docs/release.md']) {
    assert.ok(doc.includes(want), want);
  }
});

test('개인정보처리방침에 "토스"가 없고 "계정 삭제"가 있다', () => {
  const doc = read('docs/privacy-policy.md');
  assert.doesNotMatch(doc, /토스/);
  assert.match(doc, /계정 삭제/);
  // 모으는 것과 모으지 않는 것 (스펙 5.11), 보관 기간 (서버 스펙 5.4)
  for (const want of ['Google', '기기 비밀값', '해시', '이메일', '광고 ID', '위치', '5년']) assert.ok(doc.includes(want), want);
});

test('이용약관에 "토스"가 없고 코인은 하나다', () => {
  const doc = read('docs/terms.md');
  assert.doesNotMatch(doc, /토스/);
  assert.doesNotMatch(doc, /게임마다 따로 쌓여요/);
  assert.match(doc, /계정 삭제/);
});

test('토스용 문서는 맨 위에 "토스용, 지금은 쓰지 않음" 한 줄이 있다', () => {
  for (const path of ['docs/store-listing.md', 'docs/iap-products.md', 'docs/grac-rating.md']) {
    const first = read(path).split('\n').find((line) => line.trim() !== '') ?? '';
    assert.match(first, /토스용, 지금은 쓰지 않음/, path);
  }
});

test('docs/android.md는 2.1.0과 버전 코드 6(2.0.0은 5)을 적고, "기기에만 저장"하던 1.x 설명이 없다', () => {
  const doc = read('docs/android.md');
  assert.match(doc, /2\.1\.0은 6, 2\.0\.0은 5/);
  assert.doesNotMatch(doc, /ANDROID_VERSION_CODE=5/);
  // 부품이 다섯이고(애드몹·카카오를 더함), 광고가 없다는 1.x·2.0.0 설명이 없다
  assert.match(doc, /@capacitor-community\/admob/);
  assert.match(doc, /KakaoLogin/);
  assert.doesNotMatch(doc, /결제, 광고, 점수 공유는 없어요/);
  assert.doesNotMatch(doc, /이 기기에만\*\* 저장/);
  assert.doesNotMatch(doc, /dist-android/);
  assert.match(doc, /docs\/release\.md|release\.md/);
});

test('docs/deploy.md와 server/README.md에 없어진 미니앱 배포와 "앱이 /v1을 부른다"는 글이 없다', () => {
  for (const path of ['docs/deploy.md', 'server/README.md']) {
    const doc = read(path);
    assert.doesNotMatch(doc, /미니앱 배포/, path);
    assert.doesNotMatch(doc, /AIT_API_KEY/, path);
    assert.doesNotMatch(doc, /앱이 부르는 `\/v1`/, path);
  }
});

test('android/app/build.gradle의 버전 코드 주석이 사실과 같다 (4까지 만들었고 2.0.0은 5, 2.1.0은 6)', () => {
  const gradle = read('android/app/build.gradle');
  assert.doesNotMatch(gradle, /마지막은 3/);
  assert.match(gradle, /2\.0\.0은 5, 2\.1\.0은 6/);
});

test('CI: 앱 작업 이름에 "미니앱"이 없고, 안드로이드 모드 빌드가 없으며, 서버 의존성을 설치한다', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.doesNotMatch(ci, /미니앱/);
  assert.doesNotMatch(ci, /--mode android/);
  assert.match(ci, /npm ci\n\s+working-directory: server/);
});

test('문서의 npm run 명령은 스크립트 다음 깃발 앞에 --를 둔다 (없으면 npm이 깃발을 가져가고 값만 넘긴다)', () => {
  const bad: string[] = [];
  for (const path of ['docs/release.md', 'docs/deploy.md', 'docs/android.md', 'README.md', 'AGENTS.md', 'server/README.md']) {
    for (const [i, line] of read(path).split('\n').entries()) {
      for (const m of line.matchAll(/npm run [\w:.-]+((?: +[^\s`|;&)]+)*)/g)) {
        const args = m[1].trim().split(/ +/).filter(Boolean);
        const firstFlag = args.findIndex((a) => a.startsWith('-'));
        if (firstFlag !== -1 && args[firstFlag] !== '--') bad.push(`${path}:${i + 1}: ${m[0]}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

/** 문서 첫머리의 시행일 (한 줄) */
const effectiveDates = (doc: string) => [...doc.matchAll(/^시행일: (.+)$/gm)].map((m) => m[1]);

test('개인정보처리방침: 카카오(사용자 고유값만, 닉네임·이메일 저장 안 함)와 구글 애드몹(광고 ID, 구글 방침, 동의)이 있고 시행일이 하나다', () => {
  const doc = read('docs/privacy-policy.md');
  assert.deepEqual(effectiveDates(doc), ['2026년 12월 9일']);
  for (const want of ['카카오', '회원번호', '닉네임', '연결 끊기', '5번', 'Google AdMob', '광고 ID', 'https://policies.google.com/privacy', '광고 개인정보 설정', '주식회사 카카오', 'AD_ID']) {
    assert.ok(doc.includes(want), want);
  }
  // 처리 위탁·국외 이전 표에 카카오(한국)와 구글 애드몹이 있다
  const table = doc.slice(doc.indexOf('## 4.'), doc.indexOf('\n## 5.'));
  assert.match(table, /\| 주식회사 카카오[^\n]*\| 대한민국 \|/);
  assert.match(table, /\| Google LLC \(Google AdMob\)[^\n]*\| 미국 \|/);
  // 광고가 없다는 옛 글이 남지 않는다
  assert.doesNotMatch(doc, /광고 · 유료 결제 · 사용 통계 \| 없어요/);
  assert.doesNotMatch(doc, /광고 ID를 수집하지 않으며/);
  // 바뀐 것과 이전 방침
  const changes = doc.slice(doc.indexOf('## 11.'));
  assert.match(changes, /이번에 바뀐 것: [^\n]*카카오[^\n]*광고/);
  assert.match(changes, /2026년 12월 8일 방침/);
});

test('이용약관: 광고 보상(끝까지 본 뒤, 하루 횟수, 코인은 앱 안에서만)과 카카오 계정 연결이 있고 시행일이 방침과 같다', () => {
  const doc = read('docs/terms.md');
  assert.deepEqual(effectiveDates(doc), ['2026년 12월 9일']);
  assert.match(doc, /이 약관은 2026년 12월 9일부터 적용해요/);
  for (const want of ['카카오 계정', '광고 보상', '끝까지', '하루']) assert.ok(doc.includes(want), want);
  assert.doesNotMatch(doc, /광고와 유료 결제가 없어요/);
});

test('계정 삭제 안내: 카카오 계정을 이었으면 서버가 카카오와의 연결도 끊는다', () => {
  const doc = read('docs/delete-account.md');
  assert.match(doc, /카카오/);
  assert.match(doc, /연결[도을]? 끊/);
});

test('docs/release.md: 카카오 앱(키 해시 셋, 네이티브 앱 키, 어드민 키)과 애드몹(보상형 단위, 동의 메시지, 테스트 기기, app-ads.txt), 스위치 켜는 때, 데이터 보안·광고 포함', () => {
  const doc = read('docs/release.md');
  for (const want of ['kakaoNativeAppKey', 'KAKAO_ADMIN_KEY', 'KAKAO_APP_KEYS', 'OpenID Connect', '키 해시', 'admobAppId', 'admobRewardedUnitId', '동의 메시지', '테스트 기기', 'app-ads.txt', 'kakao_login_enabled', 'ads_enabled', '광고 포함']) {
    assert.ok(doc.includes(want), want);
  }
  assert.doesNotMatch(doc, /이메일·이름·위치·광고 ID는 수집하지 않아요/);
});

test('docs/android.md: 앱 콘텐츠의 광고는 "예"(보상형)이고, AGENTS.md는 구글·카카오 로그인과 애드몹 말고는 통신하지 않는다고 적는다', () => {
  const android = read('docs/android.md');
  assert.doesNotMatch(android, /- 광고: 없음/);
  assert.match(android, /광고: 예/);
  const agents = read('AGENTS.md');
  assert.doesNotMatch(agents, /서버 주소와 구글 로그인 말고는 통신하지 않는다/);
  assert.match(agents, /카카오 로그인/);
  assert.match(agents, /애드몹/);
});

test('국외 이전: 방침은 기록을 두는 나라(미국, Google Cloud)와 근거(제28조의8 제1항 제3호), 카카오 동의 화면의 국외 이전 동의를 적고, 약관은 개인정보 조항에 같은 것을 적는다', () => {
  const policy = read('docs/privacy-policy.md');
  assert.match(policy, /\| 기록을 두는 곳 \| 운영자 서버 \(미국, Google Cloud\)/);
  assert.match(policy, /제28조의8 제1항 제3호/);
  assert.match(policy, /\(필수\) 개인정보 국외이전 제3자 제공 동의/);
  // 닉네임은 묻지 않는다 (카카오 앱에서 '이용 중 동의'로 둠): "선택 동의" 설명이 없다
  assert.doesNotMatch(policy, /선택 동의/);
  const terms = read('docs/terms.md');
  const article = terms.slice(terms.indexOf('## 제11조 (개인정보)'), terms.indexOf('\n## 제12조'));
  assert.ok(article.length > 0, '제11조 (개인정보)가 있다');
  for (const want of ['개인정보처리방침', '미국', 'Google Cloud', '국외 이전', '카카오 동의 화면']) assert.ok(article.includes(want), want);
  // 조를 하나 더해 문의는 제14조가 됐다: 본문이 가리키는 조도 같다
  assert.match(terms, /## 제14조 \(문의\)/);
  assert.doesNotMatch(terms, /제13조의 이메일/);
  assert.match(terms.slice(terms.indexOf('## 부칙')), /개인정보/);
});

test('검토 1차: 공개 출시 날 애드몹 앱을 스토어와 잇고, 어드민 키가 이 앱의 것인지 보며, 끊을 수 없는 기다림을 빼는 명령과 국외 이전 근거가 표 전체에 닿는다', () => {
  const release = read('docs/release.md');
  const when = release.slice(release.indexOf('**스위치를 켜는 때**'));
  // 광고 스위치를 켜기 전에 애드몹 앱을 구글 플레이 스토어 정보와 잇고 app-ads.txt 확인
  assert.ok(when.indexOf('앱 스토어 세부정보') > -1 && when.indexOf('앱 스토어 세부정보') < when.indexOf('ads_enabled 1'), '스토어 연결이 광고 스위치보다 앞');
  assert.match(release, /1674589[^\n]*어드민 키|어드민 키[^\n]*1674589/);
  for (const path of ['docs/deploy.md', 'server/README.md']) assert.match(read(path), /account kakao-unlink-forget/, path);
  const policy = read('docs/privacy-policy.md');
  assert.match(policy, /4번 표의 국외 이전은 모두/);
  assert.match(policy, /기다림에서 빼요/);
  const terms = read('docs/terms.md');
  assert.doesNotMatch(terms, /손님과 Google 계정은 따로 동의 화면 없이/);
});

test('계정은 Google이나 카카오 가운데 하나만 잇는다 (운영자 결정 12-02): 방침·약관·서버 안내·설계가 "함께 이을 수 있다"고 하지 않는다', () => {
  for (const path of ['docs/privacy-policy.md', 'docs/terms.md', 'server/README.md', 'docs/superpowers/specs/2026-12-01-ads-kakao-design.md']) {
    const doc = read(path);
    assert.doesNotMatch(doc, /함께 이을 수|둘 다 이을 수 있어요|둘 다 이을 수도|도 연결하기"처럼 남겨요|둘 다 받을 수|하나씩 받아요/, path);
  }
  assert.match(read('docs/privacy-policy.md'), /가운데 하나만 이어요/);
  assert.match(read('docs/terms.md'), /가운데 하나만 이어요/);
  // 서버도 거절한다
  assert.match(read('server/README.md'), /409 already_linked/);
  assert.match(read('docs/superpowers/specs/2026-12-01-ads-kakao-design.md'), /사용자 결정 2026-12-02: 한 기록에 수단 하나/);
});
