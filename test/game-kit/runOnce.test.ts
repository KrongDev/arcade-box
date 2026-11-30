import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GameHost, RunOutcome } from '../../src/games/contract.ts';
import { createRunOnce } from '../../src/game-kit/runOnce.ts';

function fakeHost() {
  const calls: unknown[] = [];
  const outcome: RunOutcome = { coins: 12, capped: false, isBest: true, best: 900, isBestTime: false, bestSeconds: null, firstClear: false };
  const host: GameHost = {
    coins: () => 0,
    equipped: () => 'x',
    record: () => ({ best: null, bestSeconds: null, cleared: false }),
    finishRun: (run) => {
      calls.push(run);
      return outcome;
    },
    exit: () => undefined,
  };
  return { host, calls, outcome };
}

test('한 판을 마무리하면 host.finishRun을 한 번 부르고 그 결과를 돌려준다', () => {
  const { host, calls, outcome } = fakeHost();
  const run = createRunOnce();
  const r = run.settle(host, { report: { boardId: 'breakout', coins: 12, score: 900 }, value: 900 });
  assert.equal(r, outcome);
  assert.equal(calls.length, 1);
});

test('같은 판을 두 번 마무리하면 두 번째는 기록하지 않고 이번 판 값만 돌려준다', () => {
  const { host, calls } = fakeHost();
  const run = createRunOnce();
  run.settle(host, { report: { boardId: 'breakout', coins: 12, score: 900 }, value: 900 });
  const again = run.settle(host, { report: { boardId: 'breakout', coins: 3, score: 40 }, value: 40 });
  assert.equal(calls.length, 1);
  assert.deepEqual(again, { coins: 3, capped: false, isBest: false, best: 40, isBestTime: false, bestSeconds: null, firstClear: false });
});

test('reset하면 다음 판은 다시 기록한다', () => {
  const { host, calls } = fakeHost();
  const run = createRunOnce();
  run.settle(host, { report: { boardId: 'breakout', coins: 1, score: 10 }, value: 10 });
  run.reset();
  run.settle(host, { report: { boardId: 'breakout', coins: 2, score: 20 }, value: 20 });
  assert.equal(calls.length, 2);
});
