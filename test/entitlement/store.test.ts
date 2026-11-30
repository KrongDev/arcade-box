import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, type QueueOp } from '../../src/sync/index.ts';
import { bindEntitlement, entitlementStore, equip } from '../../src/entitlement/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

test('보유와 장착은 내 상태에서 온다. equip은 바로 반영하고 대기열에 넣는다', (t) => {
  const off = bindEntitlement();
  t.after(off);
  applyMe(sampleMe({ owned: ['pinball.ball.gold'], equipped: [{ gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' }] }));
  assert.deepEqual(entitlementStore.get().owned, ['pinball.ball.gold']);
  const queued: QueueOp[] = [];
  equip({ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }, { enqueue: (op) => queued.push(op) });
  assert.deepEqual(entitlementStore.get().equipped, [
    { gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' },
    { gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' },
  ]);
  assert.deepEqual(queued, [{ kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }]);
});
