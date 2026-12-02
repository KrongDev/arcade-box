import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountStore, deleteAccount, isLinked, linkAccount, logout } from '../../src/account/index.ts';
import type { Me } from '../../src/api/index.ts';
import { featureOn, refreshCatalog, catalogStore } from '../../src/catalog/index.ts';
import { refreshMe } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world, type Device, type World } from './world.ts';

/**
 * 왕복 (광고·카카오 계획 Task 5): 서버를 테스트 안에서 띄우고 개발용 확인기(`dev:<이름>:<nonce>`, provider kakao)로 카카오 연결을 흉내 낸다.
 * 구글과 같은 차례(연결, 이미 기록이 있는 계정, 로그아웃, 삭제)이고, 한 계정에 구글과 카카오를 함께 이을 수 있다.
 * 서버의 카카오 스위치(kakao_login_enabled)가 켜져 있어야 연결된다.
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

async function switchKakao(w: World, on: boolean) {
  const out = await w.admin(['config', 'set', 'kakao_login_enabled', on ? '1' : '0', '--reason', '시험', '--yes']);
  assert.equal(out.code, 0, out.text);
}

async function earn(w: World, d: Device, coins: number) {
  w.clock.advance(5000);
  d.playPinball(coins, 1000 + coins);
  assert.equal(await d.queue.flush(), true);
  assert.equal(await refreshMe({ api: d.api, storage: d.storage, queue: d.queue }), true);
}

test('왕복: 카카오 스위치가 꺼져 있으면 목록의 kakaoLogin이 거짓이고 연결은 off(403 feature_off), 켜면 이어진다', () =>
  withWorld(async (w) => {
    await w.session.ensure();
    await refreshCatalog({ api: w.api, storage: w.storage, now: () => w.clock().getTime() });
    assert.equal(featureOn(catalogStore.get().catalog, 'kakaoLogin'), false);
    assert.deepEqual(await linkAccount(w.linkDeps('kim'), 'kakao'), { kind: 'off' });
    assert.deepEqual((await serverMe(w)).providers, ['guest'], '서버도 받지 않았다');

    await switchKakao(w, true);
    w.clock.advance(61_000);
    await refreshCatalog({ api: w.api, storage: w.storage, now: () => w.clock().getTime() });
    assert.equal(featureOn(catalogStore.get().catalog, 'kakaoLogin'), true);
    assert.deepEqual(await linkAccount(w.linkDeps('kim'), 'kakao'), { kind: 'linked' });
    assert.deepEqual((await serverMe(w)).providers, ['guest', 'kakao']);
    assert.equal(isLinked(accountStore.get()), true);
  }));

test('왕복(개발용 로그인): 카카오로 잇고 다른 기기에서 같은 카카오로 들어가면 충돌 창 → 이어 하기로 이어진다', () =>
  withWorld(async (w) => {
    await switchKakao(w, true);
    // 기기 A: 손님으로 65코인을 벌고 카카오에 잇는다
    await w.session.ensure();
    const accountId = w.session.userId();
    await earn(w, w, 65);
    assert.deepEqual(await linkAccount(w.linkDeps('kim'), 'kakao'), { kind: 'linked' });

    // 기기 B: 새 손님으로 20코인을 벌고 같은 카카오로 들어간다
    const b = await w.newDevice();
    await b.session.ensure();
    await earn(w, b, 20);
    const result = await linkAccount(b.linkDeps('kim'), 'kakao');
    assert.equal(result.kind, 'conflict');
    if (result.kind !== 'conflict') return;
    assert.deepEqual(result.mine, { coins: 20, games: 0 });
    assert.equal(result.theirs.coins, 65);
    assert.equal(await result.useTheirs(), 'done');
    assert.equal(b.session.userId(), accountId, 'B는 A의 계정이 된다');
    assert.equal(walletStore.get().confirmed, 65);
    assert.ok(accountStore.get().providers.includes('kakao'));
  }));

test('왕복: 빈 새 폰에서 카카오로 들어가면 묻지 않고 그 계정으로 이어 한다', () =>
  withWorld(async (w) => {
    await switchKakao(w, true);
    await w.session.ensure();
    await earn(w, w, 40);
    assert.deepEqual(await linkAccount(w.linkDeps('lee'), 'kakao'), { kind: 'linked' });
    const b = await w.newDevice();
    await b.session.ensure();
    assert.deepEqual(await linkAccount(b.linkDeps('lee'), 'kakao'), { kind: 'continued' });
    assert.equal(walletStore.get().confirmed, 40);
  }));

test('왕복: 한 기록에는 로그인 수단 하나만 (운영자 결정 12-02): 구글을 이은 계정에 카카오를 더 이으면 서버가 409 already_linked로 거절하고, 로그아웃하면 쓸 수 있는 두 부품 모두 로그아웃하고 새 손님이 된다', () =>
  withWorld(async (w) => {
    await switchKakao(w, true);
    await w.session.ensure();
    const accountId = w.session.userId();
    await earn(w, w, 30);
    const deps = w.linkDeps('park');
    assert.deepEqual(await linkAccount(deps, 'google'), { kind: 'linked' });
    // 새 화면에는 버튼이 없지만 옛 묶음이 불러도 서버가 받지 않는다 (앱은 일반 오류 글)
    assert.deepEqual(await linkAccount(deps, 'kakao'), { kind: 'error' });
    assert.deepEqual((await serverMe(w)).providers, ['guest', 'google']);
    assert.deepEqual(accountStore.get().providers, ['guest', 'google']);

    // 다른 기기에서 구글로 들어가면 같은 계정이다
    const b = await w.newDevice();
    await b.session.ensure();
    assert.deepEqual(await linkAccount(b.linkDeps('park'), 'google'), { kind: 'continued' });
    assert.equal(b.session.userId(), accountId);

    assert.equal(await logout(b.linkDeps('park')), 'done');
    assert.deepEqual(b.signOuts.sort(), ['google', 'kakao'], '쓸 수 있는 부품 모두의 로그아웃을 부른다');
    assert.notEqual(b.session.userId(), accountId, '새 손님이다');
    assert.equal(walletStore.get().confirmed, 0);
    assert.equal((await serverMe(w)).balance, 30, '계정의 잔액은 그대로다');
  }));

test('왕복: 카카오만 이은 계정을 지우면 새 손님으로 처음부터이고, 앱은 카카오 부품을 부르지 않는다 (끊기는 서버가 한다)', () =>
  withWorld(async (w) => {
    await switchKakao(w, true);
    await w.session.ensure();
    const accountId = w.session.userId();
    await earn(w, w, 25);
    assert.deepEqual(await linkAccount(w.linkDeps('choi'), 'kakao'), { kind: 'linked' });
    assert.equal(await deleteAccount(w.linkDeps('choi')), 'done');
    assert.ok(!w.signOuts.includes('kakao'));
    assert.notEqual(w.session.userId(), accountId);
    assert.equal((await serverMe(w)).balance, 0);
    // 같은 카카오로 다시 들어가면 기록 없는 새 연결이다
    assert.deepEqual(await linkAccount(w.linkDeps('choi'), 'kakao'), { kind: 'linked' });
    assert.equal((await serverMe(w)).balance, 0);
  }));
