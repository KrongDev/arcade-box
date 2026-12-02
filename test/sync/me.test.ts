import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, type ApiClient, type Me } from '../../src/api/index.ts';
import { applyMe, loadCachedMe, onMe, overlayPending, readMe, refreshMe, STORAGE_KEYS, type QueueOp } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';

function apiAnswering(answer: () => Promise<unknown>): ApiClient {
  const no = () => Promise.reject(new Error('부르지 않는다'));
  return { get: async <T>() => (await answer()) as T, post: no, put: no, del: no };
}

test('onMe로 등록한 곳에 applyMe가 내 상태를 나눠 준다. 등록을 끊으면 더 주지 않는다', () => {
  const got: Me[] = [];
  const off = onMe((me) => got.push(me));
  const me = sampleMe();
  applyMe(me);
  off();
  applyMe(sampleMe({ balance: 1 }));
  assert.deepEqual(got, [me]);
});

test('applyMe: 서버 날짜가 바뀌면 오늘 번 코인을 서버 값으로 바꾼다 (기기 시계를 보지 않는다)', (t) => {
  const off = bindWallet();
  t.after(off);
  applyMe(sampleMe({ serverDate: '2026-11-26', runCoins: { earnedToday: 1400, limit: 1500 } }));
  assert.deepEqual(walletStore.get().today, { earned: 1400, limit: 1500, date: '2026-11-26', known: true });

  // 기기 시계를 하루 뒤로 돌려도, 서버가 같은 날짜를 주는 한 오늘은 바뀌지 않는다
  const realNow = Date.now;
  Date.now = () => realNow() + 86_400_000;
  try {
    applyMe(sampleMe({ serverDate: '2026-11-26', runCoins: { earnedToday: 1450, limit: 1500 } }));
    assert.deepEqual(walletStore.get().today, { earned: 1450, limit: 1500, date: '2026-11-26', known: true });
  } finally {
    Date.now = realNow;
  }

  applyMe(sampleMe({ serverDate: '2026-11-27', runCoins: { earnedToday: 0, limit: 1500 }, balance: 2000 }));
  assert.deepEqual(walletStore.get().today, { earned: 0, limit: 1500, date: '2026-11-27', known: true });
  assert.equal(walletStore.get().confirmed, 2000);
});

test('readMe: 모르는 필드는 무시하고, 모양이 틀린 항목만 버린다. 꼭 있어야 할 값이 틀리면 null', () => {
  const me = sampleMe();
  assert.deepEqual(readMe({ ...me, somethingNew: { deep: true }, rewards: { ...me.rewards, streak: 3 } }), me);
  assert.deepEqual(
    readMe({
      ...me,
      owned: ['pinball.ball.gold', 7, null],
      equipped: [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }, { gameId: 'pinball' }, 'x'],
      boards: { pinball: { best: 10, bestSeconds: null, cleared: false }, broken: { best: 'x' } },
      providers: ['guest', 1],
    }),
    {
      ...me,
      owned: ['pinball.ball.gold'],
      equipped: [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }],
      boards: { pinball: { best: 10, bestSeconds: null, cleared: false } },
      providers: ['guest'],
    },
  );
  for (const broken of [null, 'x', [], { ...me, userId: 5 }, { ...me, balance: '10' }, { ...me, serverDate: undefined }, { ...me, runCoins: null }, { ...me, settings: { sound: 'yes' } }])
    assert.equal(readMe(broken), null, JSON.stringify(broken));
});

test('readMe: rewards.adRewardCoins가 없으면 100 (옛 서버·옛 저장값), 있으면 서버 값', () => {
  const me = sampleMe();
  const { adRewardCoins: _drop, ...oldRewards } = me.rewards;
  assert.equal(readMe({ ...me, rewards: oldRewards })?.rewards.adRewardCoins, 100);
  assert.equal(readMe({ ...me, rewards: { ...me.rewards, adRewardCoins: 120 } })?.rewards.adRewardCoins, 120);
  // 모양이 틀린 값도 100으로 읽는다 (내 상태 전체를 버리지 않는다)
  assert.equal(readMe({ ...me, rewards: { ...me.rewards, adRewardCoins: '120' } })?.rewards.adRewardCoins, 100);
  assert.equal(readMe({ ...me, rewards: { ...me.rewards, adRewardCoins: -5 } })?.rewards.adRewardCoins, 100);
});

test('loadCachedMe: 저장된 값이 깨져 있으면 아무것도 펴지 않고 던지지 않는다', async () => {
  const got: Me[] = [];
  const off = onMe((me) => got.push(me));
  try {
    for (const raw of ['{broken', '"text"', '[]', JSON.stringify({ userId: 'u' }), '']) {
      await loadCachedMe(memoryStore({ [STORAGE_KEYS.me]: raw }));
    }
    await loadCachedMe(memoryStore());
    const unreadable = memoryStore();
    unreadable.failReads(true);
    await loadCachedMe(unreadable);
    assert.deepEqual(got, []);

    // 맞는 값이면 편다
    const me = sampleMe({ balance: 321 });
    await loadCachedMe(memoryStore({ [STORAGE_KEYS.me]: JSON.stringify(me) }));
    assert.deepEqual(got, [me]);
  } finally {
    off();
  }
});

test('loadCachedMe: 아직 못 보낸 설정과 장착은 저장된 내 상태 위에 얹어서 편다', async () => {
  const got: Me[] = [];
  const off = onMe((me) => got.push(me));
  try {
    const me = sampleMe({ settings: { sound: true, haptic: true }, owned: ['pinball.ball.gold'] });
    const queue: QueueOp[] = [
      { kind: 'settings', patch: { sound: false } },
      { kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' },
    ];
    await loadCachedMe(memoryStore({ [STORAGE_KEYS.me]: JSON.stringify(me), [STORAGE_KEYS.queue]: JSON.stringify(queue) }));
    assert.deepEqual(got[0].settings, { sound: false, haptic: true });
    assert.deepEqual(got[0].equipped, [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }]);
  } finally {
    off();
  }
});

test('overlayPending: 보내지 못한 광고 보상은 오늘 남은 횟수에서 뺀다 (0 아래로 가지 않는다). 잔액에는 미리 더하지 않는다', () => {
  const me = sampleMe({ balance: 300, rewards: { attendanceClaimedToday: false, adRewardsLeft: 2, adRewardCoins: 100 } });
  const one = overlayPending(me, [{ kind: 'ad_reward', key: 'key-ad-ov1', coins: 100 }]);
  assert.equal(one.rewards.adRewardsLeft, 1);
  assert.equal(one.balance, 300, '연결되면 들어갈 코인은 대기열의 pendingCoins로 따로 보인다');
  const three = overlayPending(me, [
    { kind: 'ad_reward', key: 'key-ad-ov1', coins: 100 },
    { kind: 'ad_reward', key: 'key-ad-ov2', coins: 100 },
    { kind: 'ad_reward', key: 'key-ad-ov3', coins: 100 },
  ]);
  assert.equal(three.rewards.adRewardsLeft, 0);
  assert.equal(overlayPending(me, []), me, '얹을 것이 없으면 같은 객체');
});

test('overlayPending: 같은 게임·자리의 장착은 바꾸고 다른 자리는 남긴다. 판은 내 상태를 바꾸지 않는다', () => {
  const me = sampleMe({
    equipped: [
      { gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.silver' },
      { gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' },
    ],
    balance: 100,
  });
  const out = overlayPending(me, [
    { kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' },
    { kind: 'run', key: 'key-12345', report: { boardId: 'pinball', coins: 50, score: 10 }, expected: 50, day: null, gameVersion: null, value: 10 },
  ]);
  assert.deepEqual(out.equipped, [
    { gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' },
    { gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' },
  ]);
  assert.equal(out.balance, 100, '못 보낸 코인은 잔액에 미리 더하지 않는다 (스펙 5.7)');
  assert.equal(me.equipped[0].productId, 'pinball.ball.silver', '원래 값을 바꾸지 않는다');
});

test('refreshMe: 받으면 저장하고 나눠 준다. 연결이 없거나 답이 틀리면 false이고 저장된 값은 그대로다', async () => {
  const got: Me[] = [];
  const off = onMe((me) => got.push(me));
  try {
    const storage = memoryStore();
    const me = sampleMe({ balance: 77 });
    assert.equal(await refreshMe({ api: apiAnswering(async () => ({ ...me, extra: 1 })), storage }), true);
    assert.deepEqual(got, [me]);
    assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEYS.me) ?? 'null'), me);

    assert.equal(await refreshMe({ api: apiAnswering(async () => Promise.reject(new ApiError(0, 'network', 'x'))), storage }), false);
    assert.equal(await refreshMe({ api: apiAnswering(async () => ({ hello: 1 })), storage }), false);
    assert.equal(got.length, 1);
    assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEYS.me) ?? 'null'), me);
  } finally {
    off();
  }
});

test('refreshMe: 받는 사이에 대기열이 무언가를 보냈으면 낡은 답이라 다시 받는다', async () => {
  const got: Me[] = [];
  const off = onMe((me) => got.push(me));
  try {
    let sent = 0;
    let calls = 0;
    const queue = { sentCount: () => sent, ops: () => [] };
    const api = apiAnswering(async () => {
      calls++;
      if (calls === 1) sent++; // 첫 답을 기다리는 사이에 판 하나가 들어갔다
      return sampleMe({ balance: calls === 1 ? 100 : 165 });
    });
    assert.equal(await refreshMe({ api, storage: memoryStore(), queue }), true);
    assert.equal(calls, 2);
    assert.deepEqual(
      got.map((m) => m.balance),
      [165],
    );
  } finally {
    off();
  }
});
