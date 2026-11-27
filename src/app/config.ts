/**
 * 빌드할 때 넣은 공개 설정값을 읽는 유일한 곳 (스펙 5.11). 값은 `app.config.json`에서 오고,
 * 개발할 때만 `.env.development(.local)`의 `VITE_API_BASE`, `VITE_DEV_BUNDLE_PUBLIC_KEY`, `VITE_DEV_LOGIN`이 덮는다
 * (`vite.config.ts`, `tools/app-config.ts`).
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
};

export const config: {
  /** 서버 주소 (끝의 / 없이) */
  readonly apiBase: string;
  /** 묶음 서명을 확인하는 Ed25519 공개 키 */
  readonly bundlePublicKey: string;
  readonly googleWebClientId: string;
  /** 이 묶음이 요구하는 가장 낮은 껍데기 API */
  readonly minShellApi: number;
  /** 이 묶음의 버전. 묶음 도구가 넣기 전(개발)에는 0이다 */
  readonly bundleVersion: number;
  readonly devLogin: boolean;
} = Object.freeze({ ...__APP_CONFIG__ });
