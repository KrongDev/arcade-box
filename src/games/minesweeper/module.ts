import type { GameModule } from '../contract.ts';
import { minesweeperArt } from './art.ts';
import { MINESWEEPER_ICON } from './icon.ts';
import { abilityNotes, effectNote, MINESWEEPER_ITEMS, MINESWEEPER_SLOTS } from './items.ts';
import { itemPreview } from './preview.ts';

/**
 * 지뢰찾기 모듈 — 가벼운 정의만 둔다. 게임 화면은 열 때 읽는다.
 * 여기서 화면을 바로 가져오면 빌드에서 첫 화면 묶음에 합쳐진다.
 */
export const minesweeper: GameModule = {
  id: 'minesweeper',
  name: '지뢰찾기',
  description: '숫자를 보고 지뢰를 피해 칸을 열어요',
  icon: MINESWEEPER_ICON,
  art: minesweeperArt,
  // 난이도마다 순위표 하나 (쉬운 단계부터, board.ts의 stageKey와 같다)
  boards: [
    { id: 'minesweeper.easy', label: '지뢰찾기 초급' },
    { id: 'minesweeper.normal', label: '지뢰찾기 중급' },
    { id: 'minesweeper.hard', label: '지뢰찾기 고급' },
  ],
  scoreNote: '연 칸·맞힌 깃발·클리어·빠른 시간으로 매긴 점수예요',
  slots: MINESWEEPER_SLOTS,
  items: MINESWEEPER_ITEMS.map((item) => ({
    id: item.id,
    slot: item.slot,
    name: item.name,
    notes: abilityNotes(item),
    effect: effectNote(item) ?? undefined,
    preview: () => itemPreview(item),
  })),
  // @ts-ignore -- 테스트의 타입 검사(tsconfig.test.json, JSX 없음)가 화면 파일까지 따라가지 않게
  load: () => import('./Screen.tsx'),
};
