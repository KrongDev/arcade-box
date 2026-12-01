import { GoogleSignIn } from '@capawesome/capacitor-google-sign-in';
import { googleSignInWith, googleSignOutWith } from '../google.ts';
import type { GoogleSignInFn } from '../types.ts';

/**
 * 폰의 구글 로그인 창 — `@capawesome/capacitor-google-sign-in`을 쓰는 유일한 곳 (스펙 5.4).
 * 부르는 것은 initialize, signIn, signOut뿐이고, 받은 것에서 ID 토큰만 꺼낸다 (google.ts).
 * clientId는 구글 클라우드의 웹 클라이언트 ID다 (안드로이드에서도 웹 클라이언트 ID를 넣는다. 부품 README).
 */
export function nativeGoogleSignIn(clientId: string): GoogleSignInFn {
  return googleSignInWith(GoogleSignIn, clientId);
}

/** 폰의 구글 로그아웃 (부품이 기억한 로그인 상태를 지운다. initialize 없이 부를 수 있다) */
export const nativeGoogleSignOut: () => Promise<void> = googleSignOutWith(GoogleSignIn);
