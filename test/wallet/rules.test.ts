import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateRunCoins, pendingNote } from '../../src/wallet/index.ts';

for (const [coins, earned, limit, pending, want, capped] of [
  [65, 0, 1500, 0, 65, false],
  [65, 1480, 1500, 0, 20, true],
  [65, 1400, 1500, 80, 20, true],
  [65, 1500, 1500, 0, 0, true],
  [65, 9999, null, 0, 65, false],
  [65, 0, 0, 0, 65, false],
] as const)
  test(`estimateRunCoins(${coins}, 오늘 ${earned}/${limit}, 못 보낸 ${pending}) → ${want}`, () => {
    assert.deepEqual(estimateRunCoins(coins, { earned, limit }, pending), { coins: want, capped });
  });

test('estimateRunCoins: 이미 상한을 넘겨 센 값이어도 음수가 되지 않는다', () => {
  assert.deepEqual(estimateRunCoins(10, { earned: 1600, limit: 1500 }, 50), { coins: 0, capped: true });
  assert.deepEqual(estimateRunCoins(0, { earned: 1500, limit: 1500 }, 0), { coins: 0, capped: false });
});

test('못 보낸 코인의 알약 (시안 3번): 없으면 null, 보내는 중이면 "+65 보내는 중", 연결이 없으면 "연결되면 +65"', () => {
  assert.equal(pendingNote({ pending: 0, online: true }), null);
  assert.equal(pendingNote({ pending: 0, online: false }), null);
  assert.deepEqual(pendingNote({ pending: 65, online: true }), { text: '+65 보내는 중', offline: false });
  assert.deepEqual(pendingNote({ pending: 1250, online: false }), { text: '연결되면 +1,250', offline: true });
});
