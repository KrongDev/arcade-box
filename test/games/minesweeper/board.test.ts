import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chord,
  createBoard,
  DIFFICULTIES,
  flagCount,
  getDifficulty,
  isWon,
  neighbors,
  openCell,
  runStats,
  scoreRun,
  shieldExplosion,
  stageKey,
  toggleFlag,
  type Board,
} from '../../../src/games/minesweeper/board.ts';

/**
 * 지뢰찾기 판 규칙 — 옮기기 전 지금 동작을 붙잡아 둔다 (규칙을 바꾸지 않고 옮기는지 본다).
 * 난수는 씨앗을 넣어 같은 판이 나오게 한다.
 */

function seeded(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const indexes = (b: Board, pick: (c: Board['cells'][number]) => boolean) => b.cells.flatMap((c, i) => (pick(c) ? [i] : []));

/**
 * 초급(8×10), 씨앗 3, 왼쪽 위 칸(0)부터 연 판. * 지뢰, # 닫힌 칸, 숫자는 열린 칸의 둘레 지뢰 수
 *   00000000
 *   00011100
 *   2222*100
 *   **#*2100
 *   22211000
 *   00000111
 *   000001*#
 *   001111#*
 *   012*###*
 *   01*##*##
 */
function easyBoard(): Board {
  const b = createBoard(getDifficulty('easy'));
  openCell(b, 0, seeded(3));
  return b;
}

test('지뢰는 첫 칸을 열 때 놓이고, 첫 칸과 그 둘레는 지뢰가 아니며 지뢰 수가 난이도와 같다 (초급 10, 중급 36, 고급 80)', () => {
  assert.deepEqual(
    DIFFICULTIES.map((d) => [d.id, d.mines]),
    [
      ['easy', 10],
      ['normal', 36],
      ['hard', 80],
    ],
  );
  const opened = [30, 73, 64];
  DIFFICULTIES.forEach((d, k) => {
    // 맵 아이템이 숨은 동전 2개를 더한 판
    const b = createBoard(d, 2);
    assert.equal(b.placed, false);
    assert.equal(indexes(b, (c) => c.mine).length, 0, '열기 전에는 지뢰가 없다');
    const first = Math.floor(b.cells.length / 2) + Math.floor(d.cols / 2);
    const r = openCell(b, first, seeded(11));
    assert.equal(b.placed, true);
    assert.equal(r.boom, false);
    assert.equal(r.opened, opened[k], d.id);
    assert.equal(indexes(b, (c) => c.mine).length, d.mines, d.id);
    for (const i of [first, ...neighbors(b, first)]) assert.equal(b.cells[i].mine, false, `${d.id} ${i}`);
    // 숨은 동전은 난이도 수 + 맵 덤이고 지뢰 칸에는 없다
    const coins = indexes(b, (c) => c.coin);
    assert.equal(coins.length, d.coins + 2, d.id);
    for (const i of coins) assert.equal(b.cells[i].mine, false);
  });
  // 같은 씨앗이면 같은 자리에 놓인다
  const b = createBoard(getDifficulty('easy'), 2);
  openCell(b, 44, seeded(11));
  assert.deepEqual(indexes(b, (c) => c.mine), [1, 2, 6, 18, 25, 28, 42, 54, 64, 74]);
  assert.deepEqual(indexes(b, (c) => c.coin), [20, 21, 33, 51, 75]);
});

test('openCell: 숫자가 0인 칸을 열면 이어진 빈 칸이 함께 열린다', () => {
  const b = easyBoard();
  assert.deepEqual(indexes(b, (c) => c.mine), [20, 24, 25, 27, 54, 63, 67, 71, 74, 77]);
  assert.equal(b.openCount, 60);
  // 열린 빈 칸(0)의 둘레는 모두 열려 있다
  for (const i of indexes(b, (c) => c.open && c.adj === 0)) for (const n of neighbors(b, i)) assert.equal(b.cells[n].open, true, `${i} → ${n}`);
  // 닫힌 채 남은 지뢰 아닌 칸
  assert.deepEqual(indexes(b, (c) => !c.open && !c.mine), [26, 55, 62, 68, 69, 70, 75, 76, 78, 79]);
  // 이미 연 칸과 깃발 칸은 열리지 않는다
  assert.deepEqual(openCell(b, 0), { boom: false, coins: 0, opened: 0 });
  assert.equal(toggleFlag(b, 26), true);
  assert.deepEqual(openCell(b, 26), { boom: false, coins: 0, opened: 0 });
  assert.equal(flagCount(b), 1);
  // 숫자 칸은 그 칸만 열린다 (26번 칸에는 숨은 동전이 있다)
  toggleFlag(b, 26);
  assert.equal(b.cells[26].coin, true);
  assert.deepEqual(openCell(b, 26), { boom: false, coins: 1, opened: 1 });
  assert.equal(b.cells[26].adj, 2);
  // 지뢰를 열면 터지고, 그 뒤로는 아무 칸도 열리지 않는다
  assert.deepEqual(openCell(b, 20), { boom: true, coins: 0, opened: 1 });
  assert.equal(b.exploded, 20);
  assert.deepEqual(openCell(b, 55), { boom: false, coins: 0, opened: 0 });
  // 지뢰 보호로 막으면 판이 이어진다
  assert.equal(shieldExplosion(b), 20);
  assert.equal(b.cells[20].shielded, true);
  assert.equal(b.exploded, null);
  assert.equal(openCell(b, 55).opened, 1);
});

test('chord: 둘레의 깃발 수가 숫자와 같을 때만 남은 칸을 연다', () => {
  const b = easyBoard();
  // 19번 칸은 2: 둘레 지뢰는 20, 27이고 닫힌 칸 26이 남아 있다
  assert.equal(b.cells[19].adj, 2);
  toggleFlag(b, 20);
  assert.deepEqual(chord(b, 19), { boom: false, coins: 0, opened: 0 }, '깃발이 모자라면 열지 않는다');
  assert.equal(b.cells[26].open, false);
  toggleFlag(b, 27);
  assert.deepEqual(chord(b, 19), { boom: false, coins: 1, opened: 1 });
  assert.equal(b.cells[26].open, true);
  // 빈 칸(0)과 닫힌 칸에서는 아무것도 하지 않는다
  assert.deepEqual(chord(b, 0), { boom: false, coins: 0, opened: 0 });
  assert.deepEqual(chord(b, 55), { boom: false, coins: 0, opened: 0 });

  // 깃발을 잘못 꽂고 열면 지뢰가 터진다
  const wrong = easyBoard();
  toggleFlag(wrong, 20);
  toggleFlag(wrong, 26);
  assert.deepEqual(chord(wrong, 19), { boom: true, coins: 0, opened: 1 });
  assert.equal(wrong.exploded, 27);
});

test('isWon: 지뢰가 아닌 칸을 모두 열면 참', () => {
  assert.equal(isWon(createBoard(getDifficulty('easy'))), false, '열기 전');
  const b = easyBoard();
  const left = indexes(b, (c) => !c.open && !c.mine);
  for (const i of left.slice(0, -1)) openCell(b, i);
  assert.equal(isWon(b), false);
  openCell(b, left[left.length - 1]);
  assert.equal(b.openCount, 70);
  assert.equal(isWon(b), true);
});

test('runStats와 scoreRun: 보호를 쓰면 점수가 70%로 내려간다 (내림)', () => {
  const b = easyBoard();
  toggleFlag(b, 20);
  toggleFlag(b, 27);
  toggleFlag(b, 26);
  const stats = runStats(b, true, 41.26, 1);
  assert.deepEqual(stats, { opened: 60, correctFlags: 2, wrongFlags: 1, won: true, seconds: 41.3, shields: 1 });
  const easy = getDifficulty('easy');
  // 연 칸 ×10, 맞은 깃발 ×20, 틀린 깃발 ×(−10), 깼으면 안전한 칸 ×10 + 기준 시간(180초)보다 빠른 0.1초당 1점
  assert.deepEqual(scoreRun(easy, { ...stats, shields: 0 }), { cells: 600, flags: 30, clear: 700, time: 1387, shield: 0, total: 2717 });
  // 2717 × 70% = 1901.9 → 1901
  assert.deepEqual(scoreRun(easy, stats), { cells: 600, flags: 30, clear: 700, time: 1387, shield: -816, total: 1901 });
  // 못 깬 판은 깬 점수와 시간 점수가 없고, 합계는 0 아래로 내려가지 않는다
  assert.deepEqual(scoreRun(easy, { opened: 0, correctFlags: 0, wrongFlags: 3, won: false, seconds: 10, shields: 0 }), { cells: 0, flags: -30, clear: 0, time: 0, shield: 0, total: 0 });
  // 기준 시간보다 늦으면 시간 점수는 0
  assert.equal(scoreRun(easy, { opened: 70, correctFlags: 0, wrongFlags: 0, won: true, seconds: 200, shields: 0 }).time, 0);
});

test('stageKey: minesweeper.easy, minesweeper.normal, minesweeper.hard', () => {
  assert.deepEqual(
    DIFFICULTIES.map((d) => stageKey(d.id)),
    ['minesweeper.easy', 'minesweeper.normal', 'minesweeper.hard'],
  );
  // 앞 단계를 깨야 열린다 (표 K6)
  assert.deepEqual(
    DIFFICULTIES.map((d) => d.requires),
    [null, 'easy', 'normal'],
  );
});
