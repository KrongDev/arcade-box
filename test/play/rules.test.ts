import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRun, mergeRecord, NO_RECORD } from '../../src/play/index.ts';

test('applyRun higher: 더 높을 때만 최고 기록이 바뀌고 0점과 null은 기록이 아니다', () => {
  const first = applyRun(NO_RECORD, { value: 500 }, 'higher');
  assert.deepEqual(first, { record: { best: 500, bestSeconds: null, cleared: false }, isBest: true, isBestTime: false, firstClear: false });
  assert.equal(applyRun(first.record, { value: 400 }, 'higher').isBest, false);
  assert.equal(applyRun(first.record, { value: 500 }, 'higher').isBest, false, '같은 값은 새 기록이 아니다');
  assert.deepEqual(applyRun(first.record, { value: 501 }, 'higher').record.best, 501);
  for (const value of [0, null]) {
    const r = applyRun(NO_RECORD, { value }, 'higher');
    assert.equal(r.isBest, false);
    assert.deepEqual(r.record, NO_RECORD);
  }
});

test('applyRun lower: 더 짧을 때만 바뀐다', () => {
  const a = applyRun(NO_RECORD, { value: 90.5, seconds: 90.5, won: true }, 'lower');
  assert.equal(a.isBest, true);
  assert.equal(applyRun(a.record, { value: 95, seconds: 95, won: true }, 'lower').isBest, false);
  assert.equal(applyRun(a.record, { value: 80, seconds: 80, won: true }, 'lower').isBest, true);
});

test('applyRun: 깬 판은 cleared가 되고 처음이면 firstClear, 더 짧은 시간이면 isBestTime', () => {
  const lost = applyRun(NO_RECORD, { value: 300, seconds: 40, won: false }, 'higher');
  assert.deepEqual(lost, { record: { best: 300, bestSeconds: null, cleared: false }, isBest: true, isBestTime: false, firstClear: false });
  const won = applyRun(lost.record, { value: 900, seconds: 61.24, won: true }, 'higher');
  assert.deepEqual(won, { record: { best: 900, bestSeconds: 61.2, cleared: true }, isBest: true, isBestTime: true, firstClear: true });
  // 보호를 써서 점수는 낮아도 시간은 최고일 수 있다
  const faster = applyRun(won.record, { value: 600, seconds: 55, won: true }, 'higher');
  assert.deepEqual(faster, { record: { best: 900, bestSeconds: 55, cleared: true }, isBest: false, isBestTime: true, firstClear: false });
  const slower = applyRun(faster.record, { value: 950, seconds: 70, won: true }, 'higher');
  assert.deepEqual(slower, { record: { best: 950, bestSeconds: 55, cleared: true }, isBest: true, isBestTime: false, firstClear: false });
});

test('mergeRecord: 기기 값과 서버 값 가운데 좋은 쪽을 고른다', () => {
  assert.deepEqual(
    mergeRecord({ best: 900, bestSeconds: 70, cleared: true }, { best: 800, bestSeconds: 60, cleared: false }, 'higher'),
    { best: 900, bestSeconds: 60, cleared: true },
  );
  assert.deepEqual(mergeRecord(NO_RECORD, { best: 800, bestSeconds: null, cleared: false }, 'higher'), { best: 800, bestSeconds: null, cleared: false });
  assert.deepEqual(mergeRecord({ best: 50, bestSeconds: 50, cleared: true }, { best: 40, bestSeconds: 40, cleared: true }, 'lower'), { best: 40, bestSeconds: 40, cleared: true });
  assert.deepEqual(mergeRecord(NO_RECORD, NO_RECORD, 'lower'), NO_RECORD);
});
