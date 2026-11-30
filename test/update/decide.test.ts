import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, MAX_BUNDLE_BYTES, type Device } from '../../src/update/decide.ts';
import type { Offer } from '../../src/update/verify.ts';

/**
 * 받을지 정하는 규칙 (스펙 5.2의 표). 위에서부터 보고 처음 맞는 줄을 따른다.
 * 줄마다 하나씩 보고, 차례(1이 3보다, 5가 6보다 먼저)도 본다.
 */

const dev: Device = { shellApi: 2, builtin: 100, current: 100, downloaded: [] };
const offer = (version: number, over: Partial<Offer> = {}): Offer => ({
  version,
  sizeBytes: 1000,
  sha256: 'ab'.repeat(32),
  signature: 'x',
  minShellApi: 2,
  url: `/v2/app/bundles/${version}.zip`,
  channel: 'live',
  ...over,
});
const release = (o: Offer | null, minSupportedShellApi = 2) => ({ offer: o, minSupportedShellApi });

test('1: 지원하는 가장 낮은 껍데기가 내 껍데기보다 높으면 block (받을 것이 있어도)', () => {
  assert.deepEqual(decide(release(offer(200), 3), dev, [], true), { act: 'block' });
  assert.deepEqual(decide(release(null, 3), dev, [], true), { act: 'block' });
  // 같으면 막지 않는다
  assert.equal(decide(release(offer(200), 2), dev, [], true).act, 'download');
});

test('2: 답이 없으면 open(no-answer). 내보낸 버전이 없어도 같다', () => {
  assert.deepEqual(decide(null, dev, [], false), { act: 'open', why: 'no-answer' });
  assert.deepEqual(decide(release(null), dev, [], false), { act: 'open', why: 'no-answer' });
});

test('3: 서버 버전이 지금과 같으면 open(same)', () => {
  assert.deepEqual(decide(release(offer(100)), dev, [], true), { act: 'open', why: 'same' });
  // 받은 묶음으로 돌고 있을 때도 같다
  assert.deepEqual(decide(release(offer(150)), { ...dev, current: 150, downloaded: [150] }, [], true), { act: 'open', why: 'same' });
});

test('4: 서버 버전이 들어 있던 묶음보다 낮고 지금이 들어 있던 묶음이면 open(older-than-builtin)', () => {
  assert.deepEqual(decide(release(offer(99)), dev, [], true), { act: 'open', why: 'older-than-builtin' });
});

test('4: 서버 버전이 들어 있던 묶음보다 낮고 지금이 받은 묶음이면 reset', () => {
  assert.deepEqual(decide(release(offer(99)), { ...dev, current: 150, downloaded: [150] }, [], true), { act: 'reset' });
});

test('5: 그 묶음이 요구하는 껍데기가 더 높으면 open(needs-newer-shell)', () => {
  assert.deepEqual(decide(release(offer(200, { minShellApi: 3 })), dev, [], true), { act: 'open', why: 'needs-newer-shell' });
});

test('6: 실패했던 버전이면 open(failed-before)', () => {
  assert.deepEqual(decide(release(offer(200)), dev, [200], true), { act: 'open', why: 'failed-before' });
  // 이미 기기에 있어도 실패한 버전으로는 갈아 끼우지 않는다
  assert.deepEqual(decide(release(offer(200)), { ...dev, downloaded: [200] }, [200], true), { act: 'open', why: 'failed-before' });
});

test('7: 서명이 틀리면 open(invalid). 크기가 30MB를 넘어도 같다', () => {
  assert.deepEqual(decide(release(offer(200)), dev, [], false), { act: 'open', why: 'invalid' });
  assert.equal(MAX_BUNDLE_BYTES, 30 * 1024 * 1024);
  assert.deepEqual(decide(release(offer(200, { sizeBytes: MAX_BUNDLE_BYTES + 1 })), dev, [], true), { act: 'open', why: 'invalid' });
  // 30MB까지는 받는다
  assert.equal(decide(release(offer(200, { sizeBytes: MAX_BUNDLE_BYTES })), dev, [], true).act, 'download');
  // 서명이 틀리면 이미 기기에 있는 버전이라도 갈아 끼우지 않는다
  assert.deepEqual(decide(release(offer(200)), { ...dev, downloaded: [200] }, [], false), { act: 'open', why: 'invalid' });
});

test('8: 그 밖에는 download. 지금보다 낮은 버전이어도 (들어 있던 묶음 이상이면) download', () => {
  const o = offer(200);
  assert.deepEqual(decide(release(o), dev, [], true), { act: 'download', offer: o });
  // 운영자가 되돌렸을 때: 지금(150)보다 낮지만 들어 있던 묶음(100) 이상인 120
  const back = offer(120);
  assert.deepEqual(decide(release(back), { ...dev, current: 150, downloaded: [150] }, [], true), { act: 'download', offer: back });
});

test('8: 서버 버전이 들어 있던 묶음과 같고 지금이 받은 묶음이면 reset (기기에 있는 들어 있던 묶음으로, 다시 받지 않는다)', () => {
  // 스토어 앱에 넣은 묶음과 같은 버전이 서버의 되돌리기 대상이 되는 흔한 경우 (스펙 5.3). 8번 줄이라 서명이 맞을 때만이다
  assert.deepEqual(decide(release(offer(100)), { ...dev, current: 150, downloaded: [150] }, [], true), { act: 'reset' });
  assert.deepEqual(decide(release(offer(100)), { ...dev, current: 150, downloaded: [150] }, [], false), { act: 'open', why: 'invalid' });
  // 지금이 들어 있던 묶음이면 3번이 먼저다
  assert.deepEqual(decide(release(offer(100)), dev, [], true), { act: 'open', why: 'same' });
});

test('8: 이미 기기에 있는 버전이면 switch', () => {
  assert.deepEqual(decide(release(offer(200)), { ...dev, current: 150, downloaded: [150, 200] }, [], true), { act: 'switch', version: 200 });
});

test('차례: 1번이 3번보다, 5번이 6번보다 먼저다', () => {
  // 1과 3이 함께 맞음: 서버 버전이 지금과 같아도 껍데기가 지원 밖이면 막는다
  assert.deepEqual(decide(release(offer(100), 3), dev, [], true), { act: 'block' });
  // 5와 6이 함께 맞음: 실패했던 버전이 새 껍데기를 요구하면 스토어 안내가 먼저다
  assert.deepEqual(decide(release(offer(200, { minShellApi: 3 })), dev, [200], true), { act: 'open', why: 'needs-newer-shell' });
  // 4와 7이 함께 맞음: 들어 있던 묶음보다 낮은 버전은 서명을 보기 전에 거른다
  assert.deepEqual(decide(release(offer(99)), dev, [], false), { act: 'open', why: 'older-than-builtin' });
  // 6과 7이 함께 맞음: 실패했던 버전이 먼저다
  assert.deepEqual(decide(release(offer(200)), dev, [200], false), { act: 'open', why: 'failed-before' });
  // 2와 7: 답이 없으면 서명은 보지 않는다
  assert.deepEqual(decide(null, dev, [], false), { act: 'open', why: 'no-answer' });
});
