import type { GoogleSignInFn } from './types.ts';

/**
 * 개발용 로그인 (브라우저, `config.devLogin`일 때만). 구글 대신 이름을 물어 `dev:<이름>:<nonce>` 토큰을 만든다.
 * 서버의 개발용 확인기(`server/src/account/verify.ts`의 devVerifier, `AUTH_DEV`일 때만 있음)와 짝이다.
 * 운영 빌드에는 들어가지 않는다: 켤 때 빌드 상수로 접힌 조건 아래에서만 이 파일을 읽는다 (main.tsx).
 */

/** 서버의 개발용 토큰이 받는 이름 */
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** ask: 이름을 묻는다 (브라우저는 window.prompt). 닫으면 null */
export function devGoogleSignIn(ask: () => string | null): GoogleSignInFn {
  return async (nonce) => {
    const name = ask()?.trim() ?? '';
    if (!NAME.test(name)) return 'canceled';
    return { idToken: `dev:${name}:${nonce}` };
  };
}
