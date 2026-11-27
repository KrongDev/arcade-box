import { noise, soundTable, tone } from '../../ui/sound/engine.ts';

/**
 * 지뢰찾기 소리 표 — 높이·길이·파형은 예전 ui/sound/engine.ts의 값 그대로다.
 * 효과음 설정을 끄면 엔진이 함께 끈다.
 * 지뢰가 터질 때의 blast는 핀볼과 같은 소리지만 게임끼리는 서로를 모르므로 이 표에 따로 둔다.
 */
export type MinesweeperSound =
  | 'open'
  | 'flag'
  | 'boom'
  | 'blast';

export const playSound = soundTable<MinesweeperSound>({
  open: {
    gap: 40,
    play: (ac, t) => {
      tone(ac, t, 520, 0.05, 'triangle', 0.05);
    },
  },
  flag: {
    play: (ac, t) => {
      tone(ac, t, 740, 0.07, 'triangle', 0.06, 880);
    },
  },
  boom: {
    play: (ac, t) => {
      noise(ac, t, 0.5, 0.35);
      tone(ac, t, 120, 0.45, 'sine', 0.2, 40);
    },
  },
  blast: {
    gap: 90,
    play: (ac, t) => {
      noise(ac, t, 0.18, 0.3);
      tone(ac, t, 90, 0.22, 'sine', 0.22, 40);
    },
  },
});
