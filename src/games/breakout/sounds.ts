import { noise, soundTable, tone } from '../../ui/sound/engine.ts';

/**
 * 벽돌깨기 소리 표 — 높이·길이·파형은 예전 ui/sound/engine.ts의 값 그대로다.
 * 효과음 설정을 끄면 엔진이 함께 끈다.
 * 발사·연속·공 잃음은 핀볼과 같은 소리지만 게임끼리는 서로를 모르므로 이 표에 따로 둔다.
 */
export type BreakoutSound =
  | 'paddle'
  | 'brick'
  | 'brickTough'
  | 'powerUp'
  | 'stageClear'
  | 'launch'
  | 'combo'
  | 'drain';

export const playSound = soundTable<BreakoutSound>({
  paddle: {
    gap: 40,
    play: (ac, t) => {
      // 패들: 낮고 둥근 '통'
      tone(ac, t, 260, 0.07, 'square', 0.04, 200);
      tone(ac, t, 130, 0.09, 'sine', 0.1, 90);
    },
  },
  brick: {
    gap: 35,
    play: (ac, t) => {
      // 벽돌: 높낮이가 조금씩 다른 짧은 '딱'
      const f = 660 + Math.random() * 330;
      tone(ac, t, f, 0.06, 'square', 0.045, f * 1.25);
      noise(ac, t, 0.035, 0.07);
    },
  },
  brickTough: {
    gap: 35,
    play: (ac, t) => {
      tone(ac, t, 330, 0.08, 'square', 0.05, 280);
      noise(ac, t, 0.06, 0.12);
    },
  },
  powerUp: {
    play: (ac, t) => {
      [523, 784, 1047, 1568].forEach((f, i) => tone(ac, t + i * 0.05, f, 0.12, 'triangle', 0.07));
    },
  },
  stageClear: {
    play: (ac, t) => {
      [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(ac, t + i * 0.08, f, 0.2, 'square', 0.045));
    },
  },
  launch: {
    play: (ac, t) => {
      tone(ac, t, 180, 0.25, 'sawtooth', 0.08, 520);
    },
  },
  combo: {
    play: (ac, t) => {
      tone(ac, t, 1047, 0.07, 'square', 0.04, 1568);
    },
  },
  drain: {
    play: (ac, t) => {
      tone(ac, t, 330, 0.4, 'triangle', 0.09, 110);
    },
  },
});
