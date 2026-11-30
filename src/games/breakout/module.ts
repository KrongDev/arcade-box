import type { GameModule } from '../contract.ts';
import { breakoutArt } from './art.ts';
import { BREAKOUT_ICON } from './icon.ts';
import { BREAKOUT_ITEMS, BREAKOUT_SLOTS, abilityNotes } from './items.ts';
import { itemPreview } from './preview.ts';

/**
 * 벽돌깨기 모듈 — 가벼운 정의만 둔다. 게임 화면(엔진·그리기 포함)은 열 때 읽는다.
 * 여기서 화면이나 엔진을 바로 가져오면 빌드에서 첫 화면 묶음에 합쳐진다.
 */
export const breakout: GameModule = {
  id: 'breakout',
  name: '벽돌깨기',
  description: '공을 튕겨 벽돌을 모두 깨요',
  icon: BREAKOUT_ICON,
  art: breakoutArt,
  boards: [{ id: 'breakout', label: '벽돌깨기' }],
  scoreNote: '깬 벽돌·스테이지 보너스·연속 배수로 매긴 점수예요',
  slots: BREAKOUT_SLOTS,
  items: BREAKOUT_ITEMS.map((item) => ({
    id: item.id,
    slot: item.slot,
    name: item.name,
    notes: abilityNotes(item),
    preview: () => itemPreview(item),
  })),
  // @ts-ignore -- 테스트의 타입 검사(tsconfig.test.json, JSX 없음)가 화면 파일까지 따라가지 않게
  load: () => import('./Screen.tsx'),
};
