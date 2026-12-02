import { pickAds } from './ads-choice.ts';
import { capacitorPlatform, createNativePlatform, nativeAds, nativeGoogleSignIn, nativeGoogleSignOut, nativeKakao } from './native';
import { pickKind } from './pick.ts';
import { pickGoogleSignIn, pickKakao } from './sign-in-choice.ts';
import type { GoogleSignInFn, KakaoSignInFn, Platform, RewardedAds } from './types.ts';
import { webPlatform } from './web.ts';

/**
 * 지금 기기의 플랫폼. 묶음은 안드로이드·아이폰·브라우저가 모두 같은 것을 받으므로 실행 중에 고른다:
 * 폰이면 Capacitor 구현(native/), 브라우저(개발)면 브라우저 구현(web.ts).
 * 앱 코드는 @capacitor/*를 직접 부르지 않고 이 객체만 쓴다.
 */
const kind = pickKind(capacitorPlatform());

export const platform: Platform = kind === 'web' ? webPlatform : createNativePlatform(kind);

/**
 * 로그인 수단(구글, 카카오)을 정한다 (켤 때 한 번, main.tsx가 설정값으로). 정하기 전과 못 쓰는 곳에서는 null이다. 고르는 규칙은 sign-in-choice.ts.
 * 구글은 부품의 로그인 창을 고른 때만 부품의 로그아웃도 쓴다 (개발용 로그인에는 지울 상태가 없다).
 * 카카오는 네이티브 앱 키가 비거나 부품이 없는 껍데기(2.0.0)면 null이다
 */
export function configureAccounts(opts: { googleClientId: string; kakaoAppKey: string; devGoogle: GoogleSignInFn | null; devKakao: KakaoSignInFn | null }): void {
  let signOut: (() => Promise<void>) | null = null;
  platform.googleSignIn = pickGoogleSignIn(platform.kind, opts.googleClientId, opts.devGoogle, (clientId) => {
    signOut = nativeGoogleSignOut;
    return nativeGoogleSignIn(clientId);
  });
  platform.googleSignOut = signOut;
  platform.kakao = pickKakao(platform.kind, opts.kakaoAppKey, opts.devKakao, nativeKakao);
}

/** 보상형 광고를 정한다 (켤 때 한 번). 고르는 규칙은 ads-choice.ts. dev는 개발 서버에서만 끼우는 가짜 광고다 (운영 빌드는 늘 null을 넘긴다) */
export function configureAds(opts: { unitId: string; dev: RewardedAds | null }): void {
  platform.ads = pickAds(platform.kind, opts.unitId, opts.dev, nativeAds);
}

export { devRewardedAds } from './dev-ads.ts';
export { devGoogleSignIn } from './dev-google.ts';
export { devKakaoSignIn } from './dev-kakao.ts';

export type { GoogleSignInFn, HapticKind, Insets, KakaoAccountFns, KakaoSignInFn, KeyValueStore, Platform, PlatformKind, RewardedAds, Updater } from './types.ts';
