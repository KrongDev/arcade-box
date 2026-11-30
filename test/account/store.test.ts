import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, emitLocalReset } from '../../src/sync/index.ts';
import { accountStore, bindAccount } from '../../src/account/index.ts';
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
