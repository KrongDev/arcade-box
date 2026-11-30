import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FADE_MS, FAST_PATH_MS, START_MIN_MS, ZOOM_MS } from '../../src/update/start-timing.ts';

/** 스펙 5.2: 새 버전이 없으면 시작 화면이 2초 안에 끝난다. 화면이 붙잡는 가장 짧은 시간의 합을 본다 */

test('새 버전이 없을 때 넘어가기 전까지 가장 짧게 보이는 시간의 합은 0.7초 이하다 (JS 읽기·첫 그리기·두 프레임 약 0.12초를 남긴다)', () => {
  assert.equal(FAST_PATH_MS, START_MIN_MS.splash + START_MIN_MS.on + START_MIN_MS.check + START_MIN_MS.roll + START_MIN_MS.ready);
  assert.ok(FAST_PATH_MS <= 700, `합 ${FAST_PATH_MS}ms`);
});

test('넘어가기는 계획대로 0.85초 줄어들고 0.3초 사라진다. 가장 짧은 합과 넘어가기를 더해 1.85초 이하라 덧붙는 시간이 있어도 2초 안에 끝난다', () => {
  assert.equal(ZOOM_MS, 850);
  assert.equal(FADE_MS, 300);
  assert.ok(FAST_PATH_MS + ZOOM_MS + FADE_MS <= 1850, `${FAST_PATH_MS + ZOOM_MS + FADE_MS}ms`);
});

test('연결 없음·오래 걸림은 글을 읽을 시간 1.3초를 둔다', () => {
  assert.equal(START_MIN_MS.off, 1300);
  assert.equal(START_MIN_MS.slow, 1300);
});
