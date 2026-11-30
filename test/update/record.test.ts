import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EMPTY_RECORD,
  keepBundles,
  onBoot,
  onCorruptDownload,
  onReady,
  onReported,
  onTry,
  readRecord,
  shellApiOf,
  toReport,
  versionLabel,
  type UpdateRecord,
} from '../../src/update/record.ts';

/**
 * 기기 기록 (스펙 5.2 "스스로 돌아오기", "실패 알리기"). 순서: 시도 중(trying) → 실패(failed) → 직전에 잘 켜진 버전(lastGood).
 * 묶음 버전은 들어 있던 묶음이 100, 받은 묶음이 150·200처럼 쓴다.
 */

const NATIVE = '2.0.0';
const rec = (over: Partial<UpdateRecord> = {}): UpdateRecord => ({ ...EMPTY_RECORD, native: NATIVE, ...over });
const boot = (current: number, downloaded: number[] = [], native = NATIVE) => ({ native, current, builtin: 100, downloaded });

test('EMPTY_RECORD는 아무것도 적히지 않은 기록이다', () => {
  assert.deepEqual(EMPTY_RECORD, { native: null, lastGood: null, trying: null, failed: [], attempts: {}, reported: [] });
});

test('onBoot: 처음 켜면 네이티브 버전을 적는다', () => {
  const { record, recoverTo } = onBoot(EMPTY_RECORD, boot(100));
  assert.equal(record.native, NATIVE);
  assert.equal(recoverTo, null);
});

test('onBoot: 네이티브 버전이 바뀌면 기록을 비운다', () => {
  const old = rec({ lastGood: 150, trying: 200, failed: [180], attempts: { '190': 2 }, reported: [180] });
  const { record, recoverTo } = onBoot(old, boot(100, [150, 200], '2.0.1'));
  assert.deepEqual(record, { ...EMPTY_RECORD, native: '2.0.1' });
  // 스토어에서 새 앱을 받았으면 시도하던 버전을 실패로 보지 않는다 (Capacitor가 새 앱의 들어 있던 묶음에서 시작한다)
  assert.equal(recoverTo, null);
});

test('onBoot: 시도하던 버전이 지금 버전과 같으면 그대로 두고 recoverTo는 null', () => {
  const r = rec({ lastGood: 150, trying: 200 });
  const { record, recoverTo } = onBoot(r, boot(200, [150, 200]));
  assert.deepEqual(record, r);
  assert.equal(recoverTo, null);
});

test('onBoot: 시도하던 버전과 지금 버전이 다르면 failed에 넣고, 잘 켜진 직전 버전이 기기에 있으면 recoverTo로 준다', () => {
  // 200을 시도했는데 부품이 10초 뒤 들어 있던 묶음(100)으로 되돌렸다
  const { record, recoverTo } = onBoot(rec({ lastGood: 150, trying: 200 }), boot(100, [150, 200]));
  assert.deepEqual(record.failed, [200]);
  assert.equal(record.trying, null);
  assert.equal(recoverTo, 150);
});

test('onBoot: 직전 버전이 기기에 없거나, 이미 그 버전이거나, 실패한 버전이면 recoverTo는 null', () => {
  assert.equal(onBoot(rec({ lastGood: 150, trying: 200 }), boot(100, [200])).recoverTo, null);
  assert.equal(onBoot(rec({ lastGood: null, trying: 200 }), boot(100, [200])).recoverTo, null);
  assert.equal(onBoot(rec({ lastGood: 150, trying: 200, failed: [150] }), boot(100, [150, 200])).recoverTo, null);
  // 직전 버전에서 돌고 있으면 갈 곳이 없다
  assert.equal(onBoot(rec({ lastGood: 150, trying: 200 }), boot(150, [150, 200])).recoverTo, null);
});

test('onBoot: 되돌아가는 중에 또 실패하면 그 버전도 failed가 되고 recoverTo는 null (돌고 돌지 않는다)', () => {
  // 1. 200이 켜지지 못해 들어 있던 묶음으로 돌아옴 → 150으로 한 번 더
  const first = onBoot(rec({ lastGood: 150, trying: 200 }), boot(100, [150, 200]));
  assert.equal(first.recoverTo, 150);
  // 2. 150을 시도한다고 적고 갈아 끼움 → 150도 켜지지 못해 다시 들어 있던 묶음으로
  const trying150 = onTry(first.record, 150);
  const second = onBoot(trying150, boot(100, [150, 200]));
  assert.deepEqual(second.record.failed, [200, 150]);
  assert.equal(second.recoverTo, null);
  // 3. 다음에 켜도 갈 곳이 없다: 들어 있던 묶음에 머문다
  const third = onBoot(second.record, boot(100, [150, 200]));
  assert.equal(third.recoverTo, null);
  assert.deepEqual(third.record, second.record);
});

test('onTry: 시도하는 버전을 적는다', () => {
  assert.equal(onTry(rec(), 200).trying, 200);
});

test('onReady: lastGood이 지금 버전이 되고 trying이 지워진다', () => {
  const r = onReady(rec({ lastGood: 150, trying: 200 }), 200, 100);
  assert.equal(r.lastGood, 200);
  assert.equal(r.trying, null);
});

test('onReady: 들어 있던 묶음으로 돌고 있으면 lastGood을 비운다 (들어 있던 묶음은 늘 있어서 갈아 끼울 곳으로 적지 않는다)', () => {
  const r = onReady(rec({ lastGood: 150 }), 100, 100);
  assert.equal(r.lastGood, null);
  assert.equal(r.trying, null);
});

test('onCorruptDownload: 두 번까지는 failed가 아니고 세 번째에 failed가 된다', () => {
  let r = rec();
  r = onCorruptDownload(r, 200);
  assert.deepEqual(r.attempts, { '200': 1 });
  assert.deepEqual(r.failed, []);
  r = onCorruptDownload(r, 200);
  assert.deepEqual(r.attempts, { '200': 2 });
  assert.deepEqual(r.failed, []);
  r = onCorruptDownload(r, 200);
  assert.deepEqual(r.failed, [200]);
  // 실패로 적은 버전의 수는 더 세지 않는다
  assert.deepEqual(r.attempts, {});
  // 다른 버전은 따로 센다
  assert.deepEqual(onCorruptDownload(onCorruptDownload(rec(), 200), 210).attempts, { '200': 1, '210': 1 });
});

test('failed는 최근 20개만 남긴다', () => {
  let r = rec();
  for (let v = 1; v <= 25; v++) r = onCorruptDownload(onCorruptDownload(onCorruptDownload(r, v), v), v);
  assert.equal(r.failed.length, 20);
  assert.deepEqual(r.failed.slice(0, 2), [6, 7]);
  assert.equal(r.failed.at(-1), 25);
  // 같은 버전을 두 번 넣지 않는다
  const twice = onBoot(onTry(onBoot(rec({ trying: 200 }), boot(100)).record, 200), boot(100));
  assert.deepEqual(twice.record.failed, [200]);
});

test('toReport와 onReported: 실패한 버전은 한 번만 알린다', () => {
  const r = rec({ failed: [180, 200] });
  assert.equal(toReport(r), 180);
  const after180 = onReported(r, 180);
  assert.equal(toReport(after180), 200);
  const afterAll = onReported(after180, 200);
  assert.equal(toReport(afterAll), null);
  assert.equal(toReport(rec()), null);
});

test('keepBundles: 지금 것과 직전에 잘 켜진 것만', () => {
  assert.deepEqual(keepBundles(rec({ lastGood: 150 }), 200).sort(), [150, 200]);
  assert.deepEqual(keepBundles(rec({ lastGood: 200 }), 200), [200]);
  assert.deepEqual(keepBundles(rec({ lastGood: null }), 100), [100]);
});

test('readRecord: failed가 20개보다 많이 적혀 있으면 최근 20개만 읽는다 (알린 목록도 그 안의 것만)', () => {
  const many = Array.from({ length: 200_000 }, (_, i) => i + 1);
  const r = readRecord({ ...rec(), failed: many, reported: [1, 199_999] });
  assert.equal(r.failed.length, 20);
  assert.deepEqual(r.failed.slice(0, 2), [199_981, 199_982]);
  assert.deepEqual(r.reported, [199_999]);
});

test('readRecord: 깨진 값, 옛 모양, null은 EMPTY_RECORD', () => {
  const good = rec({ lastGood: 150, trying: 200, failed: [180], attempts: { '190': 2 }, reported: [180] });
  assert.deepEqual(readRecord(good), good);
  assert.deepEqual(readRecord(JSON.stringify(good)), good);
  const broken: unknown[] = [
    null,
    undefined,
    '{broken',
    '',
    42,
    [],
    { version: 1 },
    { ...good, failed: 'x' },
    { ...good, failed: [1.5] },
    { ...good, trying: '200' },
    { ...good, lastGood: -1 },
    { ...good, attempts: { '190': 'two' } },
    { ...good, attempts: { abc: 1 } },
    { ...good, attempts: [] },
    { ...good, reported: [null] },
    { ...good, native: 2 },
    { native: '2.0.0', lastGood: null, trying: null, failed: [] },
  ];
  for (const raw of broken) assert.deepEqual(readRecord(raw), EMPTY_RECORD, JSON.stringify(raw));
});

test('shellApiOf("2.0.3") → 2, ("10.1.0") → 10, ("") → 0, ("abc") → 0', () => {
  assert.equal(shellApiOf('2.0.3'), 2);
  assert.equal(shellApiOf('10.1.0'), 10);
  assert.equal(shellApiOf(''), 0);
  assert.equal(shellApiOf('abc'), 0);
  assert.equal(shellApiOf('2'), 2);
  assert.equal(shellApiOf('0.0.0'), 0);
});

test('versionLabel(26112701) → "261127-01"', () => {
  assert.equal(versionLabel(26112701), '261127-01');
  // 8자리가 아니면 숫자 그대로 (개발 빌드는 0)
  assert.equal(versionLabel(0), '0');
  assert.equal(versionLabel(123), '123');
});
