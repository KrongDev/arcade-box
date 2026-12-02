import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, type ApiClient } from '../../src/api/index.ts';
import type { RewardedAds } from '../../src/platform/types.ts';
import { AD_OFF_NOTICE, adRewardLines, bindReward, canWatchAd, rewardStore, watchAdForCoins, type AdRewardResult } from '../../src/reward/index.ts';
import { applyMe, createSyncQueue, emitLocalReset } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';

/**
 * 광고 보고 코인 받기 (광고·카카오 설계 5.1, 계획 Task 4). 보상은 부품이 earned를 알린 뒤에만 청하고,
 * 보내기 대기열의 `ad_reward` 항목으로 보낸다: 연결이 끊겨도 같은 키로 남았다가 연결되면 한 번만 들어간다.
 */

/** 정한 결과를 주는 가짜 광고. 보여 준 횟수를 센다 */
function fakeAds(result: 'earned' | 'dismissed' | 'unavailable' | Error) {
  const seen = { shown: 0, prepared: 0 };
  const ads: RewardedAds = {
    prepare: async () => {
      seen.prepared++;
    },
    showRewarded: async () => {
      seen.shown++;
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { ads, seen };
}

/** 광고 보상 경로만 받는 가짜 서버. answer가 던지면 그 실패를 준다 */
function fakeServer(answer: (body: { idempotencyKey: string }) => Promise<unknown>) {
  const posts: Array<{ path: string; body: unknown }> = [];
  const no = () => Promise.reject(new ApiError(0, 'network', '연결 없음'));
  const api: ApiClient = {
    get: no,
    put: no,
    del: no,
    async post<T>(path: string, body?: unknown) {
      posts.push({ path, body });
      return (await answer(body as { idempotencyKey: string })) as T;
    },
  };
  const timers: Array<() => void> = [];
  const queue = createSyncQueue({ api, storage: memoryStore(), schedule: (fn) => timers.push(fn) });
  return { api, posts, queue, timers };
}

let keys = 0;
const newKey = () => `ad-key-${String(++keys).padStart(4, '0')}`;
const offline = () => new ApiError(0, 'network', '연결 없음');

afterEach(() => emitLocalReset());

test('canWatchAd: 스위치가 꺼졌거나 부품이 없으면 hidden, 연결이 없으면 offline, 남은 횟수 0이면 done-today, 그 밖에는 show', () => {
  const on = { featureOn: true, hasAds: true, online: true, left: 3 };
  assert.equal(canWatchAd(on), 'show');
  assert.equal(canWatchAd({ ...on, featureOn: false }), 'hidden');
  assert.equal(canWatchAd({ ...on, hasAds: false }), 'hidden', '부품이 없는 껍데기(2.0.0)');
  assert.equal(canWatchAd({ ...on, featureOn: false, online: false, left: 0 }), 'hidden');
  assert.equal(canWatchAd({ ...on, left: 0 }), 'done-today');
  assert.equal(canWatchAd({ ...on, online: false }), 'offline');
  // 연결이 없으면 오늘 남은 횟수를 믿을 수 없다 (켤 때 저장값으로 편 어제의 0일 수 있다): 연결 안내가 먼저다
  assert.equal(canWatchAd({ ...on, online: false, left: 0 }), 'offline');
});

test('watchAdForCoins: earned면 대기열에 한 항목을 넣고 서버가 받으면 done과 100', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 50, rewards: { attendanceClaimedToday: false, adRewardsLeft: 3, adRewardCoins: 100 } }));
  const { ads, seen } = fakeAds('earned');
  const server = fakeServer(async () => ({ coins: 100, balance: 150, left: 2, replayed: false }));
  await server.queue.start();

  assert.deepEqual(await watchAdForCoins({ ads, queue: server.queue, newKey, coins: 100 }), { kind: 'done', coins: 100 });
  assert.equal(seen.shown, 1);
  assert.equal(server.posts.length, 1);
  assert.equal(server.posts[0].path, '/v2/me/ad-reward');
  assert.match((server.posts[0].body as { idempotencyKey: string }).idempotencyKey, /^ad-key-\d{4}$/);
  assert.equal(server.queue.state().size, 0);
  // 받은 뒤의 잔액과 남은 횟수는 서버의 답이다
  assert.equal(walletStore.get().confirmed, 150);
  assert.equal(walletStore.get().pending, 0);
  assert.equal(rewardStore.get().adRewardsLeft, 2);
});

test('watchAdForCoins: 답의 코인이 서버 값이다 (운영자가 ad_reward_coins를 바꾼 뒤)', async () => {
  const { ads } = fakeAds('earned');
  const server = fakeServer(async () => ({ coins: 120, balance: 120, left: 2, replayed: false }));
  await server.queue.start();
  assert.deepEqual(await watchAdForCoins({ ads, queue: server.queue, newKey, coins: 100 }), { kind: 'done', coins: 120 });
});

test('watchAdForCoins: dismissed·unavailable이면 대기열에 아무것도 넣지 않는다. 부품이 던져도 unavailable', async () => {
  for (const [result, kind] of [
    ['dismissed', 'dismissed'],
    ['unavailable', 'unavailable'],
    [new Error('부품 오류'), 'unavailable'],
  ] as const) {
    const { ads } = fakeAds(result);
    const server = fakeServer(async () => ({ coins: 100, balance: 100, left: 2, replayed: false }));
    await server.queue.start();
    assert.deepEqual(await watchAdForCoins({ ads, queue: server.queue, newKey, coins: 100 }), { kind });
    assert.equal(server.queue.state().size, 0);
    assert.equal(server.posts.length, 0, '서버에 보상을 청하지 않는다');
  }
});

test('watchAdForCoins: earned 뒤 연결이 끊기면 queued와 100이고, 항목은 같은 키로 남아 "연결되면" 코인으로 보인다', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 0, rewards: { attendanceClaimedToday: false, adRewardsLeft: 3, adRewardCoins: 100 } }));
  let online = false;
  const server = fakeServer(async () => {
    if (!online) throw offline();
    return { coins: 100, balance: 100, left: 2, replayed: false };
  });
  await server.queue.start();
  const { ads } = fakeAds('earned');

  assert.deepEqual(await watchAdForCoins({ ads, queue: server.queue, newKey, coins: 100 }), { kind: 'queued', coins: 100 });
  const [op] = server.queue.ops();
  assert.equal(op.kind, 'ad_reward');
  assert.deepEqual(walletStore.get().pending, 100);
  assert.equal(walletStore.get().online, false, '"연결되면 +100"');
  assert.equal(rewardStore.get().adRewardsLeft, 2, '못 보낸 보상도 오늘 남은 횟수에서 빠진다');

  // 연결되면 같은 키로 한 번 들어간다
  online = true;
  server.timers.shift()?.();
  await server.queue.whenIdle();
  assert.equal(server.queue.state().size, 0);
  const keysSent = server.posts.map((p) => (p.body as { idempotencyKey: string }).idempotencyKey);
  assert.equal(new Set(keysSent).size, 1, '다시 보낸 것도 같은 키다');
  assert.equal(walletStore.get().confirmed, 100);
  assert.equal(walletStore.get().pending, 0);
});

test('rewardStore: 대기열이 광고 보상을 하루 한도(429 daily_limit)로 버리면, 내 상태를 다시 받지 못해도 남은 횟수가 0이다', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ rewards: { attendanceClaimedToday: false, adRewardsLeft: 3, adRewardCoins: 100 } }));
  // 다른 기기에서 오늘 몫을 다 받은 뒤, 이 기기에 남아 있던 광고 보상이 거절된다 (내 상태 다시 받기는 연결이 끊겨 실패)
  const limited = fakeServer(async () => {
    throw new ApiError(429, 'daily_limit', '오늘 받을 수 있는 광고 보상을 다 받았어요');
  });
  await limited.queue.start();
  limited.queue.enqueue({ kind: 'ad_reward', key: newKey(), coins: 100 });
  await limited.queue.flush();
  assert.equal(limited.queue.state().size, 0);
  assert.equal(rewardStore.get().adRewardsLeft, 0, '카드가 "내일 다시 받을 수 있어요"로 바뀐다');
});

test('watchAdForCoins: 쓰는 도중 서버 스위치를 껐으면(403 feature_off) off이고 대기열에 남지 않는다', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ rewards: { attendanceClaimedToday: false, adRewardsLeft: 3, adRewardCoins: 100 } }));
  const off = fakeServer(async () => {
    throw new ApiError(403, 'feature_off', '지금은 광고 보상을 받을 수 없어요');
  });
  await off.queue.start();
  assert.deepEqual(await watchAdForCoins({ ads: fakeAds('earned').ads, queue: off.queue, newKey, coins: 100 }), { kind: 'off' });
  assert.equal(off.queue.state().size, 0);
  assert.equal(walletStore.get().pending, 0, '받지 못한 코인은 "연결되면"에서도 빠진다');
  // 다른 403은 스위치가 아니다: 못 불러온 것과 같은 글
  const other = fakeServer(async () => {
    throw new ApiError(403, 'forbidden', '안 돼요');
  });
  await other.queue.start();
  assert.deepEqual(await watchAdForCoins({ ads: fakeAds('earned').ads, queue: other.queue, newKey, coins: 100 }), { kind: 'unavailable' });
});

test('watchAdForCoins: 하루 한도(429 daily_limit)면 limit이고 대기열에 남지 않는다', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ rewards: { attendanceClaimedToday: false, adRewardsLeft: 1, adRewardCoins: 100 } }));
  const limited = fakeServer(async () => {
    throw new ApiError(429, 'daily_limit', '오늘 받을 수 있는 광고 보상을 다 받았어요');
  });
  await limited.queue.start();
  assert.deepEqual(await watchAdForCoins({ ads: fakeAds('earned').ads, queue: limited.queue, newKey, coins: 100 }), { kind: 'limit' });
  assert.equal(limited.queue.state().size, 0);
  assert.equal(rewardStore.get().adRewardsLeft, 0);
  assert.equal(walletStore.get().pending, 0, '받지 못한 코인은 "연결되면"에서도 빠진다');
});

test('adRewardLines: 카드의 글 (계획 Task 4의 화면 글 그대로)', () => {
  const base = { left: 3, coins: 100 };
  const line = (view: 'show' | 'offline' | 'done-today', notice: AdRewardResult | null = null, s = base) => adRewardLines(view, s, notice);
  assert.deepEqual(line('show'), { title: '광고 보고 100코인', desc: '오늘 3번 남았어요', alert: false });
  assert.deepEqual(line('show', null, { left: 1, coins: 120 }), { title: '광고 보고 120코인', desc: '오늘 1번 남았어요', alert: false });
  assert.equal(line('done-today').desc, '내일 다시 받을 수 있어요');
  assert.equal(line('offline').desc, '인터넷에 연결되면 볼 수 있어요');
  // 누른 결과의 안내는 그 줄 대신 보인다
  assert.deepEqual(line('show', { kind: 'unavailable' }), { title: '광고 보고 100코인', desc: '지금은 광고를 불러올 수 없어요. 잠시 뒤 다시 해 주세요', alert: true });
  assert.deepEqual(line('done-today', { kind: 'limit' }), { title: '광고 보고 100코인', desc: '오늘은 다 받았어요', alert: true });
  assert.deepEqual(line('offline', { kind: 'queued', coins: 100 }), { title: '광고 보고 100코인', desc: '연결되면 100코인이 들어가요', alert: false });
  // 쓰는 도중 서버 스위치를 껐다: 카드는 사라지고(App이 목록의 스위치를 끔) 메인 화면에 서버가 주는 글과 같은 글을 잠깐 보여 준다
  assert.equal(AD_OFF_NOTICE, '지금은 광고 보상을 받을 수 없어요');
  // 끝까지 안 보고 닫았으면 아무 말도 없다. 받았으면 보상 창이 뜨고 카드는 평소 글이다
  assert.equal(line('show', { kind: 'dismissed' }).desc, '오늘 3번 남았어요');
  assert.equal(line('show', { kind: 'done', coins: 100 }).desc, '오늘 3번 남았어요');
});

test('rewardStore: 내 상태의 광고 한 번 코인(adRewardCoins)을 든다. 처음은 100', (t) => {
  const off = bindReward();
  t.after(off);
  assert.equal(rewardStore.get().adRewardCoins, 100);
  applyMe(sampleMe({ rewards: { attendanceClaimedToday: false, adRewardsLeft: 3, adRewardCoins: 120 } }));
  assert.equal(rewardStore.get().adRewardCoins, 120);
});
