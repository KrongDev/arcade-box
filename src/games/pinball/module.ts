import type { GameModule } from '../contract.ts';
import { pinballArt } from './art.ts';
import { PINBALL_ICON } from './icon.ts';
import { abilityNotes, effectNote, PINBALL_ITEMS, PINBALL_SLOTS } from './items.ts';
import { itemPreview } from './preview.ts';

/**
 * 핀볼 모듈 — 가벼운 정의만 둔다. 게임 화면(엔진·그리기 포함)은 열 때 읽는다.
 * 여기서 화면이나 엔진을 바로 가져오면 빌드에서 첫 화면 묶음에 합쳐진다.
 */
export const pinball: GameModule = {
  id: 'pinball',
  name: '핀볼',
  description: '플리퍼로 공을 튕겨 점수를 모아요',
  icon: PINBALL_ICON,
  art: pinballArt,
  boards: [{ id: 'pinball', label: '핀볼' }],
  slots: PINBALL_SLOTS,
  items: PINBALL_ITEMS.map((item) => ({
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
