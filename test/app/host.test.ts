import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSaveHost, type SaveHostApi } from '../../src/app/host.ts';

/**
 * 옛 저장(useSave)으로 만든 GameHost — 한 판 마무리가 예전 useScoreRun·지뢰찾기 화면이 하던 저장을 그대로 한다.
 * (Task 11에서 도메인 저장소로 바뀐다)
 */

function fakeSave(over: Partial<SaveHostApi['save']> = {}) {
  const calls: string[] = [];
  const reports: unknown[] = [];
  const api: SaveHostApi = {
    save: { coins: { minesweeper: 42 }, best: { pinball: 500 }, bestScore: { 'minesweeper.easy': 300 }, bestTime: { 'minesweeper.easy': 41 }, cleared: ['minesweeper.easy'], ...over },
    equippedItemId: (slot) => `item.${slot}`,
    addCoins: (game, amount) => void calls.push(`coins ${game} ${amount}`),
    recordScore: (game, score) => {
      calls.push(`score ${game} ${score}`);
      return { isBest: score > 500, best: Math.max(500, score), newlyUnlocked: ['minesweeper'] };
    },
    recordClear: (stage, seconds) => {
      calls.push(`clear ${stage} ${seconds}`);
      return { isBest: seconds < 41, best: Math.min(41, seconds), firstClear: false, newlyUnlocked: [] };
    },
    recordStageScore: (stage, score) => {
      calls.push(`stage ${stage} ${score}`);
      return { isBest: score > 300, best: Math.max(300, score) };
    },
    submitRun: (report) => {
      calls.push('submit');
      reports.push(report);
    },
  };
  return { api, calls, reports };
}

test('coins는 그 게임의 코인을, equipped는 그 게임 자리의 장착 아이템을, record는 그 순위표의 기록을 준다', () => {
  const { api } = fakeSave();
  const host = createSaveHost(() => api, 'minesweeper', () => undefined);
  assert.equal(host.coins(), 42);
  assert.equal(createSaveHost(() => api, 'breakout', () => undefined).coins(), 0);
  assert.equal(host.equipped('tile'), 'item.tile');
  assert.deepEqual(host.record('minesweeper.easy'), { best: 300, bestSeconds: 41, cleared: true });
  assert.deepEqual(host.record('minesweeper.hard'), { best: null, bestSeconds: null, cleared: false });
  const pinball = createSaveHost(() => api, 'pinball', () => undefined);
  assert.deepEqual(pinball.record('pinball'), { best: 500, bestSeconds: null, cleared: false });
});

test('점수 게임 한 판: 코인을 그 게임에 더하고, 최고 점수를 적고, 판 결과를 보낸다 (새로 열린 게임은 알리지 않는다)', () => {
  const { api, calls, reports } = fakeSave();
  const host = createSaveHost(() => api, 'pinball', () => undefined);
  const out = host.finishRun({ report: { boardId: 'pinball', coins: 30, score: 900 }, value: 900 });
  assert.deepEqual(calls, ['coins pinball 30', 'score pinball 900', 'submit']);
  assert.deepEqual(reports, [{ board: 'pinball', score: 900, coins: 30 }]);
  assert.deepEqual(out, { coins: 30, capped: false, isBest: true, best: 900, isBestTime: false, bestSeconds: null, firstClear: false });
});

test('단계 게임에서 깬 판: 클리어와 시간을 먼저 적고, 코인·단계 점수·판 결과 순서로 저장한다', () => {
  const { api, calls, reports } = fakeSave();
  const host = createSaveHost(() => api, 'minesweeper', () => undefined);
  const report = { boardId: 'minesweeper.easy', coins: 7, won: true, seconds: 33, opened: 71, correctFlags: 10, wrongFlags: 0, shields: 1 };
  const out = host.finishRun({ report, value: 420 });
  assert.deepEqual(calls, ['clear minesweeper.easy 33', 'coins minesweeper 7', 'stage minesweeper.easy 420', 'submit']);
  assert.deepEqual(reports, [{ board: 'minesweeper.easy', coins: 7, won: true, seconds: 33, opened: 71, correctFlags: 10, wrongFlags: 0, shields: 1 }]);
  assert.deepEqual(out, { coins: 7, capped: false, isBest: true, best: 420, isBestTime: true, bestSeconds: 33, firstClear: false });
});

test('단계 게임에서 못 깬 판: 클리어는 적지 않고 코인·단계 점수·판 결과만', () => {
  const { api, calls } = fakeSave();
  const host = createSaveHost(() => api, 'minesweeper', () => undefined);
  const out = host.finishRun({ report: { boardId: 'minesweeper.easy', coins: 2, won: false, seconds: 12, opened: 9, correctFlags: 1, wrongFlags: 2 }, value: 100 });
  assert.deepEqual(calls, ['coins minesweeper 2', 'stage minesweeper.easy 100', 'submit']);
  assert.deepEqual(out, { coins: 2, capped: false, isBest: false, best: 300, isBestTime: false, bestSeconds: 41, firstClear: false });
});

test('exit는 넘겨준 나가기를 부른다', () => {
  const { api } = fakeSave();
  let exited = 0;
  createSaveHost(() => api, 'pinball', () => exited++).exit();
  assert.equal(exited, 1);
});
