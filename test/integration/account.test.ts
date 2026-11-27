import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountStore, deleteAccount, linkGoogle, logout, SECRET_KEYS } from '../../src/account/index.ts';
import type { Me } from '../../src/api/index.ts';
import { refreshMe, STORAGE_KEYS } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type Device, type World } from './world.ts';

/**
 * 왕복 (스펙 5.6, 계획 Task 14): 서버를 테스트 안에서 띄우고 개발용 확인기(`dev:<이름>:<nonce>`)로 구글 연결을 흉내 낸다.
 * 기기 둘은 저장소(일반·비밀값)를 둘씩 만들어 흉내 낸다. 화면의 저장소(지갑 등)는 지금 켠 기기의 것이다.
 */

async function withWorld(fn: (w: World) => Promise<void>) {
  const w = await world();
  try {
    await fn(w);
  } finally {
    await w.close();
  }
}

async function serverMe(d: Device): Promise<Me> {
  const res = await d.ask('GET', '/v2/me');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as Me;
}

/** 판 하나를 마치고 보내고 내 상태를 받는다 (판 사이 3초 규칙을 넘기게 시계를 민다) */
async function earn(w: World, d: Device, coins: number) {
  w.clock.advance(5000);
  d.playPinball(coins, 1000 + coins);
  assert.equal(await d.queue.flush(), true);
  assert.equal(await refreshMe({ api: d.api, storage: d.storage, queue: d.queue }), true);
}

/** 기기의 저장소 어디에도 ID 토큰(`dev:`로 시작)이 남지 않았다 (c3) */
function assertNoIdToken(d: Device) {
  for (const [name, store] of [['storage', d.storage], ['secrets', d.secrets]] as const) {
    assert.ok(!store.dump().includes('dev:'), `${name}에 ID 토큰이 남았다`);
  }
}

test('왕복: 손님 A가 코인을 벌고 연결 → 새 기기의 손님 B가 같은 계정으로 연결하면 충돌 → 이어 하기 → B의 화면에 A의 코인이 보인다', () =>
  withWorld(async (w) => {
    // 기기 A: 손님으로 65코인을 벌고 구글 계정에 연결한다
    assert.equal(await w.session.ensure(), true);
    const accountId = w.session.userId();
    await earn(w, w, 65);
    assert.deepEqual(await linkGoogle(w.linkDeps('alice')), { kind: 'linked' });
    assert.ok(accountStore.get().providers.includes('google'));
    assert.equal(w.session.userId(), accountId, '연결은 세션을 바꾸지 않는다');
    assertNoIdToken(w);

    // 기기 B: 새 손님으로 20코인을 번다
    const b = await w.newDevice();
    assert.equal(await b.session.ensure(), true);
    const guestB = b.session.userId();
    await earn(w, b, 20);
    assert.equal(walletStore.get().confirmed, 20);

    const result = await linkGoogle(b.linkDeps('alice'));
    assert.equal(result.kind, 'conflict');
    if (result.kind !== 'conflict') return;
    assert.deepEqual(result.mine, { coins: 20, games: 0 });
    assert.equal(result.theirs.coins, 65);
    // 고르기 전에는 아무것도 바뀌지 않는다
    assert.equal(b.session.userId(), guestB);
    assert.equal(walletStore.get().confirmed, 20);
    assert.equal((await serverMe(b)).balance, 20);

    // 이어 하기
    const seen: number[] = [];
    const unsub = walletStore.subscribe(() => seen.push(walletStore.get().confirmed));
    assert.equal(await result.useTheirs(), true);
    unsub();
    assert.equal(b.session.userId(), accountId, 'B는 A의 계정이 된다');
    assert.equal(walletStore.get().confirmed, 65, 'B의 화면에 A의 코인이 보인다');
    assert.ok(!seen.includes(20) || seen.indexOf(20) < seen.indexOf(0), '바뀐 뒤에 손님 B의 코인이 다시 보이지 않는다');
    assert.ok(accountStore.get().providers.includes('google'));
    assert.equal(JSON.parse(b.storage.data.get(STORAGE_KEYS.me) ?? '{}').userId, accountId, '기기에 남은 내 상태도 새 계정의 것');
    assert.equal(b.queue.state().size, 0);
    assert.equal((await serverMe(b)).balance, 65, '두 기록은 합쳐지지 않는다');
    assertNoIdToken(b);

    // B의 다음 판은 계정으로 간다
    await earn(w, b, 10);
    assert.equal((await serverMe(w)).balance, 75, 'A에서도 같은 계정이다');
  }));

test('왕복: 충돌에서 취소하면 손님 그대로다 (서버의 손님 기록도 그대로)', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    await earn(w, w, 30);
    assert.deepEqual(await linkGoogle(w.linkDeps('carol')), { kind: 'linked' });
    const b = await w.newDevice();
    assert.equal(await b.session.ensure(), true);
    const guestB = b.session.userId();
    await earn(w, b, 12);
    const result = await linkGoogle(b.linkDeps('carol'));
    assert.equal(result.kind, 'conflict');
    // 취소: 결과를 버린다 (useTheirs를 부르지 않는다)
    assert.equal(b.session.userId(), guestB);
    assert.equal((await serverMe(b)).balance, 12);
    assert.deepEqual((await serverMe(b)).providers, ['guest']);
    await earn(w, b, 3);
    assert.equal((await serverMe(b)).balance, 15, '손님 B는 계속 판을 보낼 수 있다');
  }));

test('왕복: 이어 하기 하는 사이 보내는 중이던 손님의 판은 손님에게 가고 계정으로 다시 가지 않는다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    await earn(w, w, 40);
    assert.deepEqual(await linkGoogle(w.linkDeps('dave')), { kind: 'linked' });

    const b = await w.newDevice();
    assert.equal(await b.session.ensure(), true);
    const result = await linkGoogle(b.linkDeps('dave'));
    if (result.kind !== 'conflict') return assert.fail('충돌이어야 한다');

    // 손님 B의 판이 서버로 가는 길에 멈춰 있다
    let release!: () => void;
    w.net.gate.set('POST /v2/me/runs', new Promise<void>((r) => (release = r)));
    w.clock.advance(5000);
    b.playPinball(25, 1025);
    await new Promise((r) => setTimeout(r, 0));
    w.net.requests.length = 0;
    const choosing = result.useTheirs();
    try {
      await new Promise((r) => setTimeout(r, 0));
      assert.ok(!w.net.requests.includes('POST /v2/auth/link/resolve'), '보내는 중인 판이 끝나기 전에는 resolve를 보내지 않는다');
    } finally {
      // 실패해도 막아 둔 판을 풀어 준다 (정리가 그 판을 기다리다 멈추지 않게)
      w.net.gate.delete('POST /v2/me/runs');
      release();
    }
    assert.equal(await choosing, true);
    await b.queue.whenIdle();
    assert.equal(w.net.requests.filter((r) => r === 'POST /v2/me/runs').length, 1, '판은 한 번만 갔다');
    assert.ok(w.net.requests.indexOf('POST /v2/me/runs') < w.net.requests.indexOf('POST /v2/auth/link/resolve'));
    assert.equal((await serverMe(b)).balance, 40, '계정에 손님의 판이 더해지지 않았다');
    assert.equal(walletStore.get().confirmed, 40);
  }));

test('왕복: 로그아웃한 기기는 새 손님이고 잔액이 0이다. 계정의 잔액은 그대로다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    const accountId = w.session.userId();
    await earn(w, w, 50);
    assert.deepEqual(await linkGoogle(w.linkDeps('erin')), { kind: 'linked' });
    const secretBefore = await w.secrets.getItem(SECRET_KEYS.deviceSecret);

    // 못 보낸 판이 있어도 먼저 보낸 뒤에 로그아웃한다
    w.clock.advance(5000);
    w.playPinball(15, 1015);
    assert.equal(await logout(w.linkDeps('erin')), 'done');

    const guest = w.session.userId();
    assert.ok(guest && guest !== accountId, '새 손님이다');
    assert.notEqual(await w.secrets.getItem(SECRET_KEYS.deviceSecret), secretBefore, '새 기기 비밀값');
    assert.equal(walletStore.get().confirmed, 0);
    assert.equal((await serverMe(w)).balance, 0);
    assert.deepEqual(accountStore.get().providers, ['guest']);

    // 계정의 잔액은 그대로 (못 보낸 판까지 들어갔다): 다시 연결하면 충돌 창에 보인다
    const again = await linkGoogle(w.linkDeps('erin'));
    if (again.kind !== 'conflict') return assert.fail('충돌이어야 한다');
    assert.equal(again.theirs.coins, 65);
    assert.equal(await again.useTheirs(), true);
    assert.equal(w.session.userId(), accountId);
    assert.equal(walletStore.get().confirmed, 65);
  }));

test('왕복: 연결이 없으면 연결·로그아웃·계정 삭제가 기기의 것을 지우지 않는다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    await earn(w, w, 35);
    assert.deepEqual(await linkGoogle(w.linkDeps('frank')), { kind: 'linked' });
    const before = { user: w.session.userId(), secret: await w.secrets.getItem(SECRET_KEYS.deviceSecret), me: w.storage.data.get(STORAGE_KEYS.me) };

    w.net.online = false;
    w.clock.advance(5000);
    w.playPinball(5, 1005);
    assert.equal(await logout(w.linkDeps('frank')), 'offline');
    assert.equal(await deleteAccount(w.linkDeps('frank')), 'offline');
    assert.deepEqual(await linkGoogle(w.linkDeps('frank')), { kind: 'offline' });

    assert.equal(w.session.userId(), before.user);
    assert.equal(await w.secrets.getItem(SECRET_KEYS.deviceSecret), before.secret);
    assert.equal(w.storage.data.get(STORAGE_KEYS.me), before.me);
    assert.equal(walletStore.get().confirmed, 35);
    assert.equal(w.queue.state().size, 1, '못 보낸 판은 남아 있다');

    // 연결이 돌아오면 그 판이 그 계정으로 간다
    w.net.online = true;
    assert.equal(await w.queue.flush(), true);
    assert.equal((await serverMe(w)).balance, 40);
  }));

test('왕복: 계정 삭제 → 서버의 계정이 지워지고 새 손님으로 처음부터 (기기 자료와 대기열도 비움)', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    const before = w.session.userId();
    await earn(w, w, 45);
    assert.deepEqual(await linkGoogle(w.linkDeps('gina')), { kind: 'linked' });
    assert.equal(await deleteAccount(w.linkDeps('gina')), 'done');
    const after = w.session.userId();
    assert.ok(after && after !== before);
    assert.equal((await serverMe(w)).balance, 0);
    assert.equal(walletStore.get().confirmed, 0);
    assert.deepEqual(accountStore.get().providers, ['guest']);
    // 지운 계정의 구글은 다시 연결할 수 있다 (충돌 없이)
    assert.deepEqual(await linkGoogle(w.linkDeps('gina')), { kind: 'linked' });
  }));
