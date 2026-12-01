import { devGoogleSignIn } from './dev-google.ts';
import type { KakaoSignInFn } from './types.ts';

/**
 * 카카오의 개발용 로그인 (브라우저와 확인용 빌드, `config.devLogin`일 때만). 이름을 물어 `dev:<이름>:<nonce>` 토큰을 만든다.
 * 서버의 개발용 확인기(devVerifier)는 구글과 카카오에 같은 토큰 모양을 받는다: 그래서 구글의 개발용 로그인과 같은 것을 쓴다.
 * 운영 빌드에는 들어가지 않는다: 켤 때 빌드 상수로 접힌 조건 아래에서만 이 파일을 읽는다 (main.tsx).
 */
export function devKakaoSignIn(ask: (hint?: string) => string | null): KakaoSignInFn {
  return devGoogleSignIn(ask);
}
