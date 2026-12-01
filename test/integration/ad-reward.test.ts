import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Me } from '../../src/api/index.ts';
import { featureOn, refreshCatalog, catalogStore } from '../../src/catalog/index.ts';
import type { RewardedAds } from '../../src/platform/types.ts';
import { bindReward, rewardStore, watchAdForCoins } from '../../src/reward/index.ts';
import { refreshMe } from '../../src/sync/index.ts';
import { newKey } from '../../src/api/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type World } from './world.ts';

/**
 * 왕복 (광고·카카오 계획 Task 4, Review Focus 1·2): 광고 보상을 보내기 대기열로 테스트 안에서 띄운 진짜 서버에 보낸다.
 * 끝까지 본 광고의 보상은 끊겨도 같은 키로 남았다가 연결되면 한 번만 들어가고, 하루 3번 뒤와 스위치를 끈 뒤에는 대기열이 막히지 않는다.
 */

const earned: RewardedAds = { prepare: async () => undefined, showRewarded: async () => 'earned' };

async function withWorld(fn: (w: World) => Promise<void>) {
  const w = await world();
  const off = bindReward();
  try {
    await fn(w);
  } finally {
    off();
    await w.close();
  }
}

async function serverMe(w: World): Promise<Me> {
  const res = await w.ask('GET', '/v2/me');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as Me;
}

async function switchAds(w: World, on: boolean) {
  const out = await w.admin(['config', 'set', 'ads_enabled', on ? '1' : '0', '--reason', '시험', '--yes']);
  assert.equal(out.code, 0, out.text);
}

const watch = (w: World) => watchAdForCoins({ ads: earned, queue: w.queue, newKey, coins: rewardStore.get().adRewardCoins });

test('왕복: 스위치를 켜면 목록의 features.ads가 참이 되고, 광고를 끝까지 보면 100코인이 들어가 오늘 2번 남는다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    assert.equal(await refreshCatalog({ api: w.api, storage: w.storage, now: () => w.clock().getTime() }), true);
    assert.equal(featureOn(catalogStore.get().catalog, 'ads'), false, '처음에는 꺼져 있다');
    await switchAds(w, true);
    // 목록은 서버에서 60초 캐시라 1분 안에 퍼진다
    w.clock.advance(61_000);
    await refreshCatalog({ api: w.api, storage: w.storage, now: () => w.clock().getTime() });
    assert.equal(featureOn(catalogStore.get().catalog, 'ads'), true);

    assert.equal(await refreshMe({ api: w.api, storage: w.storage, queue: w.queue }), true);
    assert.equal(rewardStore.get().adRewardCoins, 100, '광고 한 번의 코인은 서버 값');
    assert.equal(rewardStore.get().adRewardsLeft, 3);
    assert.deepEqual(await watch(w), { kind: 'done', coins: 100 });
    const me = await serverMe(w);
    assert.equal(me.balance, 100);
    assert.equal(me.rewards.adRewardsLeft, 2);
    assert.equal(walletStore.get().confirmed, 100);
    assert.equal(rewardStore.get().adRewardsLeft, 2);
  }));

test('왕복: earned 직후 답이 끊기면 queued, 앱을 껐다 켜고 연결되면 같은 키로 다시 보내도 잔액은 한 번만 는다', () =>
  withWorld(async (w) => {
    await switchAds(w, true);
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });

    // 서버는 받아 반영했지만 답이 오는 길에 끊겼다
    w.net.loseAnswer.add('POST /v2/me/ad-reward');
    assert.deepEqual(await watch(w), { kind: 'queued', coins: 100 });
    assert.equal(walletStore.get().pending, 100, '"연결되면 +100"');
    assert.equal((await serverMe(w)).balance, 100, '서버에는 이미 들어갔다');

    await w.restart();
    await w.queue.flush();
    await w.runTimers();
    assert.equal(w.net.requests.filter((r) => r === 'POST /v2/me/ad-reward').length, 2, '같은 보상을 두 번 보냈다');
    const me = await serverMe(w);
    assert.equal(me.balance, 100, '잔액은 한 번만 늘었다');
    assert.equal(me.rewards.adRewardsLeft, 2, '한 번으로 셌다');
    assert.equal(w.queue.state().size, 0);
    assert.equal(walletStore.get().confirmed, 100);
    assert.equal(walletStore.get().pending, 0);
  }));

test('왕복: 연결이 없을 때 끝까지 본 광고는 기기에 남았다가 연결되면 들어간다', () =>
  withWorld(async (w) => {
    await switchAds(w, true);
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    w.net.online = false;
    assert.deepEqual(await watch(w), { kind: 'queued', coins: 100 });
    assert.equal(rewardStore.get().adRewardsLeft, 2);
    w.net.online = true;
    await w.runTimers();
    assert.equal((await serverMe(w)).balance, 100);
    assert.equal(walletStore.get().confirmed, 100);
    assert.equal(rewardStore.get().adRewardsLeft, 2);
  }));

test('왕복: 하루 3번 뒤 네 번째는 limit이고 잔액은 300, 대기열은 막히지 않는다', () =>
  withWorld(async (w) => {
    await switchAds(w, true);
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    for (let i = 0; i < 3; i++) assert.deepEqual(await watch(w), { kind: 'done', coins: 100 });
    assert.equal(rewardStore.get().adRewardsLeft, 0);
    // 앱이 남은 횟수를 모르고(다른 폰에서 받음 등) 한 번 더 보내도 한도의 답을 받고 버린다
    assert.deepEqual(await watch(w), { kind: 'limit' });
    assert.equal(w.queue.state().size, 0);
    assert.equal((await serverMe(w)).balance, 300);
    assert.equal(walletStore.get().confirmed, 300);
    assert.equal(walletStore.get().pending, 0);
  }));

test('왕복: 스위치를 끄면 대기열에 남은 광고 보상은 403 feature_off로 버려지고 뒤의 판은 들어간다 (Review Focus 2)', () =>
  withWorld(async (w) => {
    await switchAds(w, true);
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    w.net.online = false;
    assert.deepEqual(await watch(w), { kind: 'queued', coins: 100 });
    w.clock.advance(5000);
    w.playPinball(40, 400);
    await switchAds(w, false);
    w.net.online = true;
    await w.runTimers();
    assert.equal(w.queue.state().size, 0, '대기열이 막히지 않는다');
    const me = await serverMe(w);
    assert.equal(me.balance, 40, '광고 보상은 들어가지 않고 판은 들어갔다');
    assert.equal(me.rewards.adRewardsLeft, 3);
    assert.equal(walletStore.get().confirmed, 40);
    assert.equal(walletStore.get().pending, 0);
  }));
