import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindReward, claimAttendance, rewardStore } from '../../src/reward/index.ts';
import { purchase } from '../../src/shop/index.ts';
import { refreshMe } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type World } from './world.ts';

/**
 * 왕복 (스펙 2절 "화면의 코인이 올랐다가 줄면 실패"): 출석·구매의 답을 잃고, 그사이 판이 서버에 들어간 뒤, 같은 키로 다시 누른다.
 * 서버는 같은 키면 처음 답(그때의 잔액)을 다시 준다. 그 잔액을 쓰면 판의 코인만큼 줄어든다.
 */

function watchConfirmed(): { seen: number[]; stop(): void } {
  const seen = [walletStore.get().confirmed];
  const stop = walletStore.subscribe(() => {
    if (walletStore.get().confirmed !== seen.at(-1)) seen.push(walletStore.get().confirmed);
  });
  return { seen, stop };
}

const decreases = (xs: number[]) => xs.filter((x, i) => i > 0 && x < xs[i - 1]).length;

async function serverBalance(w: World): Promise<number> {
  return ((await w.ask('GET', '/v2/me')).body as { balance: number }).balance;
}

test('왕복: 출석의 답을 잃고 → 판 하나가 들어간 뒤 → 같은 키로 다시 출석해도 확인된 코인이 한 번도 줄지 않고, 끝에는 서버 값과 같다', async () => {
  const w = await world();
  const offReward = bindReward();
  try {
    assert.equal(await w.session.ensure(), true);
    const refresh = () => refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    await refresh();
    const watch = watchConfirmed();
    let n = 0;
    const key = () => `attend-order-${++n}`;
    const claimDeps = { api: w.api, newKey: key };

    w.net.loseAnswer.add('POST /v2/me/attendance');
    assert.equal((await claimAttendance(claimDeps)).kind, 'offline', '서버는 받았지만 답을 잃었다');
    w.clock.advance(5000);
    w.playPinball(65, 900);
    assert.equal(await w.queue.flush(), true);
    // 같은 키로 다시 누른다 (서버는 처음 답을 다시 준다: 판 전의 잔액 50)
    assert.equal((await claimAttendance(claimDeps)).kind, 'done');
    assert.equal(n, 1, '같은 키');
    await refresh();
    watch.stop();
    assert.equal(decreases(watch.seen), 0, `코인이 줄지 않는다: ${watch.seen.join(' → ')}`);
    assert.equal(walletStore.get().confirmed, await serverBalance(w));
    assert.equal(walletStore.get().confirmed, 115);
    assert.equal(rewardStore.get().attendanceClaimedToday, true);
  } finally {
    offReward();
    await w.close();
  }
});

test('왕복: 구매의 답을 잃고 → 판 하나가 들어간 뒤 → 같은 키로 다시 사도 코인은 사기로 한 번만 줄고, 끝에는 서버 값과 같다', async () => {
  const w = await world();
  try {
    assert.equal(await w.session.ensure(), true);
    const id = w.session.userId()!;
    assert.equal((await w.admin(['coins', 'adjust', id, '1200', '--reason', '시험', '--yes'])).code, 0);
    const refresh = () => refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    await refresh();
    const watch = watchConfirmed();
    const deps = { api: w.api, queue: w.queue, refreshMe: refresh, balance: () => walletStore.get().confirmed };
    const input = { productId: 'pinball.ball.gold', price: 1000, key: 'buy-order-1' };

    w.net.loseAnswer.add('POST /v2/shop/purchase');
    assert.equal((await purchase(input, deps)).kind, 'offline');
    w.clock.advance(5000);
    w.playPinball(65, 900);
    assert.equal(await w.queue.flush(), true);
    assert.equal((await purchase(input, deps)).kind, 'done');
    await refresh();
    watch.stop();
    assert.equal(decreases(watch.seen), 1, `사기로 한 번만 준다: ${watch.seen.join(' → ')}`);
    assert.equal(walletStore.get().confirmed, await serverBalance(w));
    assert.equal(walletStore.get().confirmed, 1200 - 1000 + 65);
  } finally {
    await w.close();
  }
});

