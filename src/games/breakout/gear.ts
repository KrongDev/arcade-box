import type { GameHost } from '../contract.ts';
import type { BreakoutGear } from './engine.ts';
import { BREAKOUT_ITEMS, BREAKOUT_SLOTS, abilityNotes, type BreakoutItem, type BrickSetLook, type PaddleLook } from './items.ts';

/** 그 자리에 장착한 아이템 (모르는 ID면 그 자리의 기본 아이템) */
function equipped<S extends BreakoutItem['slot']>(host: GameHost, slot: S): Extract<BreakoutItem, { slot: S }> {
  const isSlot = (i: BreakoutItem): i is Extract<BreakoutItem, { slot: S }> => i.slot === slot;
  const id = host.equipped(slot);
  const fallback = BREAKOUT_SLOTS.find((s) => s.id === slot)?.defaultItemId;
  const item = BREAKOUT_ITEMS.find((i) => i.id === id && isSlot(i)) ?? BREAKOUT_ITEMS.find((i) => i.id === fallback);
  if (!item || !isSlot(item)) throw new Error(`no breakout item for ${slot}`);
  return item;
}

/** 장착한 패들·벽돌 모양 */
export function breakoutLooks(host: GameHost): { paddle: PaddleLook; bricks: BrickSetLook } {
  return { paddle: equipped(host, 'paddle').look, bricks: equipped(host, 'bricks').look };
}

/** 장착한 패들·벽돌의 능력 */
export function breakoutGear(host: GameHost): BreakoutGear {
  return {
    coinSpawn: equipped(host, 'bricks').ability?.coinSpawn ?? 0,
    coinValue: equipped(host, 'paddle').ability?.coinValue ?? 0,
  };
}

/** 시작 안내에 보여 줄 장착 능력 (패들, 벽돌 순) */
export function gearNotes(host: GameHost): string[] {
  return [...abilityNotes(equipped(host, 'paddle')), ...abilityNotes(equipped(host, 'bricks'))];
}
