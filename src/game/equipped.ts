import {
  defaultItem,
  getItem,
  getLegacyItem,
  slotKey,
  type BallLook,
  type Effect,
  type LegacyItem,
  type MapLook,
  type PinballTableLook,
  type Price,
  type ShopItem,
  type TileLook,
} from './catalog';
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

/** 아직 옮기지 않은 게임(핀볼·지뢰찾기)에 장착한 아이템 (모양 포함) */
export function equippedItem(save: SaveData, game: 'pinball' | 'minesweeper', slot: LegacyItem['slot']): LegacyItem {
  const item = getLegacyItem(equippedItemId(save, game, slot));
  if (!item) throw new Error(`no item for ${game}.${slot}`);
  return item;
}

export function pinballLooks(save: SaveData): { table: PinballTableLook; ball: BallLook } {
  const table = equippedItem(save, 'pinball', 'table');
  const ball = equippedItem(save, 'pinball', 'ball');
  return { table: table.look as PinballTableLook, ball: ball.look as BallLook };
}

/** 핀볼에 장착한 판·공의 능력과 이펙트 */
export interface PinballGear {
  coinSpawn: number;
  coinValue: number;
  effect: Effect;
}

export function pinballGear(save: SaveData): PinballGear {
  const table = equippedItem(save, 'pinball', 'table');
  const ball = equippedItem(save, 'pinball', 'ball');
  return {
    coinSpawn: table.ability?.coinSpawn ?? 0,
    coinValue: ball.ability?.coinValue ?? 0,
    effect: { ...table.effect, ...ball.effect },
  };
}

export function tileLook(save: SaveData): TileLook {
  return equippedItem(save, 'minesweeper', 'tile').look as TileLook;
}

export function mapLook(save: SaveData): MapLook {
  return equippedItem(save, 'minesweeper', 'map').look as MapLook;
}

/** 지뢰찾기에 장착한 발판·맵의 능력과 이펙트 */
export interface MinesweeperGear {
  tile: LegacyItem;
  map: LegacyItem;
  coinValue: number;
  shield: number;
  /** 초급·중급·고급에 더해지는 숨은 동전 수 */
  extraCoins: [number, number, number];
  effect: Effect;
}

export function minesweeperGear(save: SaveData): MinesweeperGear {
  const tile = equippedItem(save, 'minesweeper', 'tile');
  const map = equippedItem(save, 'minesweeper', 'map');
  return {
    tile,
    map,
    coinValue: tile.ability?.coinValue ?? 0,
    shield: tile.ability?.shield ?? 0,
    extraCoins: map.ability?.extraCoins ?? [0, 0, 0],
    effect: { ...tile.effect, ...map.effect },
  };
}
