import { breakout } from '../games/breakout/module.ts';
import type { GameModule, PixelPicture } from '../games/contract.ts';
import { minesweeper } from '../games/minesweeper/module.ts';
import { pinball } from '../games/pinball/module.ts';

/**
 * 옛 게임 목록 — 잠금 조건과 "준비 중" 표시를 가진다 (Task 13에서 없어진다).
 * 게임의 이름·설명·아이콘·그림·순위표는 게임 모듈(games/<id>/)의 것을 쓰고, 여기에는 잠금 조건만 더한다.
 * 새 게임은 games/index.ts에 등록한다.
 */

export type GameId = 'pinball' | 'minesweeper' | 'breakout';

/** 게임이 열리는 조건 */
export type UnlockRule =
  /** 다른 게임 최고 점수가 score 이상이면 열린다 */
  | { kind: 'score'; gameId: GameId; score: number }
  /** 이 단계(순위표 ID)를 한 번이라도 깨면 열린다 */
  | { kind: 'clear'; stage: string };

/** 순위표 하나 — ID는 서버 순위표 ID와 같다 */
export interface BoardDef {
  id: string;
  label: string;
}

export interface GameDef {
  id: GameId;
  name: string;
  description: string;
  /** 16×16 칸 지도 */
  icon: readonly string[];
  /** 메인 화면 오락기 그림 (66×42) */
  art: () => PixelPicture;
  /** null이면 처음부터 열려 있다 */
  unlock: UnlockRule | null;
  /** 화면이 아직 없으면 false — 열려도 "준비 중"으로 보인다 */
  playable: boolean;
  /** 이 게임의 순위표 (쉬운 단계부터) */
  boards: BoardDef[];
  /** 순위표 위에 보여 줄 점수 매기는 법 (없으면 생략) */
  scoreNote?: string;
}

/** 옮긴 게임 모듈에서 가져오는 값 */
function fromModule(m: GameModule): Pick<GameDef, 'name' | 'description' | 'icon' | 'art' | 'boards' | 'scoreNote'> {
  return { name: m.name, description: m.description, icon: m.icon, art: m.art, boards: m.boards, scoreNote: m.scoreNote };
}

export const GAMES: GameDef[] = [
  {
    id: 'pinball',
    ...fromModule(pinball),
    unlock: null,
    playable: true,
  },
  {
    id: 'minesweeper',
    ...fromModule(minesweeper),
    unlock: { kind: 'score', gameId: 'pinball', score: 30000 },
    playable: true,
  },
  {
    id: 'breakout',
    ...fromModule(breakout),
    unlock: { kind: 'clear', stage: 'minesweeper.normal' },
    playable: true,
  },
];

export function getGame(id: GameId): GameDef {
  const game = GAMES.find((g) => g.id === id);
  if (!game) throw new Error(`unknown game: ${id}`);
  return game;
}

/** 순위표(=단계) ID로 화면에 보일 이름을 찾는다 */
export function boardLabel(boardId: string): string {
  for (const g of GAMES) {
    const board = g.boards.find((b) => b.id === boardId);
    if (board) return board.label;
  }
  return boardId;
}

/** 출석 보상 코인 (하루 1회, 0시 기준) */
export const ATTENDANCE_COINS = 50;
