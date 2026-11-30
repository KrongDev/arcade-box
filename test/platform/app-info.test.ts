import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appInfoOnce } from '../../src/platform/app-info.ts';

/** 앱 버전과 빌드 번호: 폰에 한 번만 묻고 함께 쓴다 (켤 때 App.getInfo를 세 번 부르던 것) */

test('appInfoOnce: 버전과 빌드를 여러 번 물어도 getInfo는 한 번만 부른다', async () => {
  let calls = 0;
  const info = appInfoOnce(async () => {
    calls++;
    return { version: '2.0.0', build: '5' };
  });
  assert.deepEqual(await Promise.all([info.version(), info.build(), info.version()]), ['2.0.0', '5', '2.0.0']);
  assert.equal(await info.build(), '5');
  assert.equal(calls, 1);
});

test('appInfoOnce: 실패하면 0.0.0과 0을 주고, 다음에 물을 때 다시 부른다', async () => {
  let calls = 0;
  const info = appInfoOnce(async () => {
    calls++;
    if (calls === 1) throw new Error('없음');
    return { version: '2.0.1', build: '6' };
  });
  assert.equal(await info.version(), '0.0.0');
  assert.equal(await info.build(), '6');
  assert.equal(await info.version(), '2.0.1');
  assert.equal(calls, 2);
});
