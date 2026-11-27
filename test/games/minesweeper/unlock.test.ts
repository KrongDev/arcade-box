import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelUnlock } from '../../../src/games/minesweeper/unlock.ts';

/** 예전 test/game/unlocks.test.ts의 "다음 단계" 알림 — 새 게임 알림은 없앴다 (표 D2) */
test('다음 단계는 게임 이름과 단계 이름을 함께 쓰고, 받침에 맞는 조사로 알린다', () => {
  assert.deepEqual(levelUnlock('중급'), { name: '지뢰찾기 중급', headline: '다음 단계가 열렸어요', message: '중급이 열렸어요' });
  assert.equal(levelUnlock('고급').message, '고급이 열렸어요');
});
