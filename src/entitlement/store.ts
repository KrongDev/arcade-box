import type { EquippedRow } from '../api/index.ts';
import { onLocalReset, onMe, type QueueOp } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/** 내 상태의 보유와 장착. 장착은 기기에 먼저 반영하고 대기열로 보낸다 (스펙 5.7) */
export interface EntitlementState {
  owned: string[];
  equipped: EquippedRow[];
}

const INITIAL: EntitlementState = { owned: [], equipped: [] };

export const entitlementStore: Store<EntitlementState> = createStore<EntitlementState>(INITIAL);

/** 장착한다: 바로 반영하고 대기열에 넣는다. 가졌는지는 부르는 쪽(상점)이 본다 */
export function equip(row: EquippedRow, deps: { enqueue(op: QueueOp): void }): void {
  entitlementStore.set((s) => ({ ...s, equipped: [...s.equipped.filter((e) => !(e.gameId === row.gameId && e.slot === row.slot)), { ...row }] }));
  deps.enqueue({ kind: 'equip', gameId: row.gameId, slot: row.slot, productId: row.productId });
}

/** 보유·장착을 내 상태에 잇는다 (켤 때 한 번) */
export function bindEntitlement(): () => void {
  const offs = [onMe((me) => entitlementStore.set({ owned: me.owned, equipped: me.equipped })), onLocalReset(() => entitlementStore.set(INITIAL))];
  return () => {
    for (const off of offs) off();
  };
}
