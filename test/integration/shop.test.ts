import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Me } from '../../src/api/index.ts';
import { purchase } from '../../src/shop/index.ts';
import { refreshMe } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type World } from './world.ts';

/** 왕복: 코인으로 사기를 진짜 서버에 (스펙 5.8). 답을 못 받고 같은 키로 다시 눌러도 한 번만 산다 */

async function serverMe(w: World): Promise<Me> {
  const res = await w.ask('GET', '/v2/me');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as Me;
}

test('purchase: 연결 실패면 offline이고, 같은 키로 다시 부르면 서버에는 한 번만 반영된다 (왕복 테스트)', async () => {
  const w = await world();
  try {
    assert.equal(await w.session.ensure(), true);
    // 판 세 번으로 1,200코인을 모은다 (판 사이 3초 규칙은 서버 시계를 흘려 지킨다)
    for (let i = 0; i < 3; i++) {
      w.clock.advance(5000);
      w.playPinball(400, 1000 + i);
      await w.queue.flush();
    }
    const deps = { api: w.api, queue: w.queue, refreshMe: () => refreshMe({ api: w.api, storage: w.storage, queue: w.queue }), balance: () => walletStore.get().confirmed };
    await deps.refreshMe();
    assert.equal(walletStore.get().confirmed, 1200);

    // 금색 공 (1,000코인). 가격은 서버 목록의 값이다
    const input = { productId: 'pinball.ball.gold', price: 1000, key: 'buy-gold-ball-1' };
    w.net.offlinePaths.add('/v2/shop/purchase');
    assert.deepEqual(await purchase(input, deps), { kind: 'offline' });
    w.net.offlinePaths.delete('/v2/shop/purchase');
    // 서버는 받아 반영했지만 답이 오는 길에 끊겼다
    w.net.loseAnswer.add('POST /v2/shop/purchase');
    assert.deepEqual(await purchase(input, deps), { kind: 'offline' });
    // 같은 키로 다시 누른다
    assert.deepEqual(await purchase(input, deps), { kind: 'done', balance: 200 });
    const me = await serverMe(w);
    assert.equal(me.balance, 200, '한 번만 뺐다');
    assert.ok(me.owned.includes('pinball.ball.gold'));
    assert.equal(walletStore.get().confirmed, 200);

    // 코인이 모자라면 short (다시 받은 잔액으로 셈한다)
    assert.deepEqual(await purchase({ productId: 'game.minesweeper', price: 3000, key: 'buy-ms-1' }, deps), { kind: 'short', shortBy: 2800 });
    // 이미 가진 것은 산 것으로 본다
    assert.deepEqual(await purchase({ productId: 'pinball.ball.gold', price: 1000, key: 'buy-gold-ball-2' }, deps), { kind: 'done', balance: 200 });
  } finally {
    await w.close();
  }
});
