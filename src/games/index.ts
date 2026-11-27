import { breakout } from './breakout/module.ts';
import type { GameModule } from './contract.ts';
import { minesweeper } from './minesweeper/module.ts';
import { pinball } from './pinball/module.ts';

/**
 * 게임 등록 — 새 게임은 폴더를 만들고 여기에 한 줄을 더한다.
 * 이 목록은 app만 가져오고, 다른 곳에는 app이 넘겨준다.
 */
export const GAME_MODULES: GameModule[] = [
  pinball,
  minesweeper,
  breakout,
];

export function findGame(id: string, modules: GameModule[] = GAME_MODULES): GameModule | undefined {
  return modules.find((g) => g.id === id);
}
