import type { EquippedRow } from '../api/index.ts';

/**
 * 가진 것과 장착 (스펙 5.8, 서버 설계 5.6의 "가진 것의 기준").
 * 가진 것 = 누구나 가진 상품(목록에서 access가 everyone) + 내 상태의 owned (사거나 지급받은 것).
 */
export function owns(productId: string, owned: readonly string[], everyone: ReadonlySet<string>): boolean {
  return everyone.has(productId) || owned.includes(productId);
}

/** 그 게임·자리에 장착한 아이템. 장착한 것이 없거나 가진 것이 아니면(회수됨 등) 그 자리의 기본 아이템 */
export function equippedItem(gameId: string, slot: { id: string; defaultItemId: string }, equipped: readonly EquippedRow[], isOwned: (productId: string) => boolean): string {
  const row = equipped.find((e) => e.gameId === gameId && e.slot === slot.id);
  return row && isOwned(row.productId) ? row.productId : slot.defaultItemId;
}
