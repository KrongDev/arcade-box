import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devKakaoSignIn } from '../../src/platform/dev-kakao.ts';
import { pickGoogleSignIn, pickKakao } from '../../src/platform/sign-in-choice.ts';
import type { GoogleSignInFn, KakaoAccountFns } from '../../src/platform/types.ts';

/**
 * 구글 로그인 창 고르기 (스펙 5.4, 5.12의 7번). 개발용 로그인을 켠 확인용 빌드(debug·rehearsal)에서는 안드로이드도
 * 개발용 로그인을 써서 에뮬레이터에서 계정 흐름을 볼 수 있다. 스토어용 빌드는 개발용 로그인이 꺼져 있어 devSignIn이 null이다.
 */

const dev: GoogleSignInFn = async () => 'canceled';
const native = (clientId: string): GoogleSignInFn => Object.assign(async () => 'canceled' as const, { clientId });

test('안드로이드: 개발용 로그인을 켠 빌드면 웹 클라이언트 ID가 있어도 개발용 로그인을 쓴다', () => {
  assert.equal(pickGoogleSignIn('android', '', dev, native), dev);
  assert.equal(pickGoogleSignIn('android', 'id.apps.googleusercontent.com', dev, native), dev);
});

test('안드로이드: 개발용 로그인이 꺼진 빌드는 부품을 쓰고, 웹 클라이언트 ID가 비면 null (버튼을 숨긴다)', () => {
  const picked = pickGoogleSignIn('android', 'id.apps.googleusercontent.com', null, native) as GoogleSignInFn & { clientId?: string };
  assert.equal(picked.clientId, 'id.apps.googleusercontent.com');
  assert.equal(pickGoogleSignIn('android', '  ', null, native), null);
});

test('브라우저는 개발용 로그인만, 아이폰은 null (3번 작업)', () => {
  assert.equal(pickGoogleSignIn('web', 'id', dev, native), dev);
  assert.equal(pickGoogleSignIn('web', 'id', null, native), null);
  assert.equal(pickGoogleSignIn('ios', 'id', dev, native), null);
});

/**
 * 카카오 로그인 고르기 (광고·카카오 설계 5.2·5.3). 부품이 없는 껍데기(2.0.0)나 키가 빈 빌드는 null이라 버튼이 없다.
 * 브라우저는 개발용 로그인을 켠 빌드에서만 서버의 개발용 확인기와 짝인 토큰(dev:<이름>:<nonce>)을 준다
 */
const kakaoNative = (appKey: string): KakaoAccountFns => ({ signIn: async () => ({ idToken: `native:${appKey}` }), signOut: async () => undefined });

test('카카오(브라우저): 개발용 로그인이 꺼진 빌드는 null, 켠 빌드에서만 kakao.signIn이 dev 토큰을 준다', async () => {
  assert.equal(pickKakao('web', 'kakao-key', null, kakaoNative), null);
  const dev = pickKakao('web', '', devKakaoSignIn(() => 'tester'), kakaoNative);
  assert.ok(dev);
  assert.deepEqual(await dev.signIn('n0nce-1'), { idToken: 'dev:tester:n0nce-1' });
  // 개발용 로그인에는 지울 로그인 상태가 없다: 로그아웃은 아무 일 없이 끝난다
  await dev.signOut();
  // 이름을 묻는 창을 닫으면 조용히 취소
  assert.equal(await pickKakao('web', '', devKakaoSignIn(() => null), kakaoNative)?.signIn('n'), 'canceled');
});

test('카카오(안드로이드): 키가 비면 null, 키가 있으면 부품 (부품이 없는 껍데기는 부품 쪽이 null을 준다). 아이폰은 null', async () => {
  assert.equal(pickKakao('android', '  ', null, kakaoNative), null);
  assert.deepEqual(await pickKakao('android', 'kakao-key', null, kakaoNative)?.signIn('n'), { idToken: 'native:kakao-key' });
  assert.equal(pickKakao('android', 'kakao-key', null, () => null), null);
  // 확인용 빌드(개발용 로그인을 켬)는 에뮬레이터에서 계정 흐름을 보게 개발용 로그인을 쓴다
  assert.deepEqual(await pickKakao('android', '', devKakaoSignIn(() => 'emu'), kakaoNative)?.signIn('n'), { idToken: 'dev:emu:n' });
  assert.equal(pickKakao('ios', 'kakao-key', devKakaoSignIn(() => 'x'), kakaoNative), null);
});
