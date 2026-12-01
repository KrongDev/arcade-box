/**
 * 빌드할 때 넣은 공개 설정값을 읽는 유일한 곳 (스펙 5.11). 값은 `app.config.json`에서 오고,
 * 개발할 때와 확인용 빌드(`--mode rehearsal`, 묶음 도구가 로컬 서버로 확인하는 앱에 쓴다)만
 * `VITE_API_BASE`, `VITE_DEV_BUNDLE_PUBLIC_KEY`, `VITE_DEV_LOGIN`이 덮는다 (`vite.config.ts`, `tools/app-config.ts`).
 * 묶음 버전은 묶음 도구(`tools/release`)가 `ARCADE_BUNDLE_VERSION`으로 넘긴다.
 *
 * 규칙과 저장소(node --test로 확인하는 파일)는 이 파일을 가져오지 않고, 필요한 값을 인자로 받는다.
 */

declare const __APP_CONFIG__: {
  apiBase: string;
  bundlePublicKey: string;
  googleWebClientId: string;
  minShellApi: number;
  bundleVersion: number;
  devLogin: boolean;
  admobAppId: string;
  admobRewardedUnitId: string;
  kakaoNativeAppKey: string;
};
/** __APP_CONFIG__.devLogin과 같은 값을 홀로 넣은 상수 (vite.config.ts) */
declare const __DEV_LOGIN__: boolean;

export const config: {
  /** 서버 주소 (끝의 / 없이) */
  readonly apiBase: string;
  /** 묶음 서명을 확인하는 Ed25519 공개 키 */
  readonly bundlePublicKey: string;
  readonly googleWebClientId: string;
  /** 이 묶음이 요구하는 가장 낮은 껍데기 API */
  readonly minShellApi: number;
  /** 이 묶음의 버전. 묶음 도구가 넣는다 (zip 이름·서명하는 글·서버에 등록하는 값과 같다). 개발에서는 0이다 */
  readonly bundleVersion: number;
  readonly devLogin: boolean;
  /** 애드몹 앱 ID. 개발·확인용 빌드는 구글의 테스트 앱 ID다 (tools/app-config.ts) */
  readonly admobAppId: string;
  /** 보상형 광고 단위 ID. 개발·확인용 빌드는 구글의 테스트 광고 단위다. 비어 있으면 광고 카드가 없다 */
  readonly admobRewardedUnitId: string;
  /** 카카오 네이티브 앱 키. 비어 있으면 카카오 로그인 버튼이 없다 */
  readonly kakaoNativeAppKey: string;
} = Object.freeze({ ...__APP_CONFIG__ });

/**
 * 개발용 로그인을 켠 빌드인지 (`config.devLogin`과 같은 값). 빌드할 때 넣은 값을 바로 읽어서 상수로 접힌다:
 * 꺼진 빌드(운영 `npm run build`)에서는 `if (DEV_LOGIN)` 아래의 코드와 개발용 로그인 파일이 결과물에 들어가지 않는다.
 */
export const DEV_LOGIN: boolean = __DEV_LOGIN__;
