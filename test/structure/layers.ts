/**
 * 소스 구조의 약속 (스펙 5.5). 구조 테스트(test/structure/*.test.ts)가 이 목록으로 import를 검사한다.
 */

/** 도메인: 자기 index.ts로만 남에게 보인다 */
export const DOMAINS = ['update', 'account', 'wallet', 'catalog', 'entitlement', 'shop', 'play', 'reward', 'settings'];

/** 도메인이 누구나 기댈 수 있는 아래 단 */
const BELOW_DOMAINS = ['sync', 'api', 'ui', 'platform'];

/**
 * 폴더 → 가져와도 되는 다른 폴더들. 자기 폴더 안과 src 바로 아래 파일(main.tsx 등, 맨 위 단)은 따로 본다.
 * games/contract.ts(타입뿐)는 platform·ui를 뺀 어느 폴더에서나 타입으로만 가져온다
 * (`import type { … }`이나 이름마다 type을 붙인 `import { type A }`). game-kit도 가져온다 (useRunOnce(host)와 결과 창).
 * 도메인·sync·api·platform은 다른 폴더에 그 폴더의 index.ts로만 보인다.
 * games/index.ts(등록 목록)는 app만 가져온다.
 */
export const LAYERS: Record<string, string[]> = {
  platform: [],
  ui: ['platform'],
  'game-kit': ['ui', 'platform'],
  games: ['game-kit', 'ui'],
  api: ['platform', 'ui'],
  // sync는 도메인을 가져오지 않는다 (도메인이 자기 저장소를 sync에 등록한다)
  sync: ['api', 'ui', 'platform'],
  update: [...BELOW_DOMAINS],
  account: [...BELOW_DOMAINS],
  wallet: [...BELOW_DOMAINS],
  catalog: [...BELOW_DOMAINS],
  entitlement: [...BELOW_DOMAINS, 'catalog'],
  shop: [...BELOW_DOMAINS, 'wallet', 'entitlement', 'catalog'],
  play: [...BELOW_DOMAINS, 'wallet', 'entitlement'],
  reward: [...BELOW_DOMAINS, 'wallet'],
  settings: [...BELOW_DOMAINS, 'account'],
  // home은 종료 확인 창(platform.exit)과 뒤로 버튼(platform.onBack)에 platform을 쓴다
  home: [...DOMAINS, 'ui', 'platform'],
  app: ['update', 'account', 'wallet', 'catalog', 'entitlement', 'shop', 'play', 'reward', 'settings', 'sync', 'api', 'home', 'games', 'game-kit', 'ui', 'platform'],
};

/**
 * 아직 옮기지 않은 폴더. 방향 검사와 줄 수 검사에서 뺀다 (가져오는 쪽이든 가져와지는 쪽이든).
 * 다만 게임(games/)은 이 폴더들을 가져오지 않는다 (필요한 것은 GameHost로 받는다).
 * 늘 실제로 남은 폴더와 같다: 옮길 때마다 줄이고, Task 13에서 빈 배열이 된다.
 */
export const LEGACY: string[] = [];

/**
 * 폰 부품의 패키지 범위: 이 범위의 패키지는 src/platform/native/ 안에서만 가져온다 (나머지는 src/platform/index.ts로만 폰 기능을 쓴다).
 * `@capacitor-community/*`는 애드몹 부품 (광고·카카오 계획 Global Constraints)
 */
export const NATIVE_SCOPES = ['@capacitor', '@capacitor-community', '@capawesome', '@aparajita'];

/** 600줄을 넘어도 되는 파일 (그림 자료만 있는 파일)과 그 까닭. 경로는 src 기준 */
export const BIG_DATA_FILES: Record<string, string> = {};

/** 소스 파일 하나의 줄 수 상한 */
export const MAX_LINES = 600;
