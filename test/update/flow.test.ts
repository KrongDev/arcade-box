import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  APPLIED_KEY,
  backOnStart,
  BUILTIN_KEY,
  CHECK_TIMEOUT_MS,
  READY_DEADLINE_MS,
  DOWNLOAD_WAIT_MS,
  nativeKey,
  RECORD_KEY,
  RESUME_AFTER_MS,
  shouldRestartOnResume,
} from '../../src/update/flow.ts';
import { EMPTY_RECORD } from '../../src/update/record.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { answer, fakeClock, harness, NATIVE, type Setup } from './flow-harness.ts';

/**
 * 켤 때의 흐름 (스펙 5.2). 가짜 부품(Updater)과 가짜 시계로 돌린다.
 * 들어 있던 묶음은 100, 받은 묶음은 150·200처럼 쓴다. 네이티브 앱은 2.0.0(껍데기 2)이다.
 */

// ── 새 버전이 없을 때 ──────────────────────────────────────────

test('새 버전이 없으면 check → ready를 거쳐 enter. ready()를 불렀고 받기는 부르지 않았다', async () => {
  const h = harness();
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.phases(), ['check', 'ready']);
  assert.ok(h.log.includes('ready'));
  assert.ok(!h.log.some((l) => l.startsWith('download')));
  assert.equal(h.last().fresh, false);
});

test('새 버전이 없을 때 runStartup이 기다리는 것은 지금 버전을 묻는 답뿐이다 (가짜 시계로: 답이 100ms에 오면 sleep으로 보낸 시간이 0이다)', async () => {
  const h = harness({ releaseAt: 100 });
  await h.run();
  assert.equal(h.clock.now(), 100);
});

test('들어 있던 묶음으로 돌 때는 ready()를 지금 버전을 묻기 전에 부른다 (되돌릴 곳이 없다)', async () => {
  const h = harness();
  await h.run();
  assert.ok(h.log.indexOf('ready') < h.log.indexOf('fetch null'));
});

const DOWNLOADED_150 = { current: 150, downloaded: [150], record: { lastGood: 150 }, builtinStored: { native: NATIVE, version: 100 } };

test('받은 묶음으로 켤 때는 갱신하는 길(묻기 → 읽기 → 서명 확인 → 정하기)이 예상한 대로 끝난 뒤에 ready()를 부른다 (예상한 끝 넷)', async () => {
  const ends: Array<[string, Setup]> = [
    ['답을 받음', { release: answer(150) }],
    ['답이 없음 (3초 넘김)', { releaseAt: 'never' }],
    ['답이 없음 (연결 실패)', { releaseAt: 'fail' }],
    ['모양이 틀린 답', { release: { ...answer(200), version: 1.5 } }],
    ['서명이 틀린 답', { release: { ...answer(200), sizeBytes: 1 } }],
  ];
  for (const [name, over] of ends) {
    const h = harness({ ...DOWNLOADED_150, ...over });
    assert.equal(await h.run(), 'enter', name);
    assert.ok(h.log.includes('ready'), `${name}: ready를 부른다`);
    assert.ok(h.log.indexOf('fetch null') < h.log.indexOf('ready'), `${name}: 물은 뒤에`);
    assert.equal(h.record().trying, null, `${name}: 시험 중 표시를 지운다`);
    assert.equal(h.record().lastGood, 150);
  }
});

test('받은 묶음의 갱신하는 길이 예상하지 못한 예외로 끝나면 ready()를 부르지 않고 앱은 연다. 되돌려진 뒤 다음 켤 때 그 버전이 실패가 된다', async () => {
  const storage = memoryStore();
  const h = harness({ ...DOWNLOADED_150, releaseThrows: true }, { storage, clock: fakeClock() });
  // 기록을 먼저 넣는다 (shared storage에는 setup의 record가 들어가지 않는다)
  await storage.setItem(RECORD_KEY, JSON.stringify({ ...EMPTY_RECORD, native: NATIVE, lastGood: 150 }));
  await storage.setItem(BUILTIN_KEY, JSON.stringify({ native: NATIVE, version: 100 }));
  assert.equal(await h.run(), 'enter');
  assert.ok(!h.log.includes('ready'));
  assert.equal(h.last().phase, 'offline');
  assert.equal(h.record().trying, 150);
  // 부품이 10초 뒤 들어 있던 묶음으로 되돌렸다
  const next = harness({ current: null, downloaded: [150], release: answer(150) }, { storage, clock: fakeClock() });
  assert.equal(await next.run(), 'enter');
  assert.deepEqual(next.record().failed, [150]);
  // 실패한 버전으로는 다시 가지 않는다
  assert.ok(!next.log.some((l) => l.startsWith('setNext 150')));
});

test('받은 묶음으로 켤 때는 페이지가 뜬 뒤 READY_DEADLINE_MS 전에 반드시 ready()에 이른다: 느린 폰에서 답이 늦어도 멀쩡한 묶음이 되돌려지지 않는다', async () => {
  assert.equal(READY_DEADLINE_MS, 6000);
  // 페이지가 뜬 뒤 이미 5초가 지났다: 답이 없어도 1초 뒤 ready. 묻기는 그대로 3초까지 기다린다
  const slow = harness({ ...DOWNLOADED_150, releaseAt: 'never', elapsedAtStart: 5000 });
  const done = slow.start();
  await slow.clock.advance(999);
  assert.ok(!slow.log.includes('ready'));
  await slow.clock.advance(1);
  assert.ok(slow.log.includes('ready'));
  assert.equal(slow.record().trying, null);
  await slow.clock.advance(2000);
  assert.equal(await done, 'enter');
  assert.equal(slow.last().phase, 'offline');
  assert.deepEqual(slow.record().failed, []);
  // 이미 6초를 넘었다: 묻기 전에 ready
  const late = harness({ ...DOWNLOADED_150, release: answer(150), elapsedAtStart: 7000 });
  assert.equal(await late.run(), 'enter');
  assert.ok(late.log.indexOf('ready') < late.log.indexOf('fetch null'));
  // 시간이 넉넉하면 지금처럼 확인이 끝난 뒤 ready
  const fast = harness({ ...DOWNLOADED_150, release: answer(150), elapsedAtStart: 500 });
  await fast.run();
  assert.ok(fast.log.indexOf('fetch null') < fast.log.indexOf('ready'));
});

test('마감 뒤에 온 답도 정하기에 쓴다: 마감에 ready를 부르고, 받기는 그 뒤에 시작한다', async () => {
  const h = harness({ ...DOWNLOADED_150, release: answer(200), releaseAt: 2000, elapsedAtStart: 5000, downloads: [{ ms: 300, outcome: 'ok' }] });
  assert.equal(await h.run(), 'reloading');
  const ready = h.log.indexOf('ready');
  const download = h.log.indexOf('download 200 https://api.test/v2/app/bundles/200.zip');
  assert.ok(ready >= 0 && ready < download);
  assert.deepEqual(h.log.slice(-3), ['setNext 200', 'record 200', 'reload']);
});

test('마감 안에 예외가 나면 ready()를 부르지 않는다 (갱신하는 길이 깨진 묶음은 그대로 되돌려진다)', async () => {
  const h = harness({ ...DOWNLOADED_150, releaseThrows: true, elapsedAtStart: 5000 });
  assert.equal(await h.run(), 'enter');
  await h.clock.advance(5000);
  assert.ok(!h.log.includes('ready'));
  assert.equal(h.record().trying, 150);
});

test('방금 받은 묶음의 뒤의 확인도 같은 마감을 따른다', async () => {
  const h = harness({ current: 200, downloaded: [200], record: { trying: 200 }, builtinStored: { native: NATIVE, version: 100 }, releaseAt: 'never', elapsedAtStart: 5500 });
  assert.equal(await h.run(), 'enter');
  assert.ok(!h.log.includes('ready'));
  await h.clock.advance(500);
  assert.ok(h.log.includes('ready'));
  assert.equal(h.record().lastGood, 200);
});

test('받기·갈아 끼우기보다 ready()가 먼저다 (받는 동안 부품의 10초 시계가 돌지 않게)', async () => {
  const h = harness({ ...DOWNLOADED_150, release: answer(200), downloads: [{ ms: 300, outcome: 'ok' }] });
  assert.equal(await h.run(), 'reloading');
  assert.ok(h.log.indexOf('ready') < h.log.indexOf('download 200 https://api.test/v2/app/bundles/200.zip'));
});

test('버전 이름이 같아도 빌드 번호가 바뀌면(스토어 업데이트) 기록을 비운다', async () => {
  const h = harness({ record: { failed: [180], lastGood: null }, nativeBuild: '2' });
  await h.run();
  assert.deepEqual(h.record().failed, []);
  assert.equal(h.record().native, nativeKey('2.0.0', '2'));
});

test('지금 버전 묻기가 3초를 넘으면 offline으로 enter', async () => {
  assert.equal(CHECK_TIMEOUT_MS, 3000);
  const h = harness({ releaseAt: 'never' });
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.phases(), ['check', 'offline']);
  assert.equal(h.clock.now(), 3000);
  // 연결이 실패해도 같다
  const f = harness({ releaseAt: 'fail' });
  assert.equal(await f.run(), 'enter');
  assert.equal(f.last().phase, 'offline');
});

test('서버에 내보낸 버전이 없으면 offline이 아니라 ready (최신 버전)', async () => {
  const h = harness({ release: { version: null, minSupportedShellApi: 2 } });
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.phases(), ['check', 'ready']);
});

test('모양이 틀린 답(정수가 아닌 버전)은 답이 없는 것으로 보고 지금 묶음으로 연다', async () => {
  const h = harness({ release: { ...answer(200), version: 200.5 } });
  assert.equal(await h.run(), 'enter');
  assert.equal(h.last().phase, 'offline');
  assert.ok(!h.log.some((l) => l.startsWith('download')));
});

// ── 새 버전 ──────────────────────────────────────────────────

test('새 버전: download(진행 값이 올라감) → 기록에 trying → setNext → reload 차례로 부르고 reloading', async () => {
  const h = harness({ release: answer(200), downloads: [{ ms: 800, outcome: 'ok' }] });
  assert.equal(await h.run(), 'reloading');
  assert.deepEqual(h.phases(), ['check', 'download']);
  const downloads = h.states.filter((s) => s.phase === 'download');
  assert.deepEqual(
    downloads.map((s) => [s.received, s.total]),
    [
      [0, 1200],
      [600, 1200],
      [1200, 1200],
    ],
  );
  const tail = h.log.slice(h.log.indexOf('download 200 https://api.test/v2/app/bundles/200.zip'));
  // 다음 묶음으로 정한 뒤에 시도 중이라고 적는다: 그 사이에 꺼져도 멀쩡한 버전을 실패로 적지 않는다
  assert.deepEqual(tail, ['download 200 https://api.test/v2/app/bundles/200.zip', 'downloaded 200', 'setNext 200', 'record 200', 'reload']);
  assert.equal(h.record().trying, 200);
});

test('받기가 10초를 넘으면 slow로 enter하고, 받기가 끝난 뒤 setNext만 부른다 (reload는 부르지 않는다)', async () => {
  assert.equal(DOWNLOAD_WAIT_MS, 10000);
  const h = harness({ release: answer(200), downloads: [{ ms: 15000, outcome: 'ok' }] });
  assert.equal(await h.run(), 'enter');
  assert.equal(h.last().phase, 'slow');
  assert.equal(h.clock.now(), 100 + 10000);
  assert.ok(!h.log.includes('setNext 200'));
  await h.clock.advance(6000);
  assert.ok(h.log.includes('setNext 200'));
  assert.ok(!h.log.includes('reload'));
  // 다음에 켤 때 그 묶음으로 뜨면 시도하던 버전과 같아서 실패로 보지 않는다
  assert.equal(h.record().trying, 200);
});

test('받은 파일이 깨졌으면(corrupt) offline으로 enter하고 attempts가 1 오른다. 세 번째 뒤에는 그 버전을 받지 않는다', async () => {
  const clock = fakeClock();
  const storage = memoryStore();
  for (let i = 1; i <= 3; i++) {
    const h = harness({ release: answer(200), downloads: [{ ms: 300, outcome: 'corrupt' }] }, { clock, storage });
    assert.equal(await h.run(), 'enter');
    assert.equal(h.last().phase, 'offline');
    const r = h.record();
    if (i < 3) assert.deepEqual(r.attempts, { '200': i });
    else assert.deepEqual(r.failed, [200]);
  }
  const fourth = harness({ release: answer(200) }, { clock, storage });
  assert.equal(await fourth.run(), 'enter');
  assert.ok(!fourth.log.some((l) => l.startsWith('download')));
});

test('연결 문제(network)로 받기가 실패하면 offline으로 enter하지만 attempts는 그대로다. 열 번 실패해도 다음에 다시 받는다', async () => {
  const clock = fakeClock();
  const storage = memoryStore();
  for (let i = 1; i <= 10; i++) {
    const h = harness({ release: answer(200), downloads: [{ ms: 300, outcome: 'network' }] }, { clock, storage });
    assert.equal(await h.run(), 'enter');
    assert.equal(h.last().phase, 'offline');
    assert.deepEqual(h.record().attempts, {});
    assert.deepEqual(h.record().failed, []);
  }
  const next = harness({ release: answer(200), downloads: [{ ms: 300, outcome: 'ok' }] }, { clock, storage });
  assert.equal(await next.run(), 'reloading');
});

test('받는 도중에 앱이 꺼진 뒤 다시 켜면 (부품에 그 묶음이 없음) trying이 남지 않고 처음부터 다시 정한다', async () => {
  const storage = memoryStore();
  // 1. 받기 시작 → 5초쯤에 앱이 꺼짐 (그 뒤로 이 실행은 진행하지 않는다)
  const first = harness({ release: answer(200), downloads: [{ ms: 20000, outcome: 'hang' }] }, { storage, clock: fakeClock() });
  void first.start();
  await first.clock.advance(5000);
  assert.equal(first.last().phase, 'download');
  assert.equal(first.record().trying, null);
  assert.ok(!first.log.some((l) => l.startsWith('setNext')));
  // 2. 다시 켬: 부품은 반쯤 받은 것을 지웠다 (기기에 200이 없다)
  const second = harness({ release: answer(200), downloads: [{ ms: 300, outcome: 'ok' }] }, { storage, clock: fakeClock() });
  assert.equal(await second.run(), 'reloading');
  assert.ok(second.log.includes('download 200 https://api.test/v2/app/bundles/200.zip'));
  assert.deepEqual(second.record().failed, []);
  assert.deepEqual(second.record().attempts, {});
});

test('서명이 틀린 답이면 받기를 부르지 않는다', async () => {
  const bad = { ...answer(200), sizeBytes: 1201 };
  const h = harness({ release: bad });
  assert.equal(await h.run(), 'enter');
  assert.ok(!h.log.some((l) => l.startsWith('download')));
  assert.equal(h.last().phase, 'ready');
});

test('공개 키가 비어 있으면(지금 app.config.json) 어떤 답도 받지 않고 지금 묶음으로 열린다', async () => {
  const h = harness({ release: answer(200), publicKey: '' });
  assert.equal(await h.run(), 'enter');
  assert.ok(!h.log.some((l) => l.startsWith('download')));
});

test('이미 기기에 있는 버전이면 받지 않고 trying → setNext → reload', async () => {
  // 200이 잘 켜진 뒤 운영자가 150으로 되돌렸다가 200을 다시 내보냄: 150의 첫 켜기라 직전 것(200)이 남아 있다
  const h = harness({ release: answer(200), current: 150, downloaded: [150, 200], record: { lastGood: 200 }, builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.ok(!h.log.some((l) => l.startsWith('download') || l.startsWith('remove')));
  assert.deepEqual(h.log.slice(-3), ['setNext 200', 'record 200', 'reload']);
});

test('서버 버전이 들어 있던 묶음보다 낮고 받은 묶음으로 돌고 있으면 들어 있던 묶음으로 돌아간다 (setNext(null) + reload)', async () => {
  const h = harness({ release: answer(90), current: 150, downloaded: [150], record: { lastGood: 150 }, builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.deepEqual(h.log.slice(-2), ['setNext null', 'reload']);
});

test('들어 있던 묶음의 버전을 기억해서 받은 묶음으로 돌 때도 4번 줄을 지킨다', async () => {
  // 들어 있던 묶음(100)으로 켬: 그 버전을 적는다
  const storage = memoryStore();
  const first = harness({ release: answer(100) }, { storage, clock: fakeClock() });
  await first.run();
  assert.deepEqual(JSON.parse(storage.data.get(BUILTIN_KEY)!), { native: NATIVE, version: 100 });
  // 받은 묶음(150)으로 돌 때 서버가 90을 주면: 들어 있던 묶음(100)보다 낮으니 받지 않고 들어 있던 묶음으로
  const second = harness({ release: answer(90), current: 150, downloaded: [150], bundleVersion: 150 }, { storage, clock: fakeClock() });
  assert.equal(await second.run(), 'reloading');
  assert.ok(second.log.includes('setNext null'));
});

test('setNext가 실패하면 시도 중이라고 적지 않는다 (멀쩡한 버전을 다음에 실패로 적지 않게)', async () => {
  const h = harness({ release: answer(200), downloads: [{ ms: 300, outcome: 'ok' }], setNextFails: true });
  assert.equal(await h.run(), 'enter');
  assert.equal(h.record().trying, null);
  assert.ok(!h.log.includes('record 200'));
  assert.ok(!h.log.includes('reload'));
});

test('서버가 들어 있던 묶음과 같은 버전을 주면 받은 묶음에서 들어 있던 묶음으로 돌아간다 (다시 받지 않는다)', async () => {
  const h = harness({ release: answer(100), current: 150, downloaded: [150], record: { lastGood: 150 }, builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.ok(!h.log.some((l) => l.startsWith('download')));
  assert.deepEqual(h.log.slice(-2), ['setNext null', 'reload']);
  // 서명이 틀린 답으로는 들어 있던 묶음으로 돌아가지 않는다 (8번 줄은 서명 확인 뒤다)
  const bad = harness({ release: { ...answer(100), sizeBytes: 1 }, current: 150, downloaded: [150], record: { lastGood: 150 }, builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await bad.run(), 'enter');
  assert.ok(!bad.log.some((l) => l.startsWith('setNext') || l.startsWith('download')));
});

// ── 갈아 끼운 뒤 ───────────────────────────────────────────────

test('방금 받은 묶음으로 다시 뜨면 fresh이고 준비 완료부터. 뒤에서 같은 확인을 돌린 뒤(받기는 하지 않는다) ready()를 부르고 lastGood이 그 버전이 된다', async () => {
  const h = harness({ current: 200, downloaded: [200], record: { trying: 200 }, builtinStored: { native: NATIVE, version: 100 }, release: answer(300) });
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.phases(), ['ready']);
  assert.equal(h.last().fresh, true);
  // 화면은 기다리지 않는다: 아직 묻는 중이라 ready()를 부르지 않았다
  assert.ok(!h.log.includes('ready'));
  await h.clock.advance(200);
  assert.equal(h.queries.length, 1);
  assert.ok(h.log.indexOf('fetch null') < h.log.indexOf('ready'));
  assert.equal(h.record().lastGood, 200);
  assert.equal(h.record().trying, null);
  // 새 버전(300)이 있어도 뒤의 확인은 받지 않는다 (다음에 켤 때 받는다)
  assert.ok(!h.log.some((l) => l.startsWith('download')));
  assert.deepEqual(h.phases(), ['ready']);
});

test('방금 받은 묶음의 뒤의 확인이 예외로 끝나면 ready()를 부르지 않는다 (부품이 되돌린다)', async () => {
  const h = harness({ current: 200, downloaded: [200], record: { trying: 200 }, builtinStored: { native: NATIVE, version: 100 }, releaseThrows: true });
  assert.equal(await h.run(), 'enter');
  await h.clock.advance(5000);
  assert.ok(!h.log.includes('ready'));
  assert.equal(h.record().trying, 200);
});

test('새 묶음이 켜지지 못해 들어 있던 묶음으로 돌아왔으면: 그 버전이 failed가 되고, 직전에 잘 켜진 묶음으로 setNext + reload', async () => {
  const h = harness({ current: null, downloaded: [150, 200], record: { lastGood: 150, trying: 200 } });
  assert.equal(await h.run(), 'reloading');
  const r = h.record();
  assert.deepEqual(r.failed, [200]);
  assert.equal(r.trying, 150);
  assert.deepEqual(h.log.slice(-3), ['setNext 150', 'record 150', 'reload']);
  assert.equal(h.queries.length, 0);
});

test('직전 묶음으로 되돌릴 때 그 묶음의 채널·크기 기록을 지우지 않는다', async () => {
  const applied = { '150': { channel: 'test', sizeBytes: 900 }, '200': { channel: 'live', sizeBytes: 1200 } };
  const h = harness({ current: null, downloaded: [150, 200], record: { lastGood: 150, trying: 200 }, appliedStored: applied });
  assert.equal(await h.run(), 'reloading');
  assert.deepEqual(JSON.parse(h.storage.data.get(APPLIED_KEY)!), applied);
});

test('테스터 묶음 A → 새 묶음 B를 갈아 끼움 → B가 켜지지 못해 A로 되돌아옴: A의 TEST가 남는다 (채널·크기는 버전마다 적는다)', async () => {
  const storage = memoryStore({
    [RECORD_KEY]: JSON.stringify({ ...EMPTY_RECORD, native: NATIVE, lastGood: 150 }),
    [BUILTIN_KEY]: JSON.stringify({ native: NATIVE, version: 100 }),
    [APPLIED_KEY]: JSON.stringify({ '150': { channel: 'test', sizeBytes: 900 } }),
  });
  // 1. A(150, 테스터 묶음)에서 B(200)를 받아 갈아 끼운다
  const a = harness({ current: 150, downloaded: [150], release: answer(200), downloads: [{ ms: 300, outcome: 'ok' }] }, { storage, clock: fakeClock() });
  assert.equal(await a.run(), 'reloading');
  // 2. B가 켜지지 못해 부품이 들어 있던 묶음으로 되돌렸다: A로 한 번 더
  const back = harness({ current: null, downloaded: [150, 200] }, { storage, clock: fakeClock() });
  assert.equal(await back.run(), 'reloading');
  assert.ok(back.log.includes('setNext 150'));
  // 3. A로 다시 떴다: TEST와 크기가 그대로다
  const again = harness({ current: 150, downloaded: [150, 200], release: answer(150) }, { storage, clock: fakeClock() });
  assert.equal(await again.run(), 'enter');
  assert.equal(again.states[0].channel, 'test');
});

test('직전 묶음으로 되돌리다 reload가 실패하면 바로 연다: 다음에 켤 때 그 묶음이 뜨고, 시도 중 표시가 남아 실패를 알아본다', async () => {
  const h = harness({ current: null, downloaded: [150, 200], record: { lastGood: 150, trying: 200 }, reloadFails: true });
  assert.equal(await h.run(), 'enter');
  assert.equal(h.last().phase, 'slow');
  assert.equal(h.record().trying, 150);
  assert.equal(h.queries.length, 0);
});

test('직전 묶음으로 되돌아가다 또 실패하면 들어 있던 묶음에 머문다 (돌고 돌지 않는다)', async () => {
  const h = harness({ current: null, downloaded: [150, 200], record: { lastGood: 150, trying: 150, failed: [200] }, release: answer(200) });
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.record().failed, [200, 150]);
  assert.ok(!h.log.some((l) => l.startsWith('setNext') || l.startsWith('download')));
});

test('실패한 버전이 있으면 다음에 물을 때 failed를 한 번 보내고 그다음에는 보내지 않는다', async () => {
  const clock = fakeClock();
  const storage = memoryStore({ [RECORD_KEY]: JSON.stringify({ ...EMPTY_RECORD, native: NATIVE, failed: [200] }) });
  // 답을 못 받으면 알린 것으로 치지 않는다
  const lost = harness({ releaseAt: 'fail' }, { clock, storage });
  await lost.run();
  assert.deepEqual(lost.queries, [{ failed: 200 }]);
  const first = harness({}, { clock, storage });
  await first.run();
  assert.deepEqual(first.queries, [{ failed: 200 }]);
  const second = harness({}, { clock, storage });
  await second.run();
  assert.deepEqual(second.queries, [{ failed: null }]);
});

test('ready 뒤에 지금 것과 직전 것 말고는 remove를 부른다', async () => {
  const h = harness({ current: 200, downloaded: [120, 150, 200], record: { lastGood: 150 }, release: answer(200), builtinStored: { native: NATIVE, version: 100 } });
  await h.run();
  const removes = h.log.filter((l) => l.startsWith('remove'));
  assert.deepEqual(removes, ['remove 120']);
  assert.ok(h.log.indexOf('ready') < h.log.indexOf('remove 120'));
});

test('앞으로 돌아와 다시 밟을 때(resumed)는 켤 때 규칙을 건너뛴다: 뒤에서 받아 정해 둔 버전을 실패로 적지 않고 지우지 않는다', async () => {
  // 받기가 오래 걸려 뒤에서 받아 다음 묶음으로 정해 둔 200 (trying), 지금은 150
  const h = harness({ resumed: true, current: 150, downloaded: [150, 200], record: { lastGood: 150, trying: 200 }, release: answer(200), builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.deepEqual(h.record().failed, []);
  assert.ok(!h.log.some((l) => l.startsWith('remove') || l === 'ready'));
  assert.deepEqual(h.log.slice(-3), ['setNext 200', 'record 200', 'reload']);
});

test('다시 밟았는데 서버가 뒤에서 받아 정해 둔 버전을 더는 주지 않으면(거둠) 정해 둔 것을 풀고 지금 묶음을 다음 묶음으로 둔다', async () => {
  const h = harness({ resumed: true, current: 150, downloaded: [150, 200], record: { lastGood: 150, trying: 200 }, release: answer(150), builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await h.run(), 'enter');
  assert.ok(h.log.includes('setNext 150'));
  assert.equal(h.record().trying, null);
  // 답을 받지 못했으면 정해 둔 것을 그대로 둔다
  const offline = harness({ resumed: true, releaseAt: 'fail', current: 150, downloaded: [150, 200], record: { lastGood: 150, trying: 200 }, builtinStored: { native: NATIVE, version: 100 } });
  assert.equal(await offline.run(), 'enter');
  assert.ok(!offline.log.some((l) => l.startsWith('setNext')));
  assert.equal(offline.record().trying, 200);
});

// ── 그 밖 ───────────────────────────────────────────────────

test('updater가 null(브라우저)이면 check → ready로 enter하고 아무것도 받지 않는다', async () => {
  const h = harness({ updater: 'none' });
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.phases(), ['check', 'ready']);
  assert.equal(h.queries.length, 0);
});

test('지원하는 가장 낮은 껍데기가 더 높으면 blocked', async () => {
  const h = harness({ release: answer(200, { minSupportedShellApi: 3 }) });
  assert.equal(await h.run(), 'blocked');
  assert.equal(h.last().phase, 'blocked');
  assert.ok(!h.log.some((l) => l.startsWith('download')));
});

test('그 묶음이 더 새 껍데기를 요구하면 받지 않고 메인 화면에 스토어 안내 (storeNotice)', async () => {
  const h = harness({ release: answer(200, { minShellApi: 3 }) });
  assert.equal(await h.run(), 'enter');
  assert.equal(h.last().storeNotice, true);
  assert.ok(!h.log.some((l) => l.startsWith('download')));
});

test('테스터에게 먼저 주는 묶음이면 channel이 test다 (받는 중에도, 그 묶음으로 다시 뜬 뒤에도)', async () => {
  const storage = memoryStore();
  const h = harness({ release: answer(200, { channel: 'test', url: '/v2/app/bundles/200.zip?key=k1' }) }, { storage, clock: fakeClock() });
  assert.equal(await h.run(), 'reloading');
  assert.ok(h.log.includes('download 200 https://api.test/v2/app/bundles/200.zip?key=k1'));
  assert.ok(h.states.filter((s) => s.phase === 'download').every((s) => s.channel === 'test'));
  const after = harness({ current: 200, downloaded: [200] }, { storage, clock: fakeClock() });
  await after.run();
  assert.equal(after.last().channel, 'test');
  // 받은 묶음으로 다시 뜬 준비 완료에는 100%와 크기를 보여 준다
  assert.deepEqual([after.last().received, after.last().total], [1200, 1200]);
});

test('기록이 깨져 있거나 저장소를 읽지 못해도 죽지 않고 연다', async () => {
  const broken = harness({ record: '{broken' });
  assert.equal(await broken.run(), 'enter');
  const unreadable = harness({ storageReadsFail: true });
  assert.equal(await unreadable.run(), 'enter');
  assert.ok(unreadable.log.includes('ready'));
});

test('shouldRestartOnResume: 29분 → 거짓, 31분이고 home → 참, 31분이고 game → 거짓', () => {
  assert.equal(RESUME_AFTER_MS, 30 * 60 * 1000);
  assert.equal(shouldRestartOnResume(29 * 60 * 1000, 'home'), false);
  assert.equal(shouldRestartOnResume(30 * 60 * 1000, 'home'), false);
  assert.equal(shouldRestartOnResume(31 * 60 * 1000, 'home'), true);
  assert.equal(shouldRestartOnResume(31 * 60 * 1000, 'game'), false);
  assert.equal(shouldRestartOnResume(31 * 60 * 1000, 'shop'), false);
  // 메인 화면 위에 창(사기 확인, 보상, 종료 확인)이 떠 있으면 끼어들지 않는다
  assert.equal(shouldRestartOnResume(31 * 60 * 1000, 'home-modal'), false);
});

test('backOnStart: 시작 화면이 떠 있는 동안 뒤로 버튼은 뒤의 메인 화면에 닿지 않는다', () => {
  const s = { visible: true, leaving: false, resumed: false, blocked: false };
  // 켤 때 떠 있음: 앱을 닫는다 (켤 때 처리기가 없을 때의 안드로이드 기본과 같다)
  assert.equal(backOnStart(s), 'exit');
  // 메인 화면으로 넘어가는 중: 아무것도 하지 않는다 (보이지 않는 종료 확인 창이 열리지 않게)
  assert.equal(backOnStart({ ...s, leaving: true }), 'ignore');
  // 30분 뒤 다시 밟는 짧은 확인 중: 아무것도 하지 않는다 (메인 화면에서는 종료 확인을 거치니 확인 없이 닫지 않는다)
  assert.equal(backOnStart({ ...s, resumed: true }), 'ignore');
  // 스토어 업데이트 화면은 막다른 곳이 되지 않게 다시 밟을 때도 앱을 닫는다
  assert.equal(backOnStart({ ...s, resumed: true, blocked: true }), 'exit');
  // 시작 화면이 없으면 메인 화면이 받는다
  assert.equal(backOnStart({ ...s, visible: false }), 'pass');
});
