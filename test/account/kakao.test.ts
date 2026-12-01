import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountStore, accountWhere, deleteAccount, isLinked, linkAccount, linkButtons, linkedLabels, logout, signInChoices, type LinkDeps } from '../../src/account/index.ts';
import { linkNotice } from '../../src/account/notice.ts';
import { ApiError } from '../../src/api/index.ts';
import type { KakaoAccountFns } from '../../src/platform/types.ts';
import { setup } from './link-setup.ts';

/**
 * 카카오로 로그인 (광고·카카오 설계 5.2, 계획 Task 5). 구글과 같은 차례·같은 규칙이고 공급자만 다르다:
 * 연결 → (이미 기록이 있으면) 같은 충돌 창 → 이어 하기, 로그아웃, 삭제. 두 공급자를 함께 이을 수 있다.
 * 계정을 지울 때 카카오 연결 끊기는 서버가 한다 (앱은 카카오를 부르지 않는다).
 */

/** 부른 것을 calls에 남기는 가짜 카카오 부품 */
function fakeKakao(calls: string[], signIn: KakaoAccountFns['signIn'] = async (nonce) => ({ idToken: `dev:kim:${nonce}` }), signOut?: () => Promise<void>): KakaoAccountFns {
  return {
    signIn: async (nonce) => {
      calls.push(`kakao.signIn ${nonce}`);
      return signIn(nonce);
    },
    signOut:
      signOut ??
      (async () => {
        calls.push('kakao.signOut');
      }),
  };
}

/** 카카오 부품을 단 계정 흐름. 부품을 부른 것도 같은 calls에 남겨 한 줄로 차례를 본다 */
function kakaoSetup(opts: Parameters<typeof setup>[0] & { kakaoSignIn?: KakaoAccountFns['signIn']; kakaoSignOut?: () => Promise<void> } = {}) {
  const t = setup({ ...opts, answers: { 'POST /v2/auth/link': { linked: true, providers: ['guest', 'kakao'] }, ...opts.answers } });
  const signOut = opts.kakaoSignOut;
  t.deps.kakao = fakeKakao(
    t.calls,
    opts.kakaoSignIn,
    signOut &&
      (() => {
        t.calls.push('kakao.signOut');
        return signOut();
      }),
  );
  return t;
}

test('linkAccount(kakao): nonce → kakao.signIn(nonce) → POST /v2/auth/link { provider: "kakao" } 차례로 부른다', async () => {
  const t = kakaoSetup();
  assert.deepEqual(await linkAccount(t.deps, 'kakao'), { kind: 'linked' });
  assert.deepEqual(t.calls, ['queue.flush', 'POST /v2/auth/nonce', 'kakao.signIn nonce-1', 'POST /v2/auth/link', 'refreshMe']);
  assert.deepEqual(t.bodies.find((b) => b.what === 'POST /v2/auth/link')?.body, { provider: 'kakao', idToken: 'dev:kim:nonce-1' });
  assert.ok(!t.calls.some((c) => c.startsWith('googleSignIn')), '구글 로그인 창은 띄우지 않는다');
  assert.deepEqual(accountStore.get().providers, ['guest', 'kakao'], '연결한 것이 화면에 바로 보인다');
  assert.equal(isLinked(accountStore.get()), true, '카카오만 이어도 계정이 이어진 것이다 (로그아웃·계정 삭제가 보인다)');
  accountStore.set({ userId: null, providers: [] });
});

test('linkAccount(kakao): 이미 기록이 있는 계정이면 구글과 같은 충돌이고, 이어 하기는 resolve에 provider kakao로 같은 토큰을 보낸다', async () => {
  const conflict = new ApiError(409, 'link_conflict', '이미 다른 기록이 있는 계정이에요', { account: { coins: 5400, games: 3 }, device: { coins: 120, games: 1 } });
  const t = kakaoSetup({ answers: { 'POST /v2/auth/link': conflict } });
  const result = await linkAccount(t.deps, 'kakao');
  assert.equal(result.kind, 'conflict');
  if (result.kind !== 'conflict') return;
  assert.deepEqual(result.mine, { coins: 120, games: 1 });
  assert.deepEqual(result.theirs, { coins: 5400, games: 3 });
  assert.ok(!t.calls.includes('session.adopt user-account'), '고르기 전에는 아무것도 바뀌지 않는다');
  assert.equal(await result.useTheirs(), 'done');
  assert.deepEqual(t.bodies.find((b) => b.what === 'POST /v2/auth/link/resolve')?.body, { provider: 'kakao', idToken: 'dev:kim:nonce-1' });
  assert.deepEqual(t.calls.slice(-6), ['queue.pause', 'POST /v2/auth/link/resolve', 'session.adopt user-account', 'resetLocal', 'queue.resume', 'refreshMe']);
});

test('linkAccount(kakao): 사용자가 닫으면 조용히(canceled), 그 밖의 실패는 kakaoFailed이고 서버의 link를 부르지 않는다', async () => {
  const closed = kakaoSetup({ kakaoSignIn: async () => 'canceled' });
  assert.deepEqual(await linkAccount(closed.deps, 'kakao'), { kind: 'canceled' });
  assert.equal(linkNotice('canceled', 'kakao'), null, '창을 닫은 것은 글이 없다');
  assert.ok(!closed.calls.includes('POST /v2/auth/link'));

  const broken = kakaoSetup({
    kakaoSignIn: async () => {
      throw Object.assign(new Error('KOE006 카카오 원래 글'), { code: 'sign_in_failed' });
    },
  });
  const result = await linkAccount(broken.deps, 'kakao');
  assert.deepEqual(result, { kind: 'kakaoFailed' });
  assert.ok(!broken.calls.includes('POST /v2/auth/link'));
  assert.equal(linkNotice(result.kind, 'kakao'), '카카오 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.');
  assert.ok(!JSON.stringify(result).includes('KOE006'), '카카오의 글은 싣지 않는다');
});

test('linkAccount(kakao): 카카오 로그인이 없으면(null: 키가 비었거나 부품이 없는 껍데기) unavailable이고 아무것도 부르지 않는다', async () => {
  const t = setup();
  assert.equal(t.deps.kakao, null);
  assert.deepEqual(await linkAccount(t.deps, 'kakao'), { kind: 'unavailable' });
  assert.deepEqual(t.calls, []);
  assert.equal(linkNotice('unavailable', 'kakao'), '이 앱에서는 아직 카카오 로그인을 쓸 수 없어요');
});

test('linkAccount(kakao): 쓰는 도중 스위치가 꺼져 서버가 받지 않으면(403 feature_off) off이고 서버와 같은 글, 다른 기록에 붙은 카카오 계정이면 elsewhere', async () => {
  const off = kakaoSetup({ answers: { 'POST /v2/auth/link': new ApiError(403, 'feature_off', '지금은 카카오 로그인을 쓸 수 없어요') } });
  assert.deepEqual(await linkAccount(off.deps, 'kakao'), { kind: 'off' });
  assert.equal(linkNotice('off', 'kakao'), '지금은 카카오 로그인을 쓸 수 없어요', '서버가 주는 글과 같다');
  // 다른 403은 스위치가 아니다
  const forbidden = kakaoSetup({ answers: { 'POST /v2/auth/link': new ApiError(403, 'forbidden', 'x') } });
  assert.deepEqual(await linkAccount(forbidden.deps, 'kakao'), { kind: 'error' });
  const elsewhere = kakaoSetup({ answers: { 'POST /v2/auth/link': new ApiError(409, 'linked_elsewhere', 'x') } });
  assert.deepEqual(await linkAccount(elsewhere.deps, 'kakao'), { kind: 'elsewhere' });
  assert.equal(linkNotice('elsewhere', 'kakao'), '이 카카오 계정은 다른 기록에 연결돼 있어요.');
  // 구글의 글은 그대로다
  assert.equal(linkNotice('elsewhere', 'google'), '이 Google 계정은 다른 기록에 연결돼 있어요.');
  assert.equal(linkNotice('googleFailed', 'google'), 'Google 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.');
});

test('logout: 구글과 카카오가 둘 다 이어져 있으면 두 부품 모두 signOut, 하나가 실패해도 로그아웃은 done', async () => {
  const t = kakaoSetup();
  assert.equal(await logout(t.deps), 'done');
  assert.deepEqual(t.calls, ['queue.flush', 'queue.pause', 'POST /v2/auth/logout', 'googleSignOut', 'kakao.signOut', 'session.reset', 'resetLocal', 'queue.resume', 'session.ensure', 'refreshMe']);

  for (const failing of ['google', 'kakao'] as const) {
    const fail = async () => {
      throw new Error('부품 실패');
    };
    const out = kakaoSetup(failing === 'google' ? { signOut: fail } : { kakaoSignOut: fail });
    assert.equal(await logout(out.deps), 'done', failing);
    assert.ok(out.calls.includes('session.ensure'), '새 손님까지 간다');
  }
  // 카카오 부품이 끝나지 않아도 기다리지 않는다
  const hang = kakaoSetup({ kakaoSignOut: () => new Promise<void>(() => undefined) });
  assert.equal(await logout(hang.deps), 'done');
});

test('deleteAccount: 앱에서 카카오를 부르지 않는다 (서버가 카카오 연결을 끊는다)', async () => {
  const t = kakaoSetup();
  assert.equal(await deleteAccount(t.deps), 'done');
  assert.ok(!t.calls.includes('kakao.signOut'));
  assert.deepEqual(t.calls, ['queue.pause', 'DELETE /v2/me', 'googleSignOut', 'session.reset', 'resetLocal', 'queue.resume', 'session.ensure', 'refreshMe']);
});

test('signInChoices: kakao가 null이거나 스위치가 꺼져 있으면 카카오 버튼이 없다. 구글은 로그인 창이 있으면 있다', () => {
  const kakao = fakeKakao([]);
  const google: LinkDeps['googleSignIn'] = async () => 'canceled';
  assert.deepEqual(signInChoices({ googleSignIn: google, kakao, kakaoOn: true }), { google: true, kakao: true });
  assert.deepEqual(signInChoices({ googleSignIn: google, kakao: null, kakaoOn: true }), { google: true, kakao: false }, '부품이 없는 껍데기(2.0.0)');
  assert.deepEqual(signInChoices({ googleSignIn: google, kakao, kakaoOn: false }), { google: true, kakao: false }, '스위치가 꺼짐');
  assert.deepEqual(signInChoices({ googleSignIn: null, kakao: null, kakaoOn: false }), { google: false, kakao: false });
  assert.deepEqual(linkButtons([], { google: true, kakao: false }), [{ provider: 'google', label: 'Google로 로그인' }]);
});

test('linkButtons: 손님은 "Google로 로그인"·"카카오로 로그인", 한쪽만 이었으면 다른 쪽 "…도 연결하기", 둘 다 이었으면 연결 버튼이 없다', () => {
  const both = { google: true, kakao: true };
  assert.deepEqual(linkButtons(['guest'], both), [
    { provider: 'google', label: 'Google로 로그인' },
    { provider: 'kakao', label: '카카오로 로그인' },
  ]);
  assert.deepEqual(linkButtons(['guest', 'kakao'], both), [{ provider: 'google', label: 'Google도 연결하기' }]);
  assert.deepEqual(linkButtons(['guest', 'google'], both), [{ provider: 'kakao', label: '카카오도 연결하기' }]);
  assert.deepEqual(linkButtons(['guest', 'google', 'kakao'], both), []);
  // 쓸 수 없는 수단은 이은 사람에게도 버튼이 없다
  assert.deepEqual(linkButtons(['guest', 'google'], { google: true, kakao: false }), []);
  // 이어진 계정을 알리는 줄
  assert.deepEqual(linkedLabels(['guest', 'google']), ['Google 계정으로 이어져 있어요']);
  assert.deepEqual(linkedLabels(['guest', 'kakao']), ['카카오 계정으로 이어져 있어요']);
  assert.deepEqual(linkedLabels(['guest', 'google', 'kakao']), ['Google 계정으로 이어져 있어요', '카카오 계정으로 이어져 있어요']);
  assert.deepEqual(linkedLabels(['guest']), []);
});

test('accountWhere: 로그아웃 창의 "기록은 …에 남아 있어요" 자리 (하나만 이었으면 그 계정, 둘 다면 "계정")', () => {
  assert.equal(accountWhere(['guest', 'google']), 'Google 계정');
  assert.equal(accountWhere(['guest', 'kakao']), '카카오 계정');
  assert.equal(accountWhere(['guest', 'google', 'kakao']), '계정');
  assert.equal(accountWhere(['guest']), '계정');
});
