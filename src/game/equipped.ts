import { defaultItem, getItem, slotKey, type Price, type ShopItem } from './catalog';
import type { GameId } from './registry';
import type { SaveData } from './save';

export function isOwned(save: SaveData, item: { id: string; price: Price }): boolean {
  if (item.price.type === 'free') return true;
  // 유료 아이템은 아직 팔지 않는다 (결제는 3번 작업)
  if (item.price.type === 'paid') return false;
  return save.owned.includes(item.id);
}

/** 그 게임 자리에 장착한 아이템 ID — 장착한 것이 없거나 가진 것이 아니면 그 자리의 기본(무료) 아이템 */
export function equippedItemId(save: SaveData, game: GameId, slot: string): string {
  const id = save.equipped[slotKey(game, slot)];
  const item = id ? getItem(id) : undefined;
  return item && item.slot === slot && isOwned(save, item) ? item.id : defaultItem(game, slot).id;
}

export function isEquipped(save: SaveData, item: ShopItem): boolean {
  return equippedItemId(save, item.game, item.slot) === item.id;
}
