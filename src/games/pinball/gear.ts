import type { GameHost } from '../contract.ts';
import { abilityNotes, PINBALL_ITEMS, PINBALL_SLOTS, type BallLook, type Effect, type PinballItem, type PinballTableLook } from './items.ts';

/** 그 자리에 장착한 아이템 (모르는 ID면 그 자리의 기본 아이템) */
function equipped<S extends PinballItem['slot']>(host: GameHost, slot: S): Extract<PinballItem, { slot: S }> {
  const isSlot = (i: PinballItem): i is Extract<PinballItem, { slot: S }> => i.slot === slot;
  const id = host.equipped(slot);
  const fallback = PINBALL_SLOTS.find((s) => s.id === slot)?.defaultItemId;
  const item = PINBALL_ITEMS.find((i) => i.id === id && isSlot(i)) ?? PINBALL_ITEMS.find((i) => i.id === fallback);
  if (!item || !isSlot(item)) throw new Error(`no pinball item for ${slot}`);
  return item;
}

/** 장착한 판·공 모양 */
export function pinballLooks(host: GameHost): { table: PinballTableLook; ball: BallLook } {
  return { table: equipped(host, 'table').look, ball: equipped(host, 'ball').look };
}

/** 장착한 판·공의 능력과 이펙트 */
export interface PinballGear {
  coinSpawn: number;
  coinValue: number;
  effect: Effect;
}

export function pinballGear(host: GameHost): PinballGear {
  const table = equipped(host, 'table');
  const ball = equipped(host, 'ball');
  return {
    coinSpawn: table.ability?.coinSpawn ?? 0,
    coinValue: ball.ability?.coinValue ?? 0,
    effect: { ...table.effect, ...ball.effect },
  };
}

/** 시작 안내에 보여 줄 장착 능력 (판, 공 순) */
export function gearNotes(host: GameHost): string[] {
  return [...abilityNotes(equipped(host, 'table')), ...abilityNotes(equipped(host, 'ball'))];
}
