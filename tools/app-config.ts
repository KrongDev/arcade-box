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
  /** 이 묶음의 버전. 묶음 도구(Task 17)가 넣기 전에는 0이다 */
  bundleVersion: number;
  /** 개발용 로그인 (서버의 devAuth와 짝). 개발할 때만 켤 수 있다 */
  devLogin: boolean;
}

const FILE_KEYS = ['apiBase', 'bundlePublicKey', 'googleWebClientId', 'minShellApi'] as const;

function fail(message: string): never {
  throw new Error(`app.config.json: ${message}`);
}

export function resolveAppConfig(file: Record<string, unknown>, env: Record<string, string | undefined>, opts: { dev: boolean }): AppConfig {
  for (const key of Object.keys(file)) if (!(FILE_KEYS as readonly string[]).includes(key)) fail(`모르는 값 ${key}이 있어요. 공개해도 되는 값만 둬요`);
  const text = (key: string) => (typeof file[key] === 'string' ? (file[key] as string) : fail(`${key}는 글자여야 해요`));
  const minShellApi = file.minShellApi;
  if (typeof minShellApi !== 'number' || !Number.isSafeInteger(minShellApi) || minShellApi < 1) fail('minShellApi는 1 이상의 정수여야 해요');

  let apiBase = text('apiBase');
  let bundlePublicKey = text('bundlePublicKey');
  let devLogin = false;
  if (opts.dev) {
    if (env.VITE_API_BASE) apiBase = env.VITE_API_BASE;
    if (env.VITE_DEV_BUNDLE_PUBLIC_KEY) bundlePublicKey = env.VITE_DEV_BUNDLE_PUBLIC_KEY;
    devLogin = env.VITE_DEV_LOGIN === '1' || env.VITE_DEV_LOGIN === 'true';
  } else if (!/^https:\/\/[a-z0-9.-]+(:[0-9]+)?\/?$/.test(apiBase)) {
    fail('출시 빌드의 apiBase는 https:// 주소여야 해요');
  }

  return {
    apiBase: apiBase.replace(/\/+$/, ''),
    bundlePublicKey,
    googleWebClientId: text('googleWebClientId'),
    minShellApi,
    bundleVersion: 0,
    devLogin,
  };
}
