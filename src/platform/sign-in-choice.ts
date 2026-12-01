import type { GoogleSignInFn, KakaoAccountFns, KakaoSignInFn, PlatformKind } from './types.ts';

/**
 * 구글 로그인 창을 고른다 (켤 때 한 번). 부품을 모르게 부품 쪽은 `native`로 받는다 (node --test로 확인한다).
 * - 개발용 로그인을 켠 빌드(devSignIn이 있음: 브라우저 개발, 안드로이드 확인용 debug·rehearsal)는 개발용 로그인을 쓴다.
 *   스토어용 빌드는 개발용 로그인이 꺼져 있어 devSignIn이 null이다 (빌드 상수로 접히고, 스토어용 판정이 막는다)
 * - 안드로이드: 부품. 웹 클라이언트 ID가 비어 있으면 null (버튼을 숨긴다)
 * - 아이폰: null. 부품이 아이폰에서는 nonce를 넣지 못하고 서버는 nonce 없는 토큰을 받지 않는다 (3번 작업에서 다시 본다)
 */
export function pickGoogleSignIn(kind: PlatformKind, clientId: string, devSignIn: GoogleSignInFn | null, native: (clientId: string) => GoogleSignInFn): GoogleSignInFn | null {
  if (kind === 'ios') return null;
  if (devSignIn) return devSignIn;
  if (kind === 'android') return clientId.trim() === '' ? null : native(clientId);
  return null;
}

/**
 * 카카오 로그인을 고른다 (켤 때 한 번, 구글과 같은 규칙). 부품 쪽은 `native`로 받는다.
 * - 개발용 로그인을 켠 빌드: 개발용 로그인 (지울 로그인 상태가 없어 로그아웃은 아무 일도 하지 않는다)
 * - 안드로이드: 부품. 네이티브 앱 키가 비면 null. 부품이 없는 껍데기(2.0.0)면 부품 쪽이 null을 준다 → 버튼이 없다
 * - 브라우저(개발용 로그인이 꺼짐)·아이폰: null
 */
export function pickKakao(kind: PlatformKind, appKey: string, devSignIn: KakaoSignInFn | null, native: (appKey: string) => KakaoAccountFns | null): KakaoAccountFns | null {
  if (kind === 'ios') return null;
  if (devSignIn) return { signIn: devSignIn, signOut: async () => undefined };
  if (kind === 'android') return appKey.trim() === '' ? null : native(appKey);
  return null;
}
