import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';
import { Capacitor } from '@capacitor/core';
import { rewardedAdsWith } from '../admob.ts';
import type { RewardedAds } from '../types.ts';

/**
 * 폰의 보상형 광고 — `@capacitor-community/admob`을 쓰는 유일한 곳 (광고·카카오 설계 5.1).
 * 부르는 것은 켜기, 동의(UMP) 묻기·창·개인정보 옵션 창, 보상형 준비·보여 주기, 보상·닫힘 이벤트뿐이다 (admob.ts가 흐름을 맡는다).
 * 부품이 없는 껍데기(2.0.0)는 `isPluginAvailable`이 거짓이라 null이다 → 광고 카드가 없다.
 * 애드몹 앱 ID는 매니페스트에 있다 (Gradle이 app.config.json에서 넣고, 확인용 빌드는 구글의 테스트 앱 ID).
 */
export function nativeAds(unitId: string): RewardedAds | null {
  if (!Capacitor.isPluginAvailable('AdMob')) return null;
  return rewardedAdsWith(
    {
      initialize: () => AdMob.initialize(),
      requestConsentInfo: () => AdMob.requestConsentInfo(),
      showConsentForm: () => AdMob.showConsentForm(),
      showPrivacyOptionsForm: () => AdMob.showPrivacyOptionsForm(),
      prepareRewardVideoAd: (options) => AdMob.prepareRewardVideoAd(options),
      showRewardVideoAd: () => AdMob.showRewardVideoAd(),
      onRewarded: (listener) => AdMob.addListener(RewardAdPluginEvents.Rewarded, () => listener()),
      onDismissed: (listener) => AdMob.addListener(RewardAdPluginEvents.Dismissed, () => listener()),
    },
    unitId,
  );
}
