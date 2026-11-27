import { capacitorPlatform, createNativePlatform, nativeGoogleSignIn } from './native';
import { pickKind } from './pick.ts';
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
 * 구글 로그인 창을 정한다 (켤 때 한 번, main.tsx가 설정값으로). 정하기 전과 못 쓰는 곳에서는 null이다.
 * - 안드로이드: 부품. 웹 클라이언트 ID가 비어 있으면 null (버튼을 숨긴다. 부품 쪽의 not_configured는 다른 길로 비었을 때를 위해 남긴다)
 * - 아이폰: null. 부품이 아이폰에서는 nonce를 넣지 못하고 서버는 nonce 없는 토큰을 받지 않는다 (3번 작업에서 다시 본다)
 * - 브라우저: 개발용 로그인을 켠 빌드에서만 devSignIn을 쓴다
 */
export function configureGoogleSignIn(opts: { clientId: string; devSignIn: GoogleSignInFn | null }): void {
  // 웹 클라이언트 ID가 비었으면 못 쓰는 곳으로 본다: 버튼을 숨긴다 (누를 때마다 실패하는 버튼을 보이지 않게)
  if (platform.kind === 'android') platform.googleSignIn = opts.clientId.trim() === '' ? null : nativeGoogleSignIn(opts.clientId);
  else if (platform.kind === 'web') platform.googleSignIn = opts.devSignIn;
  else platform.googleSignIn = null;
}

export { devGoogleSignIn } from './dev-google.ts';

export type { GoogleSignInFn, HapticKind, Insets, KeyValueStore, Platform, PlatformKind, Updater } from './types.ts';
