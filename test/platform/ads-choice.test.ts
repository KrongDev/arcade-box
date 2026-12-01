import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickAds } from '../../src/platform/ads-choice.ts';
import type { RewardedAds } from '../../src/platform/types.ts';

/**
 * 보상형 광고 고르기 (광고·카카오 설계 5.1·5.3). 브라우저와 부품이 없는 껍데기(2.0.0)는 null이라 메인 화면에 광고 카드가 없다.
 * 개발 서버에서만 화면을 보려고 가짜 광고를 끼울 수 있다 (운영 빌드에는 들어가지 않는다: main.tsx가 import.meta.env.DEV 아래에서만 만든다)
 */

const fake = (label: string): RewardedAds => Object.assign({ prepare: async () => undefined, showRewarded: async () => 'earned' as const }, { label });
const native = (unitId: string): RewardedAds => fake(`native:${unitId}`);

test('platform(web): ads는 null이고, 개발에서 가짜 광고를 끼운 때만 그것을 쓴다', () => {
  assert.equal(pickAds('web', 'ca-app-pub-3940256099942544/5224354917', null, native), null);
  const dev = fake('dev');
  assert.equal(pickAds('web', '', dev, native), dev);
});

test('안드로이드: 보상형 단위 ID가 비면 null, 있으면 부품 (부품이 없는 껍데기는 부품 쪽이 null). 아이폰은 null', () => {
  assert.equal(pickAds('android', '', null, native), null);
  assert.equal((pickAds('android', 'unit-1', null, native) as RewardedAds & { label: string }).label, 'native:unit-1');
  assert.equal(pickAds('android', 'unit-1', null, () => null), null);
  // 폰에서는 가짜 광고를 쓰지 않는다 (진짜 광고 흐름을 본다)
  assert.equal((pickAds('android', 'unit-1', fake('dev'), native) as RewardedAds & { label: string }).label, 'native:unit-1');
  assert.equal(pickAds('ios', 'unit-1', fake('dev'), native), null);
});
