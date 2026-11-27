import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, onListenerError, onMe } from '../../src/sync/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

test('등록한 쪽이 던져도 다른 쪽은 받고, 오류는 onListenerError로 알 수 있다 (개발 빌드가 로그로 남기려고)', (t) => {
  const errors: unknown[] = [];
  const got: string[] = [];
  const offs = [
    onListenerError((e) => errors.push(e)),
    onMe(() => {
      throw new Error('도메인의 실수');
    }),
    onMe((me) => got.push(me.userId)),
  ];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ userId: 'u-hub' }));
  assert.deepEqual(got, ['u-hub']);
  assert.equal(errors.length, 1);
  assert.equal((errors[0] as Error).message, '도메인의 실수');
});
