import type { GameHost } from '../contract.ts';
import { MINESWEEPER_ITEMS, MINESWEEPER_SLOTS, type Effect, type MapLook, type MinesweeperItem, type TileLook } from './items.ts';

/** 그 자리에 장착한 아이템 (모르는 ID면 그 자리의 기본 아이템) */
function equipped<S extends MinesweeperItem['slot']>(host: GameHost, slot: S): Extract<MinesweeperItem, { slot: S }> {
  const isSlot = (i: MinesweeperItem): i is Extract<MinesweeperItem, { slot: S }> => i.slot === slot;
  const id = host.equipped(slot);
  const fallback = MINESWEEPER_SLOTS.find((s) => s.id === slot)?.defaultItemId;
  const item = MINESWEEPER_ITEMS.find((i) => i.id === id && isSlot(i)) ?? MINESWEEPER_ITEMS.find((i) => i.id === fallback);
  if (!item || !isSlot(item)) throw new Error(`no minesweeper item for ${slot}`);
  return item;
}

export function tileLook(host: GameHost): TileLook {
  return equipped(host, 'tile').look;
}

export function mapLook(host: GameHost): MapLook {
  return equipped(host, 'map').look;
}

/** 장착한 발판·맵의 능력과 이펙트 */
export interface MinesweeperGear {
  tile: MinesweeperItem;
  map: MinesweeperItem;
  coinValue: number;
  shield: number;
  /** 초급·중급·고급에 더해지는 숨은 동전 수 */
  extraCoins: [number, number, number];
  effect: Effect;
}

export function minesweeperGear(host: GameHost): MinesweeperGear {
  const tile = equipped(host, 'tile');
  const map = equipped(host, 'map');
  return {
    tile,
    map,
    coinValue: tile.ability?.coinValue ?? 0,
    shield: tile.ability?.shield ?? 0,
    extraCoins: map.ability?.extraCoins ?? [0, 0, 0],
    effect: { ...tile.effect, ...map.effect },
  };
}

/** 자리 이름 (난이도 고르기 화면의 장착 줄) */
export function slotName(slot: string): string {
  return MINESWEEPER_SLOTS.find((s) => s.id === slot)?.name ?? slot;
}
