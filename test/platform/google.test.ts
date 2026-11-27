import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devGoogleSignIn } from '../../src/platform/dev-google.ts';
import { googleSignInWith, type GooglePlugin } from '../../src/platform/google.ts';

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

test('개발용 로그인: 입력한 이름으로 dev:<이름>:<nonce>를 만든다 (서버의 개발용 확인기와 짝). 닫거나 이름이 틀리면 canceled', async () => {
  const answers: Array<string | null> = ['tester', null, '한글 이름', ' alice '];
  const signIn = devGoogleSignIn(() => answers.shift() ?? null);
  assert.deepEqual(await signIn('nonce_1'), { idToken: 'dev:tester:nonce_1' });
  assert.equal(await signIn('nonce_2'), 'canceled');
  assert.equal(await signIn('nonce_3'), 'canceled');
  assert.deepEqual(await signIn('nonce_4'), { idToken: 'dev:alice:nonce_4' });
});
