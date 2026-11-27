/**
 * 사기의 셈 (스펙 5.8, 시안 ②③). 가격은 서버 목록의 값이다 (코드에 적지 않는다).
 */

/** 살지 묻는 창: 지금 코인 − 가격 = 남는 코인. 모자라면 모자란 코인 */
export function purchasePreview(balance: number, price: number): { ok: true; after: number } | { ok: false; shortBy: number } {
  return balance >= price ? { ok: true, after: balance - price } : { ok: false, shortBy: price - balance };
}

export type Tier = 'basic' | 'rare' | 'epic' | 'legend';

export const TIER_NAMES: Record<Tier, string> = { basic: '기본', rare: '고급', epic: '희귀', legend: '전설' };

/**
 * 아이템 등급 (표 K9, 지금 상점과 같은 기준): 누구나 가진 것은 기본, 코인 2,000 미만은 고급, 그 이상은 희귀.
 * 가격 없이 가진 것(서버가 숨긴 유료 아이템을 지급받음)은 전설이다.
 */
export function tierOf(entry: { everyone: boolean; price: number | null }): Tier {
  if (entry.everyone) return 'basic';
  if (entry.price === null) return 'legend';
  return entry.price < 2000 ? 'rare' : 'epic';
}
