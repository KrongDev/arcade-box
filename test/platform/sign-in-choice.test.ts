import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickGoogleSignIn } from '../../src/platform/sign-in-choice.ts';
import type { GoogleSignInFn } from '../../src/platform/types.ts';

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
