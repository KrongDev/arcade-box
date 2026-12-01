import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devGoogleSignIn } from '../../src/platform/dev-google.ts';
import { googleSignInWith, googleSignOutWith, type GooglePlugin } from '../../src/platform/google.ts';

/**
 * 구글 로그인 창 (스펙 5.4·5.6). 폰은 `@capawesome/capacitor-google-sign-in`을 `native/google.ts`가 이 틀에 넣어 쓴다.
 * 앱이 받는 것은 ID 토큰뿐이다: 부품이 함께 주는 이메일·이름·사진 주소는 꺼내지 않는다 (스펙 5.11).
 */

function fakePlugin(over: Partial<GooglePlugin> = {}) {
  const calls: string[] = [];
  const plugin: GooglePlugin = {
    async initialize(opts) {
      calls.push(`initialize ${opts.clientId}`);
    },
    async signIn(opts) {
      calls.push(`signIn ${opts?.nonce}`);
      return { idToken: 'header.payload.sig', userId: 'g-1', email: 'someone@example.com', displayName: '누군가', givenName: null, familyName: null, imageUrl: null };
    },
    async signOut() {
      calls.push('signOut');
    },
    ...over,
  };
  return { plugin, calls };
}

test('폰: 처음 한 번 웹 클라이언트 ID로 initialize하고 받은 nonce로 signIn한다. ID 토큰만 돌려준다', async () => {
  const { plugin, calls } = fakePlugin();
  const signIn = googleSignInWith(plugin, 'web-client.apps.googleusercontent.com');
  const first = await signIn('nonce-1');
  assert.deepEqual(first, { idToken: 'header.payload.sig' });
  assert.ok(!JSON.stringify(first).includes('example.com'), '이메일을 꺼내지 않는다');
  await signIn('nonce-2');
  assert.deepEqual(calls, ['initialize web-client.apps.googleusercontent.com', 'signIn nonce-1', 'signIn nonce-2']);
});

test('폰: 웹 클라이언트 ID가 비어 있으면 부품을 부르지 않고 not_configured로 실패한다 (지어낸 ID를 넣지 않는다)', async () => {
  const { plugin, calls } = fakePlugin();
  const signIn = googleSignInWith(plugin, '');
  await assert.rejects(signIn('nonce-1'), (err: Error & { code?: string }) => err.code === 'not_configured');
  assert.deepEqual(calls, []);
});

test('폰: 사용자가 창을 닫으면 canceled. 그 밖의 실패는 부품의 글을 버리고 던진다. initialize가 실패하면 다음에 다시 한다', async () => {
  const canceled = fakePlugin({
    async signIn() {
      throw Object.assign(new Error('The user canceled the sign-in flow.'), { code: 'SIGN_IN_CANCELED' });
    },
  });
  assert.equal(await googleSignInWith(canceled.plugin, 'id')('n'), 'canceled');

  const broken = fakePlugin({
    async signIn() {
      throw Object.assign(new Error('someone@example.com 계정으로 실패'), { code: 'NO_CREDENTIAL_AVAILABLE' });
    },
  });
  await assert.rejects(googleSignInWith(broken.plugin, 'id')('n'), (err: Error) => !err.message.includes('example.com'));

  let fails = 1;
  const flaky = fakePlugin({
    async initialize() {
      if (fails-- > 0) throw new Error('잠깐 실패');
    },
  });
  const signIn = googleSignInWith(flaky.plugin, 'id');
  await assert.rejects(signIn('n1'));
  assert.deepEqual(await signIn('n2'), { idToken: 'header.payload.sig' });
});

test('개발용 로그인: 입력한 이름으로 dev:<이름>:<nonce>를 만든다 (서버의 개발용 확인기와 짝). 닫으면 canceled, 틀린 이름이면 까닭을 붙여 다시 묻는다', async () => {
  const answers: Array<string | null> = ['tester', null, 'me@example.com', 'me_example', '한글 이름', null, ' alice '];
  const hints: Array<string | undefined> = [];
  const signIn = devGoogleSignIn((hint) => {
    hints.push(hint);
    return answers.shift() ?? null;
  });
  assert.deepEqual(await signIn('nonce_1'), { idToken: 'dev:tester:nonce_1' });
  assert.equal(await signIn('nonce_2'), 'canceled');
  assert.deepEqual(await signIn('nonce_3'), { idToken: 'dev:me_example:nonce_3' }, '틀린 이름 뒤 다시 물어 받은 이름');
  assert.equal(await signIn('nonce_4'), 'canceled', '틀린 이름 뒤 닫으면 취소');
  assert.deepEqual(await signIn('nonce_5'), { idToken: 'dev:alice:nonce_5' });
  assert.equal(hints[0], undefined);
  assert.match(hints[3] ?? '', /영문/, '다시 물을 때 쓸 수 있는 글자를 알려 준다');
});

test('폰: 폰에 Google 계정이 없으면(NO_CREDENTIAL_AVAILABLE) code가 no_account인 오류다', async () => {
  const none = fakePlugin({
    async signIn() {
      throw Object.assign(new Error('No credentials available'), { code: 'NO_CREDENTIAL_AVAILABLE' });
    },
  });
  await assert.rejects(googleSignInWith(none.plugin, 'id')('n'), (err: Error & { code?: string }) => err.code === 'no_account');
});

/** 부품이 SIGN_IN_CANCELED에 싣는 글로 창을 띄운다 */
function canceledWith(message: string) {
  return fakePlugin({
    async signIn() {
      throw Object.assign(new Error(message), { code: 'SIGN_IN_CANCELED' });
    },
  });
}

test('폰: 사용자가 직접 닫은 취소는 canceled다 (부품·Credential Manager가 그때 주는 글)', async () => {
  // 부품 0.1.4 GoogleSignIn.java createSignInCanceledException: 글이 비면 "The user canceled the sign-in flow."
  // credentials-play-services-auth 1.5.0 (안드로이드 14 아래): 창이 RESULT_CANCELED로 닫히면 "activity is cancelled by the user."
  // 안드로이드 14 이상 Credential Manager: 고르는 창을 닫으면 "User cancelled the selector" (안드로이드 15 services.jar GetRequestSession.onUiCancellation)
  // Google Play 서비스의 로그인 창(GoogleSignInActivity)을 뒤로 버튼으로 닫으면 "[16] Cancelled by user." (12-01 에뮬레이터 arcade-m15, 안드로이드 15에서 봄)
  for (const message of ['The user canceled the sign-in flow.', 'activity is cancelled by the user.', 'User cancelled the selector', '[16] Cancelled by user.', '16: Cancelled by user.', '']) {
    assert.equal(await googleSignInWith(canceledWith(message).plugin, 'id')('n'), 'canceled', message);
  }
});

test('폰: 설정 오류처럼 사용자가 닫지 않았는데 취소로 온 것은 sign_in_failed로 던지고 부품의 글은 버린다', async () => {
  // 11-30 확인: Android OAuth 클라이언트가 없을 때 Google Play 서비스가 "[16] Account reauth failed."로 끝내고 부품은 SIGN_IN_CANCELED로 줬다
  for (const message of ['[16] Account reauth failed.', '16: someone@example.com 계정을 다시 인증하지 못했어요']) {
    await assert.rejects(googleSignInWith(canceledWith(message).plugin, 'id')('n'), (err: Error & { code?: string }) => {
      assert.equal(err.code, 'sign_in_failed', message);
      assert.ok(!err.message.includes('example.com') && !err.message.includes('reauth'), '부품의 글을 싣지 않는다');
      return true;
    });
  }
});

test('폰: 구글 로그아웃은 부품의 signOut을 부른다. 실패하면 부품의 글을 버리고 던진다', async () => {
  const { plugin, calls } = fakePlugin();
  await googleSignOutWith(plugin)();
  assert.deepEqual(calls, ['signOut']);

  const broken = fakePlugin({
    async signOut() {
      throw new Error('someone@example.com 상태를 지우지 못함');
    },
  });
  await assert.rejects(googleSignOutWith(broken.plugin)(), (err: Error) => !err.message.includes('example.com'));
});
