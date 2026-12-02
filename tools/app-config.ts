/**
 * 빌드할 때 앱에 넣는 공개 설정값 (스펙 5.11). 저장소 맨 위의 `app.config.json`이 정본이고,
 * 개발할 때(`npm run dev`)만 `.env.development(.local)`의 값이 덮는다. 비밀값은 여기에 두지 않는다.
 * `vite.config.ts`가 이 결과를 `__APP_CONFIG__`로 넣고, 앱은 `src/app/config.ts` 한 곳에서만 읽는다.
 */

export interface AppConfig {
  apiBase: string;
  bundlePublicKey: string;
  googleWebClientId: string;
  minShellApi: number;
  /** 이 묶음의 버전. 묶음 도구가 ARCADE_BUNDLE_VERSION으로 넘긴다. 없으면(개발) 0이다 */
  bundleVersion: number;
  /** 개발용 로그인 (서버의 devAuth와 짝). 개발할 때만 켤 수 있다 */
  devLogin: boolean;
  /** 애드몹 앱 ID (안드로이드 매니페스트에도 들어가는 공개 값). 개발·확인용 빌드는 구글의 테스트 앱 ID다 */
  admobAppId: string;
  /** 보상형 광고 단위 ID. 개발·확인용 빌드는 구글의 테스트 광고 단위다 */
  admobRewardedUnitId: string;
  /** 카카오 네이티브 앱 키 (공개 값). 비어 있으면 카카오 로그인 버튼이 없다 */
  kakaoNativeAppKey: string;
}

const FILE_KEYS = ['apiBase', 'bundlePublicKey', 'googleWebClientId', 'minShellApi', 'admobAppId', 'admobRewardedUnitId', 'kakaoNativeAppKey'] as const;

/**
 * 구글이 공개한 테스트 ID (애드몹 문서의 "테스트 광고"). 개발·확인용 빌드는 이것만 쓴다:
 * 진짜 광고 단위로 개발 중에 광고를 누르면 애드몹 계정이 막힐 수 있다 (광고·카카오 설계 3절)
 */
export const TEST_ADMOB_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
export const TEST_ADMOB_REWARDED_UNIT_ID = 'ca-app-pub-3940256099942544/5224354917';

function fail(message: string): never {
  throw new Error(`app.config.json: ${message}`);
}

/** PostgreSQL integer에 들어가는 양의 정수 (서버의 묶음 버전과 같은 범위) */
const INT_MAX = 2_147_483_647;

/**
 * 개발용 덮어쓰기(VITE_*)를 읽는 빌드인지: 개발 서버, `--mode development`, 확인용 빌드(`--mode rehearsal`).
 * 출시 빌드(그 밖의 mode)는 읽지 않는다. 확인용 빌드는 에뮬레이터·테스터 폰에서 로컬 서버로 확인하는 앱에만 쓴다 (묶음 도구).
 */
export function allowsDevOverrides(command: 'serve' | 'build', mode: string): boolean {
  return command === 'serve' || mode === 'development' || mode === 'rehearsal';
}

export interface ResolveOptions {
  /** 개발용 덮어쓰기를 읽는다 (allowsDevOverrides) */
  dev: boolean;
  /** 확인용 빌드: 로컬 서버 주소와 개발용 공개 키가 꼭 있어야 한다 (운영 서버로 가지 않게) */
  rehearsal?: boolean;
  /** 묶음 도구가 넣는 이 묶음의 버전 (환경 변수 ARCADE_BUNDLE_VERSION). 없으면 0 */
  bundleVersion?: number;
}

export function resolveAppConfig(file: Record<string, unknown>, env: Record<string, string | undefined>, opts: ResolveOptions): AppConfig {
  for (const key of Object.keys(file)) if (!(FILE_KEYS as readonly string[]).includes(key)) fail(`모르는 값 ${key}이 있어요. 공개해도 되는 값만 둬요`);
  const text = (key: string) => (typeof file[key] === 'string' ? (file[key] as string) : fail(`${key}는 글자여야 해요`));
  const minShellApi = file.minShellApi;
  if (typeof minShellApi !== 'number' || !Number.isSafeInteger(minShellApi) || minShellApi < 1) fail('minShellApi는 1 이상의 정수여야 해요');

  // 개발에서 테스트 ID로 바꿔 넣어도 파일의 모양은 본다 (출시 빌드에서야 틀린 것을 알지 않게)
  const admob = { appId: text('admobAppId'), unitId: text('admobRewardedUnitId') };
  let apiBase = text('apiBase');
  let bundlePublicKey = text('bundlePublicKey');
  let devLogin = false;
  if (opts.dev) {
    if (env.VITE_API_BASE) apiBase = env.VITE_API_BASE;
    if (env.VITE_DEV_BUNDLE_PUBLIC_KEY) bundlePublicKey = env.VITE_DEV_BUNDLE_PUBLIC_KEY;
    devLogin = env.VITE_DEV_LOGIN === '1' || env.VITE_DEV_LOGIN === 'true';
    if (opts.rehearsal) {
      if (!env.VITE_API_BASE) fail('확인용 빌드(rehearsal)에는 로컬 서버 주소 VITE_API_BASE가 있어야 해요');
      if (apiBase.replace(/\/+$/, '') === text('apiBase').replace(/\/+$/, '')) fail('확인용 빌드(rehearsal)는 운영 서버 주소를 쓰지 않아요');
      if (!env.VITE_DEV_BUNDLE_PUBLIC_KEY) fail('확인용 빌드(rehearsal)에는 개발용 공개 키 VITE_DEV_BUNDLE_PUBLIC_KEY가 있어야 해요');
    }
  } else if (!/^https:\/\/[a-z0-9.-]+(:[0-9]+)?\/?$/.test(apiBase)) {
    fail('출시 빌드의 apiBase는 https:// 주소여야 해요');
  }

  const bundleVersion = opts.bundleVersion ?? 0;
  if (opts.bundleVersion !== undefined && (!Number.isSafeInteger(bundleVersion) || bundleVersion < 1 || bundleVersion > INT_MAX)) {
    fail(`bundleVersion은 1~${INT_MAX}의 정수여야 해요`);
  }

  return {
    apiBase: apiBase.replace(/\/+$/, ''),
    bundlePublicKey,
    googleWebClientId: text('googleWebClientId'),
    minShellApi,
    bundleVersion,
    devLogin,
    // 개발·확인용 빌드는 파일 값이 무엇이든 테스트 ID다. 출시 빌드는 파일 값 그대로 (비었거나 테스트 ID면 스토어용 판정이 막는다)
    admobAppId: opts.dev ? TEST_ADMOB_APP_ID : admob.appId,
    admobRewardedUnitId: opts.dev ? TEST_ADMOB_REWARDED_UNIT_ID : admob.unitId,
    kakaoNativeAppKey: text('kakaoNativeAppKey'),
  };
}
