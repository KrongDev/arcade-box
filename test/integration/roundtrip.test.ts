import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECRET_KEYS } from '../../src/account/index.ts';
import type { AdRewardAnswer, AttendanceAnswer, Catalog, CatalogGame, CatalogProduct, EquipAnswer, Me, RunAnswer, SessionGrant, SettingsAnswer } from '../../src/api/index.ts';
import { recordOf, playStore } from '../../src/play/index.ts';
import { refreshMe, STORAGE_KEYS, TOO_FAST_DELAY_MS } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type World } from './world.ts';

/**
 * 왕복 (Review Focus 1, 표 K12): 앱의 자료층(세션·대기열·내 상태·지갑·기록)을 테스트 안에서 띄운 진짜 서버에 잇고,
 * 같은 판이 두 번 가도 한 번만 반영되는지, 끊긴 채 모은 판이 모두 들어가는지, 하루 상한을 서버 값대로 보이는지 본다.
 */

async function withWorld(fn: (w: World) => Promise<void>) {
  const w = await world();
  try {
    await fn(w);
  } finally {
    await w.close();
  }
}

async function serverMe(w: World): Promise<Me> {
  const res = await w.ask('GET', '/v2/me');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as Me;
}

/** 저장소 둘에 비밀값과 토큰이 어디에 있는지 (c3) */
async function assertSecretsOnlyInSecrets(w: World) {
  const secret = await w.secrets.getItem(SECRET_KEYS.deviceSecret);
  const token = w.session.token();
  assert.ok(secret && token, '비밀값과 세션이 있다');
  const plain = w.storage.dump();
  assert.ok(!plain.includes(secret), '일반 저장소에 기기 비밀값이 없다');
  assert.ok(!plain.includes(token), '일반 저장소에 세션 토큰이 없다');
  assert.ok(w.secrets.dump().includes(token));
}

test('왕복: 손님 → 판 결과 → /v2/me의 잔액이 그 코인만큼 늘었다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    assert.equal(await refreshMe({ api: w.api, storage: w.storage, queue: w.queue }), true);
    assert.equal(walletStore.get().confirmed, 0);

    w.clock.advance(5000);
    const out = w.playPinball(65, 900);
    assert.deepEqual(out, { coins: 65, capped: false, isBest: true, best: 900, isBestTime: false, bestSeconds: null, firstClear: false });
    assert.equal(walletStore.get().pending, 65, '보내기 전에는 못 보낸 코인으로 보인다');
    assert.equal(await w.queue.flush(), true);

    assert.equal((await serverMe(w)).balance, 65);
    assert.equal(walletStore.get().confirmed, 65, '판의 답으로 지갑을 맞춘다');
    assert.equal(walletStore.get().pending, 0);
    assert.equal(await refreshMe({ api: w.api, storage: w.storage, queue: w.queue }), true);
    assert.deepEqual(recordOf(playStore.get(), 'pinball', 'higher'), { best: 900, bestSeconds: null, cleared: false });
    assert.deepEqual(playStore.get().local, {}, '서버가 확인한 기록은 기기 쪽에서 지운다');
    await assertSecretsOnlyInSecrets(w);
  }));

test('왕복: 같은 판을 같은 키로 두 번 보내도 잔액은 한 번만 늘고 pendingCoins는 0이 된다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    w.clock.advance(5000);

    // 서버는 받아 반영했지만 답을 못 받았다: 대기열에 남고 다시 보낸다
    w.net.loseAnswer.add('POST /v2/me/runs');
    w.playPinball(65, 900);
    assert.equal(await w.queue.flush(), false);
    assert.equal(w.queue.state().pendingCoins, 65);
    assert.equal((await serverMe(w)).balance, 65, '서버에는 이미 들어갔다');

    // 앱을 껐다 켜도 같은 키로 보낸다
    const stored = JSON.parse(w.storage.data.get(STORAGE_KEYS.queue) ?? '[]') as Array<{ key: string }>;
    assert.equal(stored.length, 1);
    await w.restart();
    await w.queue.flush();
    const runs = w.net.requests.filter((r) => r === 'POST /v2/me/runs');
    assert.equal(runs.length, 2, '같은 판을 두 번 보냈다');

    assert.equal((await serverMe(w)).balance, 65, '잔액은 한 번만 늘었다');
    assert.equal(w.queue.state().pendingCoins, 0);
    assert.equal(walletStore.get().pending, 0);
    assert.equal(walletStore.get().confirmed, 65);
  }));

test('왕복: 연결이 끊긴 채 세 판을 넣고 연결되면 세 판이 3초 간격 규칙을 지키며 모두 들어간다 (가짜 시계)', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    w.clock.advance(5000);

    w.net.online = false;
    w.playPinball(10, 100);
    w.playPinball(20, 200);
    w.playPinball(30, 300);
    await w.queue.flush();
    assert.deepEqual(walletStore.get(), { ...walletStore.get(), pending: 60, online: false });

    // 연결이 돌아왔다 (앱이 앞으로 돌아오면 flush를 부른다)
    w.net.online = true;
    await w.queue.flush();
    const delays = await w.runTimers();
    assert.equal(w.queue.state().size, 0, '모두 들어갔다');
    assert.deepEqual(delays.slice(-2), [TOO_FAST_DELAY_MS, TOO_FAST_DELAY_MS], '판 사이 3초 규칙에 걸려 그때마다 3.5초를 기다렸다');

    const me = await serverMe(w);
    assert.equal(me.balance, 60);
    assert.equal(me.runCoins.earnedToday, 60);
    assert.equal(me.boards.pinball.best, 300);
    assert.equal(walletStore.get().confirmed, 60);
    assert.equal(walletStore.get().pending, 0);
    assert.equal(walletStore.get().online, true);
  }));

test('왕복: 하루 상한 1,500에 걸리면 서버가 준 코인만큼만 늘고 화면에 줄 값도 그 값이다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    assert.deepEqual(walletStore.get().today, { earned: 0, limit: 1500, date: '2026-11-27', known: true });

    for (const score of [1000, 2000, 3000]) {
      w.clock.advance(5000);
      assert.equal(w.playPinball(400, score).coins, 400);
      await w.queue.flush();
    }
    assert.equal(walletStore.get().today.earned, 1200);

    w.clock.advance(5000);
    const out = w.playPinball(400, 4000);
    assert.equal(out.coins, 300, '결과 창에는 서버가 줄 만큼만 보인다');
    assert.equal(out.capped, true);
    assert.equal(walletStore.get().pending, 300);
    await w.queue.flush();

    const me = await serverMe(w);
    assert.equal(me.balance, 1500);
    assert.equal(walletStore.get().confirmed, 1500);
    assert.deepEqual(walletStore.get().today, { earned: 1500, limit: 1500, date: '2026-11-27', known: true });

    // 더 해도 코인은 0이고 기록은 들어간다
    w.clock.advance(5000);
    assert.deepEqual(w.playPinball(400, 5000).coins, 0);
    await w.queue.flush();
    assert.equal((await serverMe(w)).balance, 1500);
    assert.equal((await serverMe(w)).boards.pinball.best, 5000);

    // 서버 날짜가 바뀌면 오늘 번 코인을 서버 값으로 다시 센다
    w.clock.advance(24 * 60 * 60 * 1000);
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    assert.deepEqual(walletStore.get().today, { earned: 0, limit: 1500, date: '2026-11-28', known: true });
    w.clock.advance(5000);
    assert.equal(w.playPinball(400, 100).coins, 400);
    assert.equal(await w.queue.flush(), true);
  }));

test('왕복: 세션이 끝났거나 깨져 있으면(401) 같은 비밀값으로 다시 받아 같은 사용자로 보낸다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    const userId = w.session.userId();
    await w.session.adopt({ userId: userId!, token: 'bogus-token-that-server-does-not-know', expiresAt: '2026-12-27T00:00:00.000Z' });
    w.clock.advance(5000);
    w.playPinball(40, 400);
    assert.equal(await w.queue.flush(), true);
    assert.equal(w.session.userId(), userId, '새 손님이 아니라 같은 사용자다');
    assert.equal((await serverMe(w)).balance, 40);
  }));

test('왕복: 세션을 다시 받지도 못하면(401, 연결 끊김) 판을 버리지 않고 남겼다가 다음에 보낸다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await w.session.adopt({ userId: w.session.userId()!, token: 'expired-token-xxxxxxxxxxxxxxxx', expiresAt: '2026-11-01T00:00:00.000Z' });
    w.net.offlinePaths.add('/v2/auth/guest');
    w.clock.advance(5000);
    w.playPinball(55, 500);
    assert.equal(await w.queue.flush(), false);
    assert.equal(w.queue.state().pendingCoins, 55, '번 코인을 잃지 않는다');
    assert.equal(walletStore.get().online, false);

    w.net.offlinePaths.clear();
    await w.runTimers();
    assert.equal(w.queue.state().size, 0);
    assert.equal((await serverMe(w)).balance, 55);
  }));

test('왕복: 처음 켰을 때 연결이 없어도 판을 받아 두고, 연결되면 손님 등록부터 하고 보낸다', () =>
  withWorld(async (w) => {
    w.net.online = false;
    assert.equal(await w.session.ensure(), false);
    w.playPinball(25, 250);
    w.net.online = true;
    await w.queue.flush();
    await w.runTimers();
    assert.ok(w.session.token());
    assert.equal((await serverMe(w)).balance, 25);
    await assertSecretsOnlyInSecrets(w);
  }));

/** 키 목록이 타입과 꼭 맞는지는 `satisfies`가 컴파일할 때 보고, 진짜 답과 맞는지는 아래 테스트가 본다 */
const ME_KEYS = { userId: 1, providers: 1, balance: 1, owned: 1, equipped: 1, settings: 1, rewards: 1, runCoins: 1, boards: 1, serverDate: 1 } satisfies Record<keyof Me, 1>;
const RUN_KEYS = { boardId: 1, recordValue: 1, isBest: 1, firstClear: 1, coins: 1, coinsLeftToday: 1, balance: 1, replayed: 1 } satisfies Record<keyof RunAnswer, 1>;
const CATALOG_KEYS = { serverDate: 1, features: 1, games: 1, products: 1 } satisfies Record<keyof Catalog, 1>;
const GAME_KEYS = { id: 1, name: 1, description: 1, iconUrl: 1, sortOrder: 1, productId: 1, product: 1, boards: 1 } satisfies Record<keyof CatalogGame, 1>;
const PRODUCT_KEYS = { id: 1, kind: 1, name: 1, description: 1, iconUrl: 1, gameId: 1, slot: 1, access: 1, prices: 1 } satisfies Record<keyof CatalogProduct, 1>;
const ATTENDANCE_KEYS = { coins: 1, balance: 1, replayed: 1 } satisfies Record<keyof AttendanceAnswer, 1>;
const AD_REWARD_KEYS = { coins: 1, balance: 1, left: 1, replayed: 1 } satisfies Record<keyof AdRewardAnswer, 1>;
const SESSION_KEYS = { userId: 1, token: 1, expiresAt: 1 } satisfies Record<keyof SessionGrant, 1>;
const keys = (o: object) => Object.keys(o).sort();
const typeKeys = (o: object) => Object.keys(o).sort();

test('서버 답의 타입(src/api/types.ts)이 진짜 답의 모양과 같다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    const me = await serverMe(w);
    assert.deepEqual(keys(me), typeKeys(ME_KEYS));
    assert.deepEqual(keys(me.settings), ['haptic', 'sound']);
    assert.deepEqual(keys(me.rewards), ['adRewardCoins', 'adRewardsLeft', 'attendanceClaimedToday']);
    assert.deepEqual(keys(me.runCoins), ['earnedToday', 'limit']);
    assert.match(me.serverDate, /^\d{4}-\d{2}-\d{2}$/);

    w.clock.advance(5000);
    const run = (await w.ask('POST', '/v2/me/runs', { boardId: 'pinball', coins: 10, score: 100, idempotencyKey: 'shape-check-1' })).body as RunAnswer;
    assert.deepEqual(keys(run), typeKeys(RUN_KEYS));
    const after = await serverMe(w);
    assert.deepEqual(keys(after.boards.pinball), ['best', 'bestSeconds', 'cleared']);

    const catalog = (await w.ask('GET', '/v2/catalog')).body as Catalog;
    assert.deepEqual(keys(catalog), typeKeys(CATALOG_KEYS));
    assert.deepEqual(keys(catalog.features), ['ads', 'kakaoLogin']);
    for (const g of catalog.games) {
      assert.deepEqual(keys(g), typeKeys(GAME_KEYS));
      for (const b of g.boards) assert.deepEqual(keys(b), ['id', 'label', 'ordering']);
      if (g.product) assert.deepEqual(keys(g.product), ['access', 'id', 'price']);
    }
    for (const p of catalog.products) assert.deepEqual(keys(p), typeKeys(PRODUCT_KEYS));

    const attendance = (await w.ask('POST', '/v2/me/attendance', { idempotencyKey: 'shape-check-2' })).body as AttendanceAnswer;
    assert.deepEqual(keys(attendance), typeKeys(ATTENDANCE_KEYS));
    assert.equal((await w.admin(['config', 'set', 'ads_enabled', '1', '--reason', '시험', '--yes'])).code, 0);
    const adReward = (await w.ask('POST', '/v2/me/ad-reward', { idempotencyKey: 'shape-check-3' })).body as AdRewardAnswer;
    assert.deepEqual(keys(adReward), typeKeys(AD_REWARD_KEYS));
    const settings = (await w.ask('PUT', '/v2/me/settings', { sound: false })).body as SettingsAnswer;
    assert.deepEqual(keys(settings), ['settings']);
    const equip = (await w.ask('PUT', '/v2/me/equipped', { productId: 'pinball.ball.silver' })).body as EquipAnswer;
    assert.deepEqual(keys(equip), ['equipped']);

    // 손님 등록의 답에는 created가 더 있다 (앱은 쓰지 않는다)
    const guest = (await w.ask('POST', '/v2/auth/guest', { deviceSecret: 'A'.repeat(43) })).body as SessionGrant;
    assert.deepEqual(
      keys(guest).filter((k) => k !== 'created'),
      typeKeys(SESSION_KEYS),
    );
  }));

test('대기열의 설정과 장착도 서버에 들어간다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    w.queue.enqueue({ kind: 'settings', patch: { sound: false } });
    w.queue.enqueue({ kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.silver' });
    assert.equal(await w.queue.flush(), true);
    const me = await serverMe(w);
    assert.deepEqual(me.settings, { sound: false, haptic: true });
    assert.deepEqual(me.equipped, [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.silver' }]);
    // 가지지 않은 아이템의 장착은 서버가 거절하고 대기열은 버린다
    w.queue.enqueue({ kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' });
    assert.equal(await w.queue.flush(), true);
    assert.equal(w.queue.state().size, 0);
    assert.deepEqual((await serverMe(w)).equipped, [{ gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.silver' }]);
  }));

test('왕복: 답을 잃은 판을 다시 보내도(replayed) 지갑은 낡은 잔액으로 돌아가지 않고 서버 잔액과 같다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    w.clock.advance(5000);
    w.net.loseAnswer.add('POST /v2/me/runs');
    w.playPinball(65, 900);
    assert.equal(await w.queue.flush(), false);
    // 그사이 출석으로 50을 받고 내 상태를 받았다
    assert.equal((await w.ask('POST', '/v2/me/attendance', { idempotencyKey: 'attend-key-1' })).status, 200);
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    assert.equal(walletStore.get().confirmed, 115);
    // 판을 다시 보낸다: 서버는 처음 답(잔액 65)을 다시 준다. 그 사이에도 화면의 코인은 줄지 않는다
    const shown: number[] = [];
    const off = walletStore.subscribe(() => shown.push(walletStore.get().confirmed));
    assert.equal(await w.queue.flush(), true);
    off();
    assert.ok(shown.every((c) => c === 115), `보인 잔액: ${shown.join(', ')}`);
    assert.equal((await serverMe(w)).balance, 115);
    assert.equal(walletStore.get().confirmed, 115);
    assert.equal(walletStore.get().pending, 0);
  }));

test('왕복: 상한을 채운 날 마지막 판의 답을 잃고 다음 날 다시 보내도 오늘 번 코인은 0이고 다음 판은 깎이지 않는다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    for (const score of [1000, 2000, 3000]) {
      w.clock.advance(5000);
      w.playPinball(400, score);
      await w.queue.flush();
    }
    w.clock.advance(5000);
    w.net.loseAnswer.add('POST /v2/me/runs');
    w.playPinball(400, 4000);
    assert.equal(await w.queue.flush(), false);
    assert.equal((await serverMe(w)).balance, 1500);

    // 다음 날 켠다 (대기열은 그 판을 같은 키로 다시 보낸다)
    w.clock.advance(24 * 60 * 60 * 1000);
    await w.restart();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    await w.queue.flush();
    assert.equal(w.queue.state().size, 0);
    assert.deepEqual(walletStore.get().today, { earned: 0, limit: 1500, date: '2026-11-28', known: true });
    assert.equal(walletStore.get().confirmed, 1500);
    w.clock.advance(5000);
    const next = w.playPinball(400, 100);
    assert.equal(next.coins, 400);
    assert.equal(next.capped, false);
    await w.queue.flush();
    assert.equal((await serverMe(w)).balance, 1900);
  }));

test('왕복: 앱을 켜 둔 채 서버의 날이 바뀌면 판의 답을 보고 알아채 내 상태를 다시 받는다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshMe({ api: w.api, storage: w.storage, queue: w.queue });
    for (const score of [1000, 2000, 3000, 4000]) {
      w.clock.advance(5000);
      w.playPinball(400, score);
      await w.queue.flush();
    }
    assert.deepEqual(walletStore.get().today, { earned: 1500, limit: 1500, date: '2026-11-27', known: true });
    w.clock.advance(24 * 60 * 60 * 1000);
    // 기기는 아직 어제를 알아 이 판을 "다 벌었어요"로 본다 (기기 시계를 보지 않으므로). 서버는 새 날이라 준다
    w.playPinball(400, 100);
    assert.equal(await w.queue.flush(), true);
    assert.deepEqual(walletStore.get().today, { earned: 400, limit: 1500, date: '2026-11-28', known: true }, '판의 답으로 알아채고 내 상태를 다시 받았다');
    assert.equal(walletStore.get().confirmed, 1900);
  }));

test('왕복: 서버가 규칙으로 버린 판의 기록은 기기 기록에서 사라지고 다시 받은 서버 기록이 보인다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    w.clock.advance(5000);
    w.playPinball(65, 900);
    await w.queue.flush();
    w.clock.advance(5000);
    // 판당 상한을 넘는 코인: 서버가 400 invalid_coins로 거절한다
    w.playPinball(999999, 777777);
    assert.equal(recordOf(playStore.get(), 'pinball', 'higher').best, 777777);
    assert.equal(await w.queue.flush(), true);
    assert.equal(w.queue.state().size, 0);
    assert.deepEqual(recordOf(playStore.get(), 'pinball', 'higher'), { best: 900, bestSeconds: null, cleared: false });
    assert.deepEqual(playStore.get().local, {});
    assert.equal(JSON.parse(w.storage.data.get(STORAGE_KEYS.records) ?? '{}').pinball, undefined);
  }));
