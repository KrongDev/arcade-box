import type { PlatformKind, RewardedAds } from './types.ts';

/**
 * 보상형 광고를 고른다 (켤 때 한 번). 부품을 모르게 부품 쪽은 `native`로 받는다 (node --test로 확인한다).
 * - 안드로이드: 부품. 보상형 단위 ID가 비면 null. 부품이 없는 껍데기(2.0.0)면 부품 쪽이 null을 준다 → 광고 카드가 없다
 * - 브라우저: 없다. 개발 서버에서 화면을 보려고 가짜 광고(dev)를 끼운 때만 그것 (운영 빌드에는 가짜가 들어가지 않는다)
 * - 아이폰: 없다 (아이폰 출시는 이번 범위가 아니다)
 */
export function pickAds(kind: PlatformKind, unitId: string, dev: RewardedAds | null, native: (unitId: string) => RewardedAds | null): RewardedAds | null {
  if (kind === 'android') return unitId.trim() === '' ? null : native(unitId);
  if (kind === 'web') return dev;
  return null;
}
