import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ApiError } from '../../src/api/index.ts';
import { applyMe, emitDropped, emitLocalReset, loadCachedMe, onLocalReset, type QueueOp } from '../../src/sync/index.ts';
import { finishRun, playStore, readRecords, recordOf, startPlay } from '../../src/play/index.ts';
import { bindWallet } from '../../src/wallet/index.ts';
import { STORAGE_KEYS } from '../../src/sync/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';

/** finishRun이 쓰는 만큼의 대기열 */
function fakeQueue(initial: QueueOp[] = []) {
  const ops = [...initial];
  return { ops: () => [...ops], enqueue: (op: QueueOp) => ops.push(op), queued: ops };
}

let n = 0;
const newKey = () => `key-run-${++n}`;

// 저장소는 모듈 하나라 테스트마다 처음 상태로 돌린다
beforeEach(() => playStore.set({ server: {}, local: {} }));

test('finishRun: 판을 대기열에 넣고, 하루 상한을 미리 반영한 코인과 기록을 바로 돌려준다', async (t) => {
  const storage = memoryStore();
  const offPlay = await startPlay(storage);
  const offWallet = bindWallet();
  t.after(() => {
    offPlay();
    offWallet();
  });
  applyMe(sampleMe({ serverDate: '2026-11-27', runCoins: { earnedToday: 1400, limit: 1500 }, boards: { pinball: { best: 800, bestSeconds: null, cleared: false } } }));
  // 오늘 못 보낸 판 50코인이 이미 있다 (어제 날짜의 판은 오늘 상한에 세지 않는다)
  const q = fakeQueue([
    { kind: 'run', key: 'key-old-1', report: { boardId: 'pinball', coins: 50, score: 10 }, expected: 50, day: '2026-11-27', gameVersion: null, value: 10 },
    { kind: 'run', key: 'key-old-2', report: { boardId: 'pinball', coins: 300, score: 10 }, expected: 300, day: '2026-11-26', gameVersion: null, value: 10 },
  ]);

  const out = finishRun({ report: { boardId: 'pinball', coins: 65, score: 900 }, value: 900 }, { queue: q, ordering: 'higher', newKey, gameVersion: 26112701 });
  assert.deepEqual(out, { coins: 50, capped: true, isBest: true, best: 900, isBestTime: false, bestSeconds: null, firstClear: false });
  const op = q.queued.at(-1);
  assert.deepEqual(op, { kind: 'run', key: `key-run-${n}`, report: { boardId: 'pinball', coins: 65, score: 900 }, expected: 50, day: '2026-11-27', gameVersion: 26112701, value: 900 });
  // 연결이 없어도 "최고 기록!"이 바로 나오고, 다시 열면 기기 기록이 보인다
  assert.deepEqual(recordOf(playStore.get(), 'pinball', 'higher'), { best: 900, bestSeconds: null, cleared: false });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(readRecords(storage.data.get(STORAGE_KEYS.records) ?? null), { pinball: { best: 900, bestSeconds: null, cleared: false } });
});

test('finishRun: 묶음 버전이 0(개발)이면 gameVersion을 보내지 않는다(null). 상한이 없으면 그대로', async (t) => {
  const offPlay = await startPlay(memoryStore());
  const offWallet = bindWallet();
  t.after(() => {
    offPlay();
    offWallet();
  });
  applyMe(sampleMe({ runCoins: { earnedToday: 0, limit: null } }));
  const q = fakeQueue();
  const out = finishRun({ report: { boardId: 'minesweeper.easy', coins: 69, won: true, seconds: 30, opened: 70, correctFlags: 10, wrongFlags: 0 }, value: 1200 }, { queue: q, ordering: 'higher', newKey, gameVersion: 0 });
  assert.equal(out.coins, 69);
  assert.equal(out.capped, false);
  assert.equal(out.firstClear, true);
  assert.equal(out.isBestTime, true);
  assert.equal(out.bestSeconds, 30);
  assert.equal(q.queued[0].kind === 'run' && q.queued[0].gameVersion, null);
});

test('기록: 서버가 기기 기록을 따라잡으면 기기 쪽 기록을 지운다. 계정이 바뀌면 비운다', async (t) => {
  const storage = memoryStore({ [STORAGE_KEYS.records]: JSON.stringify({ pinball: { best: 900, bestSeconds: null, cleared: false }, breakout: { best: 50, bestSeconds: null, cleared: false } }) });
  const off = await startPlay(storage);
  t.after(off);
  assert.deepEqual(recordOf(playStore.get(), 'pinball', 'higher').best, 900, '켜면 기기 기록을 읽는다');
  applyMe(sampleMe({ boards: { pinball: { best: 900, bestSeconds: null, cleared: false }, breakout: { best: 10, bestSeconds: null, cleared: false } } }));
  assert.deepEqual(Object.keys(playStore.get().local), ['breakout']);
  assert.deepEqual(recordOf(playStore.get(), 'breakout', 'higher').best, 50);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Object.keys(readRecords(storage.data.get(STORAGE_KEYS.records) ?? null)), ['breakout']);
  let resets = 0;
  const offReset = onLocalReset(() => resets++);
  t.after(offReset);
  emitLocalReset();
  assert.deepEqual(playStore.get(), { server: {}, local: {} });
  assert.equal(resets, 1);
});

test('readRecords: 깨진 저장값은 빈 기록이고, 모양이 틀린 순위표만 버린다', () => {
  assert.deepEqual(readRecords(null), {});
  assert.deepEqual(readRecords('{broken'), {});
  assert.deepEqual(readRecords('[1,2]'), {});
  assert.deepEqual(readRecords(JSON.stringify({ a: { best: 1, bestSeconds: null, cleared: false }, b: { best: 'x' }, c: null })), { a: { best: 1, bestSeconds: null, cleared: false } });
});

test('서버가 규칙으로 버린 판의 기기 기록은 지우고, 대기열에 남은 판의 기록은 남긴다', async (t) => {
  const off = await startPlay(memoryStore());
  t.after(off);
  const q = fakeQueue();
  finishRun({ report: { boardId: 'pinball', coins: 10, score: 500 }, value: 500 }, { queue: q, ordering: 'higher', newKey, gameVersion: 0 });
  finishRun({ report: { boardId: 'pinball', coins: 999999, score: 777777 }, value: 777777 }, { queue: q, ordering: 'higher', newKey, gameVersion: 0 });
  assert.equal(recordOf(playStore.get(), 'pinball', 'higher').best, 777777);
  const [kept, bad] = q.queued;
  emitDropped(bad, new ApiError(400, 'invalid_coins', 'x'), [kept]);
  assert.deepEqual(playStore.get().local.pinball, { best: 500, bestSeconds: null, cleared: false });

  // 깬 것(cleared)도 서버가 받지 않았으면 남기지 않는다 (다음 단계가 열린 것처럼 보이지 않게)
  const ms = fakeQueue();
  finishRun({ report: { boardId: 'minesweeper.easy', coins: 69, won: true, seconds: 30, opened: 70, correctFlags: 10, wrongFlags: 0 }, value: 1200 }, { queue: ms, ordering: 'higher', newKey, gameVersion: 0 });
  assert.equal(recordOf(playStore.get(), 'minesweeper.easy', 'higher').cleared, true);
  emitDropped(ms.queued[0], new ApiError(403, 'stage_locked', 'x'), []);
  assert.equal(playStore.get().local['minesweeper.easy'], undefined);
  assert.equal(recordOf(playStore.get(), 'minesweeper.easy', 'higher').cleared, false);
  assert.ok(playStore.get().local.pinball, '다른 순위표의 기록은 그대로다');
});

test('기록 정리는 순위표의 순서로 본다: lower 순위표도 서버가 따라잡으면 기기 쪽을 지운다', async (t) => {
  const storage = memoryStore({ [STORAGE_KEYS.records]: JSON.stringify({ 'race.time': { best: 50, bestSeconds: 50, cleared: true } }) });
  const off = await startPlay(storage, { orderingOf: (id) => (id === 'race.time' ? 'lower' : 'higher') });
  t.after(off);
  applyMe(sampleMe({ boards: { 'race.time': { best: 40, bestSeconds: 40, cleared: true } } }));
  assert.deepEqual(playStore.get().local, {});
});

test('저장된 기록을 읽지 못하면 이번 실행 동안 기록을 저장하지 않는다 (빈 것으로 덮지 않게)', async (t) => {
  const storage = memoryStore({ [STORAGE_KEYS.records]: JSON.stringify({ pinball: { best: 900, bestSeconds: null, cleared: false } }) });
  storage.failReads(true);
  const off = await startPlay(storage);
  t.after(off);
  storage.failReads(false);
  finishRun({ report: { boardId: 'breakout', coins: 1, score: 10 }, value: 10 }, { queue: fakeQueue(), ordering: 'higher', newKey, gameVersion: 0 });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Object.keys(readRecords(storage.data.get(STORAGE_KEYS.records) ?? null)), ['pinball']);
});

test('finishRun: 오늘이 언제인지 모르면(켤 때 저장값만 있음) 상한을 미리 깎지 않는다', async (t) => {
  const offPlay = await startPlay(memoryStore());
  const offWallet = bindWallet();
  t.after(() => {
    offPlay();
    offWallet();
  });
  await loadCachedMe(memoryStore({ [STORAGE_KEYS.me]: JSON.stringify(sampleMe({ runCoins: { earnedToday: 1500, limit: 1500 } })) }));
  const q = fakeQueue();
  const out = finishRun({ report: { boardId: 'pinball', coins: 60, score: 10 }, value: 10 }, { queue: q, ordering: 'higher', newKey, gameVersion: 0 });
  assert.equal(out.coins, 60);
  assert.equal(out.capped, false);
  assert.equal(q.queued[0].kind === 'run' && q.queued[0].day, null);
});
