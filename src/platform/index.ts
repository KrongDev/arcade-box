import { capacitorPlatform, createNativePlatform, nativeGoogleSignIn, nativeGoogleSignOut } from './native';
import { pickKind } from './pick.ts';
import { pickGoogleSignIn } from './sign-in-choice.ts';
import type { GoogleSignInFn, Platform } from './types.ts';
import { webPlatform } from './web.ts';

/**
 * 지금 기기의 플랫폼. 묶음은 안드로이드·아이폰·브라우저가 모두 같은 것을 받으므로 실행 중에 고른다:
 * 폰이면 Capacitor 구현(native/), 브라우저(개발)면 브라우저 구현(web.ts).
 * 앱 코드는 @capacitor/*를 직접 부르지 않고 이 객체만 쓴다.
 */
const kind = pickKind(capacitorPlatform());

export const platform: Platform = kind === 'web' ? webPlatform : createNativePlatform(kind);

/**
 * 구글 로그인 창을 정한다 (켤 때 한 번, main.tsx가 설정값으로). 정하기 전과 못 쓰는 곳에서는 null이다. 고르는 규칙은 sign-in-choice.ts.
 * 부품의 로그인 창을 고른 때만 부품의 로그아웃도 쓴다 (개발용 로그인에는 지울 상태가 없다)
 */
export function configureGoogleSignIn(opts: { clientId: string; devSignIn: GoogleSignInFn | null }): void {
  let signOut: (() => Promise<void>) | null = null;
  platform.googleSignIn = pickGoogleSignIn(platform.kind, opts.clientId, opts.devSignIn, (clientId) => {
    signOut = nativeGoogleSignOut;
    return nativeGoogleSignIn(clientId);
  });
  platform.googleSignOut = signOut;
}

export { devGoogleSignIn } from './dev-google.ts';

export type { GoogleSignInFn, HapticKind, Insets, KeyValueStore, Platform, PlatformKind, Updater } from './types.ts';
