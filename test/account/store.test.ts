import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, emitLocalReset } from '../../src/sync/index.ts';
import { accountStore, bindAccount, isLinked } from '../../src/account/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

test('계정: 사용자 ID와 로그인 수단은 내 상태에서 온다. 계정이 바뀌면 비운다', (t) => {
  const off = bindAccount();
  t.after(off);
  assert.deepEqual(accountStore.get(), { userId: null, providers: [] });
  applyMe(sampleMe({ userId: 'u-1', providers: ['guest', 'google'] }));
  assert.deepEqual(accountStore.get(), { userId: 'u-1', providers: ['guest', 'google'] });
  emitLocalReset();
  assert.deepEqual(accountStore.get(), { userId: null, providers: [] });
});

test('isLinked: 구글·카카오 가운데 하나라도 이었으면 참 (로그아웃·계정 삭제가 보인다). 손님뿐이면 거짓', () => {
  assert.equal(isLinked({ userId: 'u', providers: ['guest'] }), false);
  assert.equal(isLinked({ userId: 'u', providers: ['guest', 'google'] }), true);
  assert.equal(isLinked({ userId: 'u', providers: ['guest', 'kakao'] }), true);
  assert.equal(isLinked({ userId: 'u', providers: ['guest', 'google', 'kakao'] }), true);
});
