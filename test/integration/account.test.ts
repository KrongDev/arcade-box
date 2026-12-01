import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountStore, deleteAccount, linkAccount, logout, SECRET_KEYS, type LinkDeps } from '../../src/account/index.ts';
import type { Me } from '../../src/api/index.ts';
import { refreshMe, STORAGE_KEYS } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type Device, type World } from './world.ts';

/**
 * 왕복 (스펙 5.6, 계획 Task 14): 서버를 테스트 안에서 띄우고 개발용 확인기(`dev:<이름>:<nonce>`)로 구글 연결을 흉내 낸다.
 * 기기 둘은 저장소(일반·비밀값)를 둘씩 만들어 흉내 낸다. 화면의 저장소(지갑 등)는 지금 켠 기기의 것이다.
 */

/** 구글 연결 (카카오는 kakao-account.test.ts) */
const linkGoogle = (deps: LinkDeps) => linkAccount(deps, 'google');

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
    assert.equal(await result.useTheirs(), 'done');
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
    // 손님에게 기록이 있어야 묻는다 (빈 손님은 묻지 않고 이어 한다)
    await earn(w, b, 5);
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
    assert.equal(await choosing, 'done');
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

    // 계정의 잔액은 그대로 (못 보낸 판까지 들어갔다): 빈 손님이라 다시 로그인하면 묻지 않고 이어 한다
    assert.deepEqual(await linkGoogle(w.linkDeps('erin')), { kind: 'continued' });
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

test('왕복: 연결 없이 세 판 → 연결이 돌아옴 → 바로 로그아웃하면 세 판이 모두 그 계정에 들어간 뒤에 끝난다 (판 사이 3초 규칙을 기다림)', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    const accountId = w.session.userId();
    assert.deepEqual(await linkGoogle(w.linkDeps('henry')), { kind: 'linked' });
    w.net.online = false;
    for (const coins of [10, 20, 30]) {
      w.clock.advance(5000);
      w.playPinball(coins, 1000 + coins);
    }
    assert.equal(await w.queue.flush(), false);
    assert.equal(w.queue.state().size, 3);
    // 연결이 돌아왔다. 대기열의 다시 보내기 예약은 아직 오지 않았다
    w.net.online = true;
    const progress: string[] = [];
    assert.equal(await logout(w.linkDeps('henry'), (p) => progress.push(p)), 'done');
    assert.deepEqual(progress, ['sending'], '판 사이 간격을 기다리는 동안 보내는 중이라고 알린다');
    assert.notEqual(w.session.userId(), accountId);
    assert.deepEqual(await linkGoogle(w.linkDeps('henry')), { kind: 'continued' });
    assert.equal(walletStore.get().confirmed, 60, '세 판이 모두 계정에 들어갔다');
  }));

test('왕복: 연결 없이 세 판을 한 손님이 연결이 돌아오자 바로 로그인하면, 세 판이 손님 기록에 들어간 뒤 연결된다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    w.net.online = false;
    for (const coins of [5, 6, 7]) {
      w.clock.advance(5000);
      w.playPinball(coins, 1000 + coins);
    }
    assert.equal(await w.queue.flush(), false);
    w.net.online = true;
    assert.deepEqual(await linkGoogle(w.linkDeps('iris')), { kind: 'linked' });
    assert.equal(w.queue.state().size, 0);
    assert.equal((await serverMe(w)).balance, 18);
    assert.deepEqual(accountStore.get().providers.includes('google'), true);
  }));

test('왕복: 이어 하기의 답만 잃으면 실패로 보이지만 곧 계정이 바뀐 것을 알아 기기를 비운다. 손님의 못 보낸 판은 계정으로 가지 않는다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    const accountId = w.session.userId();
    await earn(w, w, 40);
    assert.deepEqual(await linkGoogle(w.linkDeps('jack')), { kind: 'linked' });

    const b = await w.newDevice();
    assert.equal(await b.session.ensure(), true);
    await earn(w, b, 5);
    const result = await linkGoogle(b.linkDeps('jack'));
    if (result.kind !== 'conflict') return assert.fail('충돌이어야 한다');
    // 손님의 판 하나가 아직 못 간 채 남아 있다 (판 경로만 닿지 않음)
    w.net.offlinePaths.add('/v2/me/runs');
    w.clock.advance(5000);
    b.playPinball(25, 1025);
    assert.equal(await b.queue.flush(), false);
    // 서버는 이어 하기를 했는데 답이 오는 길에 끊겼다
    w.net.loseAnswer.add('POST /v2/auth/link/resolve');
    assert.equal(await result.useTheirs(), 'offline');
    await b.switching();
    assert.equal(b.switches(), 1, '내 상태를 다시 받다가 계정이 바뀐 것을 알았다');
    assert.equal(b.session.userId(), accountId, '같은 기기 비밀값으로 다시 받은 세션은 계정의 것');
    assert.equal(b.queue.state().size, 0, '손님 때 넣은 판은 버렸다');
    assert.deepEqual(JSON.parse(b.storage.data.get(STORAGE_KEYS.records) ?? '{}'), {}, '손님의 기록(서버가 아직 확인하지 않은 것)도 비웠다');
    w.net.offlinePaths.clear();
    await b.queue.flush();
    assert.equal((await serverMe(b)).balance, 40, '계정에 손님의 판이 더해지지 않았다');
    assert.equal(walletStore.get().confirmed, 40, '화면은 계정의 코인');
  }));

test('왕복: 로그아웃의 답만 잃으면 실패로 보이지만 곧 새 손님이 된 것을 알아 기기를 비운다. 계정의 잔액은 그대로다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    const accountId = w.session.userId();
    await earn(w, w, 30);
    assert.deepEqual(await linkGoogle(w.linkDeps('kate')), { kind: 'linked' });
    w.net.loseAnswer.add('POST /v2/auth/logout');
    assert.equal(await logout(w.linkDeps('kate')), 'offline');
    await w.switching();
    assert.equal(w.switches(), 1);
    const guest = w.session.userId();
    assert.ok(guest && guest !== accountId, '서버가 준 새 손님');
    assert.equal(walletStore.get().confirmed, 0, '화면은 새 손님 (앞 계정의 코인이 남지 않음)');
    assert.deepEqual(accountStore.get().providers, ['guest']);
    assert.deepEqual(await linkGoogle(w.linkDeps('kate')), { kind: 'continued' });
    assert.equal(walletStore.get().confirmed, 30, '계정의 잔액은 그대로');
  }));

test('왕복: 세션이 알아챈 그 요청(옛 사용자의 판)은 새 사용자로 다시 가지 않는다 (다른 폰에서 계정을 지운 경우)', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    await earn(w, w, 30);
    assert.deepEqual(await linkGoogle(w.linkDeps('liam')), { kind: 'linked' });
    // 다른 폰(같은 계정)이 계정을 지웠다
    const other = await w.newDevice();
    assert.equal(await other.session.ensure(), true);
    assert.deepEqual(await linkGoogle(other.linkDeps('liam')), { kind: 'continued' });
    assert.equal(await deleteAccount(other.linkDeps('liam')), 'done');
    // 이 폰으로 돌아와 한 판
    await w.restart();
    w.clock.advance(5000);
    w.playPinball(9, 1009);
    await w.queue.flush();
    await w.switching();
    assert.equal(w.switches(), 1, '계정이 지워져 새 손님이 된 것을 알았다');
    assert.equal(w.queue.state().size, 0);
    assert.equal((await serverMe(w)).balance, 0, '지운 계정 때 넣은 판이 새 손님에게 가지 않았다');
    assert.equal(walletStore.get().confirmed, 0);
  }));

test('왕복: 빈 손님(새 폰)이 기록 있는 계정으로 로그인하면 창 없이 이어 하고 계정의 코인이 보인다', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    const accountId = w.session.userId();
    await earn(w, w, 45);
    assert.deepEqual(await linkGoogle(w.linkDeps('nora')), { kind: 'linked' });
    const b = await w.newDevice();
    assert.equal(await b.session.ensure(), true);
    assert.deepEqual(await linkGoogle(b.linkDeps('nora')), { kind: 'continued' });
    assert.equal(b.session.userId(), accountId);
    assert.equal(walletStore.get().confirmed, 45);
    assert.ok(accountStore.get().providers.includes('google'));
    assert.equal((await serverMe(b)).balance, 45);
  }));

test('왕복: 코인 0·게임 0이지만 아이템을 가진 손님은 묻는다 (창이 뜨고, 고르기 전에는 아무것도 바뀌지 않는다)', () =>
  withWorld(async (w) => {
    assert.equal(await w.session.ensure(), true);
    await earn(w, w, 45);
    assert.deepEqual(await linkGoogle(w.linkDeps('omar')), { kind: 'linked' });
    const b = await w.newDevice();
    assert.equal(await b.session.ensure(), true);
    const guestB = b.session.userId()!;
    const granted = await w.admin(['grant', guestB, 'pinball.ball.gold', '--reason', '시험', '--yes']);
    assert.equal(granted.code, 0, granted.text);
    const result = await linkGoogle(b.linkDeps('omar'));
    assert.equal(result.kind, 'conflict');
    if (result.kind !== 'conflict') return;
    assert.deepEqual(result.mine, { coins: 0, games: 0 });
    assert.equal(b.session.userId(), guestB);
    assert.deepEqual((await serverMe(b)).owned, ['pinball.ball.gold']);
  }));
