import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findGame, GAME_MODULES } from '../../src/games/index.ts';

test('등록된 게임을 ID로 찾는다', () => {
  for (const g of GAME_MODULES) assert.equal(findGame(g.id), g);
});

test('가짜 게임 하나를 목록에 한 줄 더하면 findGame이 찾는다', () => {
  const fake = { ...GAME_MODULES[0], id: 'fake-game' };
  assert.equal(findGame('fake-game', [...GAME_MODULES, fake])?.id, 'fake-game');
  // 넘긴 목록 밖은 보지 않는다
  assert.equal(findGame('fake-game'), undefined);
});

test('없는 게임 ID는 undefined', () => {
  assert.equal(findGame('no-such-game'), undefined);
  assert.equal(findGame(''), undefined);
});
