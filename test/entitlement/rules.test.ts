import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owns, equippedItem } from '../../src/entitlement/index.ts';

const everyone = new Set(['game.pinball', 'pinball.ball.silver']);

test('owns: 누구나 가진 상품이거나 owned에 있으면 참', () => {
  assert.equal(owns('game.pinball', [], everyone), true);
  assert.equal(owns('pinball.ball.gold', ['pinball.ball.gold'], everyone), true);
  assert.equal(owns('game.breakout', ['pinball.ball.gold'], everyone), false);
});

test('equippedItem: 장착한 것이 가진 것이 아니면 기본 아이템', () => {
  const slot = { id: 'ball', defaultItemId: 'pinball.ball.silver' };
  const isOwned = (id: string) => owns(id, ['pinball.ball.gold'], everyone);
  assert.equal(equippedItem('pinball', slot, [], isOwned), 'pinball.ball.silver');
  assert.equal(equippedItem('pinball', slot, [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }], isOwned), 'pinball.ball.gold');
  assert.equal(equippedItem('pinball', slot, [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.ruby' }], isOwned), 'pinball.ball.silver');
  // 다른 게임·다른 자리의 장착은 보지 않는다
  assert.equal(equippedItem('pinball', slot, [{ gameId: 'breakout', slot: 'ball', productId: 'pinball.ball.gold' }], isOwned), 'pinball.ball.silver');
  assert.equal(equippedItem('pinball', slot, [{ gameId: 'pinball', slot: 'table', productId: 'pinball.ball.gold' }], isOwned), 'pinball.ball.silver');
});
