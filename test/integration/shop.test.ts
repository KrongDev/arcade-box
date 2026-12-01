import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Me } from '../../src/api/index.ts';
import { canPlayGame, catalogStore, everyoneSet, refreshCatalog } from '../../src/catalog/index.ts';
import { entitlementStore, owns } from '../../src/entitlement/index.ts';
import { finishRun } from '../../src/play/index.ts';
import { purchase } from '../../src/shop/index.ts';
import { newKey } from '../../src/api/index.ts';
import { refreshMe } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type World } from './world.ts';

/** 왕복: 코인으로 사기를 진짜 서버에 (스펙 5.8). 답을 못 받고 같은 키로 다시 눌러도 한 번만 산다 */

/**
 * 처음 세 게임은 누구나 가진 기본 게임이라, 사야 하는 게임의 왕복은 운영 명령으로 지뢰찾기를 3,000코인짜리로 바꿔서 본다
 * (뒤에 더하는 게임은 이렇게 판다)
 */
async function makeMinesweeperPaid(w: World): Promise<void> {
  const access = await w.admin(['product', 'update', 'game.minesweeper', '--access', 'purchase', '--reason', '시험: 사야 하는 게임', '--yes']);
  assert.equal(access.code, 0, access.text);
  const price = await w.admin(['price', 'set', 'game.minesweeper', 'COIN', '3000', '--reason', '시험: 사야 하는 게임', '--yes']);
  assert.equal(price.code, 0, price.text);
}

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
    await makeMinesweeperPaid(w);
    assert.deepEqual(await purchase({ productId: 'game.minesweeper', price: 3000, key: 'buy-ms-1' }, deps), { kind: 'short', shortBy: 2800 });
    // 이미 가진 것은 산 것으로 본다
    assert.deepEqual(await purchase({ productId: 'pinball.ball.gold', price: 1000, key: 'buy-gold-ball-2' }, deps), { kind: 'done', balance: 200 });
  } finally {
    await w.close();
  }
});

test('왕복: 지뢰찾기를 산 뒤 운영자가 그 상품을 숨겨도(판매 멈춤) 목록을 다시 받은 뒤 할 수 있고 판이 서버에 들어간다', async () => {
  const w = await world();
  try {
    assert.equal(await w.session.ensure(), true);
    const id = w.session.userId()!;
    await makeMinesweeperPaid(w);
    const coins = await w.admin(['coins', 'adjust', id, '3000', '--reason', '시험', '--yes']);
    assert.equal(coins.code, 0, coins.text);
    const deps = { api: w.api, queue: w.queue, refreshMe: () => refreshMe({ api: w.api, storage: w.storage, queue: w.queue }), balance: () => walletStore.get().confirmed };
    await deps.refreshMe();
    assert.deepEqual(await purchase({ productId: 'game.minesweeper', price: 3000, key: 'buy-ms-hidden-1' }, deps), { kind: 'done', balance: 0 });

    const hide = await w.admin(['product', 'update', 'game.minesweeper', '--status', 'hidden', '--reason', '판매 멈춤 시험', '--yes']);
    assert.equal(hide.code, 0, hide.text);
    assert.equal(await refreshCatalog({ api: w.api, storage: w.storage, now: () => 1 }), true);
    const { catalog } = catalogStore.get();
    const game = catalog.games.find((g) => g.id === 'minesweeper');
    assert.ok(game, '게임은 목록에 있다');
    assert.equal(game.product, null, '팔지 않으므로 가격이 없다');
    assert.equal(game.productId, 'game.minesweeper');
    const everyone = everyoneSet(catalog);
    const { owned } = entitlementStore.get();
    assert.equal(canPlayGame(game, (p) => owns(p, owned, everyone)), true, '산 사람은 계속 한다');
    assert.equal(canPlayGame(game, (p) => owns(p, [], everyone)), false, '안 산 사람은 못 한다');

    // 판이 서버에 들어간다 (서버도 가진 사람의 판을 받는다)
    w.clock.advance(5000);
    const report = { boardId: 'minesweeper.easy', coins: 0, won: false, seconds: 12, opened: 5, correctFlags: 0, wrongFlags: 0 };
    finishRun({ report, value: 50 }, { queue: w.queue, ordering: 'higher', newKey, gameVersion: 0 });
    assert.equal(await w.queue.flush(), true);
    assert.equal(w.queue.state().size, 0, '버려지지 않고 보냈다');
    const me = await w.ask('GET', '/v2/me');
    assert.ok((me.body as { boards: Record<string, unknown> }).boards['minesweeper.easy'], '서버에 기록이 있다');
  } finally {
    await w.close();
  }
});
