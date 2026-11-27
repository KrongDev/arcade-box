import { GoogleSignIn } from '@capawesome/capacitor-google-sign-in';
import { googleSignInWith } from '../google.ts';
import type { GoogleSignInFn } from '../types.ts';

/**
 * 폰의 구글 로그인 창 — `@capawesome/capacitor-google-sign-in`을 쓰는 유일한 곳 (스펙 5.4).
 * 부르는 것은 initialize와 signIn뿐이고, 받은 것에서 ID 토큰만 꺼낸다 (google.ts).
 * clientId는 구글 클라우드의 웹 클라이언트 ID다 (안드로이드에서도 웹 클라이언트 ID를 넣는다. 부품 README).
 */
export function nativeGoogleSignIn(clientId: string): GoogleSignInFn {
  return googleSignInWith(GoogleSignIn, clientId);
}
