import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import type { Updater } from '../../src/platform/types.ts';
import { DownloadError } from '../../src/platform/types.ts';
import {
  BUILTIN_KEY,
  CHECK_TIMEOUT_MS,
  DOWNLOAD_WAIT_MS,
  RECORD_KEY,
  RESUME_AFTER_MS,
  runStartup,
  shouldRestartOnResume,
  type FlowDeps,
  type FlowState,
} from '../../src/update/flow.ts';
import { manifestText } from '../../src/update/manifest.ts';
import { EMPTY_RECORD, readRecord, type UpdateRecord } from '../../src/update/record.ts';
import { verifyOffer } from '../../src/update/verify.ts';
import { memoryStore } from '../helpers/memory-store.ts';

/**
 * 켤 때의 흐름 (스펙 5.2). 가짜 부품(Updater)과 가짜 시계로 돌린다.
 * 들어 있던 묶음은 100, 받은 묶음은 150·200처럼 쓴다. 네이티브 앱은 2.0.0(껍데기 2)이다.
 */

// ── 가짜 시계 ─────────────────────────────────────────────────

function fakeClock() {
  let now = 0;
  const timers: Array<{ at: number; seq: number; fire: () => void }> = [];
  let seq = 0;
  /** 진짜 비동기 일(서명 확인의 SHA-512)이 끝나기 전에는 시계를 움직이지 않는다 */
  const real = new Set<Promise<unknown>>();
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      while (real.size > 0) await Promise.allSettled([...real]);
      await new Promise((r) => setImmediate(r));
    }
  };
  const at = (ms: number, fire: () => void) => timers.push({ at: now + ms, seq: seq++, fire });
  const fireNext = () => {
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const next = timers.shift()!;
    now = next.at;
    next.fire();
  };
  return {
    now: () => now,
    at,
    sleep: (ms: number) => new Promise<void>((resolve) => at(ms, resolve)),
    track<T>(p: Promise<T>): Promise<T> {
      real.add(p);
      void p.finally(() => real.delete(p)).catch(() => undefined);
      return p;
    },
    /** 약속이 끝날 때까지 시계를 다음 타이머로 옮겨 가며 돌린다 */
    async run<T>(p: Promise<T>): Promise<T> {
      let done = false;
      void p.then(
        () => (done = true),
        () => (done = true),
      );
      for (;;) {
        await settle();
        if (done) return p;
        if (timers.length === 0) throw new Error('멈춤: 기다리는 타이머가 없다');
        fireNext();
      }
    },
    /** 시계를 ms만큼 옮긴다 (그사이 타이머를 차례로) */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        await settle();
        timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
        if (timers.length === 0 || timers[0].at > end) break;
        fireNext();
      }
      now = end;
      await settle();
    },
  };
}

// ── 서명한 답 ─────────────────────────────────────────────────

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUBLIC_KEY = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

function answer(version: number, over: Record<string, unknown> = {}) {
  const m = { version, sha256: 'ab'.repeat(32), sizeBytes: 1200, minShellApi: 2, ...over } as { version: number; sha256: string; sizeBytes: number; minShellApi: number };
  const signature = sign(null, Buffer.from(manifestText(m), 'utf8'), privateKey).toString('base64');
  return { url: `/v2/app/bundles/${version}.zip`, channel: 'live', minSupportedShellApi: 2, signature, ...m, ...over };
}

// ── 가짜 부품 ─────────────────────────────────────────────────

type Outcome = 'ok' | 'corrupt' | 'network' | 'hang';
interface DownloadPlan {
  /** 받기를 시작한 뒤 끝나는 때 */
  ms: number;
  outcome: Outcome;
}

interface Setup {
  record?: Partial<UpdateRecord> | string;
  current?: number | null;
  downloaded?: number[];
  /** 서버 답 (없으면 지금 버전과 같은 100) */
  release?: unknown;
  /** 답이 오는 때 (ms). 'never'면 오지 않는다. 'fail'이면 연결 실패 */
  releaseAt?: number | 'never' | 'fail';
  downloads?: DownloadPlan[];
  updater?: 'none';
  publicKey?: string;
  storageReadsFail?: boolean;
  setNextFails?: boolean;
  /** 저장된 "들어 있던 묶음" 버전 */
  builtinStored?: { native: string; version: number };
  /** 이 묶음의 config.bundleVersion (들어 있던 묶음이면 100, 받은 묶음이면 그 버전) */
  bundleVersion?: number;
  /** 앞으로 돌아와 다시 밟는 것 (켤 때가 아님) */
  resumed?: boolean;
}

function harness(setup: Setup = {}, shared?: { clock: ReturnType<typeof fakeClock>; storage: ReturnType<typeof memoryStore> }) {
  const clock = shared?.clock ?? fakeClock();
  const initial: Record<string, string> = {};
  if (setup.record !== undefined) initial[RECORD_KEY] = typeof setup.record === 'string' ? setup.record : JSON.stringify({ ...EMPTY_RECORD, native: '2.0.0', ...setup.record });
  if (setup.builtinStored) initial[BUILTIN_KEY] = JSON.stringify(setup.builtinStored);
  const storage = shared?.storage ?? memoryStore(initial);
  if (setup.storageReadsFail) storage.failReads(true);
  const log: string[] = [];
  const current = setup.current === undefined ? null : setup.current;
  const downloaded = new Set((setup.downloaded ?? []).map(String));
  const plans = [...(setup.downloads ?? [])];
  const progress: Array<[number, number]> = [];

  const updater: Updater = {
    async currentBundleId() {
      return current === null ? null : String(current);
    },
    async downloadedBundleIds() {
      return [...downloaded];
    },
    download(input) {
      log.push(`download ${input.bundleId} ${input.url}`);
      const plan = plans.shift() ?? { ms: 500, outcome: 'ok' as const };
      return new Promise<void>((resolve, reject) => {
        clock.at(Math.floor(plan.ms / 2), () => input.onProgress(600, 1200));
        if (plan.outcome === 'hang') return;
        clock.at(plan.ms, () => {
          if (plan.outcome === 'ok') {
            input.onProgress(1200, 1200);
            downloaded.add(input.bundleId);
            log.push(`downloaded ${input.bundleId}`);
            resolve();
          } else reject(new DownloadError(plan.outcome as 'corrupt' | 'network'));
        });
      });
    },
    async setNext(id) {
      log.push(`setNext ${id}`);
      if (setup.setNextFails) throw new Error('setNext 실패');
    },
    async reload() {
      log.push('reload');
    },
    async ready() {
      log.push('ready');
    },
    async remove(id) {
      log.push(`remove ${id}`);
      downloaded.delete(id);
    },
  };

  const queries: Array<{ failed: number | null }> = [];
  const deps: FlowDeps = {
    updater: setup.updater === 'none' ? null : updater,
    storage: {
      getItem: (k) => storage.getItem(k),
      async setItem(k, v) {
        if (k === RECORD_KEY) log.push(`record ${JSON.stringify(JSON.parse(v).trying)}`);
        return storage.setItem(k, v);
      },
      removeItem: (k) => storage.removeItem(k),
    },
    fetchRelease(query) {
      queries.push(query);
      log.push(`fetch ${query.failed}`);
      const at = setup.releaseAt ?? 100;
      return new Promise((resolve, reject) => {
        if (at === 'never') return;
        if (at === 'fail') return void clock.at(50, () => reject(new Error('연결 없음')));
        clock.at(at, () => resolve(setup.release ?? answer(100)));
      });
    },
    publicKey: setup.publicKey ?? PUBLIC_KEY,
    apiBase: 'https://api.test',
    native: '2.0.0',
    builtin: setup.bundleVersion ?? (current === null ? 100 : current),
    now: clock.now,
    sleep: clock.sleep,
    verify: (offer, key) => clock.track(verifyOffer(offer, key)),
    resumed: setup.resumed,
  };
  const states: FlowState[] = [];
  return {
    clock,
    storage,
    log,
    queries,
    states,
    progress,
    run: () => clock.run(runStartup(deps, (s) => states.push(s))),
    /** 시계를 돌리지 않고 시작만 한다 */
    start: () => runStartup(deps, (s) => states.push(s)),
    /** 지나간 단계 (같은 단계가 이어지면 하나로) */
    phases: () => states.map((s) => s.phase).filter((p, i, a) => i === 0 || a[i - 1] !== p),
    last: () => states.at(-1)!,
    record: () => readRecord(storage.data.get(RECORD_KEY) ?? null),
  };
}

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

test('ready()는 지금 버전을 묻기 전에 부른다 (서버 답을 기다리지 않는다)', async () => {
  const h = harness();
  await h.run();
  assert.ok(h.log.indexOf('ready') < h.log.indexOf('fetch null'));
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
  assert.deepEqual(tail, ['download 200 https://api.test/v2/app/bundles/200.zip', 'downloaded 200', 'record 200', 'setNext 200', 'reload']);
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
  const h = harness({ release: answer(200), current: 150, downloaded: [150, 200], record: { lastGood: 200 }, builtinStored: { native: '2.0.0', version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.ok(!h.log.some((l) => l.startsWith('download') || l.startsWith('remove')));
  assert.deepEqual(h.log.slice(-3), ['record 200', 'setNext 200', 'reload']);
});

test('서버 버전이 들어 있던 묶음보다 낮고 받은 묶음으로 돌고 있으면 들어 있던 묶음으로 돌아간다 (setNext(null) + reload)', async () => {
  const h = harness({ release: answer(90), current: 150, downloaded: [150], record: { lastGood: 150 }, builtinStored: { native: '2.0.0', version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.deepEqual(h.log.slice(-2), ['setNext null', 'reload']);
});

test('들어 있던 묶음의 버전을 기억해서 받은 묶음으로 돌 때도 4번 줄을 지킨다', async () => {
  // 들어 있던 묶음(100)으로 켬: 그 버전을 적는다
  const storage = memoryStore();
  const first = harness({ release: answer(100) }, { storage, clock: fakeClock() });
  await first.run();
  assert.deepEqual(JSON.parse(storage.data.get(BUILTIN_KEY)!), { native: '2.0.0', version: 100 });
  // 받은 묶음(150)으로 돌 때 서버가 90을 주면: 들어 있던 묶음(100)보다 낮으니 받지 않고 들어 있던 묶음으로
  const second = harness({ release: answer(90), current: 150, downloaded: [150], bundleVersion: 150 }, { storage, clock: fakeClock() });
  assert.equal(await second.run(), 'reloading');
  assert.ok(second.log.includes('setNext null'));
});

test('setNext가 실패하면 trying을 지운다 (멀쩡한 버전을 다음에 실패로 적지 않게)', async () => {
  const h = harness({ release: answer(200), downloads: [{ ms: 300, outcome: 'ok' }], setNextFails: true });
  assert.equal(await h.run(), 'enter');
  assert.equal(h.record().trying, null);
  assert.ok(!h.log.includes('reload'));
});

// ── 갈아 끼운 뒤 ───────────────────────────────────────────────

test('방금 받은 묶음으로 다시 뜨면 fresh이고 ready부터, 지금 버전을 다시 묻지 않는다. lastGood이 그 버전이 된다', async () => {
  const h = harness({ current: 200, downloaded: [200], record: { trying: 200 }, builtinStored: { native: '2.0.0', version: 100 } });
  assert.equal(await h.run(), 'enter');
  assert.deepEqual(h.phases(), ['ready']);
  assert.equal(h.last().fresh, true);
  assert.equal(h.queries.length, 0);
  assert.ok(h.log.includes('ready'));
  assert.equal(h.record().lastGood, 200);
  assert.equal(h.record().trying, null);
});

test('새 묶음이 켜지지 못해 들어 있던 묶음으로 돌아왔으면: 그 버전이 failed가 되고, 직전에 잘 켜진 묶음으로 setNext + reload', async () => {
  const h = harness({ current: null, downloaded: [150, 200], record: { lastGood: 150, trying: 200 } });
  assert.equal(await h.run(), 'reloading');
  const r = h.record();
  assert.deepEqual(r.failed, [200]);
  assert.equal(r.trying, 150);
  assert.deepEqual(h.log.slice(-3), ['record 150', 'setNext 150', 'reload']);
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
  const storage = memoryStore({ [RECORD_KEY]: JSON.stringify({ ...EMPTY_RECORD, native: '2.0.0', failed: [200] }) });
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
  const h = harness({ current: 200, downloaded: [120, 150, 200], record: { lastGood: 150 }, release: answer(200), builtinStored: { native: '2.0.0', version: 100 } });
  await h.run();
  const removes = h.log.filter((l) => l.startsWith('remove'));
  assert.deepEqual(removes, ['remove 120']);
  assert.ok(h.log.indexOf('ready') < h.log.indexOf('remove 120'));
});

test('앞으로 돌아와 다시 밟을 때(resumed)는 켤 때 규칙을 건너뛴다: 뒤에서 받아 정해 둔 버전을 실패로 적지 않고 지우지 않는다', async () => {
  // 받기가 오래 걸려 뒤에서 받아 다음 묶음으로 정해 둔 200 (trying), 지금은 150
  const h = harness({ resumed: true, current: 150, downloaded: [150, 200], record: { lastGood: 150, trying: 200 }, release: answer(200), builtinStored: { native: '2.0.0', version: 100 } });
  assert.equal(await h.run(), 'reloading');
  assert.deepEqual(h.record().failed, []);
  assert.ok(!h.log.some((l) => l.startsWith('remove') || l === 'ready'));
  assert.deepEqual(h.log.slice(-3), ['record 200', 'setNext 200', 'reload']);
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
});
