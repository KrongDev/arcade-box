import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kakaoAccountWith, type KakaoPlugin } from '../../src/platform/kakao.ts';

/**
 * 폰의 카카오 로그인 (광고·카카오 설계 5.2, 계획 Task 6). 우리 안드로이드 부품 `KakaoLogin`(Kotlin)을 `native/kakao.ts`가 이 틀에 넣어 준다.
 * 앱이 받는 것은 OpenID Connect ID 토큰뿐이다. 사용자가 닫으면 'canceled'(조용히), 그 밖의 실패는 우리 글로 던진다 (카카오의 글은 싣지 않는다).
 */

const KEY = '0123456789abcdef0123456789abcdef';

function fakePlugin(over: Partial<KakaoPlugin> = {}) {
  const calls: string[] = [];
  const plugin: KakaoPlugin = {
    async signIn(options) {
      calls.push(`signIn ${options.nonce}`);
      return Object.assign({ idToken: 'header.payload.sig' }, { accessToken: 'kakao-access', nickname: '누군가' }) as { idToken: string };
    },
    async signOut() {
      calls.push('signOut');
    },
    ...over,
  };
  return { plugin, calls };
}

test('nativeKakao: 부품이 없거나(2.0.0 껍데기, 키가 빈 껍데기는 부품을 등록하지 않는다) 네이티브 앱 키가 비면 null', () => {
  assert.equal(kakaoAccountWith(null, KEY), null);
  assert.equal(kakaoAccountWith(fakePlugin().plugin, ''), null);
  assert.equal(kakaoAccountWith(fakePlugin().plugin, ' '), null);
  assert.notEqual(kakaoAccountWith(fakePlugin().plugin, KEY), null);
});

test('signIn: 받은 nonce를 부품에 넘기고 ID 토큰만 돌려준다 (카카오 토큰·프로필은 꺼내지 않는다)', async () => {
  const { plugin, calls } = fakePlugin();
  const result = await kakaoAccountWith(plugin, KEY)!.signIn('nonce-1');
  assert.deepEqual(result, { idToken: 'header.payload.sig' });
  assert.deepEqual(calls, ['signIn nonce-1']);
});

test('signIn: 부품이 거절 코드 canceled를 주면 "canceled"', async () => {
  const { plugin } = fakePlugin({
    async signIn() {
      throw Object.assign(new Error('canceled'), { code: 'canceled' });
    },
  });
  assert.equal(await kakaoAccountWith(plugin, KEY)!.signIn('n'), 'canceled');
});

test('signIn: 그 밖의 실패와 빈 토큰은 sign_in_failed로 던지고 부품의 글은 버린다', async () => {
  for (const fail of [
    async () => {
      throw Object.assign(new Error('KOE006 someone@example.com'), { code: 'failed' });
    },
    async () => {
      throw new Error('KOE006 someone@example.com');
    },
    async () => ({ idToken: '' }),
    async () => ({}) as { idToken: string },
  ]) {
    const { plugin } = fakePlugin({ signIn: fail });
    await assert.rejects(kakaoAccountWith(plugin, KEY)!.signIn('n'), (err: Error & { code?: string }) => {
      assert.equal(err.code, 'sign_in_failed');
      assert.ok(!err.message.includes('example.com') && !err.message.includes('KOE'), err.message);
      return true;
    });
  }
});

test('signOut: 부품의 로그아웃을 부르고, 실패하면 부품의 글 없이 던진다 (부르는 쪽은 기다리지 않고 무시한다)', async () => {
  const ok = fakePlugin();
  await kakaoAccountWith(ok.plugin, KEY)!.signOut();
  assert.deepEqual(ok.calls, ['signOut']);
  const broken = fakePlugin({
    async signOut() {
      throw new Error('someone@example.com 토큰 없음');
    },
  });
  await assert.rejects(kakaoAccountWith(broken.plugin, KEY)!.signOut(), (err: Error & { code?: string }) => err.code === 'sign_out_failed' && !err.message.includes('example.com'));
});
